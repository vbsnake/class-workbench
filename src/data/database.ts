import Dexie, { type EntityTable } from 'dexie';
import type {
  AnyRecord,
  AppSetting,
  AttachmentRecord,
  ConflictRecord,
  DeviceState,
  OutboxOperation
} from '../domain/types';

export class WorkbenchDatabase extends Dexie {
  records!: EntityTable<AnyRecord, 'id'>;
  outbox!: EntityTable<OutboxOperation, 'operationId'>;
  conflicts!: EntityTable<ConflictRecord, 'id'>;
  attachments!: EntityTable<AttachmentRecord, 'id'>;
  devices!: EntityTable<DeviceState, 'id'>;
  settings!: EntityTable<AppSetting, 'key'>;

  constructor(name = 'class-workbench-v1') {
    super(name);
    this.version(1).stores({
      records:
        'id, [userId+entityType], userId, entityType, updatedAt, deletedAt, syncStatus, isDemo',
      outbox:
        'operationId, userId, entityType, entityId, createdAt, status, [userId+status]',
      conflicts: 'id, userId, entityType, entityId, createdAt, resolvedAt',
      attachments:
        'id, userId, createdAt, uploadStatus, remotePath, [userId+uploadStatus]',
      devices: 'id, userId, lastSyncAt',
      settings: 'key'
    });

    this.version(2)
      .stores({
        records:
          'id, [userId+entityType], userId, entityType, updatedAt, deletedAt, syncStatus, isDemo, [userId+deletedAt]',
        outbox:
          'operationId, userId, entityType, entityId, createdAt, status, [userId+status]',
        conflicts: 'id, userId, entityType, entityId, createdAt, resolvedAt',
        attachments:
          'id, userId, createdAt, uploadStatus, remotePath, [userId+uploadStatus]',
        devices: 'id, userId, lastSyncAt',
        settings: 'key'
      })
      .upgrade(async (tx) => {
        await tx.table('records').toCollection().modify((record) => {
          if (record.lastSyncedAt === undefined) record.lastSyncedAt = null;
        });
      });

    this.version(3)
      .stores({
        records:
          'id, [userId+entityType], userId, entityType, data.classId, updatedAt, deletedAt, syncStatus, isDemo, [userId+deletedAt]',
        outbox:
          'operationId, userId, entityType, entityId, createdAt, status, [userId+status]',
        conflicts: 'id, userId, entityType, entityId, createdAt, resolvedAt',
        attachments:
          'id, userId, createdAt, uploadStatus, remotePath, [userId+uploadStatus]',
        devices: 'id, userId, lastSyncAt',
        settings: 'key'
      })
      .upgrade(async (tx) => {
        const records = await tx.table('records').toArray();
        const firstClassByUser = new Map<string, string>();
        for (const record of records) {
          if (record.entityType === 'class' && !record.deletedAt && !firstClassByUser.has(record.userId)) {
            firstClassByUser.set(record.userId, record.id);
          }
        }
        await tx.table('records').toCollection().modify((record) => {
          if ((record.entityType === 'student' || record.entityType === 'exam') && !record.data.classId) {
            const classId = firstClassByUser.get(record.userId);
            if (classId) record.data.classId = classId;
          }
        });
      });

    this.version(4)
      .stores({
        records:
          'id, [userId+entityType], userId, entityType, data.classId, updatedAt, deletedAt, syncStatus, isDemo, [userId+deletedAt]',
        outbox:
          'operationId, userId, entityType, entityId, createdAt, status, [userId+status]',
        conflicts: 'id, userId, entityType, entityId, createdAt, resolvedAt',
        attachments:
          'id, userId, createdAt, uploadStatus, remotePath, [userId+uploadStatus]',
        devices: 'id, userId, lastSyncAt',
        settings: 'key'
      })
      .upgrade(async (tx) => {
        const records = await tx.table('records').toArray();
        const firstClassByUser = new Map<string, string>();
        for (const record of records) {
          if (record.entityType === 'class' && !record.deletedAt && !firstClassByUser.has(record.userId)) {
            firstClassByUser.set(record.userId, record.id);
          }
        }
        const classScoped = new Set([
          'student', 'exam', 'schedule', 'examCountdown', 'scheduleProfile',
          'scheduleOverride', 'serviceCheckIn', 'seatPlan', 'seatRelation'
        ]);
        await tx.table('records').toCollection().modify((record) => {
          if (classScoped.has(record.entityType) && !record.data.classId) {
            const classId = firstClassByUser.get(record.userId);
            if (classId) record.data.classId = classId;
          }
        });
      });

    this.version(5)
      .stores({
        records:
          'id, [userId+entityType], userId, entityType, data.classId, updatedAt, deletedAt, syncStatus, isDemo, [userId+deletedAt]',
        outbox:
          'operationId, userId, entityType, entityId, createdAt, status, [userId+status]',
        conflicts: 'id, userId, entityType, entityId, createdAt, resolvedAt',
        attachments:
          'id, userId, createdAt, uploadStatus, remotePath, [userId+uploadStatus]',
        devices: 'id, userId, lastSyncAt',
        settings: 'key'
      })
      .upgrade(async (tx) => {
        await tx.table('records').toCollection().modify((record) => {
          if (record.entityType === 'daily' && record.data.category === 'leave') {
            if (!Array.isArray(record.data.attachmentIds)) record.data.attachmentIds = [];
          }
          if (record.entityType === 'homeworkPerformance') {
            if (!Array.isArray(record.data.followUpHistory)) record.data.followUpHistory = [];
          }
          if (record.entityType === 'seatPlan') {
            if (!Array.isArray(record.data.independentSpecialSeats)) record.data.independentSpecialSeats = [];
            if (!Array.isArray(record.data.lockedStudentIds)) record.data.lockedStudentIds = [];
          }
        });
      });

    this.version(6)
      .stores({
        records:
          'id, [userId+entityType], userId, entityType, data.classId, updatedAt, deletedAt, syncStatus, isDemo, [userId+deletedAt]',
        outbox:
          'operationId, userId, entityType, entityId, createdAt, status, [userId+status]',
        conflicts: 'id, userId, entityType, entityId, createdAt, resolvedAt',
        attachments:
          'id, userId, createdAt, uploadStatus, remotePath, [userId+uploadStatus]',
        devices: 'id, userId, lastSyncAt',
        settings: 'key'
      })
      .upgrade(async (tx) => {
        const records = await tx.table('records').toArray();
        const firstClassByUser = new Map<string, string>();
        const studentClass = new Map<string, string>();
        for (const record of records) {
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
        await tx.table('records').toCollection().modify((record) => {
          if (!classScoped.has(record.entityType) || record.data.classId) return;
          const studentIds = Array.isArray(record.data.studentIds) ? record.data.studentIds : [];
          const linkedStudentId = record.data.studentId
            ?? record.data.primaryStudentId
            ?? studentIds[0];
          const inferred = linkedStudentId ? studentClass.get(String(linkedStudentId)) : undefined;
          const classId = inferred ?? firstClassByUser.get(record.userId);
          if (classId) record.data.classId = classId;
        });
      });
  }
}

export const db = new WorkbenchDatabase();
