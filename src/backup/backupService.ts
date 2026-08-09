import { gunzipSync, strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { db } from '../data/database';
import { localRepository, repositoryEvents } from '../data/localRepository';
import type { AnyRecord, AttachmentRecord, OutboxOperation } from '../domain/types';
import { base64ToBytes, decryptBytes, encryptBytes, sha256 } from '../security/crypto';
import { createId } from '../security/id';

type BackupAttachment = Omit<AttachmentRecord, 'blob' | 'thumbnail'> & {
  blob: Blob | null;
  thumbnail: Blob | null;
};

type LegacySerializedAttachment = Omit<AttachmentRecord, 'blob' | 'thumbnail'> & {
  blob: string | null;
  thumbnail: string | null;
};

type ArchiveAttachment = Omit<AttachmentRecord, 'blob' | 'thumbnail'> & {
  blobPath: string | null;
  thumbnailPath: string | null;
};

export interface BackupPayload {
  manifest: {
    format: 'class-workbench-backup';
    version: 1 | 2 | 3;
    databaseVersion: 4 | 5 | 6;
    exportedAt: string;
    userId: string;
    counts: Record<string, number>;
    attachmentSummary?: BackupAttachmentSummary;
  };
  records: AnyRecord[];
  attachments: BackupAttachment[];
  outbox: OutboxOperation[];
  settings: Array<{ key: string; value: unknown }>;
}

interface ArchiveManifest extends Omit<BackupPayload, 'attachments'> {
  attachments: ArchiveAttachment[];
}

interface LegacyBackupPayload extends Omit<BackupPayload, 'attachments'> {
  attachments: LegacySerializedAttachment[];
}

export interface BackupAttachmentSummary {
  photos: number;
  recordings: number;
  otherFiles: number;
  totalBytes: number;
  missingBlobs: number;
  invalidReferences: number;
}

export interface BackupPreflight extends BackupAttachmentSummary {
  attachmentCount: number;
  referencedAttachmentCount: number;
}

const RESTORE_CHECKPOINT_KEY = 'class-workbench-restore-checkpoint-v1';
const LAST_DEVICE_KEY = 'class-workbench-last-device';

export class BackupPasswordRequiredError extends Error {
  constructor() {
    super('这是加密备份，请输入导出时设置的备份密码');
    this.name = 'BackupPasswordRequiredError';
  }
}

function collectAttachmentIds(value: unknown, key = '', result = new Set<string>()) {
  if (typeof value === 'string' && /attachmentid$/i.test(key)) result.add(value);
  else if (Array.isArray(value)) {
    if (/attachmentids$/i.test(key)) value.filter((item): item is string => typeof item === 'string').forEach((item) => result.add(item));
    else value.forEach((item) => collectAttachmentIds(item, key, result));
  } else if (value && typeof value === 'object') {
    Object.entries(value as Record<string, unknown>).forEach(([childKey, child]) => collectAttachmentIds(child, childKey, result));
  }
  return result;
}

function attachmentSummary(records: AnyRecord[], attachments: Array<Pick<AttachmentRecord, 'id' | 'mimeType' | 'size' | 'blob'>>) {
  const references = collectAttachmentIds(records.map((record) => record.data));
  const ids = new Set(attachments.map((attachment) => attachment.id));
  return {
    photos: attachments.filter((attachment) => attachment.mimeType.startsWith('image/')).length,
    recordings: attachments.filter((attachment) => attachment.mimeType.startsWith('audio/')).length,
    otherFiles: attachments.filter((attachment) => !attachment.mimeType.startsWith('image/') && !attachment.mimeType.startsWith('audio/')).length,
    totalBytes: attachments.reduce((sum, attachment) => sum + attachment.size, 0),
    missingBlobs: attachments.filter((attachment) => !attachment.blob).length,
    invalidReferences: [...references].filter((id) => !ids.has(id)).length,
    attachmentCount: attachments.length,
    referencedAttachmentCount: references.size
  };
}

export async function backupPreflight(userId: string): Promise<BackupPreflight> {
  const [records, attachments] = await Promise.all([
    db.records.where('userId').equals(userId).toArray(),
    db.attachments.where('userId').equals(userId).toArray()
  ]);
  return attachmentSummary(records, attachments);
}

function base64ToBlob(value: string | null, mimeType: string) {
  return value ? new Blob([base64ToBytes(value) as BlobPart], { type: mimeType }) : null;
}

function mediaPath(id: string, kind: 'original' | 'thumbnail') {
  return `media/${encodeURIComponent(id)}/${kind}`;
}

async function verifiedAttachment(attachment: AttachmentRecord) {
  if (!attachment.blob) throw new Error(`附件“${attachment.fileName}”缺少本机内容`);
  const actualHash = await sha256(attachment.blob);
  if (actualHash !== attachment.sha256) throw new Error(`附件“${attachment.fileName}”校验失败`);
  return attachment;
}

export async function createBackup(userId: string, password?: string) {
  const preflight = await backupPreflight(userId);
  if (preflight.missingBlobs) throw new Error(`仍有 ${preflight.missingBlobs} 个附件缺少本机内容，不能生成完整备份`);
  if (preflight.invalidReferences) throw new Error(`发现 ${preflight.invalidReferences} 条无效附件引用，请先修复后再备份`);
  const [records, attachments, outbox, settings] = await Promise.all([
    db.records.where('userId').equals(userId).toArray(),
    db.attachments.where('userId').equals(userId).toArray(),
    db.outbox.where('userId').equals(userId).toArray(),
    db.settings.toArray()
  ]);
  const entries: Record<string, Uint8Array> = {};
  const archiveAttachments: ArchiveAttachment[] = [];
  for (const source of attachments) {
    const attachment = await verifiedAttachment(source);
    const blobPath = mediaPath(attachment.id, 'original');
    entries[blobPath] = new Uint8Array(await attachment.blob!.arrayBuffer());
    let thumbnailPath: string | null = null;
    if (attachment.thumbnail) {
      thumbnailPath = mediaPath(attachment.id, 'thumbnail');
      entries[thumbnailPath] = new Uint8Array(await attachment.thumbnail.arrayBuffer());
    }
    const { blob: _blob, thumbnail: _thumbnail, ...metadata } = attachment;
    archiveAttachments.push({ ...metadata, blobPath, thumbnailPath });
  }
  const counts = records.reduce<Record<string, number>>((result, record) => {
    result[record.entityType] = (result[record.entityType] ?? 0) + 1;
    return result;
  }, {});
  const uiSettings = settings.filter((setting) => ![RESTORE_CHECKPOINT_KEY, 'class-workbench-theme'].includes(setting.key));
  uiSettings.push({ key: 'class-workbench-theme', value: localStorage.getItem('class-workbench-theme') ?? 'system' });
  const manifest: ArchiveManifest = {
    manifest: {
      format: 'class-workbench-backup',
      version: 3,
      databaseVersion: 6,
      exportedAt: new Date().toISOString(),
      userId,
      counts,
      attachmentSummary: {
        photos: preflight.photos,
        recordings: preflight.recordings,
        otherFiles: preflight.otherFiles,
        totalBytes: preflight.totalBytes,
        missingBlobs: 0,
        invalidReferences: 0
      }
    },
    records,
    attachments: archiveAttachments,
    outbox,
    settings: uiSettings
  };
  entries['manifest.json'] = strToU8(JSON.stringify(manifest));
  const archive = zipSync(entries, { level: 1 });
  const output = password ? await encryptBytes(archive, password) : archive;
  return new Blob([output as BlobPart], {
    type: password ? 'application/octet-stream' : 'application/vnd.class-workbench.backup+zip'
  });
}

function isZip(bytes: Uint8Array) {
  return bytes.length > 1 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

function legacyPayloadToCurrent(payload: LegacyBackupPayload): BackupPayload {
  return {
    ...payload,
    attachments: payload.attachments.map((attachment) => ({
      ...attachment,
      blob: base64ToBlob(attachment.blob, attachment.mimeType),
      thumbnail: base64ToBlob(attachment.thumbnail, 'image/jpeg')
    }))
  };
}

function readArchive(bytes: Uint8Array): BackupPayload {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new Error('备份文件已损坏或不是受支持的完整备份');
  }
  const manifestBytes = entries['manifest.json'];
  if (!manifestBytes) throw new Error('备份缺少 manifest.json');
  let archive: ArchiveManifest;
  try {
    archive = JSON.parse(strFromU8(manifestBytes)) as ArchiveManifest;
  } catch {
    throw new Error('备份清单无法读取');
  }
  if (archive.manifest.format !== 'class-workbench-backup' || archive.manifest.version !== 3) {
    throw new Error('备份版本不受支持');
  }
  return {
    ...archive,
    attachments: archive.attachments.map((attachment) => {
      const { blobPath, thumbnailPath, ...metadata } = attachment;
      const blobBytes = blobPath ? entries[blobPath] : undefined;
      const thumbnailBytes = thumbnailPath ? entries[thumbnailPath] : undefined;
      return {
        ...metadata,
        blob: blobBytes ? new Blob([blobBytes as BlobPart], { type: attachment.mimeType }) : null,
        thumbnail: thumbnailBytes ? new Blob([thumbnailBytes as BlobPart], { type: 'image/jpeg' }) : null
      };
    })
  };
}

export async function inspectBackup(file: File | Blob, password?: string) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let payload: BackupPayload;
  if (isZip(bytes)) {
    payload = readArchive(bytes);
  } else {
    if (!password) throw new BackupPasswordRequiredError();
    const decrypted = await decryptBytes(bytes, password);
    if (isZip(decrypted)) {
      payload = readArchive(decrypted);
    } else {
      const legacy = JSON.parse(strFromU8(gunzipSync(decrypted))) as LegacyBackupPayload;
      if (legacy.manifest.format !== 'class-workbench-backup' || ![1, 2].includes(legacy.manifest.version)) {
        throw new Error('备份版本不受支持');
      }
      payload = legacyPayloadToCurrent(legacy);
    }
  }
  await validateBackupPayload(payload);
  return payload;
}

async function validateBackupPayload(payload: BackupPayload) {
  if (!Array.isArray(payload.records) || !Array.isArray(payload.attachments)) throw new Error('备份结构不完整');
  const summary = attachmentSummary(payload.records, payload.attachments);
  if (summary.invalidReferences) throw new Error(`备份中有 ${summary.invalidReferences} 条附件引用无效`);
  if (payload.manifest.version >= 2 && summary.missingBlobs) throw new Error(`备份中有 ${summary.missingBlobs} 个附件缺少文件内容`);
  for (const attachment of payload.attachments) {
    if (!attachment.blob) continue;
    if (attachment.blob.size !== attachment.size) throw new Error(`附件“${attachment.fileName}”大小校验失败`);
    if (await sha256(attachment.blob) !== attachment.sha256) throw new Error(`附件“${attachment.fileName}”哈希校验失败`);
  }
}

export async function restoreBackup(
  payload: BackupPayload,
  userId: string,
  deviceId: string,
  mode: 'merge' | 'replace'
) {
  await validateBackupPayload(payload);
  const validRecords = payload.records.filter(
    (record) => record.id && record.entityType && record.data && record.updatedAt
  );
  if (!validRecords.length && payload.records.length) throw new Error('备份中没有可恢复的有效记录');
  if (mode === 'replace') {
    await db.transaction('rw', db.records, db.outbox, db.attachments, async () => {
      await db.records.where('userId').equals(userId).delete();
      await db.outbox.where('userId').equals(userId).delete();
      await db.attachments.where('userId').equals(userId).delete();
    });
  }

  const firstClassByUser = new Map<string, string>();
  const studentClass = new Map<string, string>();
  for (const record of validRecords) {
    if (record.entityType === 'class' && !record.deletedAt && !firstClassByUser.has(record.userId)) {
      firstClassByUser.set(record.userId, record.id);
    }
    if (record.entityType === 'student' && record.data.classId) {
      studentClass.set(record.id, String(record.data.classId));
    }
  }
  const classScoped = new Set([
    'student', 'exam', 'schedule', 'todo', 'daily', 'trace', 'finance',
    'examCountdown', 'scheduleProfile', 'scheduleOverride', 'serviceCheckIn',
    'studentConversation', 'homeworkTask', 'homeworkPerformance',
    'classModuleRecord', 'groupPlan', 'interventionPlan', 'seatPlan', 'seatRelation'
  ]);
  const normalizedRecords = validRecords.map((source) => {
    if (!classScoped.has(source.entityType) || source.data.classId) return source;
    const studentIds = Array.isArray(source.data.studentIds) ? source.data.studentIds : [];
    const linkedStudentId = source.data.studentId ?? source.data.primaryStudentId ?? studentIds[0];
    const classId = (linkedStudentId ? studentClass.get(String(linkedStudentId)) : undefined)
      ?? firstClassByUser.get(source.userId);
    return classId ? { ...source, data: { ...source.data, classId } } : source;
  });

  let restored = 0;
  for (const source of normalizedRecords) {
    const current = await db.records.get(source.id);
    if (mode === 'merge' && current && current.updatedAt >= source.updatedAt) continue;
    const record: AnyRecord = {
      ...source,
      userId,
      deviceId,
      syncStatus: 'pending',
      lastSyncedAt: null,
      updatedAt: new Date().toISOString()
    };
    await db.records.put(record);
    const operation: OutboxOperation = {
      operationId: createId(),
      userId,
      deviceId,
      entityType: record.entityType,
      entityId: record.id,
      operationType: record.deletedAt ? 'delete' : 'upsert',
      baseVersion: 0,
      payload: record,
      createdAt: new Date().toISOString(),
      retryCount: 0,
      lastError: null,
      status: 'pending'
    };
    await db.outbox.add(operation);
    restored += 1;
  }

  for (const source of payload.attachments) {
    await db.attachments.put({
      ...source,
      userId,
      deviceId,
      uploadStatus: source.remotePath ? 'uploaded' : 'pending'
    });
  }
  for (const setting of payload.settings ?? []) {
    if (!setting?.key || [LAST_DEVICE_KEY, RESTORE_CHECKPOINT_KEY].includes(setting.key)) continue;
    await db.settings.put(setting);
    if (setting.key === 'class-workbench-theme' && typeof setting.value === 'string') {
      localStorage.setItem(setting.key, setting.value);
      document.documentElement.dataset.theme = setting.value;
    }
  }
  repositoryEvents.dispatchEvent(new Event('changed'));
  return { restored, skipped: payload.records.length - restored };
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export async function safeBackupBeforeRestore(userId: string) {
  const backup = await createBackup(userId);
  const createdAt = new Date().toISOString();
  await db.settings.put({ key: RESTORE_CHECKPOINT_KEY, value: { userId, createdAt, backup } });
  downloadBlob(backup, `班级工作台-恢复前备份-${createdAt.slice(0, 10)}.cwbak`);
  return localRepository.pendingCount(userId);
}

export async function restoreCheckpointInfo(userId: string) {
  const setting = await db.settings.get(RESTORE_CHECKPOINT_KEY);
  const value = setting?.value as { userId?: string; createdAt?: string; backup?: Blob } | undefined;
  if (!value?.backup || value.userId !== userId) return null;
  return { createdAt: value.createdAt ?? '', size: value.backup.size };
}

export async function undoLastRestore(userId: string, deviceId: string) {
  const setting = await db.settings.get(RESTORE_CHECKPOINT_KEY);
  const value = setting?.value as { userId?: string; createdAt?: string; backup?: Blob } | undefined;
  if (!value?.backup || value.userId !== userId) throw new Error('没有可撤销的恢复检查点');
  const payload = await inspectBackup(value.backup);
  const result = await restoreBackup(payload, userId, deviceId, 'replace');
  await db.settings.delete(RESTORE_CHECKPOINT_KEY);
  return result;
}
