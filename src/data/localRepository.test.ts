import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkbenchDatabase } from './database';
import { LocalRepository } from './localRepository';
import type { TodoData } from '../domain/types';

let database: WorkbenchDatabase;
let repository: LocalRepository;

beforeEach(async () => {
  database = new WorkbenchDatabase(`test-${crypto.randomUUID()}`);
  repository = new LocalRepository(database);
  await database.open();
  await database.devices.add({
    id: 'device', userId: 'user', deviceName: '测试设备', platform: 'test',
    firstLoginAt: new Date().toISOString(), lastSyncAt: null, lastSyncCursor: 0,
    pinSalt: null, pinHash: null, offlineInitialized: true
  });
});

afterEach(async () => {
  database.close();
  await database.delete();
});

describe('LocalRepository 与 Outbox', () => {
  it('数据库迁移到版本 6 并建立核心表', () => {
    expect(database.verno).toBe(6);
    expect(database.tables.map((table) => table.name).sort()).toEqual([
      'attachments', 'conflicts', 'devices', 'outbox', 'records', 'settings'
    ]);
  });

  it('先写本地记录并在同一事务生成同步操作', async () => {
    const todo = await repository.create<TodoData>('user', 'device', 'todo', {
      title: '离线待办', completed: false, priority: 'normal', tags: [], studentIds: []
    });
    expect((await repository.get<TodoData>(todo.id))?.data.title).toBe('离线待办');
    const operation = await database.outbox.where('entityId').equals(todo.id).first();
    expect(operation?.operationType).toBe('upsert');
    expect(operation?.baseVersion).toBe(0);
  });

  it('软删除生成墓碑，恢复生成恢复操作', async () => {
    const todo = await repository.create<TodoData>('user', 'device', 'todo', {
      title: '删除传播', completed: false, priority: 'normal', tags: [], studentIds: []
    });
    await repository.softDelete(todo.id);
    expect((await repository.get<TodoData>(todo.id))?.deletedAt).toBeTruthy();
    expect(await database.outbox.where('entityId').equals(todo.id).filter((operation) => operation.operationType === 'delete').count()).toBe(1);
    await repository.restore(todo.id);
    expect((await repository.get<TodoData>(todo.id))?.deletedAt).toBeNull();
    expect(await database.outbox.where('entityId').equals(todo.id).filter((operation) => operation.operationType === 'restore').count()).toBe(1);
  });

  it('批量写入在一个事务内生成记录和同步操作', async () => {
    const records = await repository.batchMutate<TodoData>('user', 'device', 'todo', [
      { kind: 'create', data: { title: 'A', completed: false, priority: 'normal', tags: [], studentIds: [] } },
      { kind: 'create', data: { title: 'B', completed: false, priority: 'normal', tags: [], studentIds: [] } }
    ]);
    expect(records).toHaveLength(2);
    expect(await database.outbox.where('entityType').equals('todo').count()).toBe(2);
  });

  it('本机工作台记录标记为 local-only 且不产生待同步队列', async () => {
    await database.devices.add({
      id: 'local-device', userId: 'local-workspace-test', deviceName: '本机', platform: 'test',
      firstLoginAt: new Date().toISOString(), lastSyncAt: null, lastSyncCursor: 0,
      pinSalt: null, pinHash: null, offlineInitialized: true
    });
    const record = await repository.create<TodoData>('local-workspace-test', 'local-device', 'todo', {
      title: '本地待办', completed: false, priority: 'normal', tags: [], studentIds: []
    });
    expect(record.syncStatus).toBe('local-only');
    expect(await database.outbox.where('entityId').equals(record.id).count()).toBe(0);
  });
});
