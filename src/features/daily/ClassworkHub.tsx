import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  IconBed, IconBook2, IconCheck, IconClipboardCheck, IconClock,
  IconPlus, IconSchoolBell, IconTrash, IconUsersGroup
} from '@tabler/icons-react';
import { useApp } from '../../app/AppContext';
import { downloadBlob } from '../../backup/backupService';
import { localRepository, type BatchMutation } from '../../data/localRepository';
import { syncRelatedTodo } from '../../domain/followUps';
import { createId } from '../../security/id';
import type {
  ClassModuleRecordData, HomeworkPerformanceData, HomeworkPerformanceStatus, HomeworkTaskData,
  OptionalModuleKey, ScheduleProfileData, ServiceCheckInData, StudentData, WorkbenchRecord
} from '../../domain/types';
import { useClassRecords } from '../../hooks/useRecords';
import { Field, FormActions, SelectInput, TextArea, TextInput } from '../../ui/Form';
import { Modal } from '../../ui/Modal';
import { EmptyState } from '../../ui/States';

type HubModule = 'homework' | OptionalModuleKey;

const moduleMeta: Record<HubModule, { label: string; detail: string; icon: typeof IconBook2 }> = {
  homework: { label: '作业', detail: '表现登记与待跟进', icon: IconBook2 },
  duty: { label: '值日', detail: '轮换安排与当天检查', icon: IconClipboardCheck },
  dormitory: { label: '宿舍', detail: '房间检查与问题记录', icon: IconBed },
  eveningStudy: { label: '晚自习', detail: '出勤、表现和异常', icon: IconClock },
  afterSchoolService: { label: '课后服务', detail: '复用现有签到与估算', icon: IconSchoolBell }
};

const homeworkLabels: Record<HomeworkPerformanceStatus, string> = {
  excellent: '优秀', completed: '已完成', late: '迟交', missing: '未交', 'needs-correction': '需订正'
};

function localDateTime() {
  return new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function StudentChecks({ students, selected, onChange }: {
  students: WorkbenchRecord<StudentData>[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  return <div className="student-picker">{students.map((student) => <label key={student.id} className={selected.includes(student.id) ? 'selected' : ''}><input type="checkbox" checked={selected.includes(student.id)} onChange={(event) => onChange(event.target.checked ? [...selected, student.id] : selected.filter((id) => id !== student.id))} />{student.data.name}</label>)}</div>;
}

function HomeworkTaskForm({ onClose }: { onClose: () => void }) {
  const { userId, deviceId, currentClassId, notify } = useApp();
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('语文');
  const [assignedAt, setAssignedAt] = useState(localDateTime());
  const [dueAt, setDueAt] = useState(localDateTime());
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return setError('请填写作业名称');
    await localRepository.create<HomeworkTaskData>(userId, deviceId, 'homeworkTask', {
      classId: currentClassId, title: title.trim(), subject: subject.trim(),
      assignedAt: new Date(assignedAt).toISOString(), dueAt: dueAt ? new Date(dueAt).toISOString() : undefined,
      note: note.trim() || undefined, status: 'active'
    });
    notify('作业已保存到本机', 'success');
    onClose();
  }
  return <form className="stack-form" onSubmit={submit}><div className="form-grid two"><Field label="作业名称" error={error}><TextInput value={title} onChange={(event) => setTitle(event.target.value)} autoFocus /></Field><Field label="学科"><TextInput value={subject} onChange={(event) => setSubject(event.target.value)} /></Field><Field label="布置时间"><TextInput type="datetime-local" value={assignedAt} onChange={(event) => setAssignedAt(event.target.value)} /></Field><Field label="截止时间"><TextInput type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} /></Field></div><Field label="备注"><TextArea value={note} onChange={(event) => setNote(event.target.value)} /></Field><FormActions><button className="button secondary" type="button" onClick={onClose}>取消</button><button className="button primary" type="submit">保存作业</button></FormActions></form>;
}

function HomeworkPerformanceForm({ task, students, performances, onClose }: {
  task: WorkbenchRecord<HomeworkTaskData>;
  students: WorkbenchRecord<StudentData>[];
  performances: WorkbenchRecord<HomeworkPerformanceData>[];
  onClose: () => void;
}) {
  const { userId, deviceId, notify } = useApp();
  const taskPerformances = useMemo(() => performances.filter((item) => item.data.homeworkId === task.id), [performances, task.id]);
  const [studentIds, setStudentIds] = useState<string[]>(() => taskPerformances.map((item) => item.data.studentId));
  const [query, setQuery] = useState('');
  const [batchStatus, setBatchStatus] = useState<HomeworkPerformanceStatus>('completed');
  const [drafts, setDrafts] = useState<Record<string, { status: HomeworkPerformanceStatus; comment: string; followUpRequired: boolean }>>(() => Object.fromEntries(students.map((student) => {
    const existing = taskPerformances.find((item) => item.data.studentId === student.id);
    return [student.id, {
      status: existing?.data.status ?? 'completed',
      comment: existing?.data.comment ?? '',
      followUpRequired: existing?.data.followUpRequired ?? false
    }];
  })));
  const [followUpDueAt, setFollowUpDueAt] = useState(task.data.dueAt?.slice(0, 16) ?? localDateTime());
  const [error, setError] = useState('');
  const visibleStudents = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return students;
    return students.filter((student) => [student.data.name, student.data.studentNo, student.data.pinyin, student.data.initials]
      .some((value) => value?.toLowerCase().includes(keyword)));
  }, [query, students]);

  function updateDraft(studentId: string, patch: Partial<{ status: HomeworkPerformanceStatus; comment: string; followUpRequired: boolean }>) {
    setDrafts((current) => ({ ...current, [studentId]: { ...current[studentId], ...patch } }));
  }

  function applyBatchStatus() {
    if (!studentIds.length) return setError('请先勾选要批量设置的学生');
    const needsFollowUp = ['late', 'missing', 'needs-correction'].includes(batchStatus);
    setDrafts((current) => Object.fromEntries(Object.entries(current).map(([studentId, draft]) => [studentId,
      studentIds.includes(studentId) ? { ...draft, status: batchStatus, followUpRequired: needsFollowUp } : draft
    ])));
    setError('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!studentIds.length) return setError('请至少选择一名学生');
    const mutations: BatchMutation<HomeworkPerformanceData>[] = studentIds.map((studentId) => {
      const existing = performances.find((item) => item.data.homeworkId === task.id && item.data.studentId === studentId);
      const draft = drafts[studentId];
      const needsFollowUp = draft.followUpRequired || ['late', 'missing', 'needs-correction'].includes(draft.status);
      const data: HomeworkPerformanceData = {
        classId: task.data.classId, homeworkId: task.id, studentId,
        recordedAt: new Date().toISOString(), status: draft.status, comment: draft.comment.trim() || undefined,
        followUpRequired: needsFollowUp,
        followUpDueAt: needsFollowUp ? new Date(followUpDueAt).toISOString() : undefined,
        followUpStatus: needsFollowUp ? 'pending' : 'none',
        followUpHistory: existing?.data.followUpHistory ?? []
      };
      return existing ? { kind: 'update', id: existing.id, data } : { kind: 'create', data, id: createId() };
    });
    const changed = await localRepository.batchMutate(userId, deviceId, 'homeworkPerformance', mutations);
    for (const performance of changed) {
      await syncRelatedTodo({
        userId, deviceId, classId: task.data.classId, relatedRecordId: performance.id,
        title: `跟进作业：${task.data.title}`,
        studentIds: [performance.data.studentId], required: performance.data.followUpRequired,
        dueAt: performance.data.followUpDueAt, done: false, tags: ['作业跟进', task.data.subject]
      });
    }
    notify(`已登记 ${changed.length} 名学生的作业表现`, 'success');
    onClose();
  }
  return <form className="stack-form homework-performance-form" onSubmit={submit}>
    <div className="privacy-callout"><IconUsersGroup size={22} /><div><strong>先批量，再逐人微调</strong><p>勾选学生后可统一设置表现；每一行仍可单独修改状态、备注和待跟进。</p></div></div>
    <div className="homework-batch-bar">
      <TextInput aria-label="搜索学生" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索姓名、学号或拼音" />
      <SelectInput aria-label="批量表现" value={batchStatus} onChange={(event) => setBatchStatus(event.target.value as HomeworkPerformanceStatus)}>{Object.entries(homeworkLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectInput>
      <button className="button secondary compact" type="button" onClick={applyBatchStatus}>应用到已选</button>
    </div>
    <div className="homework-select-tools"><label><input type="checkbox" checked={visibleStudents.length > 0 && visibleStudents.every((student) => studentIds.includes(student.id))} onChange={(event) => setStudentIds(event.target.checked ? Array.from(new Set([...studentIds, ...visibleStudents.map((student) => student.id)])) : studentIds.filter((id) => !visibleStudents.some((student) => student.id === id)))} />选择当前结果</label><span>已选 {studentIds.length} 人{error ? ` · ${error}` : ''}</span></div>
    <div className="homework-student-matrix">
      {visibleStudents.map((student) => { const draft = drafts[student.id]; const selected = studentIds.includes(student.id); return <article key={student.id} className={selected ? 'selected' : ''}>
        <label className="homework-student-name"><input type="checkbox" checked={selected} onChange={(event) => setStudentIds(event.target.checked ? [...studentIds, student.id] : studentIds.filter((id) => id !== student.id))} /><span><strong>{student.data.name}</strong><small>{student.data.studentNo || '未填写学号'}</small></span></label>
        <SelectInput aria-label={`${student.data.name}的作业表现`} value={draft.status} onChange={(event) => { const next = event.target.value as HomeworkPerformanceStatus; updateDraft(student.id, { status: next, followUpRequired: ['late', 'missing', 'needs-correction'].includes(next) }); }}>{Object.entries(homeworkLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectInput>
        <TextInput aria-label={`${student.data.name}的备注`} value={draft.comment} onChange={(event) => updateDraft(student.id, { comment: event.target.value })} placeholder="个别备注" />
        <label className="homework-followup-check"><input type="checkbox" checked={draft.followUpRequired} onChange={(event) => updateDraft(student.id, { followUpRequired: event.target.checked })} />跟进</label>
      </article>; })}
      {!visibleStudents.length && <EmptyState title="没有匹配学生" detail="可尝试姓名、学号、拼音或首字母。" />}
    </div>
    {studentIds.some((id) => drafts[id]?.followUpRequired || ['late', 'missing', 'needs-correction'].includes(drafts[id]?.status)) && <Field label="统一跟进时间"><TextInput type="datetime-local" value={followUpDueAt} onChange={(event) => setFollowUpDueAt(event.target.value)} /></Field>}
    <FormActions><button className="button secondary" type="button" onClick={onClose}>取消</button><button className="button primary" type="submit">保存 {studentIds.length || ''} 人表现</button></FormActions>
  </form>;
}

function ModuleRecordForm({ module, students, onClose }: {
  module: Exclude<OptionalModuleKey, 'afterSchoolService'>;
  students: WorkbenchRecord<StudentData>[];
  onClose: () => void;
}) {
  const { userId, deviceId, currentClassId, notify } = useApp();
  const [occurredAt, setOccurredAt] = useState(localDateTime());
  const [title, setTitle] = useState(module === 'duty' ? '本周值日安排' : module === 'dormitory' ? '宿舍检查' : '晚自习记录');
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [kind, setKind] = useState<'plan' | 'check'>('plan');
  const [rotation, setRotation] = useState<'daily' | 'weekly'>('daily');
  const [weekday, setWeekday] = useState(new Date().getDay() || 7);
  const [area, setArea] = useState('教室');
  const [groupName, setGroupName] = useState('');
  const [dormKind, setDormKind] = useState<'roster' | 'check'>('check');
  const [wholeRoom, setWholeRoom] = useState(false);
  const [eveningKind, setEveningKind] = useState<'roster' | 'session'>('session');
  const [location, setLocation] = useState('');
  const [session, setSession] = useState('第一节晚自习');
  const [result, setResult] = useState('正常');
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return setError('请填写记录名称');
    if (module === 'dormitory' && !location.trim()) return setError('请填写宿舍或房间');
    if (!studentIds.length && !(module === 'dormitory' && wholeRoom)) return setError('请至少关联一名学生');
    let data: ClassModuleRecordData;
    const base = { classId: currentClassId, occurredAt: new Date(occurredAt).toISOString(), title: title.trim(), studentIds, note: note.trim() || undefined };
    if (module === 'duty') data = { ...base, module, kind, rotation, weekday, area: area.trim() || undefined, groupName: groupName.trim() || undefined, result: kind === 'check' ? (result === '良好' || result === '需改进' ? result : '待检查') : '待检查' };
    else if (module === 'dormitory') data = { ...base, module, kind: dormKind, location: location.trim(), wholeRoom, result: result === '提醒' || result === '需跟进' ? result : '正常' };
    else data = { ...base, module, kind: eveningKind, session, result: result === '迟到' || result === '缺席' || result === '需跟进' ? result : '正常' };
    await localRepository.create<ClassModuleRecordData>(userId, deviceId, 'classModuleRecord', data);
    notify(`${moduleMeta[module].label}记录已保存`, 'success');
    onClose();
  }
  const availableStudents = module === 'dormitory' ? students.filter((student) => student.data.residence === '住校') : students;
  return <form className="stack-form" onSubmit={submit}><div className="form-grid two"><Field label="时间"><TextInput type="datetime-local" value={occurredAt} onChange={(event) => setOccurredAt(event.target.value)} /></Field><Field label="名称" error={error}><TextInput value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
    {module === 'duty' && <><Field label="记录类型"><SelectInput value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}><option value="plan">轮换/安排</option><option value="check">当天检查</option></SelectInput></Field><Field label="轮换周期"><SelectInput value={rotation} onChange={(event) => setRotation(event.target.value as typeof rotation)}><option value="daily">每日</option><option value="weekly">每周</option></SelectInput></Field><Field label="星期"><SelectInput value={weekday} onChange={(event) => setWeekday(Number(event.target.value))}>{['一','二','三','四','五','六','日'].map((label, index) => <option key={label} value={index + 1}>星期{label}</option>)}</SelectInput></Field><Field label="区域"><TextInput value={area} onChange={(event) => setArea(event.target.value)} placeholder="教室 / 走廊 / 卫生区" /></Field><Field label="值日组"><TextInput value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder="例如：第一组" /></Field></>}
    {module === 'dormitory' && <><Field label="记录类型"><SelectInput value={dormKind} onChange={(event) => setDormKind(event.target.value as typeof dormKind)}><option value="roster">固定名单</option><option value="check">检查记录</option></SelectInput></Field><Field label="宿舍/房间"><TextInput value={location} onChange={(event) => setLocation(event.target.value)} placeholder="例如 3号楼 402" /></Field></>}
    {module === 'eveningStudy' && <><Field label="记录类型"><SelectInput value={eveningKind} onChange={(event) => setEveningKind(event.target.value as typeof eveningKind)}><option value="roster">固定名单</option><option value="session">本次记录</option></SelectInput></Field><Field label="时段"><TextInput value={session} onChange={(event) => setSession(event.target.value)} /></Field></>}
    <Field label="结果"><SelectInput value={result} onChange={(event) => setResult(event.target.value)}>{module === 'duty' ? <><option>待检查</option><option>良好</option><option>需改进</option></> : module === 'dormitory' ? <><option>正常</option><option>提醒</option><option>需跟进</option></> : <><option>正常</option><option>迟到</option><option>缺席</option><option>需跟进</option></>}</SelectInput></Field></div>
    {module === 'dormitory' && <label className="check-field"><input type="checkbox" checked={wholeRoom} onChange={(event) => setWholeRoom(event.target.checked)} />本次结果适用于整间宿舍</label>}
    <Field label={module === 'dormitory' ? '住校学生' : '关联学生'} hint={module === 'dormitory' ? `仅显示档案中标记为住校的学生 · 已选择 ${studentIds.length} 人` : `已选择 ${studentIds.length} 人`}><StudentChecks students={availableStudents} selected={studentIds} onChange={setStudentIds} /></Field><Field label="备注"><TextArea value={note} onChange={(event) => setNote(event.target.value)} /></Field><FormActions><button className="button secondary" type="button" onClick={onClose}>取消</button><button className="button primary" type="submit">保存记录</button></FormActions></form>;
}

export function ClassworkHub() {
  const { currentClassId, notify, userId, deviceId } = useApp();
  const { records: students } = useClassRecords<StudentData>('student');
  const { records: tasks } = useClassRecords<HomeworkTaskData>('homeworkTask');
  const { records: performances } = useClassRecords<HomeworkPerformanceData>('homeworkPerformance');
  const { records: moduleRecords } = useClassRecords<ClassModuleRecordData>('classModuleRecord');
  const { records: profiles } = useClassRecords<ScheduleProfileData>('scheduleProfile');
  const { records: checkIns } = useClassRecords<ServiceCheckInData>('serviceCheckIn');
  const profile = profiles.find((item) => item.data.classId === currentClassId);
  const enabled = profile?.data.enabledModules ?? ['afterSchoolService'];
  const visibleModules: HubModule[] = ['homework', ...enabled];
  const [active, setActive] = useState<HubModule>('homework');
  const [addingTask, setAddingTask] = useState(false);
  const [performanceTask, setPerformanceTask] = useState<WorkbenchRecord<HomeworkTaskData>>();
  const [addingModule, setAddingModule] = useState(false);
  const [followingUp, setFollowingUp] = useState<WorkbenchRecord<HomeworkPerformanceData>>();
  const [followUpAction, setFollowUpAction] = useState<NonNullable<HomeworkPerformanceData['followUpProgress']>>('talked');
  const [followUpNote, setFollowUpNote] = useState('');
  const studentNames = useMemo(() => new Map(students.map((student) => [student.id, student.data.name])), [students]);
  const activeTasks = tasks.filter((task) => task.data.classId === currentClassId).sort((a, b) => Number(a.data.status === 'closed') - Number(b.data.status === 'closed') || b.data.assignedAt.localeCompare(a.data.assignedAt));
  const taskMap = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  const pending = performances.filter((item) => item.data.classId === currentClassId && item.data.followUpStatus === 'pending').sort((a, b) => (a.data.followUpDueAt ?? '').localeCompare(b.data.followUpDueAt ?? ''));

  async function saveFollowUp(done: boolean) {
    if (!followingUp) return;
    const completed = done && followUpAction !== 'observe';
    const at = new Date().toISOString();
    const history = [...(followingUp.data.followUpHistory ?? []), { at, action: followUpAction, note: followUpNote.trim() || undefined, completed }];
    const updated = await localRepository.update<HomeworkPerformanceData>(followingUp.id, {
      followUpProgress: followUpAction,
      followUpNote: followUpNote.trim() || followingUp.data.followUpNote,
      followUpHistory: history,
      followUpStatus: completed ? 'done' : 'pending',
      followUpCompletedAt: completed ? at : undefined
    });
    await syncRelatedTodo({ userId, deviceId, classId: currentClassId, relatedRecordId: followingUp.id, title: `跟进作业：${taskMap.get(followingUp.data.homeworkId)?.data.title ?? '作业'}`, studentIds: [followingUp.data.studentId], required: true, dueAt: followingUp.data.followUpDueAt, done: completed, tags: ['作业跟进'] });
    notify(completed ? `${studentNames.get(updated.data.studentId) ?? '学生'}的作业跟进已完成` : '跟进进展已保存', 'success');
    setFollowingUp(undefined);
    setFollowUpNote('');
  }

  useEffect(() => {
    if (!visibleModules.includes(active)) setActive('homework');
  }, [active, visibleModules.join('|')]);
  const MetaIcon = moduleMeta[active].icon;
  const currentModuleRecords = moduleRecords.filter((item) => item.data.classId === currentClassId && item.data.module === active).sort((a, b) => b.data.occurredAt.localeCompare(a.data.occurredAt));
  const recentCutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const recentModuleRecords = currentModuleRecords.filter((item) => new Date(item.data.occurredAt).getTime() >= recentCutoff);
  const attentionCount = recentModuleRecords.filter((item) => item.data.result === '需改进' || item.data.result === '提醒' || item.data.result === '需跟进' || item.data.result === '迟到' || item.data.result === '缺席').length;

  function exportModuleCsv() {
    if (active === 'homework' || active === 'afterSchoolService') return;
    const quote = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`;
    const rows = [['时间', '模块', '类型', '名称', '范围/时段', '学生', '结果', '备注'], ...currentModuleRecords.map((record) => {
      const scope = record.data.module === 'duty' ? [record.data.groupName, record.data.area].filter(Boolean).join(' / ')
        : record.data.module === 'dormitory' ? `${record.data.location}${record.data.wholeRoom ? '（整间）' : ''}` : record.data.session;
      return [record.data.occurredAt, moduleMeta[active].label, record.data.kind, record.data.title, scope, record.data.studentIds.map((id) => studentNames.get(id) ?? '已转出学生').join('、'), record.data.result ?? '', record.data.note ?? ''];
    })];
    downloadBlob(new Blob(['\ufeff', rows.map((row) => row.map(quote).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${moduleMeta[active].label}记录-${new Date().toISOString().slice(0, 10)}.csv`);
    notify(`${moduleMeta[active].label}记录已导出`, 'success');
  }

  return <div className="classwork-hub">
    <section className="classwork-module-strip">{visibleModules.map((key) => { const item = moduleMeta[key]; return <button key={key} className={active === key ? 'active' : ''} onClick={() => setActive(key)}><item.icon size={22} /><span><strong>{item.label}</strong><small>{item.detail}</small></span></button>; })}</section>
    <header className="classwork-heading"><div><MetaIcon size={25} /><div><h2>{moduleMeta[active].label}</h2><p>{moduleMeta[active].detail}</p></div></div>{active === 'homework' ? <button className="button primary" onClick={() => setAddingTask(true)}><IconPlus size={18} />新建作业</button> : active !== 'afterSchoolService' ? <div className="row-actions"><button className="button secondary compact" disabled={!currentModuleRecords.length} onClick={exportModuleCsv}>导出 CSV</button><button className="button primary" onClick={() => setAddingModule(true)}><IconPlus size={18} />新增记录</button></div> : null}</header>
    {active === 'homework' && <div className="homework-layout"><section className="surface homework-tasks"><header><h3>作业任务</h3><span>{activeTasks.filter((item) => item.data.status === 'active').length} 项进行中</span></header>{activeTasks.length ? activeTasks.map((task) => { const taskPerformances = performances.filter((item) => item.data.homeworkId === task.id); const taskPending = taskPerformances.filter((item) => item.data.followUpStatus === 'pending').length; return <article key={task.id}><div><span>{task.data.subject}</span><strong>{task.data.title}</strong><p>{new Date(task.data.assignedAt).toLocaleDateString('zh-CN')} 布置{task.data.dueAt ? ` · ${new Date(task.data.dueAt).toLocaleDateString('zh-CN')} 截止` : ''}</p></div><dl><div><dt>已登记</dt><dd>{taskPerformances.length}</dd></div><div className={taskPending ? 'warning' : ''}><dt>待跟进</dt><dd>{taskPending}</dd></div></dl><div className="row-actions"><button className="button secondary compact" onClick={() => setPerformanceTask(task)}>登记表现</button><button className="button tertiary compact" onClick={() => void localRepository.update<HomeworkTaskData>(task.id, { status: task.data.status === 'active' ? 'closed' : 'active' })}>{task.data.status === 'active' ? '关闭' : '重新开启'}</button><button className="icon-button subtle danger" aria-label="删除作业" onClick={() => void localRepository.softDelete(task.id)}><IconTrash size={17} /></button></div></article>; }) : <EmptyState title="还没有作业" detail="新建后可批量登记学生表现和待跟进事项。" />}</section><section className="surface homework-followups"><header><h3>待跟进</h3><span>{pending.length} 人</span></header>{pending.length ? pending.map((record) => <article key={record.id}><div><strong>{studentNames.get(record.data.studentId) ?? '已转出学生'}</strong><p>{taskMap.get(record.data.homeworkId)?.data.title ?? '原作业已删除'} · {homeworkLabels[record.data.status]}</p><small>{record.data.followUpDueAt ? new Date(record.data.followUpDueAt).toLocaleString('zh-CN') : '未设置时间'}{record.data.followUpHistory?.length ? ` · 已记录 ${record.data.followUpHistory.length} 次进展` : ''}</small></div><button className="button secondary compact" onClick={() => { setFollowingUp(record); setFollowUpAction(record.data.followUpProgress ?? 'talked'); setFollowUpNote(''); }}><IconCheck size={16} />记录进展</button></article>) : <EmptyState title="没有待跟进学生" detail="迟交、未交和需订正会自动进入这里。" />}</section></div>}
    {active === 'afterSchoolService' && <section className="surface after-service-history"><header><div><h3>课后服务签到</h3><p>继续复用“今日 → 课务管理”的签到和金额估算，不建立重复数据。</p></div><IconSchoolBell size={24} /></header>{checkIns.filter((item) => item.data.classId === currentClassId).length ? <div>{checkIns.filter((item) => item.data.classId === currentClassId).map((record) => <article key={record.id}><time>{record.data.date}</time><strong>{record.data.startTime}–{record.data.endTime}</strong><span>{record.data.durationMinutes} 分钟 · ¥{record.data.amount.toFixed(2)}</span></article>)}</div> : <EmptyState title="暂无课后服务签到" detail="在今日页的课务管理中完成第一次签到。" />}</section>}
    {active !== 'homework' && active !== 'afterSchoolService' && <><section className="module-summary-strip"><div><span>近 30 天</span><strong>{recentModuleRecords.length}</strong><small>条记录</small></div><div className={attentionCount ? 'attention' : ''}><span>需关注</span><strong>{attentionCount}</strong><small>条</small></div><div><span>{active === 'dormitory' ? '固定名单' : active === 'eveningStudy' ? '名单记录' : '轮换安排'}</span><strong>{currentModuleRecords.filter((item) => item.data.kind === (active === 'duty' ? 'plan' : 'roster')).length}</strong><small>份</small></div></section><section className="surface module-record-list">{currentModuleRecords.length ? currentModuleRecords.map((record) => { const scope = record.data.module === 'duty' ? [record.data.groupName, record.data.area, record.data.rotation === 'weekly' ? '每周' : '每日'].filter(Boolean).join(' · ') : record.data.module === 'dormitory' ? `${record.data.location}${record.data.wholeRoom ? ' · 整间宿舍' : ''}` : record.data.session; return <article key={record.id}><div><span>{record.data.kind === 'roster' ? '固定名单' : record.data.kind === 'plan' ? '轮换安排' : '检查记录'}{record.data.result ? ` · ${record.data.result}` : ''}</span><strong>{record.data.title}</strong><p>{scope || moduleMeta[active].label} · {record.data.studentIds.map((id) => studentNames.get(id)).filter(Boolean).join('、') || '整班/整间记录'}</p><small>{new Date(record.data.occurredAt).toLocaleString('zh-CN')}{record.data.note ? ` · ${record.data.note}` : ''}</small></div><button className="icon-button subtle danger" aria-label="删除记录" onClick={() => void localRepository.softDelete(record.id)}><IconTrash size={17} /></button></article>; }) : <EmptyState title={`还没有${moduleMeta[active].label}记录`} detail="新增记录后，关联学生的内容会进入个人时间线。" />}</section></>}
    <Modal open={addingTask} title="新建作业" onClose={() => setAddingTask(false)} wide><HomeworkTaskForm onClose={() => setAddingTask(false)} /></Modal>
    <Modal open={Boolean(performanceTask)} title={performanceTask ? `登记表现 · ${performanceTask.data.title}` : '登记作业表现'} onClose={() => setPerformanceTask(undefined)} wide>{performanceTask && <HomeworkPerformanceForm task={performanceTask} students={students} performances={performances} onClose={() => setPerformanceTask(undefined)} />}</Modal>
    <Modal open={Boolean(followingUp)} title={followingUp ? `作业跟进 · ${studentNames.get(followingUp.data.studentId) ?? '学生'}` : '作业跟进'} onClose={() => setFollowingUp(undefined)}>{followingUp && <form className="stack-form" onSubmit={(event) => { event.preventDefault(); void saveFollowUp(false); }}><Field label="本次动作"><SelectInput value={followUpAction} onChange={(event) => setFollowUpAction(event.target.value as typeof followUpAction)}><option value="talked">已谈话</option><option value="tutored">已辅导</option><option value="resubmitted">已补交/重交</option><option value="observe">继续观察</option></SelectInput></Field><Field label="过程备注" hint="每次保存都会追加到学生档案，不覆盖以前记录"><TextArea value={followUpNote} onChange={(event) => setFollowUpNote(event.target.value)} placeholder="例如：已说明错因，约定明天补交" /></Field>{followingUp.data.followUpHistory?.length ? <div className="followup-history"><strong>已有进展</strong>{followingUp.data.followUpHistory.slice().reverse().map((item) => <p key={`${item.at}-${item.action}`}><time>{new Date(item.at).toLocaleString('zh-CN')}</time> · {item.action === 'talked' ? '已谈话' : item.action === 'tutored' ? '已辅导' : item.action === 'resubmitted' ? '已补交/重交' : '继续观察'}{item.note ? ` · ${item.note}` : ''}</p>)}</div> : null}<FormActions><button className="button secondary" type="button" onClick={() => setFollowingUp(undefined)}>取消</button><button className="button secondary" type="submit">仅保存进展</button><button className="button primary" type="button" disabled={followUpAction === 'observe'} onClick={() => void saveFollowUp(true)}>保存并完成</button></FormActions></form>}</Modal>
    <Modal open={addingModule} title={`新增${moduleMeta[active].label}记录`} onClose={() => setAddingModule(false)} wide>{active !== 'homework' && active !== 'afterSchoolService' && <ModuleRecordForm module={active} students={students} onClose={() => setAddingModule(false)} />}</Modal>
  </div>;
}
