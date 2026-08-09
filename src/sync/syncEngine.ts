import { db } from '../data/database';
import { createId } from '../security/id';
import { attachmentService } from '../data/attachmentService';
import { repositoryEvents } from '../data/localRepository';
import type { ConflictRecord, SyncStatus, WorkbenchRecord } from '../domain/types';
import type { CloudDevice, SyncAdapter } from '../cloud/syncAdapter';
import { deduplicateOperations } from '../domain/conflicts';

export type EngineState = {
  status: 'idle' | 'offline' | 'syncing' | 'success' | 'failed' | 'conflict' | 'unconfigured';
  pending: number;
  failed: number;
  conflicts: number;
  lastSyncAt: string | null;
  message: string;
};

export class SyncEngine extends EventTarget {
  private running = false;
  private retryTimer: number | undefined;
  private changeTimer: number | undefined;
  private unsubscribeRealtime?: () => void;
  private retries = 0;
  state: EngineState = {
    status: 'idle',
    pending: 0,
    failed: 0,
    conflicts: 0,
    lastSyncAt: null,
    message: '已保存到本机'
  };

  constructor(
    private readonly userId: string,
    private readonly deviceId: string,
    private readonly adapter: SyncAdapter | null
  ) {
    super();
  }

  start() {
    const online = () => void this.sync('网络恢复');
    const visibility = () => {
      if (document.visibilityState === 'visible') void this.sync('恢复前台');
    };
    const localChange = () => {
      if (this.changeTimer) window.clearTimeout(this.changeTimer);
      this.changeTimer = window.setTimeout(() => void this.sync('本地内容已修改'), 700);
    };
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', visibility);
    repositoryEvents.addEventListener('changed', localChange);
    if (this.adapter) this.unsubscribeRealtime = this.adapter.subscribe(this.userId, () => void this.sync('远端变更'));
    void this.sync('App 启动');
    this.retryTimer = window.setInterval(() => void this.sync('定时检查'), 60_000);
    return () => {
      window.removeEventListener('online', online);
      document.removeEventListener('visibilitychange', visibility);
      repositoryEvents.removeEventListener('changed', localChange);
      this.unsubscribeRealtime?.();
      if (this.retryTimer) window.clearInterval(this.retryTimer);
      if (this.changeTimer) window.clearTimeout(this.changeTimer);
    };
  }

  async sync(reason = '手动同步') {
    if (this.running) return;
    await this.refreshCounts();
    if (!this.adapter) {
      this.setState({ status: 'unconfigured', message: '云端未配置，本机数据可正常使用' });
      return;
    }
    if (!navigator.onLine) {
      this.setState({ status: 'offline', message: '当前离线，修改将在联网后同步' });
      return;
    }
    this.running = true;
    this.setState({ status: 'syncing', message: `正在同步：${reason}` });
    try {
      const localDevice = await db.devices.get(this.deviceId);
      if (!localDevice) throw new Error('当前设备尚未初始化');
      const cloudDevices = await this.adapter.listDevices();
      if (cloudDevices.find((item) => item.id === this.deviceId)?.revokedAt) {
        await db.devices.update(this.deviceId, { revokedAt: new Date().toISOString(), offlineInitialized: false });
        this.dispatchEvent(new Event('reauth-required'));
        throw new Error('此设备已被移除，请重新登录');
      }
      await this.adapter.registerDevice(localDevice);
      await attachmentService.uploadPending(this.userId, this.adapter);
      const operations = deduplicateOperations(await db.outbox
        .where('userId')
        .equals(this.userId)
        .filter((operation) => operation.status !== 'syncing')
        .sortBy('createdAt'));
      if (operations.length) {
        await db.outbox.bulkUpdate(
          operations.map((operation) => ({ key: operation.operationId, changes: { status: 'syncing' } }))
        );
        const result = await this.adapter.push(operations);
        await db.transaction('rw', db.records, db.outbox, db.conflicts, async () => {
          for (const applied of result.applied) {
            await db.records.update(applied.entityId, {
              version: applied.version,
              updatedAt: applied.updatedAt,
              syncStatus: 'synced' as SyncStatus,
              lastSyncedAt: new Date().toISOString()
            });
            await db.outbox.delete(applied.operationId);
          }
          for (const conflict of result.conflicts) {
            const operation = operations.find((item) => item.operationId === conflict.operationId);
            if (!operation) continue;
            const conflictRecord: ConflictRecord = {
              id: createId(),
              userId: this.userId,
              entityType: operation.entityType,
              entityId: operation.entityId,
              baseVersion: operation.baseVersion,
              localRecord: conflict.localRecord,
              remoteRecord: conflict.remoteRecord,
              createdAt: new Date().toISOString(),
              resolvedAt: null
            };
            await db.conflicts.add(conflictRecord);
            await db.records.update(operation.entityId, { syncStatus: 'conflict' });
            await db.outbox.delete(operation.operationId);
          }
        });
      }

      const device = await db.devices.get(this.deviceId);
      const pulled = await this.adapter.pull(device?.lastSyncCursor ?? 0);
      const remoteAttachments = await this.adapter.pullAttachments();
      const syncedAt = new Date().toISOString();
      await db.transaction('rw', db.records, db.devices, db.attachments, async () => {
        for (const remote of pulled.changes) await this.applyRemote(remote);
        for (const remote of remoteAttachments) {
          const local = await db.attachments.get(remote.id);
          if (!local) await db.attachments.put(remote);
          else if (local.uploadStatus === 'uploaded' && local.updatedAt <= remote.updatedAt) {
            await db.attachments.put({ ...remote, blob: local.blob, thumbnail: local.thumbnail });
          }
        }
        await db.devices.update(this.deviceId, {
          lastSyncCursor: pulled.cursor,
          lastSyncAt: syncedAt,
          offlineInitialized: true
        });
      });
      await this.adapter.registerDevice({ ...localDevice, lastSyncAt: syncedAt, offlineInitialized: true });
      this.retries = 0;
      await this.refreshCounts();
      this.setState({
        status: this.state.conflicts ? 'conflict' : 'success',
        lastSyncAt: new Date().toISOString(),
        message: this.state.conflicts ? '同步完成，有冲突需要处理' : '已同步'
      });
      repositoryEvents.dispatchEvent(new Event('changed'));
    } catch (error) {
      this.retries += 1;
      const message = error instanceof Error ? error.message : '同步失败';
      const syncing = await db.outbox.where('status').equals('syncing').toArray();
      await db.outbox.bulkUpdate(
        syncing.map((operation) => ({
          key: operation.operationId,
          changes: { status: 'failed', retryCount: operation.retryCount + 1, lastError: message }
        }))
      );
      await this.refreshCounts();
      this.setState({ status: 'failed', message });
      const delay = Math.min(5 * 60_000, 2 ** this.retries * 2_000);
      window.setTimeout(() => void this.sync('失败重试'), delay);
    } finally {
      this.running = false;
    }
  }

  async resolveConflict(conflictId: string, choice: 'local' | 'remote', merged?: WorkbenchRecord) {
    const conflict = await db.conflicts.get(conflictId);
    if (!conflict) throw new Error('冲突记录不存在');
    const selected = merged ?? (choice === 'local' ? conflict.localRecord : conflict.remoteRecord);
    const record = {
      ...selected,
      deviceId: this.deviceId,
      updatedAt: new Date().toISOString(),
      version: conflict.remoteRecord.version,
      syncStatus: 'pending' as SyncStatus
    };
    await db.transaction('rw', db.records, db.outbox, db.conflicts, async () => {
      await db.records.put(record);
      await db.outbox.add({
        operationId: createId(),
        userId: this.userId,
        deviceId: this.deviceId,
        entityType: record.entityType,
        entityId: record.id,
        operationType: record.deletedAt ? 'delete' : 'upsert',
        baseVersion: conflict.remoteRecord.version,
        payload: record,
        createdAt: new Date().toISOString(),
        retryCount: 0,
        lastError: null,
        status: 'pending'
      });
      await db.conflicts.update(conflictId, { resolvedAt: new Date().toISOString() });
    });
    repositoryEvents.dispatchEvent(new Event('changed'));
    void this.sync('冲突已解决');
  }

  async listCloudDevices(): Promise<CloudDevice[]> {
    return this.adapter ? this.adapter.listDevices() : [];
  }

  async cacheAttachmentsForBackup() {
    const attachments = await db.attachments.where('userId').equals(this.userId).toArray();
    const remoteOnly = attachments.filter((attachment) => !attachment.blob && attachment.remotePath);
    if (!remoteOnly.length) return { downloaded: 0, unavailable: attachments.filter((attachment) => !attachment.blob).length };
    if (!this.adapter) return { downloaded: 0, unavailable: remoteOnly.length };
    let downloaded = 0;
    for (const attachment of remoteOnly) {
      await attachmentService.ensureLocal(attachment.id, this.adapter);
      downloaded += 1;
    }
    return { downloaded, unavailable: 0 };
  }

  async revokeDevice(deviceId: string) {
    if (!this.adapter) throw new Error('云端尚未配置');
    if (deviceId === this.deviceId) throw new Error('不能在当前设备移除自己，请使用退出登录');
    await this.adapter.revokeDevice(deviceId);
  }

  async retryOperation(operationId: string) {
    await db.outbox.update(operationId, { status: 'pending', lastError: null });
    await this.sync('重试单条操作');
  }

  private async applyRemote(remote: WorkbenchRecord) {
    const local = await db.records.get(remote.id);
    if (!local || (local.syncStatus === 'synced' && local.version <= remote.version)) {
      await db.records.put({ ...remote, syncStatus: 'synced', lastSyncedAt: new Date().toISOString() });
    }
  }

  private async refreshCounts() {
    const [pending, failed, conflicts] = await Promise.all([
      db.outbox.where('[userId+status]').equals([this.userId, 'pending']).count(),
      db.outbox.where('[userId+status]').equals([this.userId, 'failed']).count(),
      db.conflicts
        .where('userId')
        .equals(this.userId)
        .filter((conflict) => !conflict.resolvedAt)
        .count()
    ]);
    this.setState({ pending, failed, conflicts });
  }

  private setState(patch: Partial<EngineState>) {
    this.state = { ...this.state, ...patch };
    this.dispatchEvent(new CustomEvent<EngineState>('state', { detail: this.state }));
  }
}
