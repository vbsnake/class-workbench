import { describe, expect, it } from 'vitest';
import type { ScoreData, StudentData, WorkbenchRecord } from '../../domain/types';
import { buildSubjectComparison } from './subjectAnalytics';

function record<T extends object>(id: string, entityType: WorkbenchRecord['entityType'], data: T): WorkbenchRecord<T> {
  return { id, userId: 'u', deviceId: 'd', entityType, data, createdAt: '', updatedAt: '', deletedAt: null, version: 0, syncStatus: 'local-only', lastSyncedAt: null };
}

function student(id: string): WorkbenchRecord<StudentData> {
  return record(id, 'student', { classId: 'c', name: id, studentNo: id, pinyin: id, initials: id, residence: '住校' });
}

function score(id: string, examId: string, studentId: string, rawScore: number | null, absent = false): WorkbenchRecord<ScoreData> {
  return record(id, 'score', { examId, studentId, subject: '化学', rawScore, scaledScore: null, absent });
}

describe('单科进退分析', () => {
  it('使用竞赛排名并保留同分名次 1、2、2、4', () => {
    const students = ['甲', '乙', '丙', '丁'].map(student);
    const scores = [90, 80, 80, 70].map((value, index) => score(`n${index}`, 'new', students[index].id, value));
    const result = buildSubjectComparison(students, scores, 'new', null, '化学');
    expect(result.rows.map((row) => row.currentRank)).toEqual([1, 2, 2, 4]);
  });

  it('0分有效，空白与缺考不进入班均和排名', () => {
    const students = ['甲', '乙', '丙'].map(student);
    const scores = [score('1', 'new', '甲', 0), score('2', 'new', '乙', null), score('3', 'new', '丙', null, true)];
    const result = buildSubjectComparison(students, scores, 'new', null, '化学');
    expect(result.currentCount).toBe(1);
    expect(result.currentAverage).toBe(0);
    expect(result.rows.map((row) => row.status)).toEqual(['first', 'insufficient', 'absent']);
  });

  it('分数上升但排名下降时按排名判为退步', () => {
    const students = ['甲', '乙'].map(student);
    const scores = [
      score('1', 'old', '甲', 80), score('2', 'old', '乙', 70),
      score('3', 'new', '甲', 85), score('4', 'new', '乙', 95)
    ];
    const row = buildSubjectComparison(students, scores, 'new', 'old', '化学').rows[0];
    expect(row.scoreChange).toBe(5);
    expect(row.rankChange).toBe(-1);
    expect(row.status).toBe('decline');
  });

  it('分数下降但排名上升时按排名判为进步', () => {
    const students = ['甲', '乙', '丙'].map(student);
    const scores = [
      score('1', 'old', '甲', 80), score('2', 'old', '乙', 90), score('3', 'old', '丙', 85),
      score('4', 'new', '甲', 75), score('5', 'new', '乙', 70), score('6', 'new', '丙', 65)
    ];
    const row = buildSubjectComparison(students, scores, 'new', 'old', '化学').rows[0];
    expect(row.scoreChange).toBe(-5);
    expect(row.rankChange).toBe(2);
    expect(row.status).toBe('progress');
  });

  it('排名相同时使用相对班均变化，并处理无可比考试', () => {
    const students = ['甲', '乙'].map(student);
    const scores = [
      score('1', 'old', '甲', 80), score('2', 'old', '乙', 70),
      score('3', 'new', '甲', 85), score('4', 'new', '乙', 80)
    ];
    const comparable = buildSubjectComparison(students, scores, 'new', 'old', '化学').rows[0];
    expect(comparable.rankChange).toBe(0);
    expect(comparable.averageGapChange).toBe(-2.5);
    expect(comparable.status).toBe('slight-decline');
    expect(buildSubjectComparison(students, scores, 'new', null, '化学').rows[0].status).toBe('first');
  });
});
