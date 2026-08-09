import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../data/database';
import type { WorkbenchRecord } from '../domain/types';
import { SyncEngine } from './syncEngine';

function todo(syncStatus: WorkbenchRecord['syncStatus'], version: number, title: string): WorkbenchRecord {
  return {
    id: '10000000-0000-0000-0000-000000000001',
    userId: 'user',
    deviceId: 'device',
    entityType: 'todo',
    data: { title, completed: false, priority: 'normal', tags: [], studentIds: [] },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    version,
    syncStatus,
    lastSyncedAt: null
  };
}

describe('增量同步应用规则', () => {
  beforeEach(async () => {
    await db.open();
    await Promise.all(db.tables.map((table) => table.clear()));
  });

  afterEach(async () => {
    await db.records.clear();
  });

  it('不会用远端记录静默覆盖待处理冲突的本机内容', async () => {
    await db.records.put(todo('conflict', 1, '保留的本机文本'));
    const engine = new SyncEngine('user', 'device', null);
    await (engine as unknown as { applyRemote: (record: WorkbenchRecord) => Promise<void> })
      .applyRemote(todo('synced', 2, '远端文本'));
    expect((await db.records.get('10000000-0000-0000-0000-000000000001'))?.data.title).toBe('保留的本机文本');
  });

  it('已同步记录可以接受版本更高的远端变更', async () => {
    await db.records.put(todo('synced', 1, '旧文本'));
    const engine = new SyncEngine('user', 'device', null);
    await (engine as unknown as { applyRemote: (record: WorkbenchRecord) => Promise<void> })
      .applyRemote(todo('synced', 2, '新文本'));
    expect((await db.records.get('10000000-0000-0000-0000-000000000001'))?.data.title).toBe('新文本');
  });
});
