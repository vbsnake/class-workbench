import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import type { AnyRecord, EntityType } from '../domain/types';
import { WorkbenchDatabase } from './database';

const schema = {
  records: 'id, [userId+entityType], userId, entityType, data.classId, updatedAt, deletedAt, syncStatus, isDemo, [userId+deletedAt]',
  outbox: 'operationId, userId, entityType, entityId, createdAt, status, [userId+status]',
  conflicts: 'id, userId, entityType, entityId, createdAt, resolvedAt',
  attachments: 'id, userId, createdAt, uploadStatus, remotePath, [userId+uploadStatus]',
  devices: 'id, userId, lastSyncAt',
  settings: 'key'
};

function legacyRecord(id: string, entityType: EntityType, data: Record<string, unknown>): AnyRecord {
  return {
    id, userId: 'legacy-user', deviceId: 'legacy-device', entityType, data,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null, version: 0, syncStatus: 'local-only', lastSyncedAt: null
  };
}

describe('数据库版本 6 班级归属迁移', () => {
  it('把旧版未标班级的学生、待办、日常、留痕和班费归入原有首班级', async () => {
    const name = `migration-${crypto.randomUUID()}`;
    const legacy = new Dexie(name);
    legacy.version(5).stores(schema);
    await legacy.open();
    await legacy.table('records').bulkAdd([
      legacyRecord('class-a', 'class', { name: '原有班级', schoolYear: '2025-2026', semester: '第二学期' }),
      legacyRecord('student-a', 'student', { name: '张同学', studentNo: '1', pinyin: 'zhang', initials: 'z', residence: '走读' }),
      legacyRecord('todo-a', 'todo', { title: '旧待办', completed: false, priority: 'normal', tags: [], studentIds: ['student-a'] }),
      legacyRecord('daily-a', 'daily', { category: 'leave', studentIds: ['student-a'], occurredAt: '2026-01-01T08:00:00.000Z', reason: '病假' }),
      legacyRecord('trace-a', 'trace', { date: '2026-01-01', type: '其他', title: '旧留痕', studentIds: ['student-a'], attachmentIds: [] }),
      legacyRecord('finance-a', 'finance', { direction: 'expense', category: '用品', amount: 10, date: '2026-01-01', handler: '老师' })
    ]);
    legacy.close();

    const upgraded = new WorkbenchDatabase(name);
    try {
      await upgraded.open();
      const records = await upgraded.records.where('userId').equals('legacy-user').toArray();
      for (const record of records.filter((item) => item.entityType !== 'class')) {
        expect(record.data.classId, record.entityType).toBe('class-a');
      }
    } finally {
      upgraded.close();
      await upgraded.delete();
    }
  });
});
