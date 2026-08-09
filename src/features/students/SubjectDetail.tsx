import { useEffect, useMemo, useState } from 'react';
import { IconArrowLeft, IconChevronRight, IconSearch, IconTrendingDown, IconTrendingUp } from '@tabler/icons-react';
import type { ExamData, ScoreData, StudentData, WorkbenchRecord } from '../../domain/types';
import { SelectInput } from '../../ui/Form';
import { Modal } from '../../ui/Modal';
import { EmptyState } from '../../ui/States';
import { studentMatches } from './studentDomain';
import {
  buildSubjectComparison,
  buildSubjectHistory,
  subjectStatusLabel,
  type SubjectComparisonRow,
  type SubjectProgressStatus,
  type SubjectScoreMode
} from './subjectAnalytics';

type Filter = 'all' | 'progress' | 'decline' | 'steady' | 'absent' | 'insufficient';
type Sort = 'rank' | 'score-desc' | 'score-change' | 'rank-change' | 'name';

const STATUS_CLASS: Record<SubjectProgressStatus, string> = {
  progress: 'up',
  'slight-progress': 'up',
  decline: 'down',
  'slight-decline': 'down',
  steady: 'steady',
  first: 'neutral',
  absent: 'absent',
  insufficient: 'neutral'
};

function formatChange(value: number | null, suffix = '') {
  if (value === null) return '-';
  return `${value > 0 ? '+' : ''}${Number.isInteger(value) ? value : value.toFixed(1)}${suffix}`;
}

function isProgress(status: SubjectProgressStatus) {
  return status === 'progress' || status === 'slight-progress';
}

function isDecline(status: SubjectProgressStatus) {
  return status === 'decline' || status === 'slight-decline';
}

function rowMatchesFilter(row: SubjectComparisonRow, filter: Filter) {
  if (filter === 'all') return true;
  if (filter === 'progress') return isProgress(row.status);
  if (filter === 'decline') return isDecline(row.status);
  if (filter === 'steady') return row.status === 'steady';
  if (filter === 'absent') return row.status === 'absent';
  return row.status === 'first' || row.status === 'insufficient';
}

function compareNullable(first: number | null, second: number | null, direction: 1 | -1) {
  if (first === null && second === null) return 0;
  if (first === null) return 1;
  if (second === null) return -1;
  return (first - second) * direction;
}

function ProgressBadge({ status }: { status: SubjectProgressStatus }) {
  return <span className={`progress-badge ${STATUS_CLASS[status]}`}>{isProgress(status) && <IconTrendingUp size={14} />}{isDecline(status) && <IconTrendingDown size={14} />}{subjectStatusLabel(status)}</span>;
}

export function SubjectDetail({
  subject,
  exam,
  exams,
  students,
  scores,
  onBack
}: {
  subject: string;
  exam: WorkbenchRecord<ExamData>;
  exams: WorkbenchRecord<ExamData>[];
  students: WorkbenchRecord<StudentData>[];
  scores: WorkbenchRecord<ScoreData>[];
  onBack: () => void;
}) {
  const comparableExams = useMemo(() => exams
    .filter((item) => item.id !== exam.id && item.data.date < exam.data.date && scores.some((score) => score.data.examId === item.id && score.data.subject === subject))
    .sort((first, second) => second.data.date.localeCompare(first.data.date)), [exam.id, exam.data.date, exams, scores, subject]);
  const [comparisonId, setComparisonId] = useState(comparableExams[0]?.id ?? '');
  const [mode, setMode] = useState<SubjectScoreMode>('raw');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('rank');
  const [query, setQuery] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const hasScaled = scores.some((score) => score.data.examId === exam.id && score.data.subject === subject && score.data.scaledScore !== null);

  useEffect(() => {
    setComparisonId(comparableExams[0]?.id ?? '');
    setFilter('all');
    setQuery('');
  }, [exam.id, subject, comparableExams]);

  useEffect(() => { if (!hasScaled) setMode('raw'); }, [hasScaled]);

  const result = useMemo(() => buildSubjectComparison(students, scores, exam.id, comparisonId || null, subject, mode), [students, scores, exam.id, comparisonId, subject, mode]);
  const currentValues = result.rows.map((row) => row.currentScore).filter((value): value is number => value !== null).sort((a, b) => a - b);
  const median = currentValues.length ? currentValues.length % 2 ? currentValues[Math.floor(currentValues.length / 2)] : (currentValues[currentValues.length / 2 - 1] + currentValues[currentValues.length / 2]) / 2 : null;
  const absentCount = result.rows.filter((row) => row.currentAbsent).length;
  const missingCount = result.rows.filter((row) => row.currentScore === null && !row.currentAbsent).length;
  const progressCount = result.rows.filter((row) => isProgress(row.status)).length;
  const declineCount = result.rows.filter((row) => isDecline(row.status)).length;
  const steadyCount = result.rows.filter((row) => row.status === 'steady').length;
  const insufficientCount = result.rows.length - progressCount - declineCount - steadyCount;
  const selectedStudent = students.find((student) => student.id === selectedStudentId);
  const history = selectedStudent ? buildSubjectHistory(selectedStudent.id, subject, exams, students, scores, mode) : [];
  const historyValues = history.map((row) => row.score).filter((value): value is number => value !== null);
  const historyMaximum = Math.max(1, ...historyValues);

  const rows = useMemo(() => result.rows
    .filter((row) => studentMatches(row.student, query) && rowMatchesFilter(row, filter))
    .sort((first, second) => {
      if (sort === 'score-desc') return compareNullable(first.currentScore, second.currentScore, -1);
      if (sort === 'score-change') return compareNullable(first.scoreChange, second.scoreChange, -1);
      if (sort === 'rank-change') return compareNullable(first.rankChange, second.rankChange, -1);
      if (sort === 'name') return (first.student.data.pinyin || first.student.data.name).localeCompare(second.student.data.pinyin || second.student.data.name);
      return compareNullable(first.currentRank, second.currentRank, 1);
    }), [result.rows, query, filter, sort]);

  const filters: Array<{ key: Filter; label: string; count: number }> = [
    { key: 'all', label: '全部', count: result.rows.length },
    { key: 'progress', label: '进步', count: progressCount },
    { key: 'decline', label: '退步', count: declineCount },
    { key: 'steady', label: '持平', count: steadyCount },
    { key: 'absent', label: '缺考', count: absentCount },
    { key: 'insufficient', label: '不可比较', count: insufficientCount }
  ];

  return <div className="student-tool-page subject-detail-page">
    <header className="tool-page-header subject-detail-header">
      <button className="button secondary compact" onClick={onBack}><IconArrowLeft size={17} />返回考试分析</button>
      <div><p>{exam.data.name} · {exam.data.date}</p><h1>{subject}成绩</h1><small>进退优先依据班级排名；排名相同时再比较相对班均变化。</small></div>
      {hasScaled && <div className="segmented compact score-mode"><button className={mode === 'raw' ? 'active' : ''} onClick={() => setMode('raw')}>原始分</button><button className={mode === 'scaled' ? 'active' : ''} onClick={() => setMode('scaled')}>赋分</button></div>}
    </header>

    <section className="subject-overview surface">
      <div className="subject-overview-heading"><div><h2>本次概览</h2><p>0 分计入统计；缺考和空白不计入平均分与排名。</p></div><label><span>对比考试</span><SelectInput value={comparisonId} onChange={(event) => setComparisonId(event.target.value)}><option value="">无可比考试</option>{comparableExams.map((item) => <option key={item.id} value={item.id}>{item.data.name} · {item.data.date}</option>)}</SelectInput></label></div>
      <div className="subject-metric-grid">
        <div><span>参考人数</span><strong>{result.currentCount}</strong><small>缺考 {absentCount} · 缺失 {missingCount}</small></div>
        <div><span>班均</span><strong>{result.currentAverage?.toFixed(1) ?? '-'}</strong><small>{mode === 'raw' ? '原始分' : '赋分'}</small></div>
        <div><span>最高 / 最低</span><strong>{currentValues.at(-1) ?? '-'} / {currentValues[0] ?? '-'}</strong><small>中位数 {median ?? '-'}</small></div>
        <button className="up" onClick={() => setFilter('progress')}><span>进步</span><strong>{progressCount}</strong><small>查看名单</small></button>
        <button className="down" onClick={() => setFilter('decline')}><span>退步</span><strong>{declineCount}</strong><small>查看名单</small></button>
        <button onClick={() => setFilter('steady')}><span>持平</span><strong>{steadyCount}</strong><small>查看名单</small></button>
      </div>
    </section>

    <section className="subject-roster surface">
      <header className="subject-roster-toolbar">
        <div><h2>全班明细</h2><p>{rows.length} 名学生 · 排名变化为“上次排名－本次排名”，正数表示进步。</p></div>
        <label className="student-search subject-search"><IconSearch size={19} /><span className="sr-only">搜索学生</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="姓名、拼音或学号" /></label>
        <SelectInput aria-label="成绩排序" value={sort} onChange={(event) => setSort(event.target.value as Sort)}><option value="rank">按本次排名</option><option value="score-desc">按本次成绩</option><option value="score-change">按分数变化</option><option value="rank-change">按排名变化</option><option value="name">按姓名</option></SelectInput>
      </header>
      <div className="subject-filters" role="group" aria-label="成绩状态筛选">{filters.map((item) => <button key={item.key} className={filter === item.key ? 'active' : ''} onClick={() => setFilter(item.key)}>{item.label}<span>{item.count}</span></button>)}</div>
      {rows.length ? <>
        <div className="table-scroll subject-table-wrap"><table className="data-table subject-table"><thead><tr><th>学生</th><th>本次成绩</th><th>班级排名</th><th>上次成绩</th><th>分数变化</th><th>上次排名</th><th>排名变化</th><th>高于/低于班均</th><th>相对班均变化</th><th>状态</th></tr></thead><tbody>{rows.map((row) => <tr key={row.student.id}><td><button className="student-link" onClick={() => setSelectedStudentId(row.student.id)}><strong>{row.student.data.name}</strong><small>{row.student.data.studentNo || '无学号'}</small><IconChevronRight size={15} /></button></td><td>{row.currentAbsent ? '缺考' : row.currentScore ?? '缺失'}</td><td>{row.currentRank ?? '-'}</td><td>{row.previousAbsent ? '缺考' : row.previousScore ?? '-'}</td><td className={(row.scoreChange ?? 0) > 0 ? 'positive-number' : (row.scoreChange ?? 0) < 0 ? 'negative-number' : ''}>{formatChange(row.scoreChange)}</td><td>{row.previousRank ?? '-'}</td><td className={(row.rankChange ?? 0) > 0 ? 'positive-number' : (row.rankChange ?? 0) < 0 ? 'negative-number' : ''}>{formatChange(row.rankChange, '名')}</td><td>{formatChange(row.averageGap)}</td><td>{formatChange(row.averageGapChange)}</td><td><ProgressBadge status={row.status} /></td></tr>)}</tbody></table></div>
        <div className="subject-student-cards">{rows.map((row) => <button key={row.student.id} onClick={() => setSelectedStudentId(row.student.id)}><header><div><strong>{row.student.data.name}</strong><small>{row.student.data.studentNo || '无学号'}</small></div><ProgressBadge status={row.status} /></header><div><span><small>本次</small><b>{row.currentAbsent ? '缺考' : row.currentScore ?? '缺失'}</b></span><span><small>班级排名</small><b>{row.currentRank ?? '-'}</b></span><span><small>分数变化</small><b className={(row.scoreChange ?? 0) >= 0 ? 'positive-number' : 'negative-number'}>{formatChange(row.scoreChange)}</b></span><span><small>排名变化</small><b className={(row.rankChange ?? 0) >= 0 ? 'positive-number' : 'negative-number'}>{formatChange(row.rankChange, '名')}</b></span></div><p>相对班均 {formatChange(row.averageGapChange)} <IconChevronRight size={15} /></p></button>)}</div>
      </> : <EmptyState title="没有匹配的学生" detail="请调整搜索或成绩状态筛选。" />}
    </section>

    <Modal open={Boolean(selectedStudent)} title={`${selectedStudent?.data.name ?? ''} · ${subject}历次趋势`} onClose={() => setSelectedStudentId('')} wide>
      {selectedStudent && <div className="subject-history">
        <div className="history-explanation"><strong>如何判断进退</strong><p>主要比较班级排名，同时保留分数和相对班均差值，避免只按试卷难度下结论。</p></div>
        {history.length ? <div className="subject-history-list">{history.map((row) => <article key={row.exam.id}><time>{row.exam.data.date}</time><div><strong>{row.exam.data.name}</strong><p>{row.absent ? '缺考' : row.score === null ? '成绩缺失' : `${mode === 'raw' ? '原始分' : '赋分'} ${row.score} · 班级第 ${row.rank ?? '-'} 名 · 班均 ${row.classAverage?.toFixed(1) ?? '-'}`}</p><span><i style={{ width: `${row.score === null ? 0 : Math.max(4, row.score / historyMaximum * 100)}%` }} /></span></div><b className={(row.averageGap ?? 0) >= 0 ? 'positive-number' : 'negative-number'}>{row.averageGap === null ? '-' : `班均${formatChange(row.averageGap)}`}</b></article>)}</div> : <EmptyState title="暂无该科趋势" detail="至少导入一次该学科成绩后显示。" />}
      </div>}
    </Modal>
  </div>;
}
