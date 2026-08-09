import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { IconChevronRight, IconDownload, IconFileImport, IconPlus, IconPrinter, IconTrash, IconTrendingUp } from '@tabler/icons-react';
import { useApp } from '../../app/AppContext';
import { downloadBlob } from '../../backup/backupService';
import { localRepository, type BatchMutation } from '../../data/localRepository';
import type { ExamData, QuestionScoreData, ScoreData, StudentData, WorkbenchRecord } from '../../domain/types';
import { competitionRanks, scoreSummary } from '../../domain/statistics';
import { useClassRecords, useRecords } from '../../hooks/useRecords';
import { Field, FormActions, SelectInput, TextInput } from '../../ui/Form';
import { Modal } from '../../ui/Modal';
import { EmptyState } from '../../ui/States';
import { parseScoreMatrix, safeFileName, totalDistribution, totalRows, type ParsedScoreRow, type SheetMatrix } from './studentDomain';
import { SubjectDetail } from './SubjectDetail';

interface MatchedScore extends ParsedScoreRow { student?: WorkbenchRecord<StudentData>; matchIssue: string }

function matchScores(rows: ParsedScoreRow[], students: WorkbenchRecord<StudentData>[]) {
  return rows.map((row): MatchedScore => {
    const byNo = row.studentNo ? students.filter((student) => student.data.studentNo === row.studentNo) : [];
    const byName = students.filter((student) => student.data.name === row.name);
    const student = byNo.length === 1 ? byNo[0] : !row.studentNo && byName.length === 1 ? byName[0] : undefined;
    const matchIssue = row.issue || (!student ? (byNo.length > 1 || byName.length > 1 ? '学生身份有歧义' : '未匹配学生') : '');
    return { ...row, student, matchIssue };
  });
}

function ScoreImport({ exam, students, existingScores, open, onClose }: {
  exam: WorkbenchRecord<ExamData>;
  students: WorkbenchRecord<StudentData>[];
  existingScores: WorkbenchRecord<ScoreData>[];
  open: boolean;
  onClose: () => void;
}) {
  const { userId, deviceId, notify } = useApp();
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<Record<string, SheetMatrix>>({});
  const [sheetName, setSheetName] = useState('');
  const [preview, setPreview] = useState<MatchedScore[]>([]);
  const [mode, setMode] = useState<'update' | 'fill'>('update');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function parse(matrix: SheetMatrix) {
    const parsed = matchScores(parseScoreMatrix(matrix), students);
    setPreview(parsed);
  }

  async function load(file: File) {
    setBusy(true); setError(''); setPreview([]);
    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
      const next = Object.fromEntries(workbook.SheetNames.map((name) => [name, XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '', raw: false }) as SheetMatrix]));
      const first = workbook.SheetNames[0];
      if (!first) throw new Error('成绩文件中没有工作表');
      setFileName(file.name); setSheets(next); setSheetName(first); parse(next[first]);
    } catch (caught) { setError(caught instanceof Error ? caught.message : '无法读取成绩文件'); }
    finally { setBusy(false); }
  }

  const valid = preview.filter((row) => !row.matchIssue && row.student);
  const subjects = [...new Set(valid.map((row) => row.subject))];
  const studentCount = new Set(valid.map((row) => row.student?.id)).size;
  const totals = students.map((student) => valid.filter((row) => row.student?.id === student.id && !row.absent && row.rawScore !== null).reduce((sum, row) => sum + (row.rawScore ?? 0), 0)).filter((value) => value > 0);

  async function confirm() {
    if (!valid.length) return setError('没有可以导入的有效成绩');
    setBusy(true); setError('');
    try {
      const mutations: BatchMutation<ScoreData>[] = [];
      for (const row of valid) {
        const existing = existingScores.find((score) => score.data.examId === exam.id && score.data.studentId === row.student!.id && score.data.subject === row.subject);
        const next: ScoreData = {
          examId: exam.id, studentId: row.student!.id, subject: row.subject, rawScore: row.rawScore,
          scaledScore: row.scaledScore, absent: row.absent, classRank: row.classRank, gradeRank: row.gradeRank,
          districtRank: row.districtRank, cityRank: row.cityRank, jointRank: row.jointRank
        };
        if (!existing) mutations.push({ kind: 'create', data: next });
        else if (mode === 'fill') {
          const fill = Object.fromEntries(Object.entries(next).map(([key, value]) => [key, existing.data[key as keyof ScoreData] ?? value])) as unknown as ScoreData;
          mutations.push({ kind: 'update', id: existing.id, data: fill });
        } else mutations.push({ kind: 'update', id: existing.id, data: next });
      }
      await localRepository.batchMutate(userId, deviceId, 'score', mutations);
      await localRepository.update<ExamData>(exam.id, { subjects: [...new Set([...exam.data.subjects, ...subjects])] });
      notify(`已导入 ${valid.length} 条成绩，涉及 ${studentCount} 名学生和 ${subjects.length} 个科目`, 'success');
      onClose();
    } catch (caught) { setError(caught instanceof Error ? caught.message : '成绩导入失败，已回滚'); }
    finally { setBusy(false); }
  }

  return <Modal open={open} title={`确认导入成绩 · ${exam.data.name}`} onClose={onClose} wide><div className="stack-form">
    <Field label="选择 .xlsx、.xls 或 .csv" hint="支持长表、每科一列的宽表和常见双层表头；0分有效，空白为缺失，“缺考”不会进入统计。" error={error}><input className="input" type="file" accept=".xlsx,.xls,.csv" onChange={(event) => event.target.files?.[0] && void load(event.target.files[0])} /></Field>
    {busy && !preview.length && <div className="inline-loading"><span />正在读取成绩单…</div>}
    {preview.length > 0 && <>
      <div className="import-file-card"><IconFileImport size={24} /><div><strong>{fileName}</strong><p>{exam.data.name} · {exam.data.date}</p></div><Field label="工作表"><SelectInput value={sheetName} onChange={(event) => { setSheetName(event.target.value); try { parse(sheets[event.target.value]); setError(''); } catch (caught) { setError(caught instanceof Error ? caught.message : '工作表无法识别'); } }}>{Object.keys(sheets).map((name) => <option key={name}>{name}</option>)}</SelectInput></Field></div>
      <section className="import-summary-grid"><div><span>学生</span><strong>{studentCount}</strong></div><div><span>科目</span><strong>{subjects.length}</strong></div><div><span>有效记录</span><strong>{valid.length}</strong></div><div className={preview.length - valid.length ? 'danger' : ''}><span>错误/未匹配</span><strong>{preview.length - valid.length}</strong></div><div><span>班均总分</span><strong>{totals.length ? (totals.reduce((sum, value) => sum + value, 0) / totals.length).toFixed(1) : '-'}</strong></div><div><span>缺少年级排名</span><strong>{valid.filter((row) => row.gradeRank === null).length}</strong></div></section>
      {existingScores.some((score) => score.data.examId === exam.id) && <Field label="重复成绩处理"><SelectInput value={mode} onChange={(event) => setMode(event.target.value as 'update' | 'fill')}><option value="update">更新同一学生、同一科目的已有成绩</option><option value="fill">只填补已有记录中的空值</option></SelectInput></Field>}
      <div className="table-scroll import-preview"><table className="data-table"><thead><tr><th>行</th><th>学生</th><th>学号</th><th>科目</th><th>原始分</th><th>赋分</th><th>校验</th></tr></thead><tbody>{preview.slice(0, 160).map((row, index) => <tr key={`${row.rowNumber}-${row.subject}-${index}`} className={row.matchIssue ? 'row-error' : ''}><td>{row.rowNumber}</td><td>{(row.student?.data.name ?? row.name) || '未知'}</td><td>{row.studentNo || '未提供'}</td><td>{row.subject}</td><td>{row.absent ? '缺考' : row.rawScore ?? '缺失'}</td><td>{row.scaledScore ?? '-'}</td><td>{row.matchIssue || '通过'}</td></tr>)}</tbody></table></div>
      <FormActions><button className="button secondary" onClick={onClose}>取消</button><button className="button primary" disabled={busy || !valid.length} onClick={() => void confirm()}>{busy ? '导入中…' : '确认导入'}</button></FormActions>
    </>}
  </div></Modal>;
}

function QuestionScoreImport({ exam, students, open, onClose }: { exam: WorkbenchRecord<ExamData>; students: WorkbenchRecord<StudentData>[]; open: boolean; onClose: () => void }) {
  const { userId, deviceId, notify } = useApp();
  const [preview, setPreview] = useState<Array<{ row: number; student?: WorkbenchRecord<StudentData>; questionNo: string; score: number; maxScore: number; knowledgePoint: string; issue: string }>>([]);
  const [error, setError] = useState('');
  async function load(file: File) {
    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[workbook.SheetNames[0]], { defval: '' });
      if (!rows.length) return setError('文件中没有可读取的数据行');
      const keys = Object.keys(rows[0]); const find = (pattern: RegExp) => keys.find((key) => pattern.test(key)) ?? '';
      const nameKey = find(/姓名/); const noKey = find(/学号/); const questionKey = find(/题号|小题/); const scoreKey = find(/^得分$|小题得分/); const maxKey = find(/满分|分值/); const knowledgeKey = find(/知识点/);
      setPreview(rows.map((row, index) => {
        const name = String(row[nameKey] ?? '').trim(); const no = String(row[noKey] ?? '').trim();
        const candidates = students.filter((item) => (no ? item.data.studentNo === no : item.data.name === name));
        const student = candidates.length === 1 ? candidates[0] : undefined;
        const questionNo = String(row[questionKey] ?? '').trim(); const score = Number(row[scoreKey]); const maxScore = Number(row[maxKey]);
        const issue = !student ? '未知或重名学生' : !questionNo ? '题号为空' : !Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0 || score < 0 || score > maxScore ? '得分或满分无效' : '';
        return { row: index + 2, student, questionNo, score, maxScore, knowledgePoint: String(row[knowledgeKey] ?? '').trim(), issue };
      })); setError('');
    } catch { setError('无法读取小题文件，请检查表头与格式'); }
  }
  async function confirm() {
    const mutations: BatchMutation<QuestionScoreData>[] = preview.filter((item) => !item.issue && item.student).map((item) => ({ kind: 'create', data: { examId: exam.id, studentId: item.student!.id, questionNo: item.questionNo, score: item.score, maxScore: item.maxScore, knowledgePoint: item.knowledgePoint || undefined } }));
    await localRepository.batchMutate(userId, deviceId, 'questionScore', mutations); notify(`已导入 ${mutations.length} 条小题成绩`, 'success'); onClose();
  }
  return <Modal open={open} title={`导入小题 · ${exam.data.name}`} onClose={onClose} wide><div className="stack-form"><Field label="选择 .xlsx、.xls 或 .csv" error={error} hint="表头需包含姓名或学号、题号、得分、满分；知识点可选。"><input className="input" type="file" accept=".xlsx,.xls,.csv" onChange={(event) => event.target.files?.[0] && void load(event.target.files[0])} /></Field>{preview.length > 0 && <><div className="import-summary"><span>可导入 {preview.filter((item) => !item.issue).length}</span><span className="danger-text">错误 {preview.filter((item) => item.issue).length}</span></div><div className="table-scroll"><table className="data-table"><thead><tr><th>行</th><th>学生</th><th>题号</th><th>得分</th><th>满分</th><th>知识点</th><th>校验</th></tr></thead><tbody>{preview.slice(0, 120).map((item, index) => <tr key={`${item.row}-${index}`} className={item.issue ? 'row-error' : ''}><td>{item.row}</td><td>{item.student?.data.name ?? '未知'}</td><td>{item.questionNo}</td><td>{item.score}</td><td>{item.maxScore}</td><td>{item.knowledgePoint || '-'}</td><td>{item.issue || '通过'}</td></tr>)}</tbody></table></div><FormActions><button className="button secondary" onClick={onClose}>取消</button><button className="button primary" disabled={!preview.some((item) => !item.issue)} onClick={() => void confirm()}>确认导入</button></FormActions></>}</div></Modal>;
}

export function ExamsPanel({ students, classId, className, onBack }: { students: WorkbenchRecord<StudentData>[]; classId: string; className: string; onBack: () => void }) {
  const { userId, deviceId, notify } = useApp();
  const { records: allExams } = useClassRecords<ExamData>('exam');
  const { records: scores } = useRecords<ScoreData>('score');
  const { records: questionScores } = useRecords<QuestionScoreData>('questionScore');
  const exams = useMemo(() => allExams.filter((exam) => exam.data.classId === classId).sort((a, b) => b.data.date.localeCompare(a.data.date)), [allExams, classId]);
  const [selectedId, setSelectedId] = useState('');
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importingQuestions, setImportingQuestions] = useState(false);
  const [detailTab, setDetailTab] = useState<'overview' | 'ranking' | 'trend' | 'question'>('overview');
  const [selectedSubject, setSelectedSubject] = useState('');
  const [trendStudentId, setTrendStudentId] = useState(students[0]?.id ?? '');
  const [name, setName] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [lineName, setLineName] = useState('本科线');
  const [lineValue, setLineValue] = useState('');
  const [lineRange, setLineRange] = useState(10);
  useEffect(() => { if (!selectedId && exams[0]) setSelectedId(exams[0].id); }, [exams, selectedId]);
  const selected = exams.find((exam) => exam.id === selectedId) ?? exams[0];
  const examScores = selected ? scores.filter((score) => score.data.examId === selected.id) : [];
  const subjects = [...new Set(examScores.map((score) => score.data.subject))];
  const totals = selected ? totalRows(students, scores, selected.id) : [];
  const totalRanks = competitionRanks(totals.map((item) => item.total));
  const totalSummary = scoreSummary(totals.map((item) => ({ examId: '', studentId: item.student.id, subject: '总分', rawScore: item.total, scaledScore: null, absent: false })));
  const distribution = totalDistribution(totals.map((item) => item.total ?? 0));
  const maxDistribution = Math.max(1, ...distribution.map((item) => item.count));
  const chronological = [...exams].sort((a, b) => a.data.date.localeCompare(b.data.date));
  const previous = selected ? chronological.filter((exam) => exam.data.date < selected.data.date).at(-1) : undefined;
  const previousTotals = previous ? totalRows(students, scores, previous.id) : [];
  const previousRanks = competitionRanks(previousTotals.map((item) => item.total));
  const changes = totals.map((item, index) => {
    const oldIndex = previousTotals.findIndex((row) => row.student.id === item.student.id);
    return { ...item, rank: totalRanks[index], previousRank: oldIndex >= 0 ? previousRanks[oldIndex] : null, change: oldIndex >= 0 && totalRanks[index] && previousRanks[oldIndex] ? (previousRanks[oldIndex] as number) - (totalRanks[index] as number) : null };
  }).filter((item) => item.change !== null).sort((a, b) => (b.change ?? 0) - (a.change ?? 0));
  const trendRows = chronological.map((exam) => {
    const rows = scores.filter((score) => score.data.examId === exam.id && score.data.studentId === trendStudentId && !score.data.absent && score.data.rawScore !== null);
    return { exam, total: rows.reduce((sum, score) => sum + (score.data.rawScore ?? 0), 0), count: rows.length };
  }).filter((item) => item.count);
  const examQuestions = selected ? questionScores.filter((item) => item.data.examId === selected.id) : [];
  const questionSummary = [...new Set(examQuestions.map((item) => item.data.questionNo))].map((questionNo) => {
    const rows = examQuestions.filter((item) => item.data.questionNo === questionNo); const rate = rows.reduce((sum, item) => sum + item.data.score / item.data.maxScore, 0) / rows.length; const fullRate = rows.filter((item) => item.data.score === item.data.maxScore).length / rows.length;
    return { questionNo, rate, fullRate, lossRate: 1 - rate, knowledgePoint: rows.find((item) => item.data.knowledgePoint)?.data.knowledgePoint ?? '-' };
  }).sort((a, b) => a.rate - b.rate);
  const activeLine = selected?.data.scoreLines?.[0];
  const critical = activeLine ? totals.filter((item) => item.total !== null && item.total < activeLine.value && item.total >= activeLine.value - lineRange) : [];

  async function addExam(event: FormEvent) {
    event.preventDefault(); if (!name.trim()) return;
    const record = await localRepository.create<ExamData>(userId, deviceId, 'exam', { classId, name: name.trim(), date, subjects: [], tieRule: 'competition' });
    setSelectedId(record.id); setAdding(false); setName(''); notify('考试已保存到本机', 'success');
  }
  async function saveLine() {
    if (!selected || !lineName.trim() || !Number.isFinite(Number(lineValue))) return;
    await localRepository.update<ExamData>(selected.id, { scoreLines: [{ name: lineName.trim(), value: Number(lineValue) }] }); notify('分数线已保存', 'success');
  }
  async function downloadTemplate() {
    const XLSX = await import('xlsx'); const headers = ['姓名', '学号', '语文', '数学', '英语', '班级排名', '年级排名'];
    const sheet = XLSX.utils.aoa_to_sheet([headers, ['示例学生', '2026001', 108, 112, 106, 12, 156]]); const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, '成绩');
    downloadBlob(new Blob([XLSX.write(book, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${safeFileName(className)}-标准成绩模板.xlsx`);
  }
  async function exportHistory() {
    const XLSX = await import('xlsx');
    const comparison = students.map((student) => {
      const row: Record<string, string | number> = { 姓名: student.data.name, 学号: student.data.studentNo || '' };
      chronological.forEach((exam) => { const values = scores.filter((score) => score.data.examId === exam.id && score.data.studentId === student.id && !score.data.absent && score.data.rawScore !== null); row[`${exam.data.name}总分`] = values.length ? values.reduce((sum, item) => sum + (item.data.rawScore ?? 0), 0) : ''; });
      return row;
    });
    const details = scores.filter((score) => chronological.some((exam) => exam.id === score.data.examId)).map((score) => ({ 考试: chronological.find((exam) => exam.id === score.data.examId)?.data.name ?? '', 日期: chronological.find((exam) => exam.id === score.data.examId)?.data.date ?? '', 姓名: students.find((student) => student.id === score.data.studentId)?.data.name ?? '已删除学生', 学号: students.find((student) => student.id === score.data.studentId)?.data.studentNo ?? '', 科目: score.data.subject, 原始分: score.data.absent ? '缺考' : score.data.rawScore ?? '', 赋分: score.data.scaledScore ?? '', 班级排名: score.data.classRank ?? '', 年级排名: score.data.gradeRank ?? '' }));
    const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(comparison), '全班横向对比'); XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(details), '学生历次明细');
    downloadBlob(new Blob([XLSX.write(book, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${safeFileName(className)}-历次成绩-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  if (selected && selectedSubject) return <SubjectDetail subject={selectedSubject} exam={selected} exams={exams} students={students} scores={scores} onBack={() => setSelectedSubject('')} />;

  return <div className="student-tool-page exams-page">
    <header className="tool-page-header no-print"><button className="button secondary compact" onClick={onBack}>返回学生</button><div><h1>考试与成绩</h1><p>名单、解析、统计和导出均在本机完成。</p></div><div className="row-actions"><button className="button secondary" onClick={() => void downloadTemplate()}><IconDownload size={17} />标准模板</button><button className="button secondary" onClick={() => void exportHistory()}><IconTrendingUp size={17} />全班进退表</button><button className="button primary" onClick={() => setAdding(true)}><IconPlus size={17} />新增考试</button></div></header>
    <div className="exam-layout">
      <aside className="exam-list surface"><div className="section-header"><h2>考试记录</h2><span>{exams.length} 次</span></div>{exams.map((exam) => { const rows = totalRows(students, scores, exam.id); const average = rows.length ? rows.reduce((sum, row) => sum + (row.total ?? 0), 0) / rows.length : null; return <button key={exam.id} className={selected?.id === exam.id ? 'selected' : ''} onClick={() => { setSelectedId(exam.id); setSelectedSubject(''); }}><strong>{exam.data.name}</strong><span>{exam.data.date} · {rows.length} 人{average !== null ? ` · 班均 ${average.toFixed(1)}` : ''}</span></button>; })}{!exams.length && <EmptyState title="还没有考试" detail="先建立考试，再导入成绩单。" />}</aside>
      <section className="exam-detail surface print-surface">{selected ? <>
        <div className="section-header"><div><h2>{selected.data.name}</h2><p>{selected.data.date} · 原始总分 · 同分使用竞赛排名</p></div><div className="row-actions no-print"><button className="button secondary" onClick={() => detailTab === 'question' ? setImportingQuestions(true) : setImporting(true)}><IconFileImport size={17} />{detailTab === 'question' ? '导入小题' : '导入成绩'}</button><button className="button secondary" onClick={() => window.print()}><IconPrinter size={17} />打印/PDF</button><button className="icon-button danger" onClick={() => window.confirm('考试将移入最近删除，成绩不会被静默永久删除。是否继续？') && void localRepository.softDelete(selected.id)} aria-label="删除考试"><IconTrash size={18} /></button></div></div>
        <div className="segmented compact no-print" role="tablist">{([['overview','班级分析'],['ranking','排名'],['trend','历次趋势'],['question','小题分析']] as const).map(([key, label]) => <button key={key} className={detailTab === key ? 'active' : ''} onClick={() => setDetailTab(key)}>{label}</button>)}</div>
        {detailTab === 'overview' && <div className="exam-analysis"><section className="exam-metrics"><div><span>参考人数</span><strong>{totalSummary.count}</strong></div><div><span>平均分</span><strong>{totalSummary.average?.toFixed(1) ?? '-'}</strong></div><div><span>最高 / 最低</span><strong>{totalSummary.highest ?? '-'} / {totalSummary.lowest ?? '-'}</strong></div><div><span>中位数</span><strong>{totalSummary.median ?? '-'}</strong></div></section>{subjects.length ? <><section className="subject-stats"><div className="section-header"><div><h3>各科班均</h3><p>点击学科查看每名学生成绩、排名和进退。</p></div></div>{subjects.map((subject) => { const summary = scoreSummary(examScores.filter((score) => score.data.subject === subject).map((score) => score.data)); const scale = summary.highest ? Math.min(100, ((summary.average ?? 0) / summary.highest) * 100) : 0; return <button className="subject-stat-card" key={subject} onClick={() => setSelectedSubject(subject)}><div><strong>{subject}</strong><span>{summary.count} 人 · 查看全班明细</span></div><div className="subject-bar" title="条形按本次该科最高分缩放"><i style={{ width: `${scale}%` }} /></div><dl><div><dt>平均</dt><dd>{summary.average?.toFixed(1) ?? '-'}</dd></div><div><dt>最高</dt><dd>{summary.highest ?? '-'}</dd></div><div><dt>最低</dt><dd>{summary.lowest ?? '-'}</dd></div><div><dt>中位</dt><dd>{summary.median ?? '-'}</dd></div></dl><IconChevronRight size={20} /></button>; })}<small className="subject-scale-note">条形仅按本次该科最高分缩放；未设置满分时不把原始分当百分比。</small></section><section className="distribution-card"><h3>原始总分分布</h3><div className="distribution-chart">{distribution.map((item) => <div key={item.start}><span>{item.count}</span><i style={{ height: `${Math.max(8, item.count / maxDistribution * 100)}%` }} /><small>{item.label}</small></div>)}</div></section><section className="score-line-card"><div className="section-header"><div><h3>分数线与临界生</h3><p>临界范围默认取分数线下方 {lineRange} 分。</p></div></div><div className="form-grid three no-print"><Field label="分数线名称"><TextInput value={lineName} onChange={(event) => setLineName(event.target.value)} /></Field><Field label="分数线"><TextInput type="number" value={lineValue} onChange={(event) => setLineValue(event.target.value)} placeholder={activeLine ? String(activeLine.value) : '例如 630'} /></Field><Field label="下浮范围"><TextInput type="number" min={1} value={lineRange} onChange={(event) => setLineRange(Math.max(1, Number(event.target.value) || 10))} /></Field><button className="button secondary" onClick={() => void saveLine()}>保存分数线</button></div>{activeLine ? <div className="critical-list"><strong>{activeLine.name} {activeLine.value} 分 · 临界 {critical.length} 人</strong><div className="member-chips">{critical.map((item) => <span key={item.student.id}>{item.student.data.name} {item.total}</span>)}</div></div> : <p className="muted">添加分数线后自动列出临界学生。</p>}</section><section className="rank-change-card"><h3>班级总分名次变化</h3>{previous ? <><p className="muted">对比 {previous.data.name}。仅比较两次都有有效成绩的学生。</p><div className="rank-change-columns"><div><strong>进步</strong>{changes.filter((item) => (item.change ?? 0) > 0).slice(0, 8).map((item) => <span key={item.student.id}>{item.student.data.name}<b>↑{item.change}</b></span>)}</div><div><strong>需关注</strong>{changes.filter((item) => (item.change ?? 0) < 0).slice(-8).reverse().map((item) => <span key={item.student.id}>{item.student.data.name}<b>↓{Math.abs(item.change ?? 0)}</b></span>)}</div></div></> : <p className="muted">至少两次考试后显示进退变化。</p>}</section></> : <EmptyState title="还没有考试成绩" detail="导入成绩后会计算班级统计、分布、临界生和名次变化。" />}</div>}
        {detailTab === 'ranking' && (totals.length ? <div className="table-scroll"><table className="data-table"><thead><tr><th>班级排名</th><th>学生</th><th>学号</th><th>有效科目</th><th>原始总分</th><th>年级排名</th></tr></thead><tbody>{totals.map((item, index) => { const rankRow = examScores.find((score) => score.data.studentId === item.student.id && score.data.gradeRank); return <tr key={item.student.id}><td>{totalRanks[index]}</td><td>{item.student.data.name}</td><td>{item.student.data.studentNo || '-'}</td><td>{item.count}</td><td>{item.total}</td><td>{rankRow?.data.gradeRank ?? '-'}</td></tr>; })}</tbody></table></div> : <EmptyState title="暂无排名" detail="导入有效成绩后生成竞赛排名。" />)}
        {detailTab === 'trend' && <div className="stack-form"><section className="data-quality"><h3>数据质量</h3><span>考试 {exams.length} 次</span><span>学生 {students.length} 人</span><span>可比较 {changes.length} 人</span><span>缺少上次数据 {Math.max(0, students.length - changes.length)} 人</span><span>缺少年级排名 {examScores.filter((score) => score.data.gradeRank == null).length} 条</span></section><Field label="选择学生"><SelectInput value={trendStudentId} onChange={(event) => setTrendStudentId(event.target.value)}>{students.map((student) => <option key={student.id} value={student.id}>{student.data.name}（{student.data.studentNo || '无学号'}）</option>)}</SelectInput></Field>{trendRows.length ? <div className="trend-timeline">{trendRows.map((item, index) => { const previousRow = trendRows[index - 1]; const delta = previousRow ? item.total - previousRow.total : null; return <article key={item.exam.id}><time>{item.exam.data.date}</time><div><strong>{item.exam.data.name}</strong><p>原始总分 {item.total} · {item.count} 个有效科目</p></div>{delta !== null && <b className={delta >= 0 ? 'up' : 'down'}>{delta >= 0 ? '+' : ''}{delta}</b>}</article>; })}</div> : <EmptyState title="暂无趋势" detail="选择有多场考试成绩的学生后查看历次总分。" />}</div>}
        {detailTab === 'question' && (questionSummary.length ? <><p className="muted">按平均得分率从低到高排列，前列可作为重点讲评题目。</p><div className="table-scroll"><table className="data-table"><thead><tr><th>题号</th><th>知识点</th><th>平均得分率</th><th>满分率</th><th>失分率</th></tr></thead><tbody>{questionSummary.map((item) => <tr key={item.questionNo}><td>{item.questionNo}</td><td>{item.knowledgePoint}</td><td>{(item.rate * 100).toFixed(1)}%</td><td>{(item.fullRate * 100).toFixed(1)}%</td><td>{(item.lossRate * 100).toFixed(1)}%</td></tr>)}</tbody></table></div></> : <EmptyState title="还没有小题数据" detail="导入题号、得分、满分和知识点后生成重点讲评顺序。" />)}
      </> : <EmptyState title="还没有考试" detail="先建立考试，再导入成绩。" />}</section>
    </div>
    <Modal open={adding} title="新增考试" onClose={() => setAdding(false)}><form className="stack-form" onSubmit={addExam}><Field label="考试名称"><TextInput required value={name} onChange={(event) => setName(event.target.value)} /></Field><Field label="考试日期"><TextInput type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field><FormActions><button className="button secondary" type="button" onClick={() => setAdding(false)}>取消</button><button className="button primary">保存并继续</button></FormActions></form></Modal>
    {selected && <ScoreImport exam={selected} students={students} existingScores={scores} open={importing} onClose={() => setImporting(false)} />}
    {selected && <QuestionScoreImport exam={selected} students={students} open={importingQuestions} onClose={() => setImportingQuestions(false)} />}
  </div>;
}
