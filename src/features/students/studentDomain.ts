import { pinyin } from 'pinyin-pro';
import type { ScoreData, StudentData, WorkbenchRecord } from '../../domain/types';

export type SheetCell = string | number | boolean | Date | null | undefined;
export type SheetMatrix = SheetCell[][];

export interface ParsedRosterRow {
  rowNumber: number;
  name: string;
  studentNo: string;
  gender: string;
  ethnicity: string;
  birthDate: string;
  residence: string;
  address: string;
  group: string;
  seat: string;
  role: string;
  guardian: string;
  guardianPhone: string;
}

export interface RosterPlanRow extends ParsedRosterRow {
  action: 'new' | 'update' | 'conflict' | 'invalid' | 'ignore';
  reason: string;
  existingId?: string;
  changes: string[];
}

export interface ParsedScoreRow {
  rowNumber: number;
  name: string;
  studentNo: string;
  studentNoLabel?: string;
  subject: string;
  rawScore: number | null;
  scaledScore: number | null;
  absent: boolean;
  classRank: number | null;
  gradeRank: number | null;
  districtRank: number | null;
  cityRank: number | null;
  jointRank: number | null;
  issue: string;
}

export interface MatchedScore extends ParsedScoreRow {
  student?: WorkbenchRecord<StudentData>;
  matchIssue: string;
}

const aliases = {
  name: /^(姓名|学生姓名|名字)$/,
  studentNo: /^(学号|学生学号|编号|考号|准考证号)$/,
  gender: /^(性别)$/,
  ethnicity: /^(民族)$/,
  birthDate: /^(生日|出生日期)$/,
  residence: /^(住校状态|住宿状态|住宿|住校\/走读)$/,
  address: /^(家庭住址|家庭地址|地址)$/,
  group: /^(小组|分组|组别)$/,
  seat: /^(座位|座位号)$/,
  role: /^(班级角色|班级职务|职务)$/,
  guardian: /^(监护人|家长姓名|联系人)$/,
  guardianPhone: /^(联系电话|监护人电话|家长电话|手机号)$/,
  subject: /^(科目|学科)$/,
  rawScore: /^(原始分|成绩|分数|得分)$/,
  scaledScore: /^(赋分|等级赋分)$/,
  classRank: /^(班级排名|班排|班名次)$/,
  gradeRank: /^(年级排名|年排|年级名次)$/,
  districtRank: /^(区县排名|区排名|区县名次)$/,
  cityRank: /^(市排名|市排|市名次)$/,
  jointRank: /^(联考排名|联考排|联考名次)$/
} as const;

function text(value: SheetCell) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function normalizedHeader(value: SheetCell) {
  return text(value).replace(/[：:（）()\[\]【】\s]/g, '');
}

function findKey(headers: string[], pattern: RegExp) {
  return headers.find((header) => pattern.test(normalizedHeader(header))) ?? '';
}

function uniqueHeaders(headers: string[]) {
  const seen = new Map<string, number>();
  return headers.map((header, index) => {
    const base = header || `未命名列${index + 1}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count ? `${base}#${count + 1}` : base;
  });
}

function dateValue(value: string) {
  if (!value) return '';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString().slice(0, 10);
}

function numeric(value: SheetCell) {
  const raw = text(value);
  if (!raw) return null;
  const parsed = Number(raw.replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function studentMatches(record: WorkbenchRecord<StudentData>, query: string) {
  const value = query.trim().toLowerCase().replace(/\s+/g, '');
  if (!value) return true;
  return [record.data.name, record.data.studentNo, record.data.pinyin, record.data.initials]
    .some((item) => (item ?? '').toLowerCase().replace(/\s+/g, '').includes(value));
}

export function studentInitial(student: WorkbenchRecord<StudentData>) {
  const initial = (student.data.initials || pinyin(student.data.name, { toneType: 'none', pattern: 'first', type: 'array' }).join(''))[0];
  return initial ? initial.toUpperCase() : '#';
}

export function groupedStudents(students: WorkbenchRecord<StudentData>[]) {
  const groups = new Map<string, WorkbenchRecord<StudentData>[]>();
  [...students]
    .sort((a, b) => (a.data.pinyin || a.data.name).localeCompare(b.data.pinyin || b.data.name, 'zh-CN'))
    .forEach((student) => {
      const key = studentInitial(student);
      groups.set(key, [...(groups.get(key) ?? []), student]);
    });
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function rosterHeaderIndex(matrix: SheetMatrix) {
  let best = { index: -1, score: 0 };
  matrix.slice(0, 12).forEach((row, index) => {
    const headers = row.map(normalizedHeader);
    const score = Object.values(aliases).slice(0, 12).filter((pattern) => headers.some((header) => pattern.test(header))).length;
    if (score > best.score) best = { index, score };
  });
  return best.score > 0 ? best.index : -1;
}

export function parseRosterMatrix(matrix: SheetMatrix) {
  const headerIndex = rosterHeaderIndex(matrix);
  if (headerIndex < 0) throw new Error('没有识别到姓名、学号等名单表头');
  const headers = uniqueHeaders(matrix[headerIndex].map(text));
  const field = (pattern: RegExp) => findKey(headers, pattern);
  const mapping = {
    name: field(aliases.name), studentNo: field(aliases.studentNo), gender: field(aliases.gender),
    ethnicity: field(aliases.ethnicity), birthDate: field(aliases.birthDate), residence: field(aliases.residence),
    address: field(aliases.address), group: field(aliases.group), seat: field(aliases.seat), role: field(aliases.role),
    guardian: field(aliases.guardian), guardianPhone: field(aliases.guardianPhone)
  };
  if (!mapping.name) throw new Error('没有识别到“姓名”列');
  const rows = matrix.slice(headerIndex + 1).map((cells, offset) => {
    const source = Object.fromEntries(headers.map((header, index) => [header, text(cells[index])])) as Record<string, string>;
    const value = (key: keyof typeof mapping) => mapping[key] ? source[mapping[key]] ?? '' : '';
    return {
      rowNumber: headerIndex + offset + 2,
      name: value('name'), studentNo: value('studentNo'), gender: value('gender'), ethnicity: value('ethnicity'),
      birthDate: dateValue(value('birthDate')), residence: value('residence'), address: value('address'),
      group: value('group'), seat: value('seat'), role: value('role'), guardian: value('guardian'),
      guardianPhone: value('guardianPhone')
    } satisfies ParsedRosterRow;
  }).filter((row) => Object.values(row).some((value) => typeof value === 'string' && value.trim()));
  return { headers, mapping, rows };
}

function rosterData(row: ParsedRosterRow, classId: string, current?: StudentData): StudentData {
  const syllables = pinyin(row.name, { toneType: 'none', type: 'array' });
  const residence = /走读/.test(row.residence) ? '走读' : /住校|住宿/.test(row.residence) ? '住校' : current?.residence ?? '住校';
  const gender = row.gender === '男' || row.gender === '女' ? row.gender : current?.gender ?? '未填写';
  const keep = (incoming: string, existing?: string) => incoming || existing || undefined;
  return {
    ...current,
    classId,
    name: row.name,
    studentNo: row.studentNo || current?.studentNo || '',
    pinyin: syllables.join(''),
    initials: syllables.map((item) => item[0]).join(''),
    gender,
    ethnicity: keep(row.ethnicity, current?.ethnicity),
    birthDate: keep(row.birthDate, current?.birthDate),
    address: keep(row.address, current?.address),
    residence,
    group: keep(row.group, current?.group),
    seat: keep(row.seat, current?.seat),
    role: keep(row.role, current?.role),
    guardian: keep(row.guardian, current?.guardian),
    guardianPhone: keep(row.guardianPhone, current?.guardianPhone)
  };
}

export function planRosterMerge(
  rows: ParsedRosterRow[],
  existing: WorkbenchRecord<StudentData>[],
  classId: string
) {
  const seenNos = new Map<string, number>();
  rows.forEach((row) => row.studentNo && seenNos.set(row.studentNo, (seenNos.get(row.studentNo) ?? 0) + 1));
  return rows.map((row): RosterPlanRow => {
    if (!row.name) return { ...row, action: 'invalid', reason: '姓名为空', changes: [] };
    if (row.studentNo && (seenNos.get(row.studentNo) ?? 0) > 1) return { ...row, action: 'conflict', reason: '文件内学号重复', changes: [] };
    if (row.birthDate && Number.isNaN(new Date(row.birthDate).getTime())) return { ...row, action: 'invalid', reason: '生日格式无法识别', changes: [] };
    if (row.residence && !/住校|住宿|走读/.test(row.residence)) return { ...row, action: 'invalid', reason: '住校状态无法识别', changes: [] };
    const byNo = row.studentNo ? existing.filter((item) => item.data.studentNo === row.studentNo) : [];
    const byName = existing.filter((item) => item.data.name === row.name);
    const match = byNo.length === 1 ? byNo[0] : !row.studentNo && byName.length === 1 ? byName[0] : undefined;
    if (byNo.length > 1 || (!row.studentNo && byName.length > 1) || (row.studentNo && !match && byName.length > 0)) {
      return { ...row, action: 'conflict', reason: '身份存在歧义，请人工处理', changes: [] };
    }
    if (!match) return { ...row, action: 'new', reason: '新增学生', changes: [] };
    const next = rosterData(row, classId, match.data);
    const changes = Object.keys(next).filter((key) => JSON.stringify(next[key as keyof StudentData]) !== JSON.stringify(match.data[key as keyof StudentData]));
    return { ...row, action: changes.length ? 'update' : 'ignore', reason: changes.length ? '合并更新' : '没有变化', existingId: match.id, changes };
  });
}

export function studentDataFromRoster(row: ParsedRosterRow, classId: string, current?: StudentData) {
  return rosterData(row, classId, current);
}

function scoreHeaderIndex(matrix: SheetMatrix) {
  let best = { index: -1, score: 0 };
  matrix.slice(0, 10).forEach((row, index) => {
    const score = row.map(normalizedHeader).filter((header) => aliases.name.test(header) || aliases.studentNo.test(header)).length;
    if (score > best.score) best = { index, score };
  });
  return best.score ? best.index : -1;
}

function scoreHeaders(matrix: SheetMatrix, index: number) {
  const top = matrix[index].map(text);
  let previous = '';
  const filled = top.map((cell) => {
    if (cell) previous = cell;
    return previous;
  });
  const next = matrix[index + 1]?.map(text) ?? [];
  const hasSubheader = next.filter((cell) => /原始分|赋分|班排|年排|排名|成绩|分数/.test(cell)).length >= 2;
  const headers = hasSubheader
    ? filled.map((cell, column) => next[column] && cell !== next[column] ? `${cell}|${next[column]}` : cell || next[column])
    : top;
  return { headers: uniqueHeaders(headers), dataStart: index + (hasSubheader ? 2 : 1) };
}

function headerMatches(header: string, pattern: RegExp) {
  const parts = header.split('|');
  return parts.some((part) => pattern.test(normalizedHeader(part).replace(/#\d+$/, '')));
}

export function parseScoreMatrix(matrix: SheetMatrix): ParsedScoreRow[] {
  const index = scoreHeaderIndex(matrix);
  if (index < 0) throw new Error('没有识别到姓名或学号列');
  const { headers, dataStart } = scoreHeaders(matrix, index);
  const find = (pattern: RegExp) => headers.find((header) => headerMatches(header, pattern)) ?? '';
  const nameKey = find(aliases.name);
  const noKey = find(/^(学号|学生学号)$/) || find(/^编号$/) || find(/^(考号|准考证号)$/);
  const studentNoLabel = noKey.split('|').map((part) => normalizedHeader(part).replace(/#\d+$/, ''))
    .find((part) => aliases.studentNo.test(part));
  const subjectKey = find(aliases.subject);
  const rawKey = find(aliases.rawScore);
  const scaledKey = find(aliases.scaledScore);
  const rankKeys = {
    classRank: find(aliases.classRank), gradeRank: find(aliases.gradeRank), districtRank: find(aliases.districtRank),
    cityRank: find(aliases.cityRank), jointRank: find(aliases.jointRank)
  };
  const sourceRows = matrix.slice(dataStart).map((cells, offset) => ({
    rowNumber: dataStart + offset + 1,
    values: Object.fromEntries(headers.map((header, column) => [header, cells[column]])) as Record<string, SheetCell>
  })).filter(({ values }) => Object.values(values).some((value) => text(value)));
  const make = (rowNumber: number, values: Record<string, SheetCell>, subject: string, rawValue: SheetCell, scaledValue?: SheetCell) => {
    const rawText = text(rawValue);
    const absent = /缺考|缺席/.test(rawText);
    const rawScore = absent || !rawText ? null : numeric(rawValue);
    const scaledScore = scaledValue == null || !text(scaledValue) ? null : numeric(scaledValue);
    const ranks = Object.fromEntries(Object.entries(rankKeys).map(([key, header]) => [key, header ? numeric(values[header]) : null])) as Record<keyof typeof rankKeys, number | null>;
    const invalidRank = Object.values(ranks).some((value) => value !== null && !Number.isFinite(value));
    const issue = !subject ? '科目为空' : (!absent && rawText && !Number.isFinite(rawScore)) ? '成绩不是数字' : scaledScore !== null && !Number.isFinite(scaledScore) ? '赋分不是数字' : invalidRank ? '排名不是数字' : '';
    return {
      rowNumber, name: nameKey ? text(values[nameKey]) : '', studentNo: noKey ? String(values[noKey] ?? '').trim() : '', studentNoLabel, subject,
      rawScore: Number.isFinite(rawScore) ? rawScore : null, scaledScore: Number.isFinite(scaledScore) ? scaledScore : null,
      absent, ...ranks, issue
    } satisfies ParsedScoreRow;
  };
  if (subjectKey && rawKey) {
    return sourceRows.map(({ rowNumber, values }) => make(rowNumber, values, text(values[subjectKey]), values[rawKey], scaledKey ? values[scaledKey] : undefined));
  }
  const ignored = [...Object.values(rankKeys), nameKey, noKey].filter(Boolean);
  const scoreColumns = headers.filter((header) => {
    if (ignored.includes(header) || headerMatches(header, aliases.name) || headerMatches(header, aliases.studentNo)) return false;
    const base = header.split('|')[0];
    return !/总分|总成绩|备注|班级|序号|名次|排名/.test(base) && (header.includes('|') ? /原始分|成绩|分数|得分/.test(header.split('|').at(-1) ?? '') : true);
  });
  if (!scoreColumns.length) throw new Error('没有识别到成绩列；请使用科目+成绩长表，或每科一列的宽表');
  return sourceRows.flatMap(({ rowNumber, values }) => scoreColumns.map((header) => {
    const subject = header.split('|')[0].replace(/#\d+$/, '');
    const scaled = headers.find((candidate) => candidate.startsWith(`${subject}|`) && /赋分/.test(candidate));
    return make(rowNumber, values, subject, values[header], scaled ? values[scaled] : undefined);
  }));
}

export function matchScores(rows: ParsedScoreRow[], students: WorkbenchRecord<StudentData>[]): MatchedScore[] {
  const nameKey = (name: string) => name.replace(/\s+/g, '');
  return rows.map((row) => {
    const name = nameKey(row.name);
    const number = row.studentNo.trim();
    const label = row.studentNoLabel || '学号';
    const byName = name ? students.filter((student) => nameKey(student.data.name) === name) : [];
    const byNo = number ? students.filter((student) => student.data.studentNo.trim() === number) : [];
    let student: WorkbenchRecord<StudentData> | undefined;
    let identityIssue = '';
    if (!students.length) {
      identityIssue = '当前班级没有学生名单，请先导入名单或切换班级';
    } else if (!name && !number) {
      identityIssue = '姓名和学号均为空，请补充学生身份';
    } else if (number) {
      if (byNo.length > 1) {
        identityIssue = `当前班级有重复学号“${number}”，请先核对名单`;
      } else if (byNo.length === 1) {
        if (name && nameKey(byNo[0].data.name) !== name) {
          identityIssue = `姓名与${label}不一致：${label}“${number}”对应“${byNo[0].data.name}”，表内姓名为“${row.name}”`;
        } else student = byNo[0];
      } else if (byName.length === 1) {
        const existingNo = byName[0].data.studentNo.trim();
        if (!existingNo) {
          identityIssue = '同名学生在名单中未填写学号，请补全学号或核对后使用仅姓名的成绩表';
        } else if (/^\d+$/.test(number) && /^\d+$/.test(existingNo)
          && number.replace(/^0+(?=\d)/, '') === existingNo.replace(/^0+(?=\d)/, '')) {
          identityIssue = `${label}前导零不同：表内“${number}”，名单“${existingNo}”，请按名单填写`;
        } else {
          identityIssue = `姓名已找到，但${label}与名单学号不一致（名单：${existingNo}），请核对学号与考号`;
        }
      } else {
        identityIssue = byName.length > 1
          ? `${label}未匹配且姓名有重名，请核对名单学号`
          : `当前班级未找到该${label}，请核对班级及名单号码`;
      }
    } else if (byName.length === 1) {
      student = byName[0];
    } else {
      identityIssue = byName.length > 1
        ? '姓名有重名（忽略空格后），请补充学号'
        : '当前班级未找到该姓名，请核对姓名及班级名单';
    }
    return { ...row, student, matchIssue: [row.issue, identityIssue].filter(Boolean).join('；') };
  });
}

export function totalRows(
  students: WorkbenchRecord<StudentData>[],
  scores: WorkbenchRecord<ScoreData>[],
  examId: string,
  useScaled = false
) {
  return students.map((student) => {
    const rows = scores.filter((score) => score.data.examId === examId && score.data.studentId === student.id && !score.data.absent);
    const values = rows.map((score) => useScaled && score.data.scaledScore !== null ? score.data.scaledScore : score.data.rawScore).filter((value): value is number => value !== null && Number.isFinite(value));
    return { student, total: values.length ? values.reduce((sum, value) => sum + value, 0) : null, count: values.length };
  }).filter((row) => row.total !== null).sort((a, b) => (b.total ?? 0) - (a.total ?? 0));
}

export function totalDistribution(values: number[]) {
  if (!values.length) return [];
  const maximum = Math.max(...values);
  const binSize = maximum > 300 ? 100 : maximum > 120 ? 20 : 10;
  const bins = new Map<number, number>();
  values.forEach((value) => {
    const start = Math.floor(value / binSize) * binSize;
    bins.set(start, (bins.get(start) ?? 0) + 1);
  });
  return [...bins.entries()].sort(([a], [b]) => a - b).map(([start, count]) => ({ start, end: start + binSize, label: `${start}–${start + binSize}`, count }));
}

export function safeFileName(value: string) {
  return value.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
}
