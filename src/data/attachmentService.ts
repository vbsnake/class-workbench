import { db } from './database';
import type { AttachmentRecord } from '../domain/types';
import type { SyncAdapter } from '../cloud/syncAdapter';
import { sha256 } from '../security/crypto';
import { createId } from '../security/id';
import { repositoryEvents } from './localRepository';

const DEFAULT_LIMIT = Number(import.meta.env.VITE_MAX_ATTACHMENT_BYTES || 25 * 1024 * 1024);

async function imageThumbnail(file: File) {
  if (!file.type.startsWith('image/')) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const ratio = Math.min(1, 360 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const context = canvas.getContext('2d');
    context?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.78));
  } catch {
    return null;
  }
}

export class AttachmentService {
  async saveLocal(userId: string, deviceId: string, file: File) {
    if (file.size > DEFAULT_LIMIT) {
      throw new Error(`单个附件不能超过 ${Math.floor(DEFAULT_LIMIT / 1024 / 1024)} MiB`);
    }
    const timestamp = new Date().toISOString();
    const attachment: AttachmentRecord = {
      id: createId(),
      userId,
      deviceId,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      sha256: await sha256(file),
      blob: file,
      thumbnail: await imageThumbnail(file),
      remotePath: null,
      uploadStatus: 'pending',
      retryCount: 0,
      lastError: null,
      createdAt: timestamp,
      updatedAt: timestamp
    };
    await db.attachments.add(attachment);
    repositoryEvents.dispatchEvent(new Event('changed'));
    return attachment;
  }

  async uploadPending(userId: string, adapter: SyncAdapter) {
    const pending = await db.attachments
      .where('[userId+uploadStatus]')
      .anyOf([
        [userId, 'pending'],
        [userId, 'failed']
      ])
      .toArray();
    for (const attachment of pending) {
      try {
        await db.attachments.update(attachment.id, { uploadStatus: 'uploading', lastError: null });
        const remotePath = await adapter.uploadAttachment(attachment);
        await db.attachments.update(attachment.id, {
          remotePath,
          uploadStatus: 'uploaded',
          updatedAt: new Date().toISOString()
        });
      } catch (error) {
        await db.attachments.update(attachment.id, {
          uploadStatus: 'failed',
          retryCount: attachment.retryCount + 1,
          lastError: error instanceof Error ? error.message : '上传失败'
        });
        throw error;
      }
    }
  }

  async ensureLocal(id: string, adapter: SyncAdapter) {
    const attachment = await db.attachments.get(id);
    if (!attachment) throw new Error('附件元数据不存在');
    if (attachment.blob) return attachment.blob;
    if (!attachment.remotePath) throw new Error('附件尚未上传，且本机副本不存在');
    const blob = await adapter.downloadAttachment(attachment.remotePath);
    await db.attachments.update(id, { blob, updatedAt: new Date().toISOString() });
    return blob;
  }
}

export const attachmentService = new AttachmentService();
