import type { DailyData, StudentData, WorkbenchRecord } from './types';

// Store the existing numeric values unchanged; calculate in tenths to avoid decimal drift.
export function pointsTenths(value: number) {
  return Math.round(value * 10);
}

export function isValidPointsInput(value: string) {
  const number = Number(value);
  const tenths = pointsTenths(number);
  return value.trim() !== '' && number >= 0.1 && Number.isSafeInteger(tenths) && number === tenths / 10;
}

export function totalPoints(records: WorkbenchRecord<DailyData>[]) {
  return records.filter((record) => !record.deletedAt && record.data.category === 'points')
    .reduce((sum, record) => sum + (record.data.pointsDirection === 'subtract' ? -1 : 1)
      * pointsTenths(record.data.points ?? 0), 0) / 10;
}

export function summarizePoints(
  records: WorkbenchRecord<DailyData>[],
  students: WorkbenchRecord<StudentData>[],
  options: { classId: string; dateFrom: string; dateTo: string; studentId?: string }
) {
  const roster = students.filter((student) => !student.deletedAt && student.data.classId === options.classId
    && (!options.studentId || student.id === options.studentId))
    .sort((a, b) => (a.data.studentNo ?? '').localeCompare(b.data.studentNo ?? '', 'zh-CN', { numeric: true })
      || a.data.name.localeCompare(b.data.name, 'zh-CN'));
  const eligible = records.filter((record) => !record.deletedAt && record.data.category === 'points'
    && record.data.classId === options.classId && record.data.occurredAt.slice(0, 10) <= options.dateTo);
  return roster.map((student) => {
    const cumulative = eligible.filter((record) => record.data.studentIds.includes(student.id));
    const period = cumulative.filter((record) => record.data.occurredAt.slice(0, 10) >= options.dateFrom);
    const added = period.filter((record) => record.data.pointsDirection !== 'subtract');
    const subtracted = period.filter((record) => record.data.pointsDirection === 'subtract');
    return {
      studentId: student.id,
      studentName: student.data.name,
      studentNo: student.data.studentNo ?? '',
      addCount: added.length,
      subtractCount: subtracted.length,
      addedPoints: totalPoints(added),
      subtractedPoints: -totalPoints(subtracted) || 0,
      netPoints: totalPoints(period),
      cumulativePoints: totalPoints(cumulative)
    };
  });
}
