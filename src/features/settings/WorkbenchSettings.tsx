import { useEffect, useState } from 'react';
import { IconBell, IconCheck, IconClockCog } from '@tabler/icons-react';
import { useApp } from '../../app/AppContext';
import { localRepository } from '../../data/localRepository';
import type { OptionalModuleKey, ScheduleProfileData } from '../../domain/types';
import { useRecords } from '../../hooks/useRecords';
import { Field, TextInput } from '../../ui/Form';

const allModules: Array<{ key: NonNullable<ScheduleProfileData['homeModules']>[number]; label: string }> = [
  { key: 'countdown', label: '考试倒计时' },
  { key: 'todo', label: '待办' },
  { key: 'course', label: '今日课程' },
  { key: 'dynamics', label: '班级动态' }
];

const optionalModules: Array<{ key: OptionalModuleKey; label: string; detail: string }> = [
  { key: 'duty', label: '值日', detail: '轮换与检查' },
  { key: 'dormitory', label: '宿舍', detail: '房间检查' },
  { key: 'eveningStudy', label: '晚自习', detail: '出勤与表现' },
  { key: 'afterSchoolService', label: '课后服务', detail: '签到与估算' }
];

function mondayKey() {
  const date = new Date();
  const day = date.getDay() || 7;
  date.setDate(date.getDate() - day + 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function WorkbenchSettings() {
  const { userId, deviceId, currentClassId, notify } = useApp();
  const { records } = useRecords<ScheduleProfileData>('scheduleProfile');
  const record = records.find((item) => item.data.classId === currentClassId);
  const [weekStartsOn, setWeekStartsOn] = useState(mondayKey());
  const [teacherName, setTeacherName] = useState('班主任');
  const [teacherSubject, setTeacherSubject] = useState('');
  const [serviceStartTime, setServiceStartTime] = useState('17:30');
  const [serviceEndTime, setServiceEndTime] = useState('19:00');
  const [serviceUnitPrice, setServiceUnitPrice] = useState('80');
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [serviceReminderMinutes, setServiceReminderMinutes] = useState('20');
  const [homeModules, setHomeModules] = useState<NonNullable<ScheduleProfileData['homeModules']>>(['countdown', 'todo', 'course', 'dynamics']);
  const [enabledModules, setEnabledModules] = useState<OptionalModuleKey[]>(['afterSchoolService']);

  useEffect(() => {
    if (!record) return;
    setWeekStartsOn(record.data.weekStartsOn);
    setTeacherName(record.data.teacherName ?? '班主任');
    setTeacherSubject(record.data.teacherSubject ?? '');
    setServiceStartTime(record.data.serviceStartTime ?? '17:30');
    setServiceEndTime(record.data.serviceEndTime ?? '19:00');
    setServiceUnitPrice(String(record.data.serviceUnitPrice ?? 80));
    setReminderEnabled(Boolean(record.data.reminderEnabled));
    setServiceReminderMinutes(String(record.data.serviceReminderMinutes ?? 20));
    setHomeModules(record.data.homeModules ?? ['countdown', 'todo', 'course', 'dynamics']);
    setEnabledModules(record.data.enabledModules ?? ['afterSchoolService']);
  }, [record?.id, record?.updatedAt]);

  async function save() {
    const data: ScheduleProfileData = {
      classId: currentClassId,
      weekStartsOn,
      teacherName: teacherName.trim(),
      teacherSubject: teacherSubject.trim(),
      serviceStartTime,
      serviceEndTime,
      serviceUnitPrice: Math.max(0, Number(serviceUnitPrice)),
      serviceReminderMinutes: Math.max(0, Number(serviceReminderMinutes)),
      reminderEnabled,
      homeModules,
      enabledModules,
      timeSlots: record?.data.timeSlots ?? []
    };
    if (record) await localRepository.update<ScheduleProfileData>(record.id, data);
    else await localRepository.create<ScheduleProfileData>(userId, deviceId, 'scheduleProfile', data);
    notify('今日与课务偏好已保存', 'success');
  }

  async function requestNotification() {
    if (!('Notification' in window)) return notify('当前浏览器不支持网页通知', 'error');
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      setReminderEnabled(true);
      new Notification('班级工作台', { body: '通知能力已开启。提醒仍以应用内提示为主。' });
      notify('网页通知已授权', 'success');
    } else notify('没有获得通知权限，可继续使用应用内提醒', 'error');
  }

  const notificationState = !('Notification' in window) ? '浏览器不支持' : Notification.permission === 'granted' ? '已授权' : Notification.permission === 'denied' ? '已被拒绝' : '尚未授权';

  return <>
    <section className="settings-section"><div className="section-header"><div><h3>首页模块</h3><p>决定“今天”页面的内容顺序与提醒口径。</p></div><IconClockCog size={24} /></div><div className="module-toggles">{allModules.map((module) => <label key={module.key} className={homeModules.includes(module.key) ? 'selected' : ''}><input type="checkbox" checked={homeModules.includes(module.key)} onChange={(event) => setHomeModules(event.target.checked ? [...homeModules, module.key] : homeModules.filter((key) => key !== module.key))} />{homeModules.includes(module.key) && <IconCheck size={16} />}{module.label}</label>)}</div></section>
    <section className="settings-section"><div className="section-header"><div><h3>班务模块</h3><p>作业固定保留；其他模块按班级启用。停用只隐藏入口，不删除历史记录。</p></div></div><div className="module-toggles optional-module-toggles">{optionalModules.map((module) => <label key={module.key} className={enabledModules.includes(module.key) ? 'selected' : ''}><input type="checkbox" checked={enabledModules.includes(module.key)} onChange={(event) => setEnabledModules(event.target.checked ? [...new Set([...enabledModules, module.key])] : enabledModules.filter((key) => key !== module.key))} />{enabledModules.includes(module.key) && <IconCheck size={16} />}<span><strong>{module.label}</strong><small>{module.detail}</small></span></label>)}</div></section>
    <section className="settings-section"><h3>单双周与任课信息</h3><div className="form-grid three"><Field label="本学期第一周周一"><TextInput type="date" value={weekStartsOn} onChange={(event) => setWeekStartsOn(event.target.value)} /></Field><Field label="教师姓名"><TextInput value={teacherName} onChange={(event) => setTeacherName(event.target.value)} /></Field><Field label="任教学科"><TextInput value={teacherSubject} onChange={(event) => setTeacherSubject(event.target.value)} /></Field></div><p className="muted">单双周按第一周周一在本机计算，不依赖网络时间服务。</p></section>
    <section className="settings-section"><h3>课后服务</h3><div className="form-grid four"><Field label="默认开始"><TextInput type="time" value={serviceStartTime} onChange={(event) => setServiceStartTime(event.target.value)} /></Field><Field label="默认结束"><TextInput type="time" value={serviceEndTime} onChange={(event) => setServiceEndTime(event.target.value)} /></Field><Field label="每小时估算"><TextInput type="number" min="0" value={serviceUnitPrice} onChange={(event) => setServiceUnitPrice(event.target.value)} /></Field><Field label="提前提醒（分钟）"><TextInput type="number" min="0" value={serviceReminderMinutes} onChange={(event) => setServiceReminderMinutes(event.target.value)} /></Field></div><p className="muted">金额仅为个人核对估算，不作为学校结算依据。</p></section>
    <section className="settings-section"><div className="section-header"><div><h3>提醒能力</h3><p>当前状态：{notificationState}</p></div><button className="button secondary" onClick={() => void requestNotification()}><IconBell size={18} />请求通知权限</button></div><label className="check-field"><input type="checkbox" checked={reminderEnabled} onChange={(event) => setReminderEnabled(event.target.checked)} /> 启用应用内课务提醒</label><p className="warning-note">iPhone PWA、浏览器省电策略或系统设置可能延迟后台通知；关键事项仍应以学校正式通知和个人核对为准。</p></section>
    <button className="button primary" onClick={() => void save()}>保存今日与课务设置</button>
  </>;
}
