import { describe, expect, it } from 'vitest';
import type { DailyData, StudentData, WorkbenchRecord } from '../../domain/types';
import { summarizeLeaveMonth } from './leaveAnalytics';

describe('leave monthly summary', () => {
  it('counts records, unique students, periods and return states', () => {
    const students = [{ id: 's1', data: { name: '林星澈' } }, { id: 's2', data: { name: '周书言' } }] as WorkbenchRecord<StudentData>[];
    const records = [
      { id: 'l1', data: { category: 'leave', occurredAt: '2026-08-05T08:00', studentIds: ['s1', 's2'], reason: '病假', missedPeriods: 2, returned: false } },
      { id: 'l2', data: { category: 'leave', occurredAt: '2026-08-12T08:00', studentIds: ['s1'], reason: '复诊', missedPeriods: 1, returned: true } }
    ] as WorkbenchRecord<DailyData>[];
    const result = summarizeLeaveMonth(records, students, '2026-08');
    expect(result).toMatchObject({ recordCount: 2, studentCount: 2, awaitingReturn: 1, missedPeriods: 5 });
    expect(result.students[0]).toMatchObject({ studentName: '林星澈', leaveCount: 2, missedPeriods: 3 });
  });
});
