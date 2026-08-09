import type { AttachmentRecord, DeviceState, OutboxOperation, WorkbenchRecord } from '../domain/types';
import { supabase } from './supabaseClient';
import type { CloudDevice, PullResult, PushResult, SyncAdapter } from './syncAdapter';

function requireClient() {
  if (!supabase) throw new Error('云端尚未配置');
  return supabase;
}

export class SupabaseCloudRepository implements SyncAdapter {
  async registerDevice(device: DeviceState) {
    const { error } = await requireClient().from('devices').upsert({
      id: device.id,
      user_id: device.userId,
      name: device.deviceName,
      platform: device.platform,
      first_login_at: device.firstLoginAt,
      last_sync_at: device.lastSyncAt
    }, { onConflict: 'id' });
    if (error) throw new Error(error.message);
  }

  async listDevices(): Promise<CloudDevice[]> {
    const { data, error } = await requireClient().from('devices')
      .select('id,name,platform,first_login_at,last_sync_at,revoked_at')
      .order('first_login_at', { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      platform: item.platform,
      firstLoginAt: item.first_login_at,
      lastSyncAt: item.last_sync_at,
      revokedAt: item.revoked_at
    }));
  }

  async revokeDevice(deviceId: string) {
    const { error } = await requireClient().from('devices')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', deviceId);
    if (error) throw new Error(error.message);
  }

  async push(operations: OutboxOperation[]): Promise<PushResult> {
    const { data, error } = await requireClient().rpc('apply_sync_operations', {
      p_operations: operations.map((operation) => ({
        operation_id: operation.operationId,
        entity_type: operation.entityType,
        entity_id: operation.entityId,
        operation_type: operation.operationType,
        base_version: operation.baseVersion,
        device_id: operation.deviceId,
        payload: operation.payload.data
      }))
    });
    if (error) throw new Error(error.message);
    return data as PushResult;
  }

  async pull(afterCursor: number): Promise<PullResult> {
    const { data, error } = await requireClient().rpc('pull_changes', {
      p_after_cursor: afterCursor
    });
    if (error) throw new Error(error.message);
    const result = data as { cursor: number; changes: Array<Record<string, unknown>> };
    return {
      cursor: result.cursor,
      changes: result.changes.map((change) => ({
        id: change.entity_id,
        userId: change.user_id,
        deviceId: change.device_id,
        entityType: change.entity_type,
        data: change.payload,
        createdAt: change.created_at,
        updatedAt: change.updated_at,
        deletedAt: change.deleted_at,
        version: change.version,
        syncStatus: 'synced',
        lastSyncedAt: new Date().toISOString()
      })) as WorkbenchRecord[]
    };
  }

  async uploadAttachment(attachment: AttachmentRecord) {
    if (!attachment.blob) throw new Error('本机附件内容不存在');
    const path = `${attachment.userId}/${attachment.id}/${encodeURIComponent(attachment.fileName)}`;
    const { error } = await requireClient().storage
      .from('workbench-attachments')
      .upload(path, attachment.blob, {
        contentType: attachment.mimeType,
        upsert: true,
        cacheControl: '3600'
      });
    if (error) throw new Error(error.message);
    const { error: metadataError } = await requireClient().from('attachments').upsert({
      id: attachment.id,
      user_id: attachment.userId,
      device_id: attachment.deviceId,
      file_name: attachment.fileName,
      mime_type: attachment.mimeType,
      size_bytes: attachment.size,
      sha256: attachment.sha256,
      remote_path: path,
      updated_at: new Date().toISOString(),
      deleted_at: null
    });
    if (metadataError) throw new Error(metadataError.message);
    return path;
  }

  async pullAttachments(): Promise<AttachmentRecord[]> {
    const { data, error } = await requireClient()
      .from('attachments')
      .select('id,user_id,device_id,file_name,mime_type,size_bytes,sha256,remote_path,created_at,updated_at')
      .is('deleted_at', null);
    if (error) throw new Error(error.message);
    return (data ?? []).map((item) => ({
      id: item.id,
      userId: item.user_id,
      deviceId: item.device_id,
      fileName: item.file_name,
      mimeType: item.mime_type,
      size: item.size_bytes,
      sha256: item.sha256,
      blob: null,
      thumbnail: null,
      remotePath: item.remote_path,
      uploadStatus: 'uploaded',
      retryCount: 0,
      lastError: null,
      createdAt: item.created_at,
      updatedAt: item.updated_at
    }));
  }

  async downloadAttachment(remotePath: string) {
    const { data, error } = await requireClient().storage
      .from('workbench-attachments')
      .download(remotePath);
    if (error) throw new Error(error.message);
    return data;
  }

  subscribe(userId: string, notify: () => void) {
    const channel = requireClient()
      .channel(`workbench-changes-${userId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'change_log', filter: `user_id=eq.${userId}` },
        notify
      )
      .subscribe();
    return () => {
      void requireClient().removeChannel(channel);
    };
  }
}
