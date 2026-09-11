import { describe, expect, it } from 'vitest';
import type { DailyData, StudentData, WorkbenchRecord } from './types';
import { isValidPointsInput, summarizePoints, totalPoints } from './points';
import { dailySummary } from './statistics';

function record<T>(id: string, data: T): WorkbenchRecord<T> {
  return { id, data, userId: 'test', deviceId: 'test', entityType: 'daily',
    createdAt: '', updatedAt: '', deletedAt: null, version: 0, syncStatus: 'local-only', lastSyncedAt: null };
}
const students = ['a', 'b', 'c'].map((id) => record<StudentData>(id, {
  classId: 'class-a', name: id, studentNo: id, gender: '未填写', pinyin: id, initials: id, residence: '走读'
}));
function point(id: string, date: string, value: number, ids = ['a'], subtract = false) {
  return record<DailyData>(id, { classId: 'class-a', category: 'points', studentIds: ids,
    occurredAt: date, reason: '虚构积分', points: value, pointsDirection: subtract ? 'subtract' : 'add' });
}
const options = { classId: 'class-a', dateFrom: '2026-09-01', dateTo: '2026-09-11' };

describe('量化积分统计', () => {
  it('支持正数一位小数，拒绝空白、零、负数、过多小数与无效数值', () => {
    for (const value of ['0.1', '0.9', '1.2', '0.5', '1', '12.3', '0.30']) expect(isValidPointsInput(value)).toBe(true);
    for (const value of ['', ' ', '0', '-0.1', '0.01', '0.11', 'NaN', 'Infinity', '1e100']) expect(isValidPointsInput(value)).toBe(false);
  });

  it('按起止日含边界汇总，多人每人计一次，累计包含期初而排除未来', () => {
    const records = [point('old', '2026-08-31T23:59', 2),
      point('start', '2026-09-01T00:00', 0.1, ['a', 'a', 'b']),
      point('end', '2026-09-11T23:59', 0.2),
      point('deduct', '2026-09-05T08:00', 0.9, ['a'], true),
      point('future', '2026-09-12T00:00', 100)];
    const result = summarizePoints(records, students, options);
    expect(result[0]).toMatchObject({ addCount: 2, subtractCount: 1, addedPoints: 0.3,
      subtractedPoints: 0.9, netPoints: -0.6, cumulativePoints: 1.4 });
    expect(result[1]).toMatchObject({ addCount: 1, netPoints: 0.1, cumulativePoints: 0.1 });
    expect(result[2]).toMatchObject({ addCount: 0, subtractCount: 0, netPoints: 0, cumulativePoints: 0 });
  });

  it('排除已删除记录、其他班级、非积分记录，支持学生筛选和恢复', () => {
    const deleted = { ...point('deleted', '2026-09-05', 3), deletedAt: '2026-09-06' };
    const other = point('other', '2026-09-05', 100);
    other.data.classId = 'class-b';
    const leave = point('leave', '2026-09-05', 100);
    leave.data.category = 'leave';
    const roster = [...students, record<StudentData>('d', { ...students[0].data, classId: 'class-b' }),
      { ...record<StudentData>('e', students[0].data), deletedAt: '2026-09-06' }];
    expect(summarizePoints([deleted, other, leave], roster, options)).toHaveLength(3);
    expect(summarizePoints([deleted, other, leave], roster, { ...options, studentId: 'a' }))
      .toEqual([expect.objectContaining({ studentId: 'a', addCount: 0, cumulativePoints: 0 })]);
    expect(summarizePoints([{ ...deleted, deletedAt: null }], roster, options)[0].cumulativePoints).toBe(3);
  });

  it('今日统计和个人累计消除小数尾差，兼容原有半分记录', () => {
    const records = [point('a', '2026-09-11', 0.1), point('b', '2026-09-11', 0.2)];
    expect(totalPoints(records)).toBe(0.3);
    expect(dailySummary(records, '2026-09-11').points).toBe(0.3);
    expect(totalPoints([...records, point('c', '2026-09-11', 0.5, ['a'], true)])).toBe(-0.2);
    expect(totalPoints([...records, point('d', '2026-09-11', 0.3, ['a'], true)])).toBe(0);
  });
});
