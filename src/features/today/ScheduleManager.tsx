import { useMemo, useState, type FormEvent } from 'react';
import {
  IconCalendarCog,
  IconClockCheck,
  IconFileSpreadsheet,
  IconPlus,
  IconTrash
} from '@tabler/icons-react';
import { useApp } from '../../app/AppContext';
import { localRepository } from '../../data/localRepository';
import type {
  ScheduleData,
  ScheduleOverrideData,
  ScheduleOverrideItem,
  ScheduleProfileData,
  ServiceCheckInData
} from '../../domain/types';
import { useClassRecords } from '../../hooks/useRecords';
import { Field, FormActions, SelectInput, TextArea, TextInput } from '../../ui/Form';
import { EmptyState } from '../../ui/States';
import { dateKey } from './todayDomain';

type ManagerTab = 'class' | 'mine' | 'import' | 'override' | 'service';

function weekdayFrom(value: unknown) {
  const text = String(value ?? '').trim().replace('星期', '').replace('周', '');
  const labels: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };
  const number = Number(text);
  return Number.isInteger(number) && number >= 1 && number <= 7 ? number : labels[text];
}

function excelTime(value: unknown, fallback: string) {
  if (typeof value === 'number') {
    const minutes = Math.round(value * 24 * 60);
    return `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  }
  const match = String(value ?? '').match(/(\d{1,2})[:：](\d{2})/);
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : fallback;
}

export function ScheduleManager({ onClose }: { onClose: () => void }) {
  const { userId, deviceId, currentClassId, notify } = useApp();
  const { records: schedules } = useClassRecords<ScheduleData>('schedule');
  const { records: profiles } = useClassRecords<ScheduleProfileData>('scheduleProfile');
  const { records: overrides } = useClassRecords<ScheduleOverrideData>('scheduleOverride');
  const { records: checkIns } = useClassRecords<ServiceCheckInData>('serviceCheckIn');
  const profile = profiles.find((item) => item.data.classId === currentClassId);
  const serviceEnabled = (profile?.data.enabledModules ?? ['afterSchoolService']).includes('afterSchoolService');
  const [tab, setTab] = useState<ManagerTab>('class');
  const [weekday, setWeekday] = useState(new Date().getDay() || 7);
  const [period, setPeriod] = useState('1');
  const [subject, setSubject] = useState('');
  const [teacher, setTeacher] = useState(profile?.data.teacherName ?? '');
  const [room, setRoom] = useState('本班教室');
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('08:45');
  const [weekType, setWeekType] = useState<NonNullable<ScheduleData['weekType']>>('all');
  const [preview, setPreview] = useState<ScheduleData[]>([]);
  const [importError, setImportError] = useState('');
  const [overrideDate, setOverrideDate] = useState(dateKey(new Date()));
  const [overrideMode, setOverrideMode] = useState<ScheduleOverrideData['mode']>('suspend');
  const [sourceWeekday, setSourceWeekday] = useState('1');
  const [overrideReason, setOverrideReason] = useState('');
  const [customLines, setCustomLines] = useState('1,班会,班主任,本班教室,08:00,08:45');
  const [serviceStart, setServiceStart] = useState(profile?.data.serviceStartTime ?? '17:30');
  const [serviceEnd, setServiceEnd] = useState(profile?.data.serviceEndTime ?? '19:00');
  const [unitPrice, setUnitPrice] = useState(String(profile?.data.serviceUnitPrice ?? 80));

  const visible = schedules
    .filter((item) => !item.data.overrideDate && item.data.owner === (tab === 'mine' ? 'mine' : 'class'))
    .sort((a, b) => a.data.weekday - b.data.weekday || a.data.period - b.data.period);
  const monthKey = dateKey(new Date()).slice(0, 7);
  const monthCheckIns = checkIns.filter((item) => item.data.date.startsWith(monthKey) && item.data.status === 'checked-in');
  const monthAmount = monthCheckIns.reduce((sum, item) => sum + item.data.amount, 0);
  const overrideList = overrides.slice().sort((a, b) => b.data.date.localeCompare(a.data.date));

  async function saveSchedule(event: FormEvent) {
    event.preventDefault();
    if (!subject.trim()) return notify('请填写科目', 'error');
    await localRepository.create<ScheduleData>(userId, deviceId, 'schedule', {
      classId: currentClassId,
      weekday: Number(weekday),
      period: Number(period),
      subject: subject.trim(),
      teacher: teacher.trim() || '未填写',
      room: room.trim() || '未填写',
      startTime,
      endTime,
      owner: tab === 'mine' ? 'mine' : 'class',
      weekType
    });
    setSubject('');
    setPeriod(String(Number(period) + 1));
    notify('课程已加入基础课表', 'success');
  }

  async function readWorkbook(file?: File) {
    if (!file) return;
    setImportError('');
    try {
      const XLSX = await import('xlsx');
      const buffer = await file.arrayBuffer();
      const isCsv = file.name.toLowerCase().endsWith('.csv');
      const book = isCsv
        ? XLSX.read(new TextDecoder('utf-8').decode(buffer).replace(/^\uFEFF/, ''), { type: 'string' })
        : XLSX.read(buffer, { type: 'array' });
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets[book.SheetNames[0]], { defval: '' });
      const parsed = rows.map((row, index) => {
        const day = weekdayFrom(row['星期'] ?? row['周次'] ?? row['weekday']);
        const p = Number(row['节次'] ?? row['节'] ?? row['period']);
        const item: ScheduleData = {
          classId: currentClassId,
          weekday: day,
          period: p,
          subject: String(row['科目'] ?? row['课程'] ?? row['subject']).trim(),
          teacher: String(row['教师'] ?? row['老师'] ?? row['teacher'] ?? '未填写').trim(),
          room: String(row['教室'] ?? row['地点'] ?? row['room'] ?? '本班教室').trim(),
          startTime: excelTime(row['开始时间'] ?? row['开始'], '08:00'),
          endTime: excelTime(row['结束时间'] ?? row['结束'], '08:45'),
          owner: /我的|mine/.test(String(row['范围'] ?? row['owner'])) ? 'mine' : 'class',
          weekType: /单/.test(String(row['单双周'] ?? '')) ? 'odd' : /双/.test(String(row['单双周'] ?? '')) ? 'even' : 'all'
        };
        if (!item.weekday || !item.period || !item.subject) throw new Error(`第 ${index + 2} 行缺少有效的星期、节次或科目`);
        return item;
      });
      if (!parsed.length) throw new Error('表格中没有可导入的课程');
      setPreview(parsed);
    } catch (error) {
      setPreview([]);
      setImportError(error instanceof Error ? error.message : '课表解析失败');
    }
  }

  async function confirmImport() {
    await localRepository.batchMutate<ScheduleData>(userId, deviceId, 'schedule', preview.map((data) => ({ kind: 'create', data })));
    notify(`已导入 ${preview.length} 节课程`, 'success');
    setPreview([]);
    setTab('class');
  }

  function parseCustomItems(): ScheduleOverrideItem[] {
    return customLines.split(/\r?\n/).filter(Boolean).map((line, index) => {
      const [p, s, t = '未填写', r = '本班教室', start = '08:00', end = '08:45'] = line.split(',').map((item) => item.trim());
      if (!Number(p) || !s) throw new Error(`自定义课表第 ${index + 1} 行格式不正确`);
      return { period: Number(p), subject: s, teacher: t, room: r, startTime: start, endTime: end, owner: 'class' };
    });
  }

  async function saveOverride(event: FormEvent) {
    event.preventDefault();
    try {
      const existing = overrideList.find((item) => item.data.date === overrideDate);
      const data: ScheduleOverrideData = {
        classId: currentClassId,
        date: overrideDate,
        mode: overrideMode,
        sourceWeekday: overrideMode === 'daySwap' ? Number(sourceWeekday) : undefined,
        reason: overrideReason.trim() || undefined,
        items: overrideMode === 'custom' ? parseCustomItems() : undefined
      };
      if (existing) await localRepository.update<ScheduleOverrideData>(existing.id, data);
      else await localRepository.create<ScheduleOverrideData>(userId, deviceId, 'scheduleOverride', data);
      notify('当天课务调整已保存', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : '调整保存失败', 'error');
    }
  }

  async function checkInService() {
    const [startHour, startMinute] = serviceStart.split(':').map(Number);
    const [endHour, endMinute] = serviceEnd.split(':').map(Number);
    const durationMinutes = Math.max(0, endHour * 60 + endMinute - startHour * 60 - startMinute);
    if (!durationMinutes) return notify('结束时间必须晚于开始时间', 'error');
    const price = Math.max(0, Number(unitPrice));
    const data: ServiceCheckInData = {
      classId: currentClassId,
      date: dateKey(new Date()),
      startTime: serviceStart,
      endTime: serviceEnd,
      durationMinutes,
      unitPrice: price,
      amount: Math.round((durationMinutes / 60) * price * 100) / 100,
      status: 'checked-in'
    };
    const existing = checkIns.find((item) => item.data.date === data.date && item.data.classId === currentClassId);
    if (existing) await localRepository.update<ServiceCheckInData>(existing.id, data);
    else await localRepository.create<ServiceCheckInData>(userId, deviceId, 'serviceCheckIn', data);
    notify(existing ? '今日课后服务签到已更新' : '课后服务签到已保存', 'success');
  }

  const grouped = useMemo(() => new Map([1, 2, 3, 4, 5, 6, 7].map((day) => [day, visible.filter((item) => item.data.weekday === day)])), [visible]);

  return <div className="schedule-manager">
    <div className="manager-tabs" role="tablist">
      {[['class', '班级课表'], ['mine', '我的授课'], ['import', 'Excel 导入'], ['override', '当天调整'], ...(serviceEnabled ? [['service', '课后服务']] : [])].map(([key, label]) => <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key as ManagerTab)}>{label}</button>)}
    </div>

    {(tab === 'class' || tab === 'mine') && <div className="manager-split">
      <form className="stack-form compact-form" onSubmit={saveSchedule}>
        <div className="section-kicker">新增{tab === 'mine' ? '我的授课' : '班级课程'}</div>
        <div className="form-grid two"><Field label="星期"><SelectInput value={weekday} onChange={(event) => setWeekday(Number(event.target.value))}>{['一','二','三','四','五','六','日'].map((label, index) => <option key={label} value={index + 1}>星期{label}</option>)}</SelectInput></Field><Field label="节次"><TextInput type="number" min="1" max="16" value={period} onChange={(event) => setPeriod(event.target.value)} /></Field></div>
        <div className="form-grid two"><Field label="科目"><TextInput value={subject} onChange={(event) => setSubject(event.target.value)} /></Field><Field label="单双周"><SelectInput value={weekType} onChange={(event) => setWeekType(event.target.value as NonNullable<ScheduleData['weekType']>)}><option value="all">每周</option><option value="odd">单周</option><option value="even">双周</option></SelectInput></Field></div>
        <div className="form-grid two"><Field label="教师"><TextInput value={teacher} onChange={(event) => setTeacher(event.target.value)} /></Field><Field label="教室"><TextInput value={room} onChange={(event) => setRoom(event.target.value)} /></Field></div>
        <div className="form-grid two"><Field label="开始"><TextInput type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} /></Field><Field label="结束"><TextInput type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} /></Field></div>
        <button className="button primary" type="submit"><IconPlus size={18} />加入课表</button>
      </form>
      <div className="weekly-board">
        {[1,2,3,4,5].map((day) => <section key={day}><h4>周{['一','二','三','四','五'][day - 1]}</h4>{grouped.get(day)?.length ? grouped.get(day)?.map((item) => <article key={item.id}><span>{item.data.period}</span><div><strong>{item.data.subject}</strong><small>{item.data.teacher} · {item.data.room} · {item.data.weekType === 'odd' ? '单周' : item.data.weekType === 'even' ? '双周' : '每周'}</small></div><button className="icon-button subtle danger" onClick={() => void localRepository.softDelete(item.id)} aria-label="删除课程"><IconTrash size={16} /></button></article>) : <p>—</p>}</section>)}
      </div>
    </div>}

    {tab === 'import' && <section className="import-panel">
      <IconFileSpreadsheet size={34} />
      <div><h3>导入 Excel / CSV 课表</h3><p>首行建议使用：星期、节次、科目、教师、教室、开始时间、结束时间、范围、单双周。导入前会预览，不会直接覆盖原课表。</p></div>
      <input className="input" type="file" accept=".xlsx,.xls,.csv" onChange={(event) => void readWorkbook(event.target.files?.[0])} />
      {importError && <p className="field-error">{importError}</p>}
      {preview.length > 0 && <><div className="preview-table-wrap"><table className="data-table"><thead><tr><th>星期</th><th>节次</th><th>科目</th><th>教师</th><th>时间</th><th>范围</th></tr></thead><tbody>{preview.slice(0, 30).map((item, index) => <tr key={index}><td>{item.weekday}</td><td>{item.period}</td><td>{item.subject}</td><td>{item.teacher}</td><td>{item.startTime}–{item.endTime}</td><td>{item.owner === 'mine' ? '我的授课' : '班级'}</td></tr>)}</tbody></table></div><button className="button primary" onClick={() => void confirmImport()}>确认导入 {preview.length} 节</button></>}
    </section>}

    {tab === 'override' && <div className="manager-split">
      <form className="stack-form" onSubmit={saveOverride}>
        <div className="section-kicker"><IconCalendarCog size={18} />当天完整课务调整</div>
        <Field label="日期"><TextInput type="date" value={overrideDate} onChange={(event) => setOverrideDate(event.target.value)} /></Field>
        <Field label="调整方式"><SelectInput value={overrideMode} onChange={(event) => setOverrideMode(event.target.value as ScheduleOverrideData['mode'])}><option value="suspend">全天停课</option><option value="daySwap">调为某个星期的课</option><option value="custom">自定义当天课表</option></SelectInput></Field>
        {overrideMode === 'daySwap' && <Field label="按星期几上课"><SelectInput value={sourceWeekday} onChange={(event) => setSourceWeekday(event.target.value)}>{['一','二','三','四','五'].map((label, index) => <option key={label} value={index + 1}>星期{label}</option>)}</SelectInput></Field>}
        {overrideMode === 'custom' && <Field label="自定义课程" hint="每行：节次,科目,教师,教室,开始,结束"><TextArea rows={5} value={customLines} onChange={(event) => setCustomLines(event.target.value)} /></Field>}
        <Field label="原因/备注"><TextInput value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} placeholder="如：运动会、法定调休" /></Field>
        <button className="button primary" type="submit">保存当天调整</button>
      </form>
      <div className="override-list"><h3>已设置的调整</h3>{overrideList.length ? overrideList.map((item) => <article key={item.id}><div><strong>{item.data.date}</strong><p>{item.data.mode === 'suspend' ? '全天停课' : item.data.mode === 'daySwap' ? `按星期${['日','一','二','三','四','五','六'][item.data.sourceWeekday ?? 0]}上课` : `自定义 ${item.data.items?.length ?? 0} 节`}</p><small>{item.data.reason}</small></div><button className="icon-button subtle danger" onClick={() => void localRepository.softDelete(item.id)}><IconTrash size={17} /></button></article>) : <EmptyState title="暂无临时调整" detail="基础课表会照常生效。" />}</div>
    </div>}

    {tab === 'service' && <div className="service-panel">
      <section className="service-checkin-card"><IconClockCheck size={30} /><div><p>今日课后服务</p><h3>{serviceStart}–{serviceEnd}</h3><span>按 ¥{unitPrice}/小时估算</span></div><button className="button primary" onClick={() => void checkInService()}>确认签到</button></section>
      <div className="form-grid three"><Field label="开始"><TextInput type="time" value={serviceStart} onChange={(event) => setServiceStart(event.target.value)} /></Field><Field label="结束"><TextInput type="time" value={serviceEnd} onChange={(event) => setServiceEnd(event.target.value)} /></Field><Field label="每小时估算"><TextInput type="number" min="0" value={unitPrice} onChange={(event) => setUnitPrice(event.target.value)} /></Field></div>
      <section className="service-summary"><div><span>本月签到</span><strong>{monthCheckIns.length}</strong><small>次</small></div><div><span>累计时长</span><strong>{(monthCheckIns.reduce((sum, item) => sum + item.data.durationMinutes, 0) / 60).toFixed(1)}</strong><small>小时</small></div><div><span>金额估算</span><strong>¥{monthAmount.toFixed(2)}</strong><small>仅供核对</small></div></section>
      <p className="privacy-note">金额是本机估算，不作为工资或结算凭证；请以学校正式核算为准。</p>
    </div>}

    <FormActions><button className="button secondary" onClick={onClose}>完成</button></FormActions>
  </div>;
}
