import { describe, expect, it } from 'vitest';
import type { SeatRelationData, StudentData, WorkbenchRecord } from '../../domain/types';
import { cleanAssignments, evaluateSeatingPlan, explainSeatingIssues, generateSeatingPlan, requiredRows, sameDesk } from './seatingEngine';

function record<T extends object>(id: string, entityType: WorkbenchRecord['entityType'], data: T): WorkbenchRecord<T> {
  return { id, userId: 'u', deviceId: 'd', entityType, data, createdAt: '', updatedAt: '', deletedAt: null, version: 0, syncStatus: 'local-only', lastSyncedAt: null };
}

function students(count: number) {
  return Array.from({ length: count }, (_, index): WorkbenchRecord<StudentData> => record(`s${index}`, 'student', {
    classId: 'c', name: `学生${index + 1}`, studentNo: String(index + 1), pinyin: `xuesheng${index}`, initials: `xs${index}`, residence: '住校',
    seatingProfile: { heightCm: 150 + (index % 30), visionMaxRow: index < 3 ? 2 : undefined }
  }));
}

function relation(id: string, data: SeatRelationData) {
  return record(id, 'seatRelation', data);
}

describe('座位容量与一致性', () => {
  it('54人、8列至少需要7行', () => {
    expect(requiredRows(54, 8)).toBe(7);
  });

  it('扩容后保留有效座位并清理重复或越界座位', () => {
    const roster = students(4);
    const cleaned = cleanAssignments(roster, { rows: 2, columns: 3 }, { s0: '1-1', s1: '1-1', s2: '3-1', s3: '2-3', removed: '1-2' });
    expect(cleaned).toEqual({ s0: '1-1', s3: '2-3' });
  });

  it('自动排座不会遗漏54名学生或产生重复座位', () => {
    const roster = students(54);
    const result = generateSeatingPlan(roster, [], { rows: 7, columns: 8, aislesAfterColumns: [2, 6] }, { seed: 42 });
    expect(result.report.assignedCount).toBe(54);
    expect(result.report.unassignedStudentIds).toEqual([]);
    expect(new Set(Object.values(result.assignments)).size).toBe(54);
    expect(result.report.hardViolations).toEqual([]);
  });

  it('强互斥关系不会成为同桌', () => {
    const roster = students(12);
    const relations = [relation('r1', { classId: 'c', name: '强互斥', studentIds: ['s0', 's1'], type: 'hard-separate', separation: 'desk', hard: true, active: true })];
    const result = generateSeatingPlan(roster, relations, { rows: 3, columns: 4, aislesAfterColumns: [2] }, { seed: 9 });
    expect(result.report.hardViolations).toEqual([]);
    expect(sameDesk(result.assignments.s0, result.assignments.s1, 4, [2])).toBe(false);
  });

  it('固定座位冲突会返回可读原因', () => {
    const roster = students(2).map((item) => ({ ...item, data: { ...item.data, seatingProfile: { fixedSeat: '1-1' } } }));
    const result = generateSeatingPlan(roster, [], { rows: 1, columns: 2 }, { seed: 1 });
    expect(result.conflicts.join('')).toContain('同时固定');
    expect(result.report.hardViolations.length).toBeGreaterThan(0);
  });

  it('重新智能排座时保留教师锁定的当前座位', () => {
    const roster = students(12);
    const result = generateSeatingPlan(roster, [], { rows: 3, columns: 4, aislesAfterColumns: [2] }, {
      seed: 17,
      lockedAssignments: { s0: '1-1', s5: '2-4' }
    });
    expect(result.assignments.s0).toBe('1-1');
    expect(result.assignments.s5).toBe('2-4');
    expect(result.report.hardViolations).toEqual([]);
  });

  it('锁定座位与学生档案固定座位不一致时说明具体冲突', () => {
    const roster = students(2);
    roster[0] = { ...roster[0], data: { ...roster[0].data, seatingProfile: { fixedSeat: '1-2' } } };
    const result = generateSeatingPlan(roster, [], { rows: 1, columns: 2 }, { seed: 1, lockedAssignments: { s0: '1-1' } });
    expect(result.conflicts.join('')).toContain('锁定座位 1-1 与档案固定座位 1-2 冲突');
  });

  it('转出学生不会继续占座', () => {
    const roster = students(2);
    const report = evaluateSeatingPlan(roster, [], { s0: '1-1', s1: '1-2', removed: '1-3' }, { rows: 1, columns: 3 });
    expect(report.invalidStudentIds).toContain('removed');
    expect(report.assignedCount).toBe(2);
  });

  it('容量不足时为未排学生返回结构化原因与处理建议', () => {
    const roster = students(3);
    const result = generateSeatingPlan(roster, [], { rows: 1, columns: 2 }, { seed: 3 });
    const issues = explainSeatingIssues(roster, [], result.assignments, { rows: 1, columns: 2 }, result.report);
    expect(issues.some((issue) => issue.code === 'capacity' && issue.severity === 'error' && issue.studentIds.length > 0)).toBe(true);
    expect(issues.every((issue) => issue.suggestions.length > 0)).toBe(true);
  });

  it('已入座但违反硬互斥时仍返回具体学生与座位', () => {
    const roster = students(2);
    const relations = [relation('r1', { classId: 'c', name: '避免同桌', studentIds: ['s0', 's1'], type: 'hard-separate', separation: 'desk', hard: true, active: true })];
    const layout = { rows: 1, columns: 2, aislesAfterColumns: [] };
    const assignments = { s0: '1-1', s1: '1-2' };
    const report = evaluateSeatingPlan(roster, relations, assignments, layout);
    const issues = explainSeatingIssues(roster, relations, assignments, layout, report);
    expect(issues).toContainEqual(expect.objectContaining({
      code: 'hard-relation', studentIds: ['s0', 's1'], seatIds: ['1-1', '1-2']
    }));
  });
});
