import type { DailyData, StudentData, WorkbenchRecord } from '../../domain/types';

export interface StudentLeaveSummary {
  studentId: string;
  studentName: string;
  leaveCount: number;
  missedPeriods: number;
  awaitingReturn: number;
  returned: number;
}

export function summarizeLeaveMonth(
  records: WorkbenchRecord<DailyData>[],
  students: WorkbenchRecord<StudentData>[],
  month: string
) {
  const names = new Map(students.map((item) => [item.id, item.data.name]));
  const leaves = records.filter((item) => item.data.category === 'leave' && item.data.occurredAt.startsWith(month));
  const byStudent = new Map<string, StudentLeaveSummary>();
  for (const record of leaves) {
    for (const studentId of record.data.studentIds) {
      const current = byStudent.get(studentId) ?? {
        studentId,
        studentName: names.get(studentId) ?? '未知学生',
        leaveCount: 0,
        missedPeriods: 0,
        awaitingReturn: 0,
        returned: 0
      };
      current.leaveCount += 1;
      current.missedPeriods += record.data.missedPeriods ?? 0;
      if (record.data.returned) current.returned += 1;
      else current.awaitingReturn += 1;
      byStudent.set(studentId, current);
    }
  }
  const studentsSummary = [...byStudent.values()].sort((a, b) => b.leaveCount - a.leaveCount || a.studentName.localeCompare(b.studentName, 'zh-CN'));
  return {
    recordCount: leaves.length,
    studentCount: byStudent.size,
    awaitingReturn: leaves.filter((item) => !item.data.returned).length,
    missedPeriods: leaves.reduce((sum, item) => sum + (item.data.missedPeriods ?? 0) * item.data.studentIds.length, 0),
    students: studentsSummary
  };
}
