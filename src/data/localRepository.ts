import { db, type WorkbenchDatabase } from './database';
import type {
  AnyRecord,
  EntityType,
  OutboxOperation,
  WorkbenchRecord
} from '../domain/types';
import { createId } from '../security/id';

export const repositoryEvents = new EventTarget();

export type BatchMutation<T extends object> =
  | { kind: 'create'; data: T; id?: string; isDemo?: boolean }
  | { kind: 'update'; id: string; data: T };

function now() {
  return new Date().toISOString();
}

function event() {
  repositoryEvents.dispatchEvent(new Event('changed'));
}

function shouldSyncUser(userId: string) {
  return userId !== 'local-demo-user' && !userId.startsWith('local-workspace-');
}

export class LocalRepository {
  constructor(private readonly database: WorkbenchDatabase = db) {}

  async list<T extends object>(
    userId: string,
    entityType: EntityType,
    options: { includeDeleted?: boolean } = {}
  ): Promise<WorkbenchRecord<T>[]> {
    const records = (await this.database.records
      .where('[userId+entityType]')
      .equals([userId, entityType])
      .toArray()) as WorkbenchRecord<T>[];
    return records
      .filter((record) => options.includeDeleted || !record.deletedAt)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get<T extends object>(id: string) {
    return (await this.database.records.get(id)) as WorkbenchRecord<T> | undefined;
  }

  async create<T extends object>(
    userId: string,
    deviceId: string,
    entityType: EntityType,
    data: T,
    options: { isDemo?: boolean; sync?: boolean; id?: string } = {}
  ): Promise<WorkbenchRecord<T>> {
    const timestamp = now();
    const sync = options.sync ?? shouldSyncUser(userId);
    const record: WorkbenchRecord<T> = {
      id: options.id ?? createId(),
      userId,
      deviceId,
      entityType,
      data,
      createdAt: timestamp,
      updatedAt: timestamp,
      deletedAt: null,
      version: 0,
      syncStatus: sync ? 'pending' : 'local-only',
      lastSyncedAt: null,
      isDemo: options.isDemo
    };
    await this.database.transaction('rw', this.database.records, this.database.outbox, this.database.devices, async () => {
      await this.database.records.add(record as AnyRecord);
      if (sync) await this.database.outbox.add(this.operationFor(record as unknown as AnyRecord, 'upsert'));
    });
    event();
    return record;
  }

  async batchMutate<T extends object>(
    userId: string,
    deviceId: string,
    entityType: EntityType,
    mutations: BatchMutation<T>[]
  ) {
    const changed: WorkbenchRecord<T>[] = [];
    await this.database.transaction('rw', this.database.records, this.database.outbox, this.database.devices, async () => {
      for (const mutation of mutations) {
        const timestamp = now();
        if (mutation.kind === 'create') {
          const record: WorkbenchRecord<T> = {
            id: mutation.id ?? createId(),
            userId,
            deviceId,
            entityType,
            data: mutation.data,
            createdAt: timestamp,
            updatedAt: timestamp,
            deletedAt: null,
            version: 0,
            syncStatus: shouldSyncUser(userId) ? 'pending' : 'local-only',
            lastSyncedAt: null,
            isDemo: mutation.isDemo
          };
          await this.database.records.add(record as AnyRecord);
          if (shouldSyncUser(userId)) await this.database.outbox.add(this.operationFor(record as unknown as AnyRecord, 'upsert'));
          changed.push(record);
          continue;
        }
        const current = (await this.database.records.get(mutation.id)) as WorkbenchRecord<T> | undefined;
        if (!current || current.userId !== userId || current.entityType !== entityType) {
          throw new Error('批量更新包含不存在或不属于当前账号的记录');
        }
        const record: WorkbenchRecord<T> = {
          ...current,
          data: mutation.data,
          deviceId,
          updatedAt: timestamp,
          syncStatus: shouldSyncUser(userId) ? 'pending' : 'local-only'
        };
        await this.database.records.put(record as AnyRecord);
        if (shouldSyncUser(userId)) await this.database.outbox.add(this.operationFor(record as unknown as AnyRecord, 'upsert', current.version));
        changed.push(record);
      }
    });
    if (changed.length) event();
    return changed;
  }

  async update<T extends object>(
    id: string,
    patch: Partial<T> | ((current: T) => T)
  ): Promise<WorkbenchRecord<T>> {
    let updated!: WorkbenchRecord<T>;
    await this.database.transaction('rw', this.database.records, this.database.outbox, this.database.devices, async () => {
      const current = (await this.database.records.get(id)) as WorkbenchRecord<T> | undefined;
      if (!current) throw new Error('记录不存在或已被清理');
      const nextData = typeof patch === 'function' ? patch(current.data) : { ...current.data, ...patch };
      updated = {
        ...current,
        data: nextData,
        deviceId: await this.requireDeviceId(current.userId),
        updatedAt: now(),
        syncStatus: shouldSyncUser(current.userId) ? 'pending' : 'local-only'
      };
      await this.database.records.put(updated as AnyRecord);
      if (shouldSyncUser(current.userId)) await this.database.outbox.add(this.operationFor(updated as unknown as AnyRecord, 'upsert', current.version));
    });
    event();
    return updated;
  }

  async softDelete(id: string) {
    return this.changeDeletion(id, true);
  }

  async restore(id: string) {
    return this.changeDeletion(id, false);
  }

  private async changeDeletion(id: string, deleted: boolean) {
    let updated!: AnyRecord;
    await this.database.transaction('rw', this.database.records, this.database.outbox, this.database.devices, async () => {
      const current = await this.database.records.get(id);
      if (!current) throw new Error('记录不存在或已被清理');
      updated = {
        ...current,
        deletedAt: deleted ? now() : null,
        updatedAt: now(),
        syncStatus: shouldSyncUser(current.userId) ? 'pending' : 'local-only',
        deviceId: await this.requireDeviceId(current.userId)
      };
      await this.database.records.put(updated);
      if (shouldSyncUser(current.userId)) {
        await this.database.outbox.add(
          this.operationFor(updated, deleted ? 'delete' : 'restore', current.version)
        );
      }
    });
    event();
    return updated;
  }

  async permanentlyDelete(id: string) {
    const references = await this.database.records
      .filter((record) => JSON.stringify(record.data).includes(id) && record.id !== id && !record.deletedAt)
      .count();
    if (references > 0) throw new Error('仍有有效记录引用此内容，不能永久删除');
    await this.database.transaction('rw', this.database.records, this.database.outbox, async () => {
      await this.database.records.delete(id);
      await this.database.outbox.where('entityId').equals(id).delete();
    });
    event();
  }

  async clearDemo(userId: string) {
    const ids = await this.database.records
      .where('userId')
      .equals(userId)
      .filter((record) => Boolean(record.isDemo))
      .primaryKeys();
    await this.database.transaction('rw', this.database.records, this.database.outbox, async () => {
      await this.database.records.bulkDelete(ids);
      for (const id of ids) await this.database.outbox.where('entityId').equals(id).delete();
    });
    event();
    return ids.length;
  }

  async pendingCount(userId: string) {
    return this.database.outbox.where('[userId+status]').anyOf([
      [userId, 'pending'],
      [userId, 'failed']
    ]).count();
  }

  async exportRecords(userId: string) {
    return this.database.records.where('userId').equals(userId).toArray();
  }

  private operationFor(
    record: WorkbenchRecord,
    operationType: OutboxOperation['operationType'],
    baseVersion = record.version
  ): OutboxOperation {
    return {
      operationId: createId(),
      userId: record.userId,
      deviceId: record.deviceId,
      entityType: record.entityType,
      entityId: record.id,
      operationType,
      baseVersion,
      payload: record,
      createdAt: now(),
      retryCount: 0,
      lastError: null,
      status: 'pending'
    };
  }

  private async requireDeviceId(userId: string) {
    const device = await this.database.devices.where('userId').equals(userId).first();
    if (!device) throw new Error('当前设备尚未初始化');
    return device.id;
  }
}

export const localRepository = new LocalRepository();
