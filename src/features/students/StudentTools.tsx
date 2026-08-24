import { useEffect, useState, type FormEvent } from 'react';
import { IconRefresh, IconUsersGroup } from '@tabler/icons-react';
import { useApp } from '../../app/AppContext';
import { localRepository, type BatchMutation } from '../../data/localRepository';
import type { GroupPlanData, InterventionPlanData, StudentData, WorkbenchRecord } from '../../domain/types';
import { useRecords } from '../../hooks/useRecords';
import { Field, FormActions, SelectInput, TextArea, TextInput } from '../../ui/Form';
import { EmptyState } from '../../ui/States';

const MAX_GROUP_COUNT = 20;

export function GroupingTool({ students, classId, onBack }: { students: WorkbenchRecord<StudentData>[]; classId: string; onBack: () => void }) {
  const { userId, deviceId, notify } = useApp();
  const { records } = useRecords<GroupPlanData>('groupPlan');
  const plans = records.filter((item) => item.data.classId === classId);
  const current = plans.find((item) => item.data.active) ?? plans[0];
  const [name, setName] = useState('课堂分组');
  const [count, setCount] = useState(6);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [leaders, setLeaders] = useState<Record<string, string>>({});

  useEffect(() => {
    if (current) { setName(current.data.name); setCount(current.data.groupCount); setAssignments(current.data.assignments); setLeaders(current.data.leaders); }
    else autoGroup();
    // autoGroup is deterministic for the current student list and intentionally runs only when the active plan changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, students.length]);

  function autoGroup() {
    const next: Record<string, string> = {};
    [...students].sort((a, b) => (a.data.pinyin || a.data.name).localeCompare(b.data.pinyin || b.data.name)).forEach((student, index) => { next[student.id] = `${(index % Math.max(1, count)) + 1}组`; });
    setAssignments(next);
  }

  async function save() {
    const data: GroupPlanData = { classId, name: name.trim() || '分组方案', groupCount: count, assignments, leaders, active: true };
    const mutations: BatchMutation<GroupPlanData>[] = plans.filter((item) => item.data.active && item.id !== current?.id).map((item) => ({ kind: 'update', id: item.id, data: { ...item.data, active: false } }));
    if (current) mutations.push({ kind: 'update', id: current.id, data });
    else mutations.push({ kind: 'create', data });
    await localRepository.batchMutate(userId, deviceId, 'groupPlan', mutations);
    notify('分组方案已保存到本机', 'success');
  }

  const groups = Array.from({ length: count }, (_, index) => `${index + 1}组`);
  return <div className="student-tool-page">
    <header className="tool-page-header"><button className="button secondary compact" onClick={onBack}>返回学生</button><div><h1>分组管理</h1><p>自动均分后仍可逐人调整，并为每组指定组长。</p></div><button className="button primary" onClick={() => void save()}>保存方案</button></header>
    <section className="surface stack-form"><div className="form-grid three"><Field label="方案名称"><TextInput value={name} onChange={(event) => setName(event.target.value)} /></Field><Field label="小组数量"><TextInput type="number" min={1} max={MAX_GROUP_COUNT} value={count} onChange={(event) => setCount(Math.max(1, Math.min(MAX_GROUP_COUNT, Number(event.target.value) || 1)))} /></Field><div className="field action-field"><span className="field-label">自动分配</span><button className="button secondary" onClick={autoGroup}><IconRefresh size={17} />按姓名均分</button></div></div></section>
    <section className="group-board">{groups.map((group) => {
      const members = students.filter((student) => assignments[student.id] === group);
      return <article className="surface group-column" key={group}><header><div><strong>{group}</strong><span>{members.length} 人</span></div><SelectInput aria-label={`${group}组长`} value={leaders[group] ?? ''} onChange={(event) => setLeaders((value) => ({ ...value, [group]: event.target.value }))}><option value="">未指定组长</option>{members.map((student) => <option key={student.id} value={student.id}>{student.data.name}</option>)}</SelectInput></header>{members.map((student) => <div className="tool-student-row" key={student.id}><span>{student.data.name}</span><SelectInput aria-label={`${student.data.name}所在小组`} value={assignments[student.id] ?? group} onChange={(event) => setAssignments((value) => ({ ...value, [student.id]: event.target.value }))}>{groups.map((item) => <option key={item}>{item}</option>)}</SelectInput></div>)}</article>;
    })}</section>
  </div>;
}

export function InterventionTool({ students, classId, onBack }: { students: WorkbenchRecord<StudentData>[]; classId: string; onBack: () => void }) {
  const { userId, deviceId, notify } = useApp();
  const { records } = useRecords<InterventionPlanData>('interventionPlan');
  const plans = records.filter((item) => item.data.classId === classId);
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState<InterventionPlanData['type']>('临界生跟进');
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [basis, setBasis] = useState('');
  const [goal, setGoal] = useState('');
  const [measure, setMeasure] = useState('');
  const [reviewDate, setReviewDate] = useState('');
  const [selected, setSelected] = useState<string[]>([]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || !goal.trim() || !measure.trim() || !selected.length) return;
    await localRepository.create<InterventionPlanData>(userId, deviceId, 'interventionPlan', {
      classId, name: name.trim(), type, studentIds: selected, subject: subject.trim() || undefined,
      basis: basis.trim(), goal: goal.trim(), measure: measure.trim(), reviewDate: reviewDate || undefined,
      status: '进行中', followUps: []
    });
    notify('跟进计划已保存', 'success');
    setAdding(false); setName(''); setSelected([]); setBasis(''); setGoal(''); setMeasure('');
  }

  async function setStatus(plan: WorkbenchRecord<InterventionPlanData>, status: InterventionPlanData['status']) {
    await localRepository.update<InterventionPlanData>(plan.id, { status });
  }

  return <div className="student-tool-page">
    <header className="tool-page-header"><button className="button secondary compact" onClick={onBack}>返回学生</button><div><h1>培优辅差</h1><p>只记录事实、目标和行动，不给学生贴永久标签。</p></div><button className="button primary" onClick={() => setAdding((value) => !value)}>{adding ? '收起表单' : '新建计划'}</button></header>
    {adding && <form className="surface stack-form" onSubmit={submit}><div className="form-grid three"><Field label="计划名称"><TextInput required value={name} onChange={(event) => setName(event.target.value)} /></Field><Field label="类型"><SelectInput value={type} onChange={(event) => setType(event.target.value as InterventionPlanData['type'])}><option>培优</option><option>补弱</option><option>临界生跟进</option></SelectInput></Field><Field label="关联科目"><TextInput value={subject} onChange={(event) => setSubject(event.target.value)} /></Field><Field label="复查日期"><TextInput type="date" value={reviewDate} onChange={(event) => setReviewDate(event.target.value)} /></Field></div><Field label="当前依据"><TextArea value={basis} onChange={(event) => setBasis(event.target.value)} placeholder="例如：连续两次数学基础题失分率较高" /></Field><Field label="目标"><TextArea required value={goal} onChange={(event) => setGoal(event.target.value)} /></Field><Field label="措施"><TextArea required value={measure} onChange={(event) => setMeasure(event.target.value)} /></Field><Field label="选择学生"><div className="student-picker">{students.map((student) => <label key={student.id}><input type="checkbox" checked={selected.includes(student.id)} onChange={(event) => setSelected((value) => event.target.checked ? [...value, student.id] : value.filter((id) => id !== student.id))} /><span>{student.data.name}</span></label>)}</div></Field><FormActions><button className="button secondary" type="button" onClick={() => setAdding(false)}>取消</button><button className="button primary" disabled={!name.trim() || !goal.trim() || !measure.trim() || !selected.length}>保存计划</button></FormActions></form>}
    {plans.length ? <section className="intervention-grid">{plans.map((plan) => <article className="surface intervention-card" key={plan.id}><header><span className="status-chip">{plan.data.type}</span><SelectInput aria-label={`${plan.data.name}状态`} value={plan.data.status} onChange={(event) => void setStatus(plan, event.target.value as InterventionPlanData['status'])}><option>进行中</option><option>已完成</option><option>已暂停</option></SelectInput></header><h2>{plan.data.name}</h2><p>{plan.data.subject || '综合'} · {plan.data.studentIds.length} 名学生{plan.data.reviewDate ? ` · ${plan.data.reviewDate}复查` : ''}</p><dl><div><dt>依据</dt><dd>{plan.data.basis || '未填写'}</dd></div><div><dt>目标</dt><dd>{plan.data.goal}</dd></div><div><dt>措施</dt><dd>{plan.data.measure}</dd></div></dl><div className="member-chips">{plan.data.studentIds.map((id) => <span key={id}>{students.find((student) => student.id === id)?.data.name ?? '已删除学生'}</span>)}</div></article>)}</section> : !adding && <section className="surface"><EmptyState title="还没有跟进计划" detail="可手工选择学生建立培优、补弱或临界生跟进计划。" action={<IconUsersGroup size={28} />} /></section>}
  </div>;
}
