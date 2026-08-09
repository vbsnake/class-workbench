import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  IconBell,
  IconCalendarCog,
  IconCalendarEvent,
  IconCheck,
  IconCircle,
  IconClock,
  IconEdit,
  IconMicrophone,
  IconPlus,
  IconSchoolBell,
  IconSparkles,
  IconTrash,
  IconUserCheck,
  IconUsers
} from '@tabler/icons-react';
import { useApp } from '../../app/AppContext';
import { localRepository } from '../../data/localRepository';
import type {
  DailyData,
  ExamCountdownData,
  ScheduleData,
  ScheduleOverrideData,
  ScheduleProfileData,
  ServiceCheckInData,
  StudentData,
  TodoData,
  WorkbenchRecord
} from '../../domain/types';
import { sortTodos } from '../../domain/statistics';
import { useClassRecords } from '../../hooks/useRecords';
import { Field, FormActions, SelectInput, TextInput } from '../../ui/Form';
import { Modal } from '../../ui/Modal';
import { EmptyState, LoadingRows, OfflineBanner } from '../../ui/States';
import { ScheduleManager } from './ScheduleManager';
import { countdownDays, dateKey, leaveDynamics, parseChineseTodo, resolveDaySchedule, type TodoDraft } from './todayDomain';

function defaultWeekStart() {
  const date = new Date();
  const day = date.getDay() || 7;
  date.setDate(date.getDate() - day + 1);
  return dateKey(date);
}

function formatDue(value?: string) {
  if (!value) return '未设截止时间';
  return new Date(value).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function TodoEditor({ record, onClose }: { record: WorkbenchRecord<TodoData> | null; onClose: () => void }) {
  const { notify } = useApp();
  const [title, setTitle] = useState(record?.data.title ?? '');
  const [dueAt, setDueAt] = useState(record?.data.dueAt?.slice(0, 16) ?? '');
  const [priority, setPriority] = useState<TodoData['priority']>(record?.data.priority ?? 'normal');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!record || !title.trim()) return;
    await localRepository.update<TodoData>(record.id, { title: title.trim(), dueAt: dueAt || undefined, priority });
    notify('待办已更新', 'success');
    onClose();
  }

  return <Modal open={Boolean(record)} title="编辑待办" onClose={onClose}><form className="stack-form" onSubmit={submit}>
    <Field label="待办内容"><TextInput value={title} onChange={(event) => setTitle(event.target.value)} autoFocus /></Field>
    <Field label="截止时间"><TextInput type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} /></Field>
    <Field label="优先级"><SelectInput value={priority} onChange={(event) => setPriority(event.target.value as TodoData['priority'])}><option value="high">高</option><option value="normal">普通</option><option value="low">低</option></SelectInput></Field>
    <FormActions><button className="button secondary" type="button" onClick={onClose}>取消</button><button className="button primary" type="submit">保存</button></FormActions>
  </form></Modal>;
}

function CountdownEditor({ onClose }: { onClose: () => void }) {
  const { userId, deviceId, currentClassId, notify } = useApp();
  const [name, setName] = useState('期中考试');
  const [examDate, setExamDate] = useState(dateKey(new Date(Date.now() + 30 * 86_400_000)));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || !examDate) return;
    await localRepository.create<ExamCountdownData>(userId, deviceId, 'examCountdown', { classId: currentClassId, name: name.trim(), examDate, enabled: true, color: 'blue' });
    notify('考试倒计时已添加', 'success');
    onClose();
  }
  return <form className="stack-form" onSubmit={submit}><Field label="考试名称"><TextInput value={name} onChange={(event) => setName(event.target.value)} /></Field><Field label="考试日期"><TextInput type="date" value={examDate} onChange={(event) => setExamDate(event.target.value)} /></Field><FormActions><button className="button secondary" type="button" onClick={onClose}>取消</button><button className="button primary" type="submit">添加</button></FormActions></form>;
}

export function TodayPage() {
  const { userId, deviceId, currentClassId, notify, syncEngine, openDaily } = useApp();
  const { records: todos, loading } = useClassRecords<TodoData>('todo');
  const { records: schedules } = useClassRecords<ScheduleData>('schedule');
  const { records: overrides } = useClassRecords<ScheduleOverrideData>('scheduleOverride');
  const { records: profiles } = useClassRecords<ScheduleProfileData>('scheduleProfile');
  const { records: countdowns } = useClassRecords<ExamCountdownData>('examCountdown');
  const { records: daily } = useClassRecords<DailyData>('daily');
  const { records: students } = useClassRecords<StudentData>('student');
  const { records: serviceCheckIns } = useClassRecords<ServiceCheckInData>('serviceCheckIn');
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState<WorkbenchRecord<TodoData> | null>(null);
  const [managerOpen, setManagerOpen] = useState(false);
  const [countdownOpen, setCountdownOpen] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState<TodoDraft | null>(null);
  const [listening, setListening] = useState(false);
  const current = new Date();
  const profile = profiles.find((item) => item.data.classId === currentClassId)?.data;
  const homeModules = profile?.homeModules ?? ['countdown', 'todo', 'course', 'dynamics'];
  const serviceEnabled = (profile?.enabledModules ?? ['afterSchoolService']).includes('afterSchoolService');
  const todaySchedule = resolveDaySchedule(schedules, overrides, current, profile?.weekStartsOn ?? defaultWeekStart());
  const sorted = useMemo(() => sortTodos(todos), [todos]);
  const openTodos = sorted.filter((item) => !item.data.completed);
  const dynamics = leaveDynamics(daily, current);
  const studentNames = useMemo(() => new Map(students.map((item) => [item.id, item.data.name])), [students]);
  const activeCountdowns = countdowns.filter((item) => item.data.enabled && item.data.classId === currentClassId).sort((a, b) => a.data.examDate.localeCompare(b.data.examDate)).slice(0, 3);
  const todayService = serviceCheckIns.find((item) => item.data.date === dateKey(current) && item.data.status === 'checked-in');

  useEffect(() => {
    if (!profile?.reminderEnabled) return;
    const checkReminders = () => {
      const now = new Date();
      const dueTodo = todos.find((item) => !item.data.completed && item.data.reminderAt && new Date(item.data.reminderAt).getTime() <= now.getTime() && !sessionStorage.getItem(`todo-reminded-${item.id}-${dateKey(now)}`));
      if (dueTodo) {
        sessionStorage.setItem(`todo-reminded-${dueTodo.id}-${dateKey(now)}`, '1');
        notify(`待办提醒：${dueTodo.data.title}`);
        if ('Notification' in window && Notification.permission === 'granted') new Notification('班级工作台待办', { body: dueTodo.data.title });
        return;
      }
      if (!serviceEnabled) return;
      const lead = profile.serviceReminderMinutes ?? 20;
      const nextCourse = todaySchedule.find((item) => {
        const start = new Date(`${dateKey(now)}T${item.data.startTime}:00`);
        const minutes = (start.getTime() - now.getTime()) / 60_000;
        return minutes >= 0 && minutes <= lead && !sessionStorage.getItem(`course-reminded-${dateKey(now)}-${item.data.period}`);
      });
      if (nextCourse) {
        sessionStorage.setItem(`course-reminded-${dateKey(now)}-${nextCourse.data.period}`, '1');
        const message = `${nextCourse.data.startTime} 第 ${nextCourse.data.period} 节 ${nextCourse.data.subject} · ${nextCourse.data.room}`;
        notify(`课务提醒：${message}`);
        if ('Notification' in window && Notification.permission === 'granted') new Notification('班级工作台课务', { body: message });
      }
    };
    checkReminders();
    const timer = window.setInterval(checkReminders, 60_000);
    return () => window.clearInterval(timer);
  }, [profile?.reminderEnabled, profile?.serviceReminderMinutes, serviceEnabled, todaySchedule, todos, notify]);

  async function createTodo(data: TodoData) {
    const draft = data as TodoDraft;
    const { warnings: _warnings, recognizedStudentNames: _studentNames, ...cleanData } = draft;
    await localRepository.create<TodoData>(userId, deviceId, 'todo', { ...cleanData, classId: currentClassId });
    setTitle('');
    setVoiceDraft(null);
    notify('待办已保存到本机', 'success');
    window.setTimeout(() => void syncEngine.sync('待办已修改'), 600);
  }

  async function addTodo(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return notify('请输入待办内容', 'error');
    await createTodo({ title: title.trim(), completed: false, priority: 'normal', tags: [], studentIds: [] });
  }

  function reviewText() {
    if (!title.trim()) return notify('先输入一句自然语言待办', 'error');
    setVoiceDraft(parseChineseTodo(title, students));
  }

  function voiceInput() {
    type Recognition = new () => {
      lang: string;
      interimResults: boolean;
      start: () => void;
      onstart: () => void;
      onend: () => void;
      onresult: (event: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
      onerror: () => void;
    };
    const Candidate = (window as unknown as { SpeechRecognition?: Recognition; webkitSpeechRecognition?: Recognition }).SpeechRecognition
      ?? (window as unknown as { webkitSpeechRecognition?: Recognition }).webkitSpeechRecognition;
    if (!Candidate) return notify('此浏览器没有系统语音识别能力，可直接输入后点“智能整理”', 'error');
    const recognition = new Candidate();
    recognition.lang = 'zh-CN';
    recognition.interimResults = false;
    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => { setListening(false); notify('语音权限不可用，请继续使用文字输入', 'error'); };
    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      setTitle(transcript);
      setVoiceDraft(parseChineseTodo(transcript, students));
    };
    recognition.start();
  }

  async function toggle(record: WorkbenchRecord<TodoData>) {
    await localRepository.update<TodoData>(record.id, { completed: !record.data.completed });
    notify(record.data.completed ? '待办已恢复' : '待办已完成', 'success');
  }

  return <div className="page-content today-page">
    {!navigator.onLine && <OfflineBanner />}
    <header className="today-hero">
      <div className="today-intro"><p>{current.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}</p><h1>今天，先把班级照顾好</h1><span>课程、待办与请假状态都在这里汇合。</span></div>
      <div className="today-status"><strong>{openTodos.length}</strong><span>件待办</span></div>
    </header>

    {homeModules.includes('countdown') && <section className="countdown-strip" aria-label="考试倒计时">
      {activeCountdowns.length ? activeCountdowns.map((record) => <article key={record.id}>
        <div><span>{record.data.name}</span><time>{new Date(`${record.data.examDate}T00:00:00`).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })}</time></div>
        <strong>{countdownDays(record.data.examDate, current)}<small>天</small></strong>
        <button className="icon-button subtle danger" onClick={() => void localRepository.softDelete(record.id)} aria-label="删除倒计时"><IconTrash size={16} /></button>
      </article>) : <button className="countdown-empty" onClick={() => setCountdownOpen(true)}><IconCalendarEvent size={21} /><span><strong>添加考试倒计时</strong><small>让近期目标始终看得见</small></span><IconPlus size={18} /></button>}
      {activeCountdowns.length > 0 && <button className="countdown-add" onClick={() => setCountdownOpen(true)} aria-label="新增考试倒计时"><IconPlus size={20} /></button>}
    </section>}

    <div className="today-grid">
      {homeModules.includes('todo') && <section className="surface todo-section today-primary-card">
        <div className="section-header"><div><span className="section-kicker">行动清单</span><h2>待办</h2><p>先确认识别结果，再保存自然语言或语音待办。</p></div><IconBell size={22} /></div>
        <form className="quick-add smart-add" onSubmit={addTodo}>
          <label className="sr-only" htmlFor="quick-todo">新增待办</label>
          <input id="quick-todo" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="例如：明天下午3点联系林星澈家长" />
          <button type="button" className={`icon-button ${listening ? 'recording' : ''}`} onClick={voiceInput} aria-label="语音输入"><IconMicrophone size={20} /></button>
          <button type="button" className="button secondary compact smart-review" onClick={reviewText}><IconSparkles size={17} />智能整理</button>
          <button type="submit" className="button primary compact"><IconPlus size={18} />直接添加</button>
        </form>
        {loading ? <LoadingRows /> : openTodos.length === 0 ? <EmptyState title="今天没有未完成待办" detail="添加后会优先显示逾期与高优先级事项。" /> : <div className="todo-list">{openTodos.slice(0, 7).map((record) => <article className="todo-row" key={record.id}>
          <button className="check-button" onClick={() => void toggle(record)} aria-label="完成待办"><IconCircle size={18} /></button>
          <div className="todo-copy"><strong>{record.data.title}</strong><div className="todo-meta"><span><IconClock size={14} />{formatDue(record.data.dueAt)}</span>{record.data.studentIds.length > 0 && <span><IconUsers size={14} />{record.data.studentIds.map((id) => studentNames.get(id)).filter(Boolean).join('、')}</span>}{record.data.priority === 'high' && <span className="priority-high">高优先级</span>}</div></div>
          <div className="row-actions"><button className="icon-button subtle" onClick={() => setEditing(record)} aria-label="编辑"><IconEdit size={17} /></button><button className="icon-button subtle danger" onClick={() => void localRepository.softDelete(record.id)} aria-label="删除"><IconTrash size={17} /></button></div>
        </article>)}</div>}
      </section>}

      {homeModules.includes('course') && <section className="surface today-course-card">
        <div className="section-header"><div><span className="section-kicker">今日课务</span><h2>课程</h2><p>{todaySchedule.length ? `${todaySchedule.length} 节 · 自动应用单双周与临时调整` : '今天没有课程安排'}</p></div><button className="button secondary compact" onClick={() => setManagerOpen(true)}><IconCalendarCog size={17} />课务管理</button></div>
        {todaySchedule.length ? <div className="schedule-timeline">{todaySchedule.map((record) => <article key={record.id} className={record.data.owner === 'mine' ? 'mine' : ''}><div className="timeline-time"><strong>{record.data.startTime}</strong><span>{record.data.endTime}</span></div><span className="timeline-dot" /><div><small>第 {record.data.period} 节{record.data.owner === 'mine' ? ' · 我的授课' : ''}</small><h3>{record.data.subject}</h3><p>{record.data.teacher} · {record.data.room}</p></div></article>)}</div> : <EmptyState title="今天没有课程" detail="可在课务管理中导入 Excel，或设置停课、调休和自定义课表。" />}
        {serviceEnabled && <div className={`service-inline ${todayService ? 'done' : ''}`}><IconSchoolBell size={20} /><div><strong>{todayService ? '今日课后服务已签到' : '课后服务尚未签到'}</strong><p>{todayService ? `${todayService.data.startTime}–${todayService.data.endTime} · ${todayService.data.durationMinutes} 分钟` : '进入课务管理可签到并查看本月估算'}</p></div><button onClick={() => setManagerOpen(true)}>{todayService ? '查看' : '去签到'}</button></div>}
      </section>}

      {homeModules.includes('dynamics') && <section className="surface dynamics-card">
        <div className="section-header"><div><span className="section-kicker">班级动态</span><h2>请假与返校</h2></div><IconUserCheck size={22} /></div>
        <div className="dynamics-metrics"><button onClick={() => openDaily('leave', 'all')}><strong>{dynamics.total}</strong><span>今日请假</span></button><button onClick={() => openDaily('leave', 'awaiting')}><strong>{dynamics.awaitingReturn}</strong><span>待返校确认</span></button><button onClick={() => openDaily('leave', 'returned')}><strong>{dynamics.returned}</strong><span>已返校</span></button></div>
        <p className="privacy-note">点击数字可下钻到“日常·请假”，数据只从本机记录实时汇总。</p>
      </section>}
    </div>

    <TodoEditor record={editing} onClose={() => setEditing(null)} />
    <Modal open={managerOpen} title="课务管理" onClose={() => setManagerOpen(false)} wide><ScheduleManager onClose={() => setManagerOpen(false)} /></Modal>
    <Modal open={countdownOpen} title="新增考试倒计时" onClose={() => setCountdownOpen(false)}><CountdownEditor onClose={() => setCountdownOpen(false)} /></Modal>
    <Modal open={Boolean(voiceDraft)} title="确认智能整理结果" onClose={() => setVoiceDraft(null)}>
      {voiceDraft && <form className="stack-form" onSubmit={(event) => { event.preventDefault(); void createTodo(voiceDraft); }}>
        <div className="review-source"><IconMicrophone size={18} /><span>{voiceDraft.sourceText}</span></div>
        <Field label="待办内容"><TextInput value={voiceDraft.title} onChange={(event) => setVoiceDraft({ ...voiceDraft, title: event.target.value })} /></Field>
        <Field label="截止时间"><TextInput type="datetime-local" value={voiceDraft.dueAt?.slice(0, 16) ?? ''} onChange={(event) => setVoiceDraft({ ...voiceDraft, dueAt: event.target.value ? new Date(event.target.value).toISOString() : undefined })} /></Field>
        <Field label="优先级"><SelectInput value={voiceDraft.priority} onChange={(event) => setVoiceDraft({ ...voiceDraft, priority: event.target.value as TodoData['priority'] })}><option value="high">高</option><option value="normal">普通</option><option value="low">低</option></SelectInput></Field>
        <div className="recognition-summary"><span>识别学生</span><strong>{voiceDraft.recognizedStudentNames.join('、') || '无'}</strong><small>解析在本机完成；语音识别能力由当前浏览器/系统提供。</small></div>
        <FormActions><button className="button secondary" type="button" onClick={() => setVoiceDraft(null)}>取消</button><button className="button primary" type="submit"><IconCheck size={18} />确认保存</button></FormActions>
      </form>}
    </Modal>
  </div>;
}
