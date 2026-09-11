import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  IconArrowDown,
  IconArrowUp,
  IconCalendarCheck,
  IconClock,
  IconCoin,
  IconEdit,
  IconFileExport,
  IconFilter,
  IconPhoto,
  IconPlus,
  IconTrash,
  IconUserCheck,
  IconUserExclamation
} from '@tabler/icons-react';
import { useApp } from '../../app/AppContext';
import { localRepository } from '../../data/localRepository';
import { attachmentService } from '../../data/attachmentService';
import type { DailyData, FinanceData, ScheduleProfileData, StudentData, TodoData, WorkbenchRecord } from '../../domain/types';
import { dailySummary } from '../../domain/statistics';
import { isValidPointsInput, summarizePoints } from '../../domain/points';
import { useClassRecords } from '../../hooks/useRecords';
import { Field, FormActions, SelectInput, TextArea, TextInput } from '../../ui/Form';
import { Modal } from '../../ui/Modal';
import { EmptyState } from '../../ui/States';
import { downloadBlob } from '../../backup/backupService';
import { summarizeLeaveMonth } from './leaveAnalytics';
import { ClassworkHub } from './ClassworkHub';

type DailyTab = 'leave' | 'discipline' | 'points' | 'finance' | 'workbench';

function todayKey() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);
}

function formatLeaveDateTime(value?: string) {
  if (!value) return '时间待补充';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.replace('T', ' ');
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getMonth() + 1}月${date.getDate()}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatLeaveRange(start: string, end?: string) {
  return `${formatLeaveDateTime(start)} → ${formatLeaveDateTime(end)}`;
}

function toDateTimeInput(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function suggestedExtension(value?: string) {
  const date = value ? new Date(value) : new Date();
  const valid = Number.isNaN(date.getTime()) ? new Date() : date;
  valid.setHours(valid.getHours() + 2);
  return toDateTimeInput(valid);
}

function StudentPicker({
  students,
  selected,
  onChange
}: {
  students: WorkbenchRecord<StudentData>[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <div className="student-picker" role="group" aria-label="选择学生">
      {students.map((student) => (
        <label key={student.id} className={selected.includes(student.id) ? 'selected' : ''}>
          <input
            type="checkbox"
            checked={selected.includes(student.id)}
            onChange={(event) => onChange(event.target.checked ? [...selected, student.id] : selected.filter((id) => id !== student.id))}
          />
          {student.data.name}
        </label>
      ))}
    </div>
  );
}

function DailyForm({ tab, onClose, record }: { tab: Exclude<DailyTab, 'finance' | 'workbench'>; onClose: () => void; record?: WorkbenchRecord<DailyData> }) {
  const { userId, deviceId, currentClassId, notify, syncEngine } = useApp();
  const { records: students } = useClassRecords<StudentData>('student');
  const { records: profiles } = useClassRecords<ScheduleProfileData>('scheduleProfile');
  const timeSlots = useMemo(() => profiles.find((item) => item.data.classId === currentClassId)?.data.timeSlots
    .slice().sort((a, b) => a.period - b.period) ?? [], [currentClassId, profiles]);
  const [studentIds, setStudentIds] = useState<string[]>(record?.data.studentIds ?? []);
  const [reason, setReason] = useState(record?.data.reason ?? '');
  const [details, setDetails] = useState(record?.data.details ?? '');
  const [occurredAt, setOccurredAt] = useState(record?.data.occurredAt ?? `${todayKey()}T08:00`);
  const [followUpDate, setFollowUpDate] = useState(record?.data.followUpDate ?? todayKey());
  const [points, setPoints] = useState(String(record?.data.points ?? 1));
  const [direction, setDirection] = useState<'add' | 'subtract'>(record?.data.pointsDirection ?? 'add');
  const [returned, setReturned] = useState(record?.data.returned ?? false);
  const [leaveType, setLeaveType] = useState(record?.data.leaveType ?? '病假');
  const [leaveSession, setLeaveSession] = useState(record?.data.leaveSession ?? '全天');
  const [pickupBy, setPickupBy] = useState(record?.data.pickupBy ?? '');
  const [leaveFiles, setLeaveFiles] = useState<File[]>([]);
  const [expectedReturnAt, setExpectedReturnAt] = useState(record?.data.expectedReturnAt ?? `${todayKey()}T17:00`);
  const [missedPeriods, setMissedPeriods] = useState(String(record?.data.missedPeriods ?? 1));
  const [error, setError] = useState('');
  const existingAttachmentIds = record?.data.attachmentIds ?? [];

  function applyLeaveSession(value: string) {
    setLeaveSession(value);
    if (!timeSlots.length) return;
    const date = occurredAt.slice(0, 10) || todayKey();
    const middle = Math.ceil(timeSlots.length / 2);
    const chosen = value === '上午' ? timeSlots.slice(0, middle)
      : value === '下午' ? timeSlots.slice(middle)
        : value === '全天' ? timeSlots
          : value.startsWith('第') ? timeSlots.filter((slot) => `第${slot.period}节` === value)
            : [];
    if (!chosen.length) return;
    setOccurredAt(`${date}T${chosen[0].startTime}`);
    setExpectedReturnAt(`${date}T${chosen[chosen.length - 1].endTime}`);
    setMissedPeriods(String(chosen.length));
  }

  function chooseLeaveFiles(files: FileList | null) {
    if (!files) return;
    const images = Array.from(files).filter((file) => file.type.startsWith('image/'));
    const available = Math.max(0, 3 - existingAttachmentIds.length);
    if (images.length > available) setError(`已有 ${existingAttachmentIds.length} 张凭证，最多还能添加 ${available} 张`);
    setLeaveFiles(images.slice(0, available));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!studentIds.length) return setError('至少选择一名学生');
    if (!reason.trim()) return setError('请填写原因或项目');
    if (tab === 'points' && !isValidPointsInput(points)) return setError('分值须大于等于 0.1，最多保留一位小数');
    try {
      const attachmentIds: string[] = [...existingAttachmentIds];
      if (tab === 'leave') {
        for (const file of leaveFiles) attachmentIds.push((await attachmentService.saveLocal(userId, deviceId, file)).id);
      }
      const data: DailyData = {
      classId: currentClassId,
      category: tab,
      studentIds,
      occurredAt,
      reason: reason.trim(),
      details: details.trim() || undefined,
      leaveType: tab === 'leave' ? leaveType : undefined,
      leaveSession: tab === 'leave' ? leaveSession : undefined,
      pickupBy: tab === 'leave' ? pickupBy.trim() || undefined : undefined,
      expectedReturnAt: tab === 'leave' ? expectedReturnAt : undefined,
      returned: tab === 'leave' ? returned : undefined,
      actualReturnAt: tab === 'leave' && returned ? record?.data.actualReturnAt ?? new Date().toISOString() : undefined,
      leaveExtensions: tab === 'leave' ? record?.data.leaveExtensions : undefined,
      missedPeriods: tab === 'leave' ? Math.max(0, Number(missedPeriods)) : undefined,
      disciplineType: tab === 'discipline' ? '课堂纪律' : undefined,
      needsFollowUp: tab === 'discipline' ? Boolean(followUpDate) : undefined,
      followUpDate: tab === 'discipline' ? followUpDate : undefined,
      pointsDirection: tab === 'points' ? direction : undefined,
      points: tab === 'points' ? Number(points) : undefined,
      pointsItem: tab === 'points' ? reason.trim() : undefined,
      attachmentIds: tab === 'leave' ? attachmentIds : undefined
      };
      const daily = record
        ? await localRepository.update<DailyData>(record.id, data)
        : await localRepository.create<DailyData>(userId, deviceId, 'daily', data);
      if (!record && tab === 'discipline' && followUpDate) {
        await localRepository.create<TodoData>(userId, deviceId, 'todo', {
          classId: currentClassId,
          title: `跟进违纪记录：${reason.trim()}`,
          completed: false,
          dueAt: `${followUpDate}T17:00`,
          priority: 'normal',
          tags: ['违纪跟进'],
          studentIds,
          relatedRecordId: daily.id
        });
      }
      notify(record ? '请假记录已更新' : tab === 'leave' && attachmentIds.length ? `请假记录与 ${attachmentIds.length} 张照片已保存到本机` : '记录已保存到本机', 'success');
      window.setTimeout(() => void syncEngine.sync('重要记录已修改'), 500);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败，请重试');
    }
  }

  return (
    <form className="stack-form" onSubmit={submit}>
      <Field label="学生" error={error} hint={`已选择 ${studentIds.length} 人`}>
        <StudentPicker students={students} selected={studentIds} onChange={setStudentIds} />
      </Field>
      <Field label={tab === 'points' ? '积分项目' : '原因'}>
        <TextInput value={reason} onChange={(event) => setReason(event.target.value)} />
      </Field>
      <Field label="发生时间">
        <TextInput type="datetime-local" required value={occurredAt} onChange={(event) => setOccurredAt(event.target.value)} />
      </Field>
      {tab === 'leave' && <>
        <div className="form-grid two"><Field label="请假类型"><SelectInput value={leaveType} onChange={(event) => setLeaveType(event.target.value)}><option>病假</option><option>事假</option><option>家庭事务</option><option>其他</option></SelectInput></Field><Field label="请假时段" hint={timeSlots.length ? '已按本班课节时间自动带入' : '尚未配置课节时间，保留文字选择'}><SelectInput value={leaveSession} onChange={(event) => applyLeaveSession(event.target.value)}><option>上午</option><option>下午</option><option>全天</option><option>晚自习</option>{timeSlots.map((slot) => <option key={slot.period}>{`第${slot.period}节`}</option>)}<option>自定义</option></SelectInput></Field><Field label="预计返校"><TextInput type="datetime-local" value={expectedReturnAt} onChange={(event) => setExpectedReturnAt(event.target.value)} /></Field><Field label="谁来接" hint="可选，仅保存在本机"><TextInput value={pickupBy} onChange={(event) => setPickupBy(event.target.value)} placeholder="例如：母亲 / 自行离校" /></Field></div>
        <Field label="预计缺课节数"><TextInput type="number" min="0" max="30" value={missedPeriods} onChange={(event) => setMissedPeriods(event.target.value)} /></Field>
        <Field label="请假凭证照片" hint={existingAttachmentIds.length ? `已保存 ${existingAttachmentIds.length} 张；新增照片会继续保存在本机` : '可选，最多 3 张；只存当前设备并随完整备份导出'}>
          <label className="leave-photo-picker"><IconPhoto size={20} /><span>{leaveFiles.length ? `新增 ${leaveFiles.length} 张` : existingAttachmentIds.length >= 3 ? '凭证已满 3 张' : '继续添加照片'}</span><input type="file" accept="image/*" multiple disabled={existingAttachmentIds.length >= 3} onChange={(event) => chooseLeaveFiles(event.target.files)} /></label>
          {leaveFiles.length > 0 && <div className="leave-file-list">{leaveFiles.map((file) => <span key={`${file.name}-${file.lastModified}`}>{file.name}</span>)}</div>}
        </Field>
        <label className="check-field"><input type="checkbox" checked={returned} onChange={(event) => setReturned(event.target.checked)} /> 录入时已返校</label>
      </>}
      {tab === 'discipline' && (
        <Field label="跟进日期" hint="填写后会自动生成关联待办。">
          <TextInput type="date" value={followUpDate} onChange={(event) => setFollowUpDate(event.target.value)} />
        </Field>
      )}
      {tab === 'points' && (
        <div className="points-entry">
          <div className="form-grid two">
            <Field label="类型">
              <SelectInput value={direction} onChange={(event) => setDirection(event.target.value as 'add' | 'subtract')}>
                <option value="add">加分</option><option value="subtract">扣分</option>
              </SelectInput>
            </Field>
            <Field label="分值">
              <TextInput type="number" min="0.1" step="0.1" inputMode="decimal" aria-describedby="points-value-hint" required value={points} onChange={(event) => setPoints(event.target.value)} />
            </Field>
          </div>
          <p className="field-hint" id="points-value-hint">支持一位小数，最低 0.1 分</p>
        </div>
      )}
      <Field label="详细情况">
        <TextArea value={details} onChange={(event) => setDetails(event.target.value)} />
      </Field>
      <FormActions>
        <button className="button secondary" type="button" onClick={onClose}>取消</button>
        <button className="button primary" type="submit">{record ? '保存修改' : '保存'}</button>
      </FormActions>
    </form>
  );
}

function FinanceForm({ onClose }: { onClose: () => void }) {
  const { userId, deviceId, currentClassId, notify } = useApp();
  const [direction, setDirection] = useState<'income' | 'expense'>('expense');
  const [category, setCategory] = useState('班级用品');
  const [amount, setAmount] = useState('');
  const [handler, setHandler] = useState('班主任');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) return setError('请输入大于 0 的金额');
    await localRepository.create<FinanceData>(userId, deviceId, 'finance', {
      classId: currentClassId,
      direction,
      category,
      amount: Number(amount),
      date: todayKey(),
      handler,
      note: note || undefined
    });
    notify('收支流水已保存到本机', 'success');
    onClose();
  }

  return (
    <form className="stack-form" onSubmit={submit}>
      <div className="form-grid two">
        <Field label="方向"><SelectInput value={direction} onChange={(event) => setDirection(event.target.value as 'income' | 'expense')}><option value="income">收入</option><option value="expense">支出</option></SelectInput></Field>
        <Field label="金额" error={error}><TextInput type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>
      </div>
      <Field label="类别"><TextInput value={category} onChange={(event) => setCategory(event.target.value)} /></Field>
      <Field label="经办人"><TextInput value={handler} onChange={(event) => setHandler(event.target.value)} /></Field>
      <Field label="备注"><TextArea value={note} onChange={(event) => setNote(event.target.value)} /></Field>
      <FormActions><button className="button secondary" type="button" onClick={onClose}>取消</button><button className="button primary" type="submit">保存</button></FormActions>
    </form>
  );
}

export function DailyPage() {
  const { notify, dailyIntent, currentClassId } = useApp();
  const { records } = useClassRecords<DailyData>('daily');
  const { records: finances } = useClassRecords<FinanceData>('finance');
  const { records: students } = useClassRecords<StudentData>('student');
  const [tab, setTab] = useState<DailyTab>('leave');
  const [adding, setAdding] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [dateFrom, setDateFrom] = useState(`${todayKey().slice(0, 8)}01`);
  const [dateTo, setDateTo] = useState(todayKey());
  const [studentFilter, setStudentFilter] = useState('');
  const [leaveStatus, setLeaveStatus] = useState<'all' | 'awaiting' | 'returned'>('all');
  const [returning, setReturning] = useState<WorkbenchRecord<DailyData> | null>(null);
  const [actualReturnAt, setActualReturnAt] = useState(`${todayKey()}T${new Date().toTimeString().slice(0, 5)}`);
  const [extending, setExtending] = useState<WorkbenchRecord<DailyData> | null>(null);
  const [extendedReturnAt, setExtendedReturnAt] = useState('');
  const [extensionNote, setExtensionNote] = useState('');
  const [extensionError, setExtensionError] = useState('');
  const [editing, setEditing] = useState<WorkbenchRecord<DailyData> | null>(null);
  const summary = useMemo(() => dailySummary(records, todayKey()), [records]);
  const studentNames = useMemo(() => new Map(students.map((student) => [student.id, student.data.name])), [students]);
  useEffect(() => {
    if (!dailyIntent) return;
    setTab(dailyIntent.tab);
    if (dailyIntent.tab === 'leave') setLeaveStatus(dailyIntent.status ?? 'all');
  }, [dailyIntent?.token]);
  useEffect(() => {
    setStudentFilter('');
    setReturning(null);
    setExtending(null);
    setEditing(null);
  }, [currentClassId]);
  const filtered = records.filter((record) =>
    record.data.category === tab
    && record.data.occurredAt.slice(0, 10) >= dateFrom
    && record.data.occurredAt.slice(0, 10) <= dateTo
    && (!studentFilter || record.data.studentIds.includes(studentFilter))
    && (tab !== 'leave' || leaveStatus === 'all' || (leaveStatus === 'returned' ? record.data.returned : !record.data.returned))
  );
  const monthKey = dateFrom.slice(0, 7);
  const leaveMonth = useMemo(() => summarizeLeaveMonth(records, students, monthKey), [records, students, monthKey]);
  const balance = finances.reduce((sum, record) => sum + (record.data.direction === 'income' ? record.data.amount : -record.data.amount), 0);

  async function confirmReturn() {
    if (!returning) return;
    await localRepository.update<DailyData>(returning.id, { returned: true, actualReturnAt });
    notify('已销假并记录实际返校时间', 'success');
    setReturning(null);
  }

  function openExtension(record: WorkbenchRecord<DailyData>) {
    setExtending(record);
    setExtendedReturnAt(suggestedExtension(record.data.expectedReturnAt ?? record.data.occurredAt));
    setExtensionNote('');
    setExtensionError('');
  }

  async function extendLeave() {
    if (!extending) return;
    const previousExpectedReturnAt = extending.data.expectedReturnAt ?? extending.data.occurredAt;
    const previousTime = new Date(previousExpectedReturnAt).getTime();
    const nextTime = new Date(extendedReturnAt).getTime();
    if (!extendedReturnAt || Number.isNaN(nextTime)) return setExtensionError('请选择新的预计返校时间');
    if (!Number.isNaN(previousTime) && nextTime <= previousTime) return setExtensionError('续假时间必须晚于当前预计返校时间');
    await localRepository.update<DailyData>(extending.id, {
      expectedReturnAt: extendedReturnAt,
      leaveExtensions: [
        ...(extending.data.leaveExtensions ?? []),
        {
          createdAt: new Date().toISOString(),
          previousExpectedReturnAt,
          expectedReturnAt: extendedReturnAt,
          note: extensionNote.trim() || undefined
        }
      ]
    });
    notify(`已续假至 ${formatLeaveDateTime(extendedReturnAt)}`, 'success');
    setExtending(null);
  }

  async function exportExcel() {
    if (tab === 'points' && (!dateFrom || !dateTo || dateFrom > dateTo)) {
      notify('请选择有效的起止日期，开始日期不能晚于结束日期', 'error');
      setFiltersOpen(true);
      return;
    }
    const XLSX = await import('xlsx');
    if (tab === 'points') {
      const summaries = summarizePoints(records, students, { classId: currentClassId, dateFrom, dateTo, studentId: studentFilter });
      const summaryRows = summaries.map((item) => ({
        姓名: item.studentName, 学号: item.studentNo,
        加分次数: item.addCount, 扣分次数: item.subtractCount,
        加分合计: item.addedPoints, 扣分合计: item.subtractedPoints,
        期间净得分: item.netPoints, 截至结束日期累计总分: item.cumulativePoints,
        统计开始日期: dateFrom, 统计结束日期: dateTo
      }));
      const selectedStudents = new Map(summaries.map((item) => [item.studentId, item]));
      const detailRows = filtered.slice().sort((a, b) => a.data.occurredAt.localeCompare(b.data.occurredAt))
        .flatMap((record) => [...new Set(record.data.studentIds)].flatMap((studentId) => {
          const student = selectedStudents.get(studentId);
          return student ? [{
            日期时间: record.data.occurredAt, 姓名: student.studentName, 学号: student.studentNo,
            类型: record.data.pointsDirection === 'subtract' ? '扣分' : '加分',
            分值: record.data.points ?? 0,
            积分变化: (record.data.pointsDirection === 'subtract' ? -1 : 1) * (record.data.points ?? 0),
            积分项目: record.data.pointsItem ?? record.data.reason, 详细情况: record.data.details ?? ''
          }] : [];
        }));
      const book = XLSX.utils.book_new();
      const summarySheet = XLSX.utils.json_to_sheet(summaryRows, { header: ['姓名', '学号', '加分次数', '扣分次数', '加分合计', '扣分合计', '期间净得分', '截至结束日期累计总分', '统计开始日期', '统计结束日期'] });
      const detailSheet = XLSX.utils.json_to_sheet(detailRows, { header: ['日期时间', '姓名', '学号', '类型', '分值', '积分变化', '积分项目', '详细情况'] });
      summarySheet['!cols'] = [14, 18, 12, 12, 12, 12, 14, 28, 18, 18].map((wch) => ({ wch }));
      detailSheet['!cols'] = [23, 14, 18, 10, 10, 12, 28, 36].map((wch) => ({ wch }));
      XLSX.utils.book_append_sheet(book, summarySheet, '学生汇总');
      XLSX.utils.book_append_sheet(book, detailSheet, '积分明细');
      const bytes = XLSX.write(book, { bookType: 'xlsx', type: 'array' });
      downloadBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `量化积分统计表-${dateFrom}至${dateTo}.xlsx`);
      notify('积分统计表已导出，包含学生汇总和积分明细', 'success');
      return;
    }
    const rows = tab === 'finance'
      ? finances.map((record) => ({ 日期: record.data.date, 类型: record.data.direction === 'income' ? '收入' : '支出', 类别: record.data.category, 金额: record.data.amount, 经办人: record.data.handler, 备注: record.data.note ?? '' }))
      : filtered.map((record) => ({ 日期时间: record.data.occurredAt, 类型: tab === 'leave' ? '请假' : tab === 'discipline' ? '违纪' : '量化积分', 学生: record.data.studentIds.map((id) => studentNames.get(id) ?? '未知学生').join('、'), 原因或项目: record.data.reason, 请假时段: record.data.leaveSession ?? '', 预计返校: record.data.expectedReturnAt ?? '', 实际返校: record.data.actualReturnAt ?? '', 续假次数: record.data.leaveExtensions?.length ?? 0, 接送人: record.data.pickupBy ?? '', 凭证照片数: record.data.attachmentIds?.length ?? 0, 详细情况: record.data.details ?? '', 状态或分值: record.data.category === 'leave' ? (record.data.returned ? '已返校' : '请假中') : record.data.category === 'points' ? `${record.data.pointsDirection === 'subtract' ? '-' : '+'}${record.data.points ?? 0}` : record.data.resolution ?? '' }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), tab === 'finance' ? '班级收支' : tab === 'leave' ? '请假明细' : '日常记录');
    if (tab === 'leave') {
      const studentRows = leaveMonth.students.map((item) => ({ 学生: item.studentName, 请假次数: item.leaveCount, 缺课节数: item.missedPeriods, 待返校: item.awaitingReturn, 已返校: item.returned }));
      const overview = [{ 月份: monthKey, 请假记录数: leaveMonth.recordCount, 涉及学生数: leaveMonth.studentCount, 待返校记录: leaveMonth.awaitingReturn, 累计缺课节数: leaveMonth.missedPeriods, 统计口径: '按所选月份的本机请假记录汇总；多人同条记录的缺课节数按学生分别计入' }];
      XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(studentRows), '学生汇总');
      XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(overview), '班级概览');
    }
    const bytes = XLSX.write(book, { bookType: 'xlsx', type: 'array' });
    downloadBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${tab === 'finance' ? '班级收支对账表' : '日常记录'}-${todayKey()}.xlsx`);
    notify(tab === 'leave' ? '三工作表请假汇总已导出' : 'Excel 已导出', 'success');
  }

  function exportLeaveWord() {
    const rows = filtered.map((record) => `<tr><td>${escapeHtml(record.data.occurredAt)}</td><td>${escapeHtml(record.data.expectedReturnAt ?? '')}</td><td>${escapeHtml(record.data.actualReturnAt ?? '')}</td><td>${escapeHtml(record.data.studentIds.map((id) => studentNames.get(id) ?? '未知学生').join('、'))}</td><td>${escapeHtml(record.data.leaveSession ?? '')}</td><td>${escapeHtml(record.data.reason)}</td><td>${record.data.returned ? '已返校' : '请假中'}</td><td>${record.data.leaveExtensions?.length ?? 0}</td><td>${escapeHtml(record.data.pickupBy ?? '')}</td><td>${escapeHtml(record.data.details ?? '')}</td></tr>`).join('');
    const summaryRows = leaveMonth.students.map((item) => `<tr><td>${escapeHtml(item.studentName)}</td><td>${item.leaveCount}</td><td>${item.missedPeriods}</td><td>${item.awaitingReturn}</td></tr>`).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:Arial,"Microsoft YaHei",sans-serif;color:#18202b}table{border-collapse:collapse;width:100%;margin:16px 0 28px}th,td{border:1px solid #9aa5b1;padding:8px;text-align:left}th{background:#eef3f8}h1{font-size:22px}h2{font-size:17px;margin-top:28px}.meta{color:#596675}</style></head><body><h1>${escapeHtml(monthKey)} 学生请假汇总</h1><p class="meta">记录 ${leaveMonth.recordCount} 条，涉及 ${leaveMonth.studentCount} 人，待返校 ${leaveMonth.awaitingReturn} 条，累计缺课 ${leaveMonth.missedPeriods} 节。</p><h2>学生汇总</h2><table><thead><tr><th>学生</th><th>请假次数</th><th>缺课节数</th><th>待返校</th></tr></thead><tbody>${summaryRows}</tbody></table><h2>请假明细</h2><table><thead><tr><th>请假开始</th><th>预计返校</th><th>实际返校</th><th>学生</th><th>时段</th><th>原因</th><th>状态</th><th>续假次数</th><th>接送人</th><th>详情</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
    downloadBlob(new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' }), `请假记录-${todayKey()}.doc`);
    notify('Word 兼容文档已导出', 'success');
  }

  return (
    <div className="page-content">
      <header className="page-heading daily-heading"><div><p>班级运行</p><h1>日常</h1></div>{tab !== 'workbench' && <div className="row-actions"><button className={`button secondary compact ${filtersOpen ? 'active' : ''}`} onClick={() => setFiltersOpen((value) => !value)}><IconFilter size={17} />筛选</button><button className="button secondary compact" onClick={() => void exportExcel()}><IconFileExport size={17} />Excel</button>{tab === 'leave' && <button className="button secondary compact" onClick={exportLeaveWord}>Word</button>}<button className="button primary" onClick={() => setAdding(true)}><IconPlus size={18} />新增</button></div>}</header>
      {tab !== 'workbench' && <section className="metric-grid">
        <article className="metric blue"><IconCalendarCheck size={21} /><span>今日请假</span><strong>{summary.leaveStudentCount}</strong><small>人</small></article>
        <article className="metric red"><IconUserExclamation size={21} /><span>今日违纪</span><strong>{summary.disciplineStudentCount}</strong><small>人</small></article>
        <article className="metric orange"><IconCoin size={21} /><span>积分变化</span><strong>{summary.points > 0 ? '+' : ''}{summary.points}</strong><small>分</small></article>
      </section>}

      <div className="segmented daily-tabs" role="tablist" aria-label="日常记录类型">
        {[['leave', '请假'], ['discipline', '违纪'], ['points', '量化积分'], ['finance', '班级收支'], ['workbench', '班务']].map(([key, label]) => (
          <button key={key} className={tab === key ? 'active' : ''} onClick={() => { setTab(key as DailyTab); setFiltersOpen(false); setAdding(false); }} role="tab" aria-selected={tab === key}>{label}</button>
        ))}
      </div>

      {tab === 'points' && <p className="field-hint">统计范围：{dateFrom || '未选择'} 至 {dateTo || '未选择'} · {studentFilter ? studentNames.get(studentFilter) : '当前班级全部在册学生'}。Excel 包含学生汇总和积分明细；累计总分从 0 分起，计入结束日期及以前的全部积分记录。可通过“筛选”调整范围。</p>}
      {filtersOpen && tab !== 'workbench' && <section className="surface filter-bar">
        <div className="form-grid four"><Field label="开始日期"><TextInput type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} /></Field><Field label="结束日期"><TextInput type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} /></Field><Field label="学生"><SelectInput value={studentFilter} onChange={(event) => setStudentFilter(event.target.value)}><option value="">全部学生</option>{students.map((student) => <option key={student.id} value={student.id}>{student.data.name}</option>)}</SelectInput></Field>{tab === 'leave' ? <Field label="返校状态"><SelectInput value={leaveStatus} onChange={(event) => setLeaveStatus(event.target.value as typeof leaveStatus)}><option value="all">全部</option><option value="awaiting">待返校</option><option value="returned">已返校</option></SelectInput></Field> : <div />}</div>
        <button className="button ghost compact" onClick={() => { setDateFrom(`${todayKey().slice(0, 8)}01`); setDateTo(todayKey()); setStudentFilter(''); setLeaveStatus('all'); }}>重置为本月</button>
      </section>}

      {tab === 'leave' && <section className="leave-month-summary">
        <div><span>{monthKey} 请假记录</span><strong>{leaveMonth.recordCount}</strong><small>条</small></div>
        <div><span>涉及学生</span><strong>{leaveMonth.studentCount}</strong><small>人</small></div>
        <div className={leaveMonth.awaitingReturn ? 'attention' : ''}><span>待返校确认</span><strong>{leaveMonth.awaitingReturn}</strong><small>条</small></div>
        <div><span>累计缺课</span><strong>{leaveMonth.missedPeriods}</strong><small>节</small></div>
      </section>}

      {tab === 'workbench' ? <ClassworkHub /> : tab === 'finance' ? (
        <section className="surface">
          <div className="finance-balance"><span>当前余额</span><strong>¥{balance.toFixed(2)}</strong></div>
          {finances.length ? <div className="record-list">{finances.map((record) => (
            <article key={record.id} className="record-row">
              <span className={`record-icon ${record.data.direction}`}>
                {record.data.direction === 'income' ? <IconArrowDown size={19} /> : <IconArrowUp size={19} />}
              </span>
              <div><strong>{record.data.category}</strong><p>{record.data.date} · {record.data.handler}</p></div>
              <b className={record.data.direction}>{record.data.direction === 'income' ? '+' : '-'}¥{record.data.amount.toFixed(2)}</b>
              <button className="icon-button subtle danger" onClick={() => void localRepository.softDelete(record.id).then(() => notify('已移入最近删除', 'success'))}><IconTrash size={18} /></button>
            </article>
          ))}</div> : <EmptyState title="没有收支流水" detail="新增一笔收入或支出后，这里会自动计算余额。" />}
        </section>
      ) : tab === 'leave' ? (
        <section className="leave-record-section" aria-label="请假记录">
          {filtered.length ? <div className="leave-record-list">{filtered.map((record) => {
            const studentLabel = record.data.studentIds.map((id) => studentNames.get(id) ?? '未知学生').join('、');
            const extensionCount = record.data.leaveExtensions?.length ?? 0;
            const rangeEnd = record.data.returned ? record.data.actualReturnAt ?? record.data.expectedReturnAt : record.data.expectedReturnAt;
            return <article key={record.id} className={`surface leave-record-card ${record.data.returned ? 'closed' : 'active'}`}>
              <header className="leave-record-header">
                <span className={`status-chip ${record.data.returned ? 'success' : 'warning'}`}>{record.data.returned ? '已返校' : '请假中'}</span>
                <time>{new Date(record.data.occurredAt).toLocaleDateString('zh-CN')}</time>
              </header>
              <div className="leave-record-identity">
                <span className="record-type leave">假</span>
                <div><h3>{studentLabel}</h3><p>{record.data.leaveType ?? '请假'} · {record.data.reason}</p></div>
              </div>
              <div className="leave-time-band">
                <IconClock size={20} />
                <div>
                  <span>{record.data.returned ? '请假与实际返校' : '请假时间'}</span>
                  <strong>{formatLeaveRange(record.data.occurredAt, rangeEnd)}</strong>
                  <small>{record.data.returned ? `实际返校：${formatLeaveDateTime(record.data.actualReturnAt)}` : `当前预计返校：${formatLeaveDateTime(record.data.expectedReturnAt)}`}{extensionCount ? ` · 已续假 ${extensionCount} 次` : ''}</small>
                </div>
              </div>
              <div className="leave-record-meta">
                <span>{record.data.leaveSession ?? '自定义'}{record.data.pickupBy ? ` · ${record.data.pickupBy}接` : ''}{record.data.attachmentIds?.length ? ` · ${record.data.attachmentIds.length}张凭证` : ''}</span>
                {typeof record.data.missedPeriods === 'number' && <span>预计缺课 {record.data.missedPeriods} 节</span>}
                {record.isDemo && <span className="demo-label">演示数据</span>}
              </div>
              {extensionCount > 0 && <details className="leave-extension-history">
                <summary>查看 {extensionCount} 次续假记录</summary>
                <ol>{record.data.leaveExtensions?.map((extension, index) => <li key={`${extension.createdAt}-${index}`}><time>{formatLeaveDateTime(extension.createdAt)}</time><span>{formatLeaveDateTime(extension.previousExpectedReturnAt)} → {formatLeaveDateTime(extension.expectedReturnAt)}</span>{extension.note && <small>{extension.note}</small>}</li>)}</ol>
              </details>}
              <footer className="leave-record-actions">
                <button className="button secondary compact edit-leave-button" aria-label={`编辑${studentLabel}的请假记录`} onClick={() => setEditing(record)}><IconEdit size={16} />编辑</button>
                {!record.data.returned && <>
                  <button className="button secondary compact extend-leave-button" onClick={() => openExtension(record)}><IconClock size={16} />续假</button>
                  <button className="button primary compact close-leave-button" aria-label="销假并确认返校" onClick={() => { setReturning(record); setActualReturnAt(`${todayKey()}T${new Date().toTimeString().slice(0, 5)}`); }}><IconUserCheck size={16} />销假</button>
                </>}
                <button className="icon-button subtle danger" aria-label={`删除${studentLabel}的请假记录`} onClick={() => void localRepository.softDelete(record.id).then(() => notify('已移入最近删除', 'success'))}><IconTrash size={18} /></button>
              </footer>
            </article>;
          })}</div> : <section className="surface"><EmptyState title="没有请假记录" detail="新增后会立即更新今日统计和学生档案。" /></section>}
        </section>
      ) : (
        <section className="surface">
          {filtered.length ? <div className="record-list">{filtered.map((record) => (
            <article key={record.id} className="record-row daily-record">
              <span className={`record-type ${record.data.category}`}>{record.data.category === 'leave' ? '假' : record.data.category === 'discipline' ? '纪' : '分'}</span>
              <div>
                <strong>{record.data.reason}</strong>
                <p>{record.data.studentIds.map((id) => studentNames.get(id) ?? '未知学生').join('、')}</p>
                <small>{new Date(record.data.occurredAt).toLocaleString('zh-CN')}{record.data.category === 'leave' && record.data.leaveSession ? ` · ${record.data.leaveSession}` : ''}{record.data.category === 'leave' && record.data.pickupBy ? ` · ${record.data.pickupBy}接` : ''}{record.data.attachmentIds?.length ? ` · ${record.data.attachmentIds.length}张凭证` : ''} {record.isDemo && <span className="demo-label">演示数据</span>}</small>
              </div>
              {record.data.category === 'points' && <b className="points-value">{record.data.pointsDirection === 'subtract' ? '-' : '+'}{record.data.points}</b>}
              <button className="icon-button subtle danger" onClick={() => void localRepository.softDelete(record.id).then(() => notify('已移入最近删除', 'success'))}><IconTrash size={18} /></button>
            </article>
          ))}</div> : <EmptyState title={`没有${tab === 'discipline' ? '违纪' : '积分'}记录`} detail="新增后会立即更新今日统计和学生档案。" />}
        </section>
      )}

      {tab !== 'workbench' && <Modal open={adding} title={tab === 'finance' ? '新增收支' : `新增${tab === 'leave' ? '请假' : tab === 'discipline' ? '违纪' : '积分'}记录`} onClose={() => setAdding(false)} wide>
        {tab === 'finance' ? <FinanceForm onClose={() => setAdding(false)} /> : <DailyForm tab={tab} onClose={() => setAdding(false)} />}
      </Modal>}
      <Modal open={Boolean(editing)} title="编辑请假记录" onClose={() => setEditing(null)} wide>
        {editing && <DailyForm tab="leave" record={editing} onClose={() => setEditing(null)} />}
      </Modal>
      <Modal open={Boolean(returning)} title="确认学生返校" onClose={() => setReturning(null)}>
        {returning && <form className="stack-form" onSubmit={(event) => { event.preventDefault(); void confirmReturn(); }}><div className="return-confirm-copy"><IconUserCheck size={24} /><div><strong>{returning.data.studentIds.map((id) => studentNames.get(id) ?? '未知学生').join('、')}</strong><p>{returning.data.leaveType ?? '请假'} · {returning.data.reason}</p></div></div><Field label="实际返校时间"><TextInput type="datetime-local" value={actualReturnAt} onChange={(event) => setActualReturnAt(event.target.value)} /></Field><p className="field-hint">销假后保留原请假时间、续假历史和实际返校时间，可继续用于月度统计与学生档案。</p><FormActions><button className="button secondary" type="button" onClick={() => setReturning(null)}>取消</button><button className="button primary" type="submit">确认返校并销假</button></FormActions></form>}
      </Modal>
      <Modal open={Boolean(extending)} title="续假" onClose={() => setExtending(null)}>
        {extending && <form className="stack-form" onSubmit={(event) => { event.preventDefault(); void extendLeave(); }}>
          <div className="extension-summary"><IconClock size={24} /><div><strong>{extending.data.studentIds.map((id) => studentNames.get(id) ?? '未知学生').join('、')}</strong><p>当前预计返校：{formatLeaveDateTime(extending.data.expectedReturnAt)}</p></div></div>
          <Field label="新的预计返校时间" error={extensionError}><TextInput type="datetime-local" required value={extendedReturnAt} onChange={(event) => { setExtendedReturnAt(event.target.value); setExtensionError(''); }} /></Field>
          <Field label="续假备注" hint="可选，例如：复诊延迟、家长补充说明"><TextArea value={extensionNote} onChange={(event) => setExtensionNote(event.target.value)} /></Field>
          <FormActions><button className="button secondary" type="button" onClick={() => setExtending(null)}>取消</button><button className="button primary" type="submit">确认续假</button></FormActions>
        </form>}
      </Modal>
    </div>
  );
}
