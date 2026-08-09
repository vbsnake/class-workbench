import { describe, expect, it } from 'vitest';
import type { ScoreData, StudentData, WorkbenchRecord } from '../../domain/types';
import {
  parseRosterMatrix,
  parseScoreMatrix,
  planRosterMerge,
  studentMatches,
  totalDistribution,
  totalRows
} from './studentDomain';

function student(id: string, data: Partial<StudentData> & Pick<StudentData, 'name' | 'studentNo'>): WorkbenchRecord<StudentData> {
  return {
    id, userId: 'u', deviceId: 'd', entityType: 'student', createdAt: '', updatedAt: '', deletedAt: null,
    version: 0, syncStatus: 'local-only', lastSyncedAt: null,
    data: { classId: 'c', pinyin: 'zhangsan', initials: 'zs', residence: '住校', ...data }
  };
}

function score(id: string, studentId: string, subject: string, rawScore: number | null, absent = false): WorkbenchRecord<ScoreData> {
  return {
    id, userId: 'u', deviceId: 'd', entityType: 'score', createdAt: '', updatedAt: '', deletedAt: null,
    version: 0, syncStatus: 'local-only', lastSyncedAt: null,
    data: { examId: 'e', studentId, subject, rawScore, scaledScore: null, absent }
  };
}

describe('学生搜索与名单合并', () => {
  it('支持中文、全拼、首字母和学号', () => {
    const record = student('s1', { name: '张三', studentNo: '2026001' });
    expect(studentMatches(record, '张')).toBe(true);
    expect(studentMatches(record, 'zhang')).toBe(true);
    expect(studentMatches(record, 'zs')).toBe(true);
    expect(studentMatches(record, '6001')).toBe(true);
  });

  it('识别标题行，区分新增、更新与文件内重复学号', () => {
    const parsed = parseRosterMatrix([
      ['高一2班学生名单'],
      ['姓名', '学号', '住校/走读', '班级角色'],
      ['张三', '2026001', '走读', '班长'],
      ['李四', '2026002', '住校', ''],
      ['王五', '2026002', '住校', '']
    ]).rows;
    const plan = planRosterMerge(parsed, [student('s1', { name: '张三', studentNo: '2026001' })], 'c');
    expect(plan.map((row) => row.action)).toEqual(['update', 'conflict', 'conflict']);
    expect(plan[0].changes).toContain('residence');
  });
});

describe('成绩表解析与统计', () => {
  it('解析长表并区分0分、空白与缺考', () => {
    const rows = parseScoreMatrix([
      ['姓名', '学号', '科目', '原始分', '年级排名'],
      ['张三', '1', '数学', 0, 20],
      ['李四', '2', '数学', '', 21],
      ['王五', '3', '数学', '缺考', 22]
    ]);
    expect(rows.map((row) => [row.rawScore, row.absent])).toEqual([[0, false], [null, false], [null, true]]);
  });

  it('解析宽表和双层表头', () => {
    const wide = parseScoreMatrix([['姓名', '学号', '语文', '数学'], ['张三', '1', 108, 112]]);
    expect(wide.map((row) => [row.subject, row.rawScore])).toEqual([['语文', 108], ['数学', 112]]);
    const double = parseScoreMatrix([
      ['姓名', '学号', '语文', '', '数学', ''],
      ['', '', '原始分', '赋分', '原始分', '赋分'],
      ['张三', '1', 100, 105, 110, 112]
    ]);
    expect(double.map((row) => [row.subject, row.rawScore, row.scaledScore])).toEqual([
      ['语文', 100, 105], ['数学', 110, 112]
    ]);
  });

  it('总分排除缺失与缺考，分布人数守恒', () => {
    const students = [student('s1', { name: '张三', studentNo: '1' }), student('s2', { name: '李四', studentNo: '2' })];
    const totals = totalRows(students, [score('1', 's1', '语文', 0), score('2', 's1', '数学', 80), score('3', 's2', '语文', null, true)], 'e');
    expect(totals.map((row) => row.total)).toEqual([80]);
    expect(totalDistribution([420, 580, 612, 645, 701]).reduce((sum, bin) => sum + bin.count, 0)).toBe(5);
  });
});
