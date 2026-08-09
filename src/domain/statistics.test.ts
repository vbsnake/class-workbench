import { describe, expect, it } from 'vitest';
import type { DailyData, ScoreData, TodoData, WorkbenchRecord } from './types';
import {
  competitionRanks,
  dailySummary,
  isCriticalStudent,
  rankChange,
  scoreDistribution,
  scoreSummary,
  sortTodos
} from './statistics';

function record<T>(id: string, data: T): WorkbenchRecord<T> {
  return {
    id,
    userId: 'user',
    deviceId: 'device',
    entityType: 'todo',
    data,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    version: 0,
    syncStatus: 'pending',
    lastSyncedAt: null
  };
}

describe('待办智能排序', () => {
  it('依次排列逾期、即将截止、高优先级、普通和已完成', () => {
    const now = new Date('2026-01-10T08:00:00Z').getTime();
    const todos = [
      record<TodoData>('done', { title: '完成', completed: true, priority: 'high', tags: [], studentIds: [] }),
      record<TodoData>('normal', { title: '普通', completed: false, priority: 'normal', tags: [], studentIds: [] }),
      record<TodoData>('high', { title: '高优先', completed: false, priority: 'high', tags: [], studentIds: [] }),
      record<TodoData>('soon', { title: '即将截止', completed: false, dueAt: '2026-01-10T12:00:00Z', priority: 'normal', tags: [], studentIds: [] }),
      record<TodoData>('overdue', { title: '逾期', completed: false, dueAt: '2026-01-09T12:00:00Z', priority: 'low', tags: [], studentIds: [] })
    ];
    expect(sortTodos(todos, now).map((item) => item.id)).toEqual(['overdue', 'soon', 'high', 'normal', 'done']);
  });
});

describe('成绩统计', () => {
  const base: ScoreData = {
    examId: 'exam', studentId: 'student', subject: '数学', rawScore: 0, scaledScore: null,
    absent: false, classRank: null, gradeRank: null, districtRank: null, cityRank: null, jointRank: null
  };

  it('缺失和缺考不按 0 分计算，但真实 0 分参与统计', () => {
    const summary = scoreSummary([
      { ...base, rawScore: 0 },
      { ...base, rawScore: 80 },
      { ...base, rawScore: null },
      { ...base, rawScore: null, absent: true }
    ]);
    expect(summary).toEqual({ count: 2, average: 40, median: 40, highest: 80, lowest: 0 });
  });

  it('计算奇偶样本中位数、分布和同分竞赛排名', () => {
    expect(scoreSummary([{ ...base, rawScore: 60 }, { ...base, rawScore: 90 }, { ...base, rawScore: 70 }]).median).toBe(70);
    expect(scoreDistribution([{ ...base, rawScore: 69 }, { ...base, rawScore: 71 }, { ...base, rawScore: 78 }], 10)).toEqual([
      { label: '60-69', count: 1 }, { label: '70-79', count: 2 }
    ]);
    expect(competitionRanks([90, 80, 80, null, 70])).toEqual([1, 2, 2, null, 4]);
  });

  it('名次数值下降表示进步，并正确识别临界生', () => {
    expect(rankChange(18, 9)).toBe(9);
    expect(rankChange(5, 12)).toBe(-7);
    expect(isCriticalStudent(623, 630, 10)).toBe(true);
    expect(isCriticalStudent(618, 630, 10)).toBe(false);
  });
});

describe('日常统计', () => {
  it('请假与违纪按学生去重，积分按加减方向合计', () => {
    const make = (id: string, data: DailyData) => ({ ...record(id, data), entityType: 'daily' as const });
    const records = [
      make('1', { category: 'leave', studentIds: ['a', 'b'], occurredAt: '2026-01-10T08:00', reason: '请假' }),
      make('2', { category: 'leave', studentIds: ['a'], occurredAt: '2026-01-10T09:00', reason: '续假' }),
      make('3', { category: 'discipline', studentIds: ['c'], occurredAt: '2026-01-10T09:00', reason: '迟到' }),
      make('4', { category: 'points', studentIds: ['a'], occurredAt: '2026-01-10T10:00', reason: '加分', pointsDirection: 'add', points: 3 }),
      make('5', { category: 'points', studentIds: ['b'], occurredAt: '2026-01-10T11:00', reason: '扣分', pointsDirection: 'subtract', points: 1 })
    ];
    expect(dailySummary(records, '2026-01-10')).toEqual({ leaveStudentCount: 2, disciplineStudentCount: 1, points: 2 });
  });
});
