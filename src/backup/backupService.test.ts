import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackup, inspectBackup, restoreBackup } from './backupService';
import { db } from '../data/database';
import type { AttachmentRecord, StudentConversationData, WorkbenchRecord } from '../domain/types';
import { sha256 } from '../security/crypto';

const runtimeBuffer = (globalThis as unknown as {
  process?: { getBuiltinModule?: (id: string) => { Blob: typeof Blob; File: typeof File } }
}).process?.getBuiltinModule?.('node:buffer');
if (!runtimeBuffer) throw new Error('测试运行时不支持 node:buffer');
const { Blob: NodeBlob, File: NodeFile } = runtimeBuffer;

describe('完整备份文件', () => {
  beforeAll(() => vi.stubGlobal('Blob', NodeBlob));

  beforeEach(async () => {
    await db.open();
    await Promise.all(db.tables.map((table) => table.clear()));
    const record: WorkbenchRecord = {
      id: '10000000-0000-0000-0000-000000000001', userId: 'user', deviceId: 'device', entityType: 'class',
      data: { name: '测试班级', schoolYear: '2026-2027', semester: '第一学期' },
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null,
      version: 0, syncStatus: 'pending', lastSyncedAt: null
    };
    await db.records.put(record);
    const sources = [
      { id: '30000000-0000-0000-0000-000000000001', fileName: '现场照片.jpg', mimeType: 'image/jpeg', blob: new NodeBlob(['image-bytes'], { type: 'image/jpeg' }) as unknown as Blob },
      { id: '30000000-0000-0000-0000-000000000002', fileName: '谈话录音.webm', mimeType: 'audio/webm', blob: new NodeBlob(['audio-bytes'], { type: 'audio/webm' }) as unknown as Blob },
      { id: '30000000-0000-0000-0000-000000000003', fileName: '谈话纪要.txt', mimeType: 'text/plain', blob: new NodeBlob(['note-bytes'], { type: 'text/plain' }) as unknown as Blob }
    ];
    const attachments: AttachmentRecord[] = await Promise.all(sources.map(async (source) => ({
      ...source, userId: 'user', deviceId: 'device', size: source.blob.size, sha256: await sha256(source.blob),
      thumbnail: null, remotePath: null, uploadStatus: 'pending', retryCount: 0, lastError: null,
      createdAt: record.createdAt, updatedAt: record.updatedAt
    })));
    await db.attachments.bulkPut(attachments);
    const conversation: WorkbenchRecord<StudentConversationData> = {
      ...record,
      id: '20000000-0000-0000-0000-000000000001',
      entityType: 'studentConversation',
      data: {
        classId: record.id, primaryStudentId: 'student-1', participantStudentIds: ['student-1'],
        occurredAt: '2026-01-02T09:30:00.000Z', topic: '阶段沟通', keyPoints: ['按计划复习'],
        recordingAttachmentIds: [attachments[1].id], attachmentIds: [attachments[0].id, attachments[2].id],
        followUpRequired: true, followUpStatus: 'pending'
      }
    };
    await db.records.put(conversation as never);
  });

  afterEach(async () => {
    await Promise.all(db.tables.map((table) => table.clear()));
  });

  afterAll(() => vi.unstubAllGlobals());

  it('无密码导出后可校验 manifest、记录和附件内容', async () => {
    const backup = await createBackup('user');
    const payload = await inspectBackup(new NodeFile([backup], 'test.cwbak') as unknown as File);
    expect(payload.manifest).toMatchObject({
      format: 'class-workbench-backup', version: 3, databaseVersion: 6,
      attachmentSummary: { photos: 1, recordings: 1, otherFiles: 1, missingBlobs: 0, invalidReferences: 0 }
    });
    expect(payload.manifest.counts.class).toBe(1);
    expect(payload.manifest.counts.studentConversation).toBe(1);
    expect(payload.records[0].data).toMatchObject({ name: '测试班级' });
    expect(payload.attachments).toHaveLength(3);
    expect(payload.attachments.every((attachment) => Boolean(attachment.blob))).toBe(true);
  });

  it('可选密码会加密完整备份，正确密码可恢复而错误密码会被拒绝', async () => {
    const backup = await createBackup('user', 'safe-pass-2026');
    const file = new NodeFile([backup], 'protected.cwbak') as unknown as File;
    await expect(inspectBackup(file)).rejects.toThrow('这是加密备份');
    await expect(inspectBackup(file, 'wrong-pass')).rejects.toThrow('备份密码错误');
    const payload = await inspectBackup(file, 'safe-pass-2026');
    expect(payload.manifest.version).toBe(3);
    expect(payload.attachments).toHaveLength(3);
  });

  it('恢复后照片、录音和普通附件仍可读取且哈希一致', async () => {
    await db.records.put({
      id: '40000000-0000-0000-0000-000000000001', userId: 'user', deviceId: 'device', entityType: 'todo',
      data: { title: '旧版无班级待办', completed: false, priority: 'normal', tags: [], studentIds: [] },
      createdAt: '2026-01-03T00:00:00.000Z', updatedAt: '2026-01-03T00:00:00.000Z', deletedAt: null,
      version: 0, syncStatus: 'pending', lastSyncedAt: null
    });
    const backup = await createBackup('user');
    const payload = await inspectBackup(new NodeFile([backup], 'test.cwbak') as unknown as File);
    await Promise.all(db.tables.map((table) => table.clear()));
    const result = await restoreBackup(payload, 'user', 'restored-device', 'replace');
    const restoredAttachments = await db.attachments.where('userId').equals('user').toArray();
    expect(result.restored).toBe(3);
    expect((await db.records.get('40000000-0000-0000-0000-000000000001'))?.data.classId).toBe('10000000-0000-0000-0000-000000000001');
    expect(restoredAttachments.map((attachment) => attachment.mimeType).sort()).toEqual(['audio/webm', 'image/jpeg', 'text/plain']);
    for (const attachment of restoredAttachments) {
      expect(attachment.blob).not.toBeNull();
      expect(await sha256(attachment.blob!)).toBe(attachment.sha256);
    }
  });

  it('损坏的无密码备份不会写入数据', async () => {
    const broken = new NodeFile([new Uint8Array([0x50, 0x4b, 0x01, 0x02])], 'broken.cwbak') as unknown as File;
    await expect(inspectBackup(broken)).rejects.toThrow('备份文件已损坏');
  });
});
