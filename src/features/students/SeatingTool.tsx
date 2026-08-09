import { useEffect, useMemo, useState } from 'react';
import {
  IconAlertTriangle,
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconDownload,
  IconPlus,
  IconPrinter,
  IconRefresh,
  IconTrash,
  IconUsersGroup
} from '@tabler/icons-react';
import { useApp } from '../../app/AppContext';
import { downloadBlob } from '../../backup/backupService';
import { localRepository, type BatchMutation } from '../../data/localRepository';
import type {
  SeatPlanData,
  SeatRelationData,
  SeatRelationType,
  SeatRuleSetting,
  SeatingRuleId,
  StudentData,
  StudentSeatingProfile,
  WorkbenchRecord
} from '../../domain/types';
import { useRecords } from '../../hooks/useRecords';
import { createId } from '../../security/id';
import { Field, SelectInput, TextArea, TextInput } from '../../ui/Form';
import { safeFileName } from './studentDomain';
import {
  cleanAssignments,
  createSeats,
  DEFAULT_SEATING_PRIORITIES,
  DEFAULT_SEATING_SETTINGS,
  evaluateSeatingPlan,
  explainSeatingIssues,
  generateSeatingPlan,
  requiredRows,
  type SeatingReport
} from './seatingEngine';

const RULE_LABELS: Record<SeatingRuleId, { label: string; detail: string }> = {
  visionHeight: { label: '视力与身高照顾', detail: '视力需求优先前排，已填写身高时按前低后高优化' },
  hardSeparation: { label: '强互斥关系', detail: '默认必须满足，不会被低优先级规则覆盖' },
  talking: { label: '分散讲话组合', detail: '尽量不做同桌或相邻座位' },
  complement: { label: '学业互补', detail: '在其他规则允许时优先同桌或邻座' }
};

const RELATION_LABELS: Record<SeatRelationType, string> = {
  'hard-separate': '强互斥',
  'talking-separate': '讲话分散',
  complement: '学业互补',
  'fixed-pair': '固定同桌'
};

const SUBJECTS = ['语文', '数学', '英语', '物理', '化学', '生物', '政治', '历史', '地理'];

function ruleStatus(label: string, metric: { total: number; satisfied: number }) {
  if (!metric.total) return <span className="rule-result neutral">{label}：未设置</span>;
  return <span className={metric.satisfied === metric.total ? 'rule-result success' : 'rule-result warning'}>{label}：{metric.satisfied}/{metric.total}</span>;
}

function parseSubjects(value: string) {
  return [...new Set(value.split(/[，,、\s]+/).map((item) => item.trim()).filter(Boolean))];
}

function reportMessage(report: SeatingReport) {
  if (report.hardViolations.length) return `有 ${report.hardViolations.length} 项必须处理`;
  if (report.assignedCount === 0) return '尚未安排';
  return '方案完整，可以保存';
}

export function SeatingTool({ students, classId, className, onBack }: {
  students: WorkbenchRecord<StudentData>[];
  classId: string;
  className: string;
  onBack: () => void;
}) {
  const { userId, deviceId, notify } = useApp();
  const { records } = useRecords<SeatPlanData>('seatPlan');
  const { records: allRelations } = useRecords<SeatRelationData>('seatRelation');
  const plans = records.filter((item) => item.data.classId === classId);
  const relations = allRelations.filter((item) => item.data.classId === classId);
  const current = plans.find((item) => item.data.active) ?? plans[0];
  const [panel, setPanel] = useState<'layout' | 'profiles' | 'relations'>('layout');
  const [name, setName] = useState('当前座位表');
  const [rows, setRows] = useState(() => requiredRows(students.length, 8));
  const [columns, setColumns] = useState(8);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [aisles, setAisles] = useState<number[]>([2, 6]);
  const [unavailableSeats, setUnavailableSeats] = useState<string[]>([]);
  const [specialSeats, setSpecialSeats] = useState<NonNullable<SeatPlanData['specialSeats']>>({});
  const [independentSpecialSeats, setIndependentSpecialSeats] = useState<NonNullable<SeatPlanData['independentSpecialSeats']>>([]);
  const [participantStudentIds, setParticipantStudentIds] = useState<string[]>(() => students.map((student) => student.id));
  const [lockedStudentIds, setLockedStudentIds] = useState<string[]>([]);
  const [podiumPosition, setPodiumPosition] = useState<'front' | 'back'>('front');
  const [priorityOrder, setPriorityOrder] = useState<SeatingRuleId[]>(DEFAULT_SEATING_PRIORITIES);
  const [ruleSettings, setRuleSettings] = useState<Record<SeatingRuleId, SeatRuleSetting>>(DEFAULT_SEATING_SETTINGS);
  const [selectedStudent, setSelectedStudent] = useState('');
  const [previewSeed, setPreviewSeed] = useState(20260805);
  const [lastGenerated, setLastGenerated] = useState(false);
  const [markUnavailable, setMarkUnavailable] = useState(false);
  const [markSpecial, setMarkSpecial] = useState(false);
  const [specialLabel, setSpecialLabel] = useState('特殊座位');
  const [layoutEditorOpen, setLayoutEditorOpen] = useState(false);
  const [error, setError] = useState('');
  const [profileStudentId, setProfileStudentId] = useState(students[0]?.id ?? '');
  const [height, setHeight] = useState('');
  const [visionMaxRow, setVisionMaxRow] = useState('');
  const [fixedSeat, setFixedSeat] = useState('');
  const [seatPreference, setSeatPreference] = useState<StudentSeatingProfile['seatPreference']>('无');
  const [strengthSubjects, setStrengthSubjects] = useState('');
  const [supportSubjects, setSupportSubjects] = useState('');
  const [profileNote, setProfileNote] = useState('');
  const [relationType, setRelationType] = useState<SeatRelationType>('hard-separate');
  const [relationFirst, setRelationFirst] = useState(students[0]?.id ?? '');
  const [relationSecond, setRelationSecond] = useState(students[1]?.id ?? '');
  const [relationName, setRelationName] = useState('');
  const [relationSeparation, setRelationSeparation] = useState<'desk' | 'adjacent' | 'distance'>('adjacent');

  useEffect(() => {
    if (current) {
      const nextRows = Math.max(1, current.data.rows);
      const nextColumns = Math.max(1, current.data.columns);
      const nextAisles = current.data.aislesAfterColumns ?? [2, 6].filter((value) => value < nextColumns);
      const nextUnavailable = current.data.unavailableSeats ?? [];
      setName(current.data.name);
      setRows(nextRows);
      setColumns(nextColumns);
      setAisles(nextAisles);
      setUnavailableSeats(nextUnavailable);
      setSpecialSeats(current.data.specialSeats ?? {});
      const nextParticipants = (current.data.participantStudentIds ?? students.map((student) => student.id)).filter((id) => students.some((student) => student.id === id));
      const nextIndependent = (current.data.independentSpecialSeats ?? []).filter((seat) => !seat.studentId || students.some((student) => student.id === seat.studentId));
      const independentIds = new Set(nextIndependent.map((seat) => seat.studentId).filter(Boolean));
      const regularStudents = students.filter((student) => nextParticipants.includes(student.id) && !independentIds.has(student.id));
      setParticipantStudentIds(nextParticipants);
      setIndependentSpecialSeats(nextIndependent);
      setLockedStudentIds((current.data.lockedStudentIds ?? []).filter((id) => regularStudents.some((student) => student.id === id)));
      setPodiumPosition(current.data.podiumPosition ?? 'front');
      setAssignments(cleanAssignments(regularStudents, { rows: nextRows, columns: nextColumns, aislesAfterColumns: nextAisles, unavailableSeats: nextUnavailable }, current.data.assignments));
      setPriorityOrder(current.data.priorityOrder ?? DEFAULT_SEATING_PRIORITIES);
      setRuleSettings({
        visionHeight: { ...DEFAULT_SEATING_SETTINGS.visionHeight, ...current.data.ruleSettings?.visionHeight },
        hardSeparation: { ...DEFAULT_SEATING_SETTINGS.hardSeparation, ...current.data.ruleSettings?.hardSeparation },
        talking: { ...DEFAULT_SEATING_SETTINGS.talking, ...current.data.ruleSettings?.talking },
        complement: { ...DEFAULT_SEATING_SETTINGS.complement, ...current.data.ruleSettings?.complement }
      });
      setPreviewSeed(current.data.seed ?? 20260805);
    } else {
      setRows(requiredRows(students.length, 8));
      setAssignments({});
      setSpecialSeats({});
      setIndependentSpecialSeats([]);
      setParticipantStudentIds(students.map((student) => student.id));
      setLockedStudentIds([]);
      setPodiumPosition('front');
    }
    setLastGenerated(false);
    // The record id is the stable boundary for loading a saved plan; student additions remain visible as unassigned.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  const profileStudent = students.find((student) => student.id === profileStudentId);
  useEffect(() => {
    const profile = profileStudent?.data.seatingProfile;
    setHeight(profile?.heightCm ? String(profile.heightCm) : '');
    setVisionMaxRow(profile?.visionMaxRow ? String(profile.visionMaxRow) : '');
    setFixedSeat(profile?.fixedSeat ?? '');
    setSeatPreference(profile?.seatPreference ?? '无');
    setStrengthSubjects((profile?.strengthSubjects ?? []).join('、'));
    setSupportSubjects((profile?.supportSubjects ?? []).join('、'));
    setProfileNote(profile?.note ?? '');
  }, [profileStudent]);

  const layout = useMemo(() => ({ rows, columns, aislesAfterColumns: aisles, unavailableSeats }), [rows, columns, aisles, unavailableSeats]);
  const independentStudentIds = useMemo(() => new Set(independentSpecialSeats.map((seat) => seat.studentId).filter((id): id is string => Boolean(id))), [independentSpecialSeats]);
  const arrangeStudents = useMemo(() => students.filter((student) => participantStudentIds.includes(student.id) && !independentStudentIds.has(student.id)), [students, participantStudentIds, independentStudentIds]);
  const availableSeats = useMemo(() => createSeats(rows, columns, unavailableSeats), [rows, columns, unavailableSeats]);
  const allSeats = useMemo(() => createSeats(rows, columns), [rows, columns]);
  const capacityShortfall = Math.max(0, arrangeStudents.length - availableSeats.length);
  const report = useMemo(() => evaluateSeatingPlan(arrangeStudents, relations, assignments, layout), [arrangeStudents, relations, assignments, layout]);
  const issues = useMemo(() => explainSeatingIssues(arrangeStudents, relations, assignments, layout, report), [arrangeStudents, relations, assignments, layout, report]);
  const issueByStudent = useMemo(() => new Map(issues.flatMap((issue) => issue.studentIds.map((studentId) => [studentId, issue.message] as const))), [issues]);
  const seatToStudent = useMemo(() => Object.fromEntries(Object.entries(assignments).map(([studentId, seat]) => [seat, studentId])), [assignments]);
  const complementSuggestions = useMemo(() => {
    const existing = new Set(relations.filter((relation) => relation.data.type === 'complement').map((relation) => [...relation.data.studentIds].sort().join('|')));
    const candidates: Array<{ first: WorkbenchRecord<StudentData>; second: WorkbenchRecord<StudentData>; subjects: string[]; score: number }> = [];
    for (let firstIndex = 0; firstIndex < students.length; firstIndex += 1) {
      for (let secondIndex = firstIndex + 1; secondIndex < students.length; secondIndex += 1) {
        const first = students[firstIndex];
        const second = students[secondIndex];
        if (existing.has([first.id, second.id].sort().join('|'))) continue;
        const firstStrength = new Set(first.data.seatingProfile?.strengthSubjects ?? []);
        const secondStrength = new Set(second.data.seatingProfile?.strengthSubjects ?? []);
        const firstSupport = first.data.seatingProfile?.supportSubjects ?? [];
        const secondSupport = second.data.seatingProfile?.supportSubjects ?? [];
        const subjects = [...new Set([...firstSupport.filter((subject) => secondStrength.has(subject)), ...secondSupport.filter((subject) => firstStrength.has(subject))])];
        if (subjects.length) candidates.push({ first, second, subjects, score: subjects.length });
      }
    }
    return candidates.sort((a, b) => b.score - a.score || a.first.data.name.localeCompare(b.first.data.name, 'zh-CN')).slice(0, 6);
  }, [students, relations]);

  function expandCapacity() {
    const nextRows = requiredRows(arrangeStudents.length, columns, unavailableSeats);
    setRows(nextRows);
    setError('');
    notify(`已扩为 ${nextRows} 行 × ${columns} 列，现有座位保持不变`, 'success');
  }

  function assign(seat: string) {
    if (markSpecial) return toggleSpecial(seat);
    if (markUnavailable) return toggleUnavailable(seat);
    if (unavailableSeats.includes(seat)) return;
    const occupied = seatToStudent[seat];
    if (!selectedStudent && occupied) return setSelectedStudent(occupied);
    if (!selectedStudent) return;
    setAssignments((value) => {
      const next = { ...value };
      if (occupied) delete next[occupied];
      next[selectedStudent] = seat;
      return next;
    });
    setSelectedStudent(occupied ?? '');
    setLastGenerated(false);
  }

  function autoArrange(nextSeed = previewSeed + 1) {
    if (capacityShortfall) {
      setError(`座位不足，当前还差 ${capacityShortfall} 个座位。请先一键补足座位。`);
      return;
    }
    const lockedAssignments = Object.fromEntries(lockedStudentIds.filter((studentId) => assignments[studentId]).map((studentId) => [studentId, assignments[studentId]]));
    const result = generateSeatingPlan(arrangeStudents, relations, layout, { seed: nextSeed, settings: ruleSettings, priorityOrder, lockedAssignments });
    setAssignments(result.assignments);
    setPreviewSeed(result.seed);
    setLastGenerated(true);
    setSelectedStudent('');
    setError(result.conflicts.length ? result.conflicts.join('；') : '');
  }

  async function save(asNew = false) {
    if (capacityShortfall) return setError(`座位不足，至少还需增加 ${capacityShortfall} 个可用座位。`);
    if (report.unassignedStudentIds.length) return setError(`仍有 ${report.unassignedStudentIds.length} 名学生未安排，不能保存为完整方案。`);
    if (report.hardViolations.length) return setError(report.hardViolations.join('；'));
    const data: SeatPlanData = {
      classId,
      name: name.trim() || '座位表',
      rows,
      columns,
      assignments,
      active: true,
      aislesAfterColumns: aisles,
      unavailableSeats,
      specialSeats,
      independentSpecialSeats,
      participantStudentIds,
      lockedStudentIds,
      podiumPosition,
      priorityOrder,
      ruleSettings,
      draft: false,
      seed: previewSeed
    };
    const mutations: BatchMutation<SeatPlanData>[] = plans
      .filter((item) => item.data.active && (asNew || item.id !== current?.id))
      .map((item) => ({ kind: 'update', id: item.id, data: { ...item.data, active: false } }));
    if (current && !asNew) mutations.push({ kind: 'update', id: current.id, data });
    else mutations.push({ kind: 'create', data: { ...data, name: asNew ? `${data.name} · 新版本` : data.name } });
    await localRepository.batchMutate(userId, deviceId, 'seatPlan', mutations);
    await localRepository.batchMutate<StudentData>(userId, deviceId, 'student', students.filter((student) => participantStudentIds.includes(student.id)).map((student) => ({
      kind: 'update',
      id: student.id,
      data: { ...student.data, seat: assignments[student.id] ?? independentSpecialSeats.find((seat) => seat.studentId === student.id)?.label }
    })));
    notify(asNew ? '新座位版本已保存到本机' : '座位表已保存到本机', 'success');
    setError('');
  }

  async function saveProfile() {
    if (!profileStudent) return;
    const heightNumber = height ? Number(height) : undefined;
    const visionNumber = visionMaxRow ? Number(visionMaxRow) : undefined;
    if (height && (!Number.isFinite(heightNumber) || (heightNumber ?? 0) < 80 || (heightNumber ?? 0) > 230)) return setError('身高请输入 80–230 厘米之间的数字');
    if (visionMaxRow && (!Number.isInteger(visionNumber) || (visionNumber ?? 0) < 1 || (visionNumber ?? 0) > rows)) return setError(`视力照顾最远行数请输入 1–${rows}`);
    await localRepository.update<StudentData>(profileStudent.id, {
      seatingProfile: {
        ...profileStudent.data.seatingProfile,
        heightCm: heightNumber,
        visionMaxRow: visionNumber,
        fixedSeat: fixedSeat.trim() || undefined,
        seatPreference,
        strengthSubjects: parseSubjects(strengthSubjects),
        supportSubjects: parseSubjects(supportSubjects),
        note: profileNote.trim() || undefined
      }
    });
    setError('');
    notify(`${profileStudent.data.name}的排座标签已保存`, 'success');
  }

  async function addRelation() {
    if (!relationFirst || !relationSecond || relationFirst === relationSecond) return setError('请选择两名不同的学生');
    const hard = relationType === 'hard-separate' || relationType === 'fixed-pair';
    const defaultName = `${students.find((student) => student.id === relationFirst)?.data.name ?? ''} / ${students.find((student) => student.id === relationSecond)?.data.name ?? ''}`;
    await localRepository.create<SeatRelationData>(userId, deviceId, 'seatRelation', {
      classId,
      name: relationName.trim() || defaultName,
      studentIds: [relationFirst, relationSecond],
      type: relationType,
      separation: relationType === 'hard-separate' || relationType === 'talking-separate' ? relationSeparation : undefined,
      minDistance: relationSeparation === 'distance' ? 3 : undefined,
      hard,
      active: true,
      source: 'teacher'
    });
    setRelationName('');
    setError('');
    notify('排座关系已保存', 'success');
  }

  async function acceptComplementSuggestion(first: WorkbenchRecord<StudentData>, second: WorkbenchRecord<StudentData>, subjects: string[]) {
    await localRepository.create<SeatRelationData>(userId, deviceId, 'seatRelation', {
      classId,
      name: `${subjects.join('、')}互补建议`,
      studentIds: [first.id, second.id],
      type: 'complement',
      hard: false,
      active: true,
      source: 'subject-suggestion'
    });
    notify(`已采纳 ${first.data.name} 与 ${second.data.name} 的互补建议`, 'success');
  }

  async function exportExcel() {
    const XLSX = await import('xlsx');
    const data = Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_, column) => {
      const seat = `${row + 1}-${column + 1}`;
      if (unavailableSeats.includes(seat)) return '固定空位';
      const studentId = seatToStudent[seat];
      const studentName = students.find((student) => student.id === studentId)?.data.name ?? '';
      const special = specialSeats[seat]?.label;
      return [studentName, special ? `【${special}】` : ''].filter(Boolean).join(' ');
    }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[`${className} · ${name}`], [`在班 ${students.length} 人 · 已安排 ${report.assignedCount} 人`], [], ...data]), '座位表');
    const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx' });
    downloadBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${safeFileName(className)}-座位表.xlsx`);
  }

  function movePriority(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= priorityOrder.length) return;
    const next = [...priorityOrder];
    [next[index], next[target]] = [next[target], next[index]];
    setPriorityOrder(next);
  }

  function toggleUnavailable(seat: string) {
    if (seatToStudent[seat]) return setError('该座位已有学生，请先移动学生再设为不可用');
    if (!unavailableSeats.includes(seat) && specialSeats[seat]) setSpecialSeats((value) => { const next = { ...value }; delete next[seat]; return next; });
    setUnavailableSeats((value) => value.includes(seat) ? value.filter((item) => item !== seat) : [...value, seat]);
    setLastGenerated(false);
  }

  function toggleSpecial(seat: string) {
    if (unavailableSeats.includes(seat)) return setError('固定空位不能同时标记为特殊座位，请先恢复为可用座位');
    setSpecialSeats((value) => {
      const next = { ...value };
      if (next[seat]) delete next[seat];
      else next[seat] = { label: specialLabel.trim() || '特殊座位' };
      return next;
    });
    setLastGenerated(false);
  }

  function toggleParticipant(studentId: string, included: boolean) {
    setParticipantStudentIds((value) => included ? [...new Set([...value, studentId])] : value.filter((id) => id !== studentId));
    if (!included) {
      setAssignments((value) => { const next = { ...value }; delete next[studentId]; return next; });
      setLockedStudentIds((value) => value.filter((id) => id !== studentId));
      setIndependentSpecialSeats((value) => value.map((seat) => seat.studentId === studentId ? { ...seat, studentId: undefined } : seat));
    }
    setLastGenerated(false);
  }

  function addIndependentSeat(position: 'podium-left' | 'podium-right') {
    setIndependentSpecialSeats((value) => [...value, { id: createId(), label: '特殊座位', position, fixed: true }]);
    setLayoutEditorOpen(true);
    setLastGenerated(false);
  }

  function updateIndependentSeat(id: string, patch: Partial<NonNullable<SeatPlanData['independentSpecialSeats']>[number]>) {
    const nextStudentId = patch.studentId;
    setIndependentSpecialSeats((value) => value.map((seat) => seat.id === id ? { ...seat, ...patch } : nextStudentId && seat.studentId === nextStudentId ? { ...seat, studentId: undefined } : seat));
    if (nextStudentId) {
      setParticipantStudentIds((value) => [...new Set([...value, nextStudentId])]);
      setAssignments((value) => { const next = { ...value }; delete next[nextStudentId]; return next; });
      setLockedStudentIds((value) => value.filter((studentId) => studentId !== nextStudentId));
    }
    setLastGenerated(false);
  }

  return <div className="student-tool-page seating-print-area">
    <header className="tool-page-header no-print">
      <button className="button secondary compact" onClick={onBack}>返回学生</button>
      <div><h1>智能排座</h1><p>先补足座位，再按视力、身高和学生关系生成可解释的方案。</p></div>
      <div className="row-actions">
        <button className="button secondary" onClick={() => void exportExcel()}><IconDownload size={17} />Excel</button>
        <button className="button secondary" onClick={() => window.print()}><IconPrinter size={17} />打印/PDF</button>
        <button className="button primary" onClick={() => void save(false)} disabled={Boolean(capacityShortfall || report.unassignedStudentIds.length || report.hardViolations.length)}>保存方案</button>
      </div>
    </header>

    <section className="seat-capacity surface no-print" aria-live="polite">
      <div><span>本次参与</span><strong>{participantStudentIds.length}</strong><small>人</small></div>
      <div><span>可用座位</span><strong>{availableSeats.length}</strong><small>个</small></div>
      <div><span>已安排</span><strong>{report.assignedCount + independentStudentIds.size}</strong><small>人</small></div>
      <div className={report.unassignedStudentIds.length ? 'danger' : 'success'}><span>待安排</span><strong>{report.unassignedStudentIds.length}</strong><small>人</small></div>
      <div><span>独立座位</span><strong>{independentSpecialSeats.length}</strong><small>个</small></div>
      <p className={report.hardViolations.length ? 'danger-text' : 'success-text'}>{reportMessage(report)}</p>
    </section>

    {capacityShortfall > 0 && <section className="seat-warning no-print" role="alert"><IconAlertTriangle size={23} /><div><strong>本次有 {arrangeStudents.length} 人进入普通座位区，只有 {availableSeats.length} 个可用座位，还差 {capacityShortfall} 个。</strong><p>独立特殊座位不占普通座位容量；一键补足只增加必要行数。</p></div><button className="button primary" onClick={expandCapacity}>一键补足座位</button></section>}
    {error && <section className="inline-error no-print" role="alert"><IconAlertTriangle size={19} /><span>{error}</span></section>}

    <div className="segmented seating-tabs no-print" role="tablist">
      <button className={panel === 'layout' ? 'active' : ''} onClick={() => setPanel('layout')}>座位安排</button>
      <button className={panel === 'profiles' ? 'active' : ''} onClick={() => setPanel('profiles')}>学生标签</button>
      <button className={panel === 'relations' ? 'active' : ''} onClick={() => setPanel('relations')}>关系与规则</button>
    </div>

    {panel === 'layout' && <>
      <section className="surface seating-controls no-print">
        <div className="form-grid three">
          <Field label="方案名称"><TextInput value={name} onChange={(event) => setName(event.target.value)} /></Field>
          <Field label="行数" error={capacityShortfall ? `至少需要 ${requiredRows(arrangeStudents.length, columns, unavailableSeats)} 行` : undefined}><TextInput type="number" min={1} max={12} value={rows} onChange={(event) => { setRows(Math.max(1, Math.min(12, Number(event.target.value) || 1))); setLastGenerated(false); }} /></Field>
          <Field label="列数"><TextInput type="number" min={1} max={12} value={columns} onChange={(event) => { const next = Math.max(1, Math.min(12, Number(event.target.value) || 1)); setColumns(next); setAisles((value) => value.filter((item) => item < next)); setLastGenerated(false); }} /></Field>
        </div>
        <div className="layout-summary"><div><strong>教室布局</strong><p>{aisles.length ? `${aisles.map((column) => `第${column}/${column + 1}列间`).join('、')}设过道` : '未设置过道'} · 固定空位 {unavailableSeats.length} 个 · 普通特殊标签 {Object.keys(specialSeats).length} 个 · 独立特殊座位 {independentSpecialSeats.length} 个 · 锁定 {lockedStudentIds.length} 人</p></div><button className="button tertiary compact" onClick={() => { setLayoutEditorOpen((value) => !value); setMarkUnavailable(false); setMarkSpecial(false); }}>{layoutEditorOpen ? '收起布局编辑' : '编辑布局与范围'}</button></div>
        {layoutEditorOpen && <section className="classroom-layout-editor"><div><strong>本次参与排座</strong><p>未勾选学生不会进入容量与冲突统计，已有档案不受影响。</p><div className="seating-participants"><label className={participantStudentIds.length === students.length ? 'selected' : ''}><input type="checkbox" checked={participantStudentIds.length === students.length} onChange={(event) => { setParticipantStudentIds(event.target.checked ? students.map((student) => student.id) : []); if (!event.target.checked) { setAssignments({}); setLockedStudentIds([]); setIndependentSpecialSeats((value) => value.map((seat) => ({ ...seat, studentId: undefined }))); } }} />全部在班学生</label>{students.map((student) => <label key={student.id} className={participantStudentIds.includes(student.id) ? 'selected' : ''}><input type="checkbox" checked={participantStudentIds.includes(student.id)} onChange={(event) => toggleParticipant(student.id, event.target.checked)} />{student.data.name}</label>)}</div></div><div><strong>列间过道</strong><p>过道会改变同桌和相邻座位的判断。</p><div className="aisle-toggles">{Array.from({ length: Math.max(0, columns - 1) }, (_, index) => index + 1).map((column) => <label key={column} className={aisles.includes(column) ? 'selected' : ''}><input type="checkbox" checked={aisles.includes(column)} onChange={(event) => { setAisles(event.target.checked ? [...new Set([...aisles, column])].sort((a, b) => a - b) : aisles.filter((item) => item !== column)); setLastGenerated(false); }} />{column}/{column + 1} 列</label>)}</div></div><div className="form-grid two"><Field label="讲台位置"><SelectInput value={podiumPosition} onChange={(event) => setPodiumPosition(event.target.value as 'front' | 'back')}><option value="front">教室前方</option><option value="back">教室后方</option></SelectInput></Field><Field label="普通特殊座位标签" hint="位于座位网格内，不改变算法"><TextInput value={specialLabel} onChange={(event) => setSpecialLabel(event.target.value)} placeholder="例如 轮椅位、临时座" /></Field></div><div className="independent-seat-editor"><header><div><strong>讲台旁独立特殊座位</strong><p>不占普通座位容量；指定学生后会从普通排座中自动排除。</p></div><div className="row-actions"><button className="button tertiary compact" onClick={() => addIndependentSeat('podium-left')}>左侧新增</button><button className="button tertiary compact" onClick={() => addIndependentSeat('podium-right')}>右侧新增</button></div></header>{independentSpecialSeats.map((seat) => <article key={seat.id}><TextInput aria-label="独立座位名称" value={seat.label} onChange={(event) => updateIndependentSeat(seat.id, { label: event.target.value })} /><SelectInput aria-label="独立座位位置" value={seat.position} onChange={(event) => updateIndependentSeat(seat.id, { position: event.target.value as typeof seat.position })}><option value="podium-left">讲台左侧</option><option value="podium-right">讲台右侧</option></SelectInput><SelectInput aria-label="独立座位学生" value={seat.studentId ?? ''} onChange={(event) => updateIndependentSeat(seat.id, { studentId: event.target.value || undefined })}><option value="">暂不安排</option>{students.filter((student) => participantStudentIds.includes(student.id) || student.id === seat.studentId).map((student) => <option key={student.id} value={student.id}>{student.data.name}</option>)}</SelectInput><label><input type="checkbox" checked={seat.fixed} onChange={(event) => updateIndependentSeat(seat.id, { fixed: event.target.checked })} />固定</label><button className="icon-button danger" aria-label="删除独立特殊座位" onClick={() => setIndependentSpecialSeats((value) => value.filter((item) => item.id !== seat.id))}><IconTrash size={17} /></button></article>)}</div><div className="layout-mode-actions"><button className={markUnavailable ? 'button secondary active' : 'button secondary'} onClick={() => { setMarkUnavailable((value) => !value); setMarkSpecial(false); setSelectedStudent(''); }}>{markUnavailable ? '完成固定空位标记' : '标记固定空位'}</button><button className={markSpecial ? 'button secondary active' : 'button secondary'} onClick={() => { setMarkSpecial((value) => !value); setMarkUnavailable(false); setSelectedStudent(''); }}>{markSpecial ? '完成普通特殊座位标记' : '标记普通特殊座位'}</button><p>{markUnavailable ? '点击座位可切换为固定空位；已有学生的座位需先移开。' : markSpecial ? `点击座位添加/移除“${specialLabel || '特殊座位'}”标签。` : '固定空位、普通特殊标签和讲台旁独立座位分别保存。'}</p></div></section>}
        <div className="seat-generate-actions"><button className="button primary" onClick={() => autoArrange()} disabled={Boolean(capacityShortfall)}><IconRefresh size={17} />{lastGenerated ? '换一版' : '智能排座并预览'}</button><button className="button secondary" onClick={() => void save(true)} disabled={Boolean(capacityShortfall || report.unassignedStudentIds.length || report.hardViolations.length)}>另存新版本</button></div>
      </section>

      <section className="seating-rule-report surface no-print">
        <header><div><h2>规则检查</h2><p>手工调座后也会实时重新计算。</p></div><span className={report.hardViolations.length ? 'status-chip warning' : 'status-chip success'}>{report.hardViolations.length ? `${report.hardViolations.length} 项冲突` : '硬约束通过'}</span></header>
        <div>{ruleStatus('视力照顾', report.vision)}{ruleStatus('身高顺序', report.height)}{ruleStatus('强互斥', report.hardSeparation)}{ruleStatus('讲话分散', report.talking)}{ruleStatus('学业互补', report.complement)}</div>
        {issues.length > 0 && <div className="structured-issues">{issues.map((issue) => <article key={`${issue.code}-${issue.message}`}><div><strong>{issue.message}</strong><p>{issue.suggestions.join('；')}</p></div><div className="row-actions">{issue.code === 'capacity' && <button className="button tertiary compact" onClick={expandCapacity}>补足行数</button>}{(issue.code === 'fixed-seat-missing' || issue.code === 'fixed-seat-duplicate') && <button className="button tertiary compact" onClick={() => { setPanel('profiles'); setProfileStudentId(issue.studentIds[0] ?? students[0]?.id ?? ''); }}>编辑学生标签</button>}{issue.code === 'hard-relation' && <button className="button tertiary compact" onClick={() => setPanel('relations')}>查看关系</button>}</div></article>)}</div>}
      </section>

      <section className="seating-layout">
        <aside className="surface unassigned-panel no-print"><h2>普通座位学生 <span>{report.unassignedStudentIds.length} 待安排</span></h2><div>{arrangeStudents.map((student) => <article key={student.id} className={`${selectedStudent === student.id ? 'selected' : ''} ${assignments[student.id] ? 'assigned' : ''}`}><button onClick={() => setSelectedStudent(student.id)}><span>{student.data.name}</span><small title={issueByStudent.get(student.id)}>{assignments[student.id] || issueByStudent.get(student.id) || '未安排'}</small></button><label title={assignments[student.id] ? '智能重排时保持当前座位' : '先安排座位后才能锁定'}><input type="checkbox" checked={lockedStudentIds.includes(student.id)} disabled={!assignments[student.id]} onChange={(event) => setLockedStudentIds(event.target.checked ? [...new Set([...lockedStudentIds, student.id])] : lockedStudentIds.filter((id) => id !== student.id))} />锁定</label></article>)}</div></aside>
        <div className="surface seat-board-wrap">
          <header className={`seat-print-header ${podiumPosition}`}><h2>{className} · {name}</h2><p>讲台（教室{podiumPosition === 'front' ? '前方' : '后方'}）</p><small className="no-print">点击学生，再点击座位完成安排；长按不作为必要操作。</small></header>
          {independentSpecialSeats.length > 0 && <div className="independent-seat-preview">{(['podium-left', 'podium-right'] as const).map((position) => <div key={position}><small>{position === 'podium-left' ? '讲台左侧' : '讲台右侧'}</small>{independentSpecialSeats.filter((seat) => seat.position === position).map((seat) => <article key={seat.id}><strong>{seat.studentId ? students.find((student) => student.id === seat.studentId)?.data.name ?? '已转出学生' : '空座'}</strong><span>{seat.label}{seat.fixed ? ' · 固定' : ''}</span></article>)}</div>)}</div>}
          <div className="seat-board" style={{ gridTemplateColumns: `repeat(${columns}, minmax(62px, 1fr))`, ['--seat-columns' as string]: columns }}>
            {allSeats.map((position) => {
              const student = students.find((item) => item.id === seatToStudent[position.seat]);
              const unavailable = unavailableSeats.includes(position.seat);
              const aisleAfter = aisles.includes(position.column);
              const special = specialSeats[position.seat];
              return <button key={position.seat} className={`${student ? 'occupied' : ''} ${unavailable ? 'unavailable' : ''} ${special ? 'special' : ''} ${aisleAfter ? 'aisle-after' : ''}`} onClick={() => assign(position.seat)} disabled={unavailable && !markUnavailable} title={markUnavailable ? '点击切换固定空位' : markSpecial ? '点击切换特殊座位标签' : unavailable ? '固定空位' : '选择学生后点击安排'}><small>{position.seat}</small><strong>{unavailable ? '固定空位' : student?.data.name || '空座'}</strong>{special && <span className="special-seat-label">{special.label}</span>}{student?.data.seatingProfile?.visionMaxRow && <em>视力照顾</em>}</button>;
            })}
          </div>
          <div className="seat-legend no-print"><span><i className="empty" />普通空座</span><span><i className="fixed-empty" />固定空位</span><span><i className="special" />普通特殊标签</span><span>讲台旁独立座位单独显示 · 过道以加宽列间距表示</span></div>
        </div>
      </section>
    </>}

    {panel === 'profiles' && <section className="seating-profile-layout no-print">
      <aside className="surface profile-student-list"><h2>选择学生</h2><div>{students.map((student) => { const profile = student.data.seatingProfile; return <button key={student.id} className={student.id === profileStudentId ? 'selected' : ''} onClick={() => setProfileStudentId(student.id)}><strong>{student.data.name}</strong><small>{profile?.visionMaxRow ? `视力≤${profile.visionMaxRow}排` : ''}{profile?.heightCm ? ` · ${profile.heightCm}cm` : ''}</small></button>; })}</div></aside>
      <section className="surface stack-form seating-profile-editor">{profileStudent ? <>
        <header><div><h2>{profileStudent.data.name} · 排座标签</h2><p>标签只供排座计算使用，不进入普通名单和打印座位表。</p></div><button className="button primary" onClick={() => void saveProfile()}>保存标签</button></header>
        <div className="form-grid three">
          <Field label="身高（厘米）"><TextInput type="number" min={80} max={230} value={height} onChange={(event) => setHeight(event.target.value)} placeholder="例如 168" /></Field>
          <Field label="视力照顾最远行数" hint="留空表示无特殊要求"><TextInput type="number" min={1} max={rows} value={visionMaxRow} onChange={(event) => setVisionMaxRow(event.target.value)} placeholder="例如 2" /></Field>
          <Field label="固定座位" hint="属于必须满足的规则"><TextInput value={fixedSeat} onChange={(event) => setFixedSeat(event.target.value)} placeholder="例如 1-3" /></Field>
          <Field label="座位偏好"><SelectInput value={seatPreference ?? '无'} onChange={(event) => setSeatPreference(event.target.value as StudentSeatingProfile['seatPreference'])}><option>无</option><option>靠左</option><option>靠右</option><option>靠过道</option></SelectInput></Field>
          <Field label="优势学科"><TextInput list="seat-subjects" value={strengthSubjects} onChange={(event) => setStrengthSubjects(event.target.value)} placeholder="数学、物理" /></Field>
          <Field label="需要帮助的学科"><TextInput list="seat-subjects" value={supportSubjects} onChange={(event) => setSupportSubjects(event.target.value)} placeholder="英语、化学" /></Field>
        </div>
        <datalist id="seat-subjects">{SUBJECTS.map((subject) => <option key={subject} value={subject} />)}</datalist>
        <Field label="教师备注"><TextArea value={profileNote} onChange={(event) => setProfileNote(event.target.value)} placeholder="仅供教师查看，不直接参与算法" /></Field>
      </> : <p>当前班级没有学生。</p>}</section>
    </section>}

    {panel === 'relations' && <div className="seating-relations-layout no-print">
      <section className="surface stack-form relation-editor">
        <header><h2>新增学生关系</h2><p>强互斥与固定同桌默认是必须满足的规则。</p></header>
        <div className="form-grid two">
          <Field label="关系类型"><SelectInput value={relationType} onChange={(event) => setRelationType(event.target.value as SeatRelationType)}>{Object.entries(RELATION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectInput></Field>
          <Field label="关系名称"><TextInput value={relationName} onChange={(event) => setRelationName(event.target.value)} placeholder="例如 课堂互动需分开" /></Field>
          <Field label="学生 A"><SelectInput value={relationFirst} onChange={(event) => setRelationFirst(event.target.value)}>{students.map((student) => <option key={student.id} value={student.id}>{student.data.name}</option>)}</SelectInput></Field>
          <Field label="学生 B"><SelectInput value={relationSecond} onChange={(event) => setRelationSecond(event.target.value)}>{students.map((student) => <option key={student.id} value={student.id}>{student.data.name}</option>)}</SelectInput></Field>
          {(relationType === 'hard-separate' || relationType === 'talking-separate') && <Field label="分开范围"><SelectInput value={relationSeparation} onChange={(event) => setRelationSeparation(event.target.value as typeof relationSeparation)}><option value="desk">不能同桌</option><option value="adjacent">不能同桌或相邻</option><option value="distance">至少间隔 3 个座位距离</option></SelectInput></Field>}
        </div>
        <button className="button primary" onClick={() => void addRelation()}><IconPlus size={17} />保存关系</button>
        {complementSuggestions.length > 0 && <div className="complement-suggestions"><header><h3>学科互补建议</h3><p>仅根据教师填写的“优势学科/需要帮助的学科”匹配，采纳后才参与排座。</p></header>{complementSuggestions.map((suggestion) => <article key={`${suggestion.first.id}-${suggestion.second.id}`}><div><strong>{suggestion.first.data.name} + {suggestion.second.data.name}</strong><small>{suggestion.subjects.join('、')}可互补</small></div><button className="button tertiary compact" onClick={() => void acceptComplementSuggestion(suggestion.first, suggestion.second, suggestion.subjects)}>采纳</button></article>)}</div>}
        <div className="relation-list">{relations.map((relation) => <article key={relation.id} className={!relation.data.active ? 'disabled' : ''}><div><strong>{relation.data.name || RELATION_LABELS[relation.data.type]}</strong><p>{RELATION_LABELS[relation.data.type]} · {relation.data.studentIds.map((id) => students.find((student) => student.id === id)?.data.name ?? '已转出').join(' / ')}</p></div><span className={relation.data.hard ? 'status-chip warning' : 'status-chip'}>{relation.data.hard ? '必须满足' : '尽量满足'}</span><button className="button tertiary compact" onClick={() => void localRepository.update<SeatRelationData>(relation.id, { active: !relation.data.active })}>{relation.data.active ? '停用' : '启用'}</button><button className="icon-button danger" aria-label={`删除${relation.data.name || '关系'}`} onClick={() => void localRepository.softDelete(relation.id)}><IconTrash size={17} /></button></article>)}</div>
      </section>

      <section className="surface priority-editor">
        <header><h2>规则优先级</h2><p>上下调整软目标的取舍；硬约束始终优先。</p></header>
        <div>{priorityOrder.map((ruleId, index) => { const setting = ruleSettings[ruleId]; return <article key={ruleId}><span className="priority-number">{index + 1}</span><div><strong>{RULE_LABELS[ruleId].label}</strong><p>{RULE_LABELS[ruleId].detail}</p></div><label className="rule-toggle"><input type="checkbox" checked={setting.enabled} onChange={(event) => setRuleSettings((value) => ({ ...value, [ruleId]: { ...value[ruleId], enabled: event.target.checked } }))} /><span>启用</span></label><SelectInput aria-label={`${RULE_LABELS[ruleId].label}权重`} value={String(setting.weight)} onChange={(event) => setRuleSettings((value) => ({ ...value, [ruleId]: { ...value[ruleId], weight: Number(event.target.value) } }))}><option value="1">低权重</option><option value="2">中权重</option><option value="3">高权重</option><option value="4">最高权重</option></SelectInput><div className="priority-actions"><button className="icon-button" disabled={index === 0} aria-label={`${RULE_LABELS[ruleId].label}上移`} onClick={() => movePriority(index, -1)}><IconArrowUp size={17} /></button><button className="icon-button" disabled={index === priorityOrder.length - 1} aria-label={`${RULE_LABELS[ruleId].label}下移`} onClick={() => movePriority(index, 1)}><IconArrowDown size={17} /></button></div>{setting.hard && <span className="hard-rule"><IconCheck size={15} />硬约束</span>}</article>; })}</div>
        <div className="privacy-callout"><IconUsersGroup size={22} /><div><strong>所有计算都在本机完成</strong><p>姓名、视力、成绩标签和学生关系不会发送给第三方排座服务。</p></div></div>
      </section>
    </div>}
  </div>;
}
