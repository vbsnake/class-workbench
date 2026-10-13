import { describe, expect, it } from 'vitest';
import type { ScoreData, StudentData, WorkbenchRecord } from '../../domain/types';
import {
  matchScores,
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

describe('成绩表身份列识别回归', () => {
  it.each([
    { headers: ['姓名', '考号', '学号', '数学'], cells: ['张三', '9001', '001', 90] },
    { headers: ['姓名', '学号', '考号', '数学'], cells: ['张三', '001', '9001', 90] },
    { headers: ['姓名', '准考证号', '编号', '学生学号', '数学'], cells: ['张三', '9001', '5001', '001', 90] }
  ])('优先使用学号且不会把其他号码列作为科目：$headers', ({ headers, cells }) => {
    const rows = parseScoreMatrix([headers, cells]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: '张三', studentNo: '001', subject: '数学', rawScore: 90 });
    expect(rows[0].studentNoLabel).toContain('学号');
  });

  it('没有学号列时优先选编号，并保留所选号码列来源', () => {
    const rows = parseScoreMatrix([
      ['姓名', '准考证号', '考号', '编号', '数学'],
      ['张三', '9001', '8001', '5001', 90]
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ studentNo: '5001', studentNoLabel: '编号', subject: '数学' });
    const examNoRows = parseScoreMatrix([['姓名', '考号', '数学'], ['张三', '9001', 90]]);
    expect(examNoRows[0]).toMatchObject({ studentNo: '9001', studentNoLabel: '考号' });
  });

  it('宽表排除全部姓名和号码列，包括同名重复表头', () => {
    const rows = parseScoreMatrix([
      ['姓名', '姓名', '学生姓名', '学号', '学号', '编号', '考号', '准考证号', '数学'],
      ['张三', '张三', '张三', '001', '001', '5001', '8001', '9001', 90]
    ]);
    expect(rows.map((row) => [row.subject, row.rawScore])).toEqual([['数学', 90]]);
  });

  it('双层表头仍优先使用学号，保留各科原始分和赋分', () => {
    const rows = parseScoreMatrix([
      ['姓名', '考号', '学号', '语文', '', '数学', ''],
      ['', '', '', '原始分', '赋分', '原始分', '赋分'],
      ['张三', '9001', '001', 100, 105, 110, 112]
    ]);
    expect(rows.map((row) => [row.studentNo, row.subject, row.rawScore, row.scaledScore])).toEqual([
      ['001', '语文', 100, 105], ['001', '数学', 110, 112]
    ]);
  });
});

describe('成绩导入学生身份匹配', () => {
  const roster = [
    student('s1', { name: '张三', studentNo: '001' }),
    student('s2', { name: '李四', studentNo: '002' })
  ];

  function match(name: string, studentNo: string, students = roster) {
    return matchScores(parseScoreMatrix([
      ['姓名', '学号', '数学'], [name, studentNo, 0]
    ]), students)[0];
  }

  it('姓名和学号一致时保留0分；只提供唯一学号也可匹配', () => {
    const both = match('张三', '001');
    expect(both.student?.id).toBe('s1');
    expect(both.matchIssue).toBe('');
    expect(both.rawScore).toBe(0);
    const numberOnly = match('', '001');
    expect(numberOnly.student?.id).toBe('s1');
    expect(numberOnly.matchIssue).toBe('');
  });

  it('姓名匹配忽略输入和名单内的空白，学号匹配后采用相同姓名校验', () => {
    const students = [student('s1', { name: '张\u3000三', studentNo: '001' })];
    for (const studentNo of ['', '001']) {
      const row = match(' 张\t 三 ', studentNo, students);
      expect(row.student?.id).toBe('s1');
      expect(row.matchIssue).toBe('');
    }
  });

  it('号码只清理首尾空白，仍保留前导零', () => {
    const row = match('张三', ' 001 ', [student('s1', { name: '张三', studentNo: ' 001 ' })]);
    expect(row.student?.id).toBe('s1');
    expect(row.matchIssue).toBe('');
  });

  it('不把可能丢失前导零的号码自动匹配到同名学生，并提示核对格式', () => {
    const row = match('张三', '1');
    expect(row.student).toBeUndefined();
    expect(row.matchIssue).toMatch(/0|零/);
  });

  it('解析号码仅去首尾空白，不压缩内部连续空格后误配', () => {
    const parsed = parseScoreMatrix([['姓名', '学号', '数学'], ['张三', ' 00  1 ', 90]]);
    expect(parsed[0].studentNo).toBe('00  1');
    const different = matchScores(parsed, [student('s1', { name: '张三', studentNo: '00 1' })])[0];
    expect(different.student).toBeUndefined();
    expect(different.matchIssue).not.toBe('');
    const exact = matchScores(parsed, [student('s1', { name: '张三', studentNo: '00  1' })])[0];
    expect(exact.student?.id).toBe('s1');
    expect(exact.matchIssue).toBe('');
  });

  it('不删除号码内部空格以猜测学号', () => {
    const row = match('张三', '00 1');
    expect(row.student).toBeUndefined();
    expect(row.matchIssue).not.toBe('');
  });

  it.each([
    { label: '学号', number: '999' },
    { label: '考号', number: '9001' },
    { label: '准考证号', number: '8001' }
  ])('填写$label后号码不符，不能仅因姓名唯一就自动回退', ({ label, number }) => {
    const row = matchScores(parseScoreMatrix([
      ['姓名', label, '数学'], ['张三', number, 90]
    ]), roster)[0];
    expect(row.student).toBeUndefined();
    expect(row.matchIssue).not.toBe('');
  });

  it('名单学生未填学号时，不用成绩中的陌生号码自动关联', () => {
    const row = match('张三', '001', [student('s1', { name: '张三', studentNo: '' })]);
    expect(row.student).toBeUndefined();
    expect(row.matchIssue).not.toBe('');
  });

  it('学号属于另一人时阻止导入，不改为学号所属者或同名者', () => {
    const row = match('李四', '001');
    expect(row.student).toBeUndefined();
    expect(row.matchIssue).toContain('姓名');
  });

  it('学号匹配但姓名未出现在名单中时也阻止导入', () => {
    const row = match('王五', '001');
    expect(row.student).toBeUndefined();
    expect(row.matchIssue).toContain('姓名');
  });

  it('重复学号不能用姓名消除歧义', () => {
    const row = match('张三', '001', [
      student('s1', { name: '张三', studentNo: '001' }),
      student('s2', { name: '李四', studentNo: '001' })
    ]);
    expect(row.student).toBeUndefined();
    expect(row.matchIssue).toMatch(/重复|歧义/);
  });

  it('无学号时只接受规范化后唯一的姓名', () => {
    const unique = match('张三', '');
    expect(unique.student?.id).toBe('s1');
    expect(unique.matchIssue).toBe('');
    const ambiguous = match('张三', '', [
      student('s1', { name: '张三', studentNo: '001' }),
      student('s2', { name: '张 三', studentNo: '002' })
    ]);
    expect(ambiguous.student).toBeUndefined();
    expect(ambiguous.matchIssue).toMatch(/重名|歧义|多个/);
  });

  it('重名学生仍可以用唯一学号和一致姓名定位', () => {
    const row = match('张三', '002', [
      student('s1', { name: '张三', studentNo: '001' }),
      student('s2', { name: '张 三', studentNo: '002' })
    ]);
    expect(row.student?.id).toBe('s2');
    expect(row.matchIssue).toBe('');
  });

  it('空名单和空身份分别返回提示，不能形成可导入匹配', () => {
    const emptyRoster = match('张三', '001', []);
    expect(emptyRoster.student).toBeUndefined();
    expect(emptyRoster.matchIssue).toMatch(/名单|学生/);
    const emptyIdentity = match('', '');
    expect(emptyIdentity.student).toBeUndefined();
    expect(emptyIdentity.matchIssue).toMatch(/姓名|学号/);
  });

  it('没有同名学生时保持未匹配，不用相近姓名猜测', () => {
    const row = match('张山', '');
    expect(row.student).toBeUndefined();
    expect(row.matchIssue).not.toBe('');
  });

  it('身份可以匹配时也保留原有成绩解析错误', () => {
    const parsed = parseScoreMatrix([['姓名', '学号', '数学'], ['张三', '001', '待补']]);
    const row = matchScores(parsed, roster)[0];
    expect(parsed[0].issue).toBe('成绩不是数字');
    expect(row.matchIssue).toBe(parsed[0].issue);
  });
});
