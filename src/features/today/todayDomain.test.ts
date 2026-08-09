import { describe, expect, it } from 'vitest';
import type { ScheduleData, ScheduleOverrideData, StudentData, WorkbenchRecord } from '../../domain/types';
import { countdownDays, parseChineseTodo, resolveDaySchedule, weekParity } from './todayDomain';

function record<T>(id: string, data: T) {
  return { id, data } as WorkbenchRecord<T>;
}

describe('today domain', () => {
  it('parses a local Chinese voice todo without sending data away', () => {
    const students = [record<StudentData>('student-1', { name: '林星澈' } as StudentData)];
    const draft = parseChineseTodo('明天下午3点联系林星澈家长，务必确认返校', students, new Date('2026-08-05T09:00:00+08:00'));
    expect(draft.title).toContain('联系林星澈家长');
    expect(draft.priority).toBe('high');
    expect(draft.studentIds).toEqual(['student-1']);
    expect(new Date(draft.dueAt!).getHours()).toBe(15);
  });

  it('calculates countdown from local calendar days', () => {
    expect(countdownDays('2026-08-08', new Date('2026-08-05T22:00:00+08:00'))).toBe(3);
  });

  it('does not mistake a month or day number for a clock time', () => {
    const draft = parseChineseTodo('8月28日整理考场名单', [], new Date('2026-08-05T09:00:00+08:00'));
    expect(new Date(draft.dueAt!).getHours()).toBe(17);
    expect(new Date(draft.dueAt!).getMinutes()).toBe(30);
  });

  it('resolves odd/even weeks and full-day suspension overrides', () => {
    expect(weekParity(new Date('2026-08-10T12:00:00'), '2026-08-03')).toBe('even');
    const schedules = [record<ScheduleData>('s1', { weekday: 1, period: 1, subject: '化学', teacher: '王老师', room: '本班', startTime: '08:00', endTime: '08:45', owner: 'class', weekType: 'all' })];
    const overrides = [record<ScheduleOverrideData>('o1', { classId: 'c1', date: '2026-08-10', mode: 'suspend' })];
    expect(resolveDaySchedule(schedules, overrides, new Date('2026-08-10T12:00:00'), '2026-08-03')).toEqual([]);
  });
});
