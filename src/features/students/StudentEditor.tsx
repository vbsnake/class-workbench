import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { pinyin } from 'pinyin-pro';
import { IconCamera, IconChevronRight, IconEdit, IconMessageCircle, IconPaperclip, IconTrash, IconUser } from '@tabler/icons-react';
import { useApp } from '../../app/AppContext';
import { attachmentService } from '../../data/attachmentService';
import { db } from '../../data/database';
import { localRepository } from '../../data/localRepository';
import type {
  ClassModuleRecordData, DailyData, ExamData, HomeworkPerformanceData, HomeworkTaskData,
  ScoreData, StudentConversationData, StudentData, TodoData, TraceData, WorkbenchRecord
} from '../../domain/types';
import { useClassRecords, useRecords } from '../../hooks/useRecords';
import { Field, FormActions, SelectInput, TextArea, TextInput } from '../../ui/Form';
import { Modal } from '../../ui/Modal';
import { buildStudentTimeline, type StudentTimelineEvent, type TimelineCategory } from './studentTimeline';

export function StudentAvatar({ student, size = 'normal' }: { student: WorkbenchRecord<StudentData>; size?: 'normal' | 'large' }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let objectUrl = '';
    if (student.data.avatarAttachmentId) {
      void db.attachments.get(student.data.avatarAttachmentId).then((attachment) => {
        const blob = attachment?.thumbnail ?? attachment?.blob;
        if (blob) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      });
    }
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [student.data.avatarAttachmentId]);
  if (url) return <img className={`student-photo ${size}`} src={url} alt={`${student.data.name}的头像`} />;
  return <span className={`avatar ${size} ${student.data.avatarColor ?? 'blue'}`}>{student.data.name.slice(-1)}</span>;
}

interface EditorProps {
  open: boolean;
  record: WorkbenchRecord<StudentData> | null;
  classId: string;
  onClose: () => void;
}

export function StudentEditor({ open, record, classId, onClose }: EditorProps) {
  const { userId, deviceId, notify } = useApp();
  const [form, setForm] = useState<Partial<StudentData>>({ residence: '住校', gender: '未填写' });
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(record ? { ...record.data } : { residence: '住校', gender: '未填写' });
    setPhoto(null);
    setError('');
  }, [open, record]);

  const change = (key: keyof StudentData, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const changeSeating = (key: 'heightCm' | 'visionMaxRow', value: string) => setForm((current) => ({
    ...current,
    seatingProfile: { ...current.seatingProfile, [key]: value ? Number(value) : undefined }
  }));
  const changeSeatingText = (key: 'fixedSeat' | 'seatPreference' | 'note', value: string) => setForm((current) => ({
    ...current,
    seatingProfile: { ...current.seatingProfile, [key]: value || undefined }
  }));
  const changeSeatingSubjects = (key: 'strengthSubjects' | 'supportSubjects', value: string) => setForm((current) => ({
    ...current,
    seatingProfile: { ...current.seatingProfile, [key]: [...new Set(value.split(/[，,、\s]+/).map((item) => item.trim()).filter(Boolean))] }
  }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const name = form.name?.trim() ?? '';
    const studentNo = form.studentNo?.trim() ?? '';
    if (!name) return setError('请填写姓名');
    setBusy(true);
    try {
      const students = await localRepository.list<StudentData>(userId, 'student');
      if (studentNo && students.some((student) => student.id !== record?.id && (student.data.classId ?? classId) === classId && student.data.studentNo === studentNo)) {
        throw new Error('当前班级已存在相同学号');
      }
      const syllables = pinyin(name, { toneType: 'none', type: 'array' });
      let avatarAttachmentId = form.avatarAttachmentId;
      if (photo) avatarAttachmentId = (await attachmentService.saveLocal(userId, deviceId, photo)).id;
      const data: StudentData = {
        ...record?.data,
        ...form,
        classId,
        name,
        studentNo,
        pinyin: syllables.join(''),
        initials: syllables.map((item) => item[0]).join(''),
        gender: form.gender === '男' || form.gender === '女' ? form.gender : '未填写',
        residence: form.residence === '走读' ? '走读' : '住校',
        avatarAttachmentId
      };
      if (record) await localRepository.update<StudentData>(record.id, data);
      else await localRepository.create<StudentData>(userId, deviceId, 'student', data);
      notify(record ? '学生档案已更新' : '学生已保存到本机', 'success');
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  return <Modal open={open} title={record ? '编辑学生档案' : '添加学生'} onClose={onClose} wide>
    <form className="stack-form" onSubmit={submit}>
      <section className="student-photo-editor">
        <div className="avatar large blue"><IconUser size={28} /></div>
        <div><strong>{photo?.name ?? (record?.data.avatarAttachmentId ? '已保存本地照片' : '默认头像')}</strong><p>照片压缩后仅保存到应用私有目录，不自动上传或写入系统相册。</p></div>
        <label className="button secondary compact"><IconCamera size={17} />选择或拍摄<input className="sr-only" type="file" accept="image/*" capture="user" onChange={(event) => setPhoto(event.target.files?.[0] ?? null)} /></label>
      </section>
      <div className="form-grid three">
        <Field label="姓名（必填）" error={error}><TextInput value={form.name ?? ''} onChange={(event) => change('name', event.target.value)} autoFocus /></Field>
        <Field label="学号" hint="可暂缺；同一班级非空学号不能重复。"><TextInput value={form.studentNo ?? ''} onChange={(event) => change('studentNo', event.target.value)} /></Field>
        <Field label="性别"><SelectInput value={form.gender ?? '未填写'} onChange={(event) => change('gender', event.target.value)}><option>未填写</option><option>男</option><option>女</option></SelectInput></Field>
        <Field label="民族"><TextInput value={form.ethnicity ?? ''} onChange={(event) => change('ethnicity', event.target.value)} /></Field>
        <Field label="生日"><TextInput type="date" value={form.birthDate ?? ''} onChange={(event) => change('birthDate', event.target.value)} /></Field>
        <Field label="住校状态"><SelectInput value={form.residence ?? '住校'} onChange={(event) => change('residence', event.target.value)}><option>住校</option><option>走读</option></SelectInput></Field>
        <Field label="小组"><TextInput value={form.group ?? ''} onChange={(event) => change('group', event.target.value)} /></Field>
        <Field label="座位"><TextInput value={form.seat ?? ''} onChange={(event) => change('seat', event.target.value)} placeholder="例如 3-2" /></Field>
        <Field label="班级角色"><TextInput value={form.role ?? ''} onChange={(event) => change('role', event.target.value)} placeholder="例如 学习委员" /></Field>
        <Field label="监护人"><TextInput value={form.guardian ?? ''} onChange={(event) => change('guardian', event.target.value)} /></Field>
        <Field label="联系电话"><TextInput inputMode="tel" value={form.guardianPhone ?? ''} onChange={(event) => change('guardianPhone', event.target.value)} /></Field>
      </div>
      <Field label="家庭住址"><TextArea value={form.address ?? ''} onChange={(event) => change('address', event.target.value)} /></Field>
      <section className="profile-subform">
        <div><h3>排座设置</h3><p>这些信息只用于本机排座，不进入普通名单或打印座位表。</p></div>
        <div className="form-grid three">
          <Field label="身高（厘米）"><TextInput type="number" min={80} max={230} value={form.seatingProfile?.heightCm ?? ''} onChange={(event) => changeSeating('heightCm', event.target.value)} /></Field>
          <Field label="视力照顾最远行数"><TextInput type="number" min={1} max={12} value={form.seatingProfile?.visionMaxRow ?? ''} onChange={(event) => changeSeating('visionMaxRow', event.target.value)} placeholder="例如 2" /></Field>
          <Field label="固定座位"><TextInput value={form.seatingProfile?.fixedSeat ?? ''} onChange={(event) => changeSeatingText('fixedSeat', event.target.value)} placeholder="例如 1-3" /></Field>
          <Field label="座位偏好"><SelectInput value={form.seatingProfile?.seatPreference ?? '无'} onChange={(event) => changeSeatingText('seatPreference', event.target.value)}><option>无</option><option>靠左</option><option>靠右</option><option>靠过道</option></SelectInput></Field>
          <Field label="优势学科"><TextInput value={(form.seatingProfile?.strengthSubjects ?? []).join('、')} onChange={(event) => changeSeatingSubjects('strengthSubjects', event.target.value)} placeholder="数学、物理" /></Field>
          <Field label="需要帮助的学科"><TextInput value={(form.seatingProfile?.supportSubjects ?? []).join('、')} onChange={(event) => changeSeatingSubjects('supportSubjects', event.target.value)} placeholder="英语、化学" /></Field>
        </div>
        <Field label="排座备注"><TextArea value={form.seatingProfile?.note ?? ''} onChange={(event) => changeSeatingText('note', event.target.value)} placeholder="仅供教师查看，不直接参与算法" /></Field>
      </section>
      <FormActions><button className="button secondary" type="button" onClick={onClose}>取消</button><button className="button primary" type="submit" disabled={busy || !form.name?.trim()}>{busy ? '保存中…' : '保存档案'}</button></FormActions>
    </form>
  </Modal>;
}

const timelineFilters: Array<{ key: 'all' | TimelineCategory; label: string }> = [
  { key: 'all', label: '全部' }, { key: 'conversation', label: '谈话' }, { key: 'homework', label: '作业' },
  { key: 'daily', label: '日常' }, { key: 'exam', label: '成绩' }, { key: 'trace', label: '留痕' },
  { key: 'todo', label: '待办' }, { key: 'module', label: '班务' }
];

const timelineCategoryLabels: Record<TimelineCategory, string> = {
  daily: '日常', trace: '留痕', conversation: '谈话', homework: '作业', exam: '成绩', todo: '待办', module: '班务'
};

export function StudentProfile({
  record, onClose, onEdit, onConversation
}: {
  record: WorkbenchRecord<StudentData> | null;
  onClose: () => void;
  onEdit: () => void;
  onConversation: (conversation?: WorkbenchRecord<StudentConversationData>) => void;
}) {
  const { notify } = useApp();
  const { records: daily } = useClassRecords<DailyData>('daily');
  const { records: traces } = useClassRecords<TraceData>('trace');
  const { records: todos } = useClassRecords<TodoData>('todo');
  const { records: scores } = useRecords<ScoreData>('score');
  const { records: exams } = useClassRecords<ExamData>('exam');
  const { records: conversations } = useClassRecords<StudentConversationData>('studentConversation');
  const { records: homeworkTasks } = useClassRecords<HomeworkTaskData>('homeworkTask');
  const { records: homeworkPerformance } = useClassRecords<HomeworkPerformanceData>('homeworkPerformance');
  const { records: modules } = useClassRecords<ClassModuleRecordData>('classModuleRecord');
  const [tab, setTab] = useState<'timeline' | 'info' | 'scores'>('timeline');
  const [filter, setFilter] = useState<'all' | TimelineCategory>('all');
  const [selectedEvent, setSelectedEvent] = useState<StudentTimelineEvent>();
  const studentDaily = useMemo(() => record ? daily.filter((item) => item.data.studentIds.includes(record.id)) : [], [daily, record]);
  if (!record) return null;
  const studentRecord = record;
  const points = studentDaily.filter((item) => item.data.category === 'points').reduce((sum, item) => sum + (item.data.pointsDirection === 'subtract' ? -1 : 1) * (item.data.points ?? 0), 0);
  const history = exams.map((exam) => {
    const rows = scores.filter((score) => score.data.examId === exam.id && score.data.studentId === studentRecord.id && !score.data.absent && score.data.rawScore !== null);
    return { exam, total: rows.reduce((sum, score) => sum + (score.data.rawScore ?? 0), 0), count: rows.length };
  }).filter((item) => item.count).sort((a, b) => b.exam.data.date.localeCompare(a.exam.data.date));
  const timeline = buildStudentTimeline({
    studentId: record.id, daily, traces, conversations, homeworkTasks, homeworkPerformance, exams, scores, todos, modules
  });
  const filteredTimeline = filter === 'all' ? timeline : timeline.filter((event) => event.sourceType === filter);
  const studentConversations = conversations.filter((item) => item.data.participantStudentIds.includes(record.id));
  const pendingFollowUps = timeline.filter((event) => event.status === 'pending').length;

  async function remove() {
    const references = studentDaily.length + traces.filter((item) => item.data.studentIds.includes(studentRecord.id)).length + scores.filter((item) => item.data.studentId === studentRecord.id).length;
    if (!window.confirm(`该学生关联 ${references} 条记录。删除后将进入“最近删除”，关联记录不会被静默清除。是否继续？`)) return;
    await localRepository.softDelete(studentRecord.id);
    notify('学生已移入最近删除', 'success');
    onClose();
  }

  function openEvent(event: StudentTimelineEvent) {
    if (event.sourceType === 'conversation') {
      const conversation = conversations.find((item) => item.id === event.sourceRecordId);
      if (conversation) onConversation(conversation);
      return;
    }
    setSelectedEvent(event);
  }

  return <Modal open title="学生档案" onClose={onClose} wide>
    <div className="student-profile-head"><StudentAvatar student={record} size="large" /><div><h3>{record.data.name}</h3><p>{record.data.studentNo || '学号未填写'} · {record.data.residence} · {record.data.group || '未分组'}</p>{record.data.role && <span className="status-chip">{record.data.role}</span>}</div><div className="row-actions"><button className="button primary compact" onClick={() => onConversation()}><IconMessageCircle size={17} />记录谈话</button><button className="button secondary compact" onClick={onEdit}><IconEdit size={17} />编辑</button><button className="icon-button danger" onClick={() => void remove()} aria-label="删除学生"><IconTrash size={18} /></button></div></div>
    <section className="profile-metrics"><div><span>请假</span><strong>{studentDaily.filter((item) => item.data.category === 'leave').length}</strong></div><div><span>违纪</span><strong>{studentDaily.filter((item) => item.data.category === 'discipline').length}</strong></div><div><span>积分</span><strong>{points > 0 ? '+' : ''}{points}</strong></div><div><span>留痕</span><strong>{traces.filter((item) => item.data.studentIds.includes(record.id)).length}</strong></div><div><span>待办</span><strong>{todos.filter((item) => item.data.studentIds.includes(record.id) && !item.data.completed).length}</strong></div><div><span>考试</span><strong>{history.length}</strong></div></section>
    <div className="segmented profile-tabs"><button className={tab === 'timeline' ? 'active' : ''} onClick={() => setTab('timeline')}>时间线</button><button className={tab === 'info' ? 'active' : ''} onClick={() => setTab('info')}>基本信息</button><button className={tab === 'scores' ? 'active' : ''} onClick={() => setTab('scores')}>成绩</button></div>
    {tab === 'timeline' && <section className="profile-timeline-section"><header><div><h3>统一时间线</h3><p>谈话 {studentConversations.length} 次 · 待跟进 {pendingFollowUps} 项</p></div></header><div className="timeline-filters" role="tablist">{timelineFilters.map((item) => <button key={item.key} className={filter === item.key ? 'active' : ''} onClick={() => { setFilter(item.key); setSelectedEvent(undefined); }}>{item.label}</button>)}</div>{filteredTimeline.length ? <div className="student-timeline">{filteredTimeline.map((event) => <button key={event.id} className={`timeline-row ${event.status ?? 'info'}`} onClick={() => openEvent(event)}><span className="timeline-marker" /><time>{new Date(event.occurredAt).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}</time><div><span>{timelineCategoryLabels[event.sourceType]}</span><strong>{event.title}</strong>{event.summary && <p>{event.summary}</p>}</div><div className="timeline-row-meta">{event.attachmentIds.length > 0 && <span><IconPaperclip size={14} />{event.attachmentIds.length}</span>}{event.status === 'pending' && <span className="status-chip warning">待跟进</span>}{event.status === 'done' && <span className="status-chip success">已完成</span>}<IconChevronRight size={18} /></div></button>)}</div> : <div className="profile-timeline-empty"><IconMessageCircle size={28} /><strong>还没有相关记录</strong><p>后续请假、谈话、作业和成绩会自动出现在这里。</p></div>}{selectedEvent && <article className="timeline-detail"><header><div><span>{timelineCategoryLabels[selectedEvent.sourceType]}</span><h4>{selectedEvent.title}</h4></div><button className="button tertiary compact" onClick={() => setSelectedEvent(undefined)}>收起</button></header><p>{selectedEvent.summary || '该记录没有补充说明。'}</p><small>{new Date(selectedEvent.occurredAt).toLocaleString('zh-CN')} · 来源记录 {selectedEvent.sourceRecordId.slice(0, 8)}</small></article>}</section>}
    {tab === 'info' && <section className="profile-section"><h3>基本信息</h3><dl className="detail-list"><div><dt>性别</dt><dd>{record.data.gender || '未填写'}</dd></div><div><dt>生日</dt><dd>{record.data.birthDate || '未填写'}</dd></div><div><dt>民族</dt><dd>{record.data.ethnicity || '未填写'}</dd></div><div><dt>座位</dt><dd>{record.data.seat || '未填写'}</dd></div><div><dt>身高</dt><dd>{record.data.seatingProfile?.heightCm ? `${record.data.seatingProfile.heightCm} cm` : '未填写'}</dd></div><div><dt>视力照顾</dt><dd>{record.data.seatingProfile?.visionMaxRow ? `最远第 ${record.data.seatingProfile.visionMaxRow} 排` : '无'}</dd></div><div><dt>座位偏好</dt><dd>{record.data.seatingProfile?.seatPreference || '无'}</dd></div><div><dt>监护人</dt><dd>{record.data.guardian || '未填写'}</dd></div><div><dt>联系电话</dt><dd>{record.data.guardianPhone || '未填写'}</dd></div><div><dt>地址</dt><dd>{record.data.address || '未填写'}</dd></div></dl></section>}
    {tab === 'scores' && <section className="profile-section"><h3>历次考试</h3>{history.length ? history.map((item) => <article className="profile-event" key={item.exam.id}><span>{item.exam.data.name}</span><strong>{item.total} 分</strong><time>{item.exam.data.date}</time></article>) : <p className="muted">暂无考试成绩</p>}</section>}
  </Modal>;
}
