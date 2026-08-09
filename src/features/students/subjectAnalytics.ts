import { competitionRanks } from '../../domain/statistics';
import type { ExamData, ScoreData, StudentData, WorkbenchRecord } from '../../domain/types';

export type SubjectScoreMode = 'raw' | 'scaled';
export type SubjectProgressStatus = 'progress' | 'slight-progress' | 'decline' | 'slight-decline' | 'steady' | 'first' | 'absent' | 'insufficient';

export interface SubjectComparisonRow {
  student: WorkbenchRecord<StudentData>;
  currentScore: number | null;
  previousScore: number | null;
  currentRank: number | null;
  previousRank: number | null;
  scoreChange: number | null;
  rankChange: number | null;
  averageGap: number | null;
  averageGapChange: number | null;
  status: SubjectProgressStatus;
  currentAbsent: boolean;
  previousAbsent: boolean;
}

export interface SubjectComparisonResult {
  rows: SubjectComparisonRow[];
  currentAverage: number | null;
  previousAverage: number | null;
  currentCount: number;
  previousCount: number;
}

export interface SubjectHistoryRow {
  exam: WorkbenchRecord<ExamData>;
  score: number | null;
  rank: number | null;
  classAverage: number | null;
  averageGap: number | null;
  absent: boolean;
}

function valueFor(score: ScoreData | undefined, mode: SubjectScoreMode) {
  if (!score || score.absent) return null;
  const value = mode === 'scaled' ? score.scaledScore : score.rawScore;
  return value !== null && Number.isFinite(value) ? value : null;
}

function average(values: Array<number | null>) {
  const valid = values.filter((value): value is number => value !== null && Number.isFinite(value));
  return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null;
}

function scoreMap(scores: WorkbenchRecord<ScoreData>[], examId: string, subject: string) {
  const result = new Map<string, WorkbenchRecord<ScoreData>>();
  scores.filter((score) => score.data.examId === examId && score.data.subject === subject).forEach((score) => {
    if (!result.has(score.data.studentId)) result.set(score.data.studentId, score);
  });
  return result;
}

export function buildSubjectComparison(
  students: WorkbenchRecord<StudentData>[],
  scores: WorkbenchRecord<ScoreData>[],
  currentExamId: string,
  previousExamId: string | null,
  subject: string,
  mode: SubjectScoreMode = 'raw'
): SubjectComparisonResult {
  const currentMap = scoreMap(scores, currentExamId, subject);
  const previousMap = previousExamId ? scoreMap(scores, previousExamId, subject) : new Map<string, WorkbenchRecord<ScoreData>>();
  const currentValues = students.map((student) => valueFor(currentMap.get(student.id)?.data, mode));
  const previousValues = students.map((student) => valueFor(previousMap.get(student.id)?.data, mode));
  const currentRanks = competitionRanks(currentValues);
  const previousRanks = competitionRanks(previousValues);
  const currentAverage = average(currentValues);
  const previousAverage = average(previousValues);

  const rows = students.map((student, index): SubjectComparisonRow => {
    const currentRecord = currentMap.get(student.id)?.data;
    const previousRecord = previousMap.get(student.id)?.data;
    const currentScore = currentValues[index];
    const previousScore = previousValues[index];
    const currentRank = currentRanks[index];
    const previousRank = previousRanks[index];
    const scoreChange = currentScore !== null && previousScore !== null ? currentScore - previousScore : null;
    const rankChange = currentRank !== null && previousRank !== null ? previousRank - currentRank : null;
    const averageGap = currentScore !== null && currentAverage !== null ? currentScore - currentAverage : null;
    const previousAverageGap = previousScore !== null && previousAverage !== null ? previousScore - previousAverage : null;
    const averageGapChange = averageGap !== null && previousAverageGap !== null ? averageGap - previousAverageGap : null;
    let status: SubjectProgressStatus;
    if (currentRecord?.absent) status = 'absent';
    else if (currentScore === null) status = 'insufficient';
    else if (!previousExamId || !previousRecord) status = 'first';
    else if (previousRecord.absent || previousScore === null || rankChange === null) status = 'insufficient';
    else if (rankChange > 0) status = 'progress';
    else if (rankChange < 0) status = 'decline';
    else if ((averageGapChange ?? 0) > 0) status = 'slight-progress';
    else if ((averageGapChange ?? 0) < 0) status = 'slight-decline';
    else status = 'steady';
    return {
      student,
      currentScore,
      previousScore,
      currentRank,
      previousRank,
      scoreChange,
      rankChange,
      averageGap,
      averageGapChange,
      status,
      currentAbsent: Boolean(currentRecord?.absent),
      previousAbsent: Boolean(previousRecord?.absent)
    };
  });
  return {
    rows,
    currentAverage,
    previousAverage,
    currentCount: currentValues.filter((value) => value !== null).length,
    previousCount: previousValues.filter((value) => value !== null).length
  };
}

export function buildSubjectHistory(
  studentId: string,
  subject: string,
  exams: WorkbenchRecord<ExamData>[],
  students: WorkbenchRecord<StudentData>[],
  scores: WorkbenchRecord<ScoreData>[],
  mode: SubjectScoreMode = 'raw'
) {
  return [...exams]
    .sort((first, second) => first.data.date.localeCompare(second.data.date))
    .filter((exam) => scores.some((score) => score.data.examId === exam.id && score.data.subject === subject))
    .map((exam): SubjectHistoryRow => {
      const comparison = buildSubjectComparison(students, scores, exam.id, null, subject, mode);
      const row = comparison.rows.find((item) => item.student.id === studentId);
      return {
        exam,
        score: row?.currentScore ?? null,
        rank: row?.currentRank ?? null,
        classAverage: comparison.currentAverage,
        averageGap: row?.averageGap ?? null,
        absent: row?.currentAbsent ?? false
      };
    });
}

export function subjectStatusLabel(status: SubjectProgressStatus) {
  return {
    progress: '进步',
    'slight-progress': '小幅进步',
    decline: '退步',
    'slight-decline': '小幅退步',
    steady: '持平',
    first: '首次参考',
    absent: '缺考',
    insufficient: '数据不足'
  }[status];
}
