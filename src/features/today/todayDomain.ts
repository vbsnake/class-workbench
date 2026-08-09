import type {
  DailyData,
  ScheduleData,
  ScheduleOverrideData,
  StudentData,
  TodoData,
  WorkbenchRecord
} from '../../domain/types';

export interface TodoDraft extends TodoData {
  warnings: string[];
  recognizedStudentNames: string[];
}

export function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function setClock(date: Date, hours: number, minutes = 0) {
  const value = new Date(date);
  value.setHours(hours, minutes, 0, 0);
  return value;
}

function addDays(date: Date, days: number) {
  const value = new Date(date);
  value.setDate(value.getDate() + days);
  return value;
}

function parseTargetDate(input: string, now: Date) {
  let date = new Date(now);
  if (/明天|明早|明晚/.test(input)) date = addDays(date, 1);
  if (/后天/.test(input)) date = addDays(date, 2);
  const monthDay = input.match(/(\d{1,2})月(\d{1,2})[日号]?/);
  if (monthDay) {
    date.setMonth(Number(monthDay[1]) - 1, Number(monthDay[2]));
    if (date.getTime() < now.getTime() - 86_400_000) date.setFullYear(date.getFullYear() + 1);
  }
  const weekLabels: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };
  const week = input.match(/(?:下)?(?:周|星期)([一二三四五六日天])/);
  if (week) {
    const target = weekLabels[week[1]];
    let delta = (target - date.getDay() + 7) % 7;
    if (input.includes('下周')) delta += delta === 0 ? 7 : 7;
    else if (delta === 0 && !/今天/.test(input)) delta = 7;
    date = addDays(date, delta);
  }
  return date;
}

function parseClock(input: string) {
  const marked = input.match(/(上午|早上|中午|下午|晚上|今晚|明早|明晚)?\s*(\d{1,2})[:：点时](\d{1,2})?分?/);
  const dayPartOnly = input.match(/(上午|早上|中午|下午|晚上|今晚|明早|明晚)\s*(\d{1,2})(?!\s*月)/);
  const clock = marked ?? dayPartOnly;
  if (!clock) {
    if (/放学/.test(input)) return [17, 30] as const;
    if (/明早|早上|上午/.test(input)) return [8, 0] as const;
    if (/中午/.test(input)) return [12, 30] as const;
    if (/今晚|晚上|明晚/.test(input)) return [20, 0] as const;
    return null;
  }
  const dayPart = clock[1] ?? '';
  let hour = Number(clock[2]);
  const minute = Number(marked?.[3] ?? 0);
  if (/下午|晚上|今晚|明晚/.test(dayPart) && hour < 12) hour += 12;
  if (/中午/.test(dayPart) && hour < 11) hour += 12;
  return hour <= 23 && minute <= 59 ? [hour, minute] as const : null;
}

export function parseChineseTodo(
  input: string,
  students: WorkbenchRecord<StudentData>[],
  now = new Date()
): TodoDraft {
  const text = input.trim();
  const targetDate = parseTargetDate(text, now);
  const clock = parseClock(text);
  const hasDateWord = /今天|明天|明早|明晚|后天|\d{1,2}月\d{1,2}|(?:周|星期)[一二三四五六日天]/.test(text);
  const hasTimeWord = Boolean(clock) || /放学|上午|中午|下午|晚上|今晚/.test(text);
  const due = hasDateWord || hasTimeWord ? setClock(targetDate, clock?.[0] ?? 17, clock?.[1] ?? 30) : undefined;
  const matched = students.filter((student) => text.includes(student.data.name));
  const warnings: string[] = [];
  if (!text) warnings.push('没有识别到待办内容');
  if (hasDateWord && !due) warnings.push('识别到日期，但时间不明确');
  const title = text
    .replace(/(今天|明天|明早|明晚|后天|下?(?:周|星期)[一二三四五六日天]|\d{1,2}月\d{1,2}[日号]?)/g, '')
    .replace(/(?:上午|早上|中午|下午|晚上|今晚|放学后?)?\s*\d{1,2}(?:[:：点时]\d{0,2}分?)?/g, '')
    .replace(/^[，,。\s]+|[，,。\s]+$/g, '') || text;
  const priority: TodoData['priority'] = /务必|紧急|尽快|重要|必须/.test(text) ? 'high' : 'normal';
  return {
    title,
    completed: false,
    dueAt: due?.toISOString(),
    reminderAt: due ? new Date(due.getTime() - 30 * 60_000).toISOString() : undefined,
    priority,
    tags: matched.length ? ['学生跟进'] : [],
    studentIds: matched.map((student) => student.id),
    sourceText: text,
    warnings,
    recognizedStudentNames: matched.map((student) => student.data.name)
  };
}

export function weekParity(date: Date, weekStartsOn: string) {
  const start = new Date(`${weekStartsOn}T12:00:00`);
  const dayIndex = Math.floor((new Date(`${dateKey(date)}T12:00:00`).getTime() - start.getTime()) / 604_800_000);
  return Math.abs(dayIndex) % 2 === 0 ? 'odd' : 'even';
}

export function resolveDaySchedule(
  schedules: WorkbenchRecord<ScheduleData>[],
  overrides: WorkbenchRecord<ScheduleOverrideData>[],
  date: Date,
  weekStartsOn: string
) {
  const key = dateKey(date);
  const weekday = date.getDay() || 7;
  const override = overrides.find((item) => item.data.date === key)?.data;
  if (override?.mode === 'suspend') return [];
  if (override?.mode === 'custom') return (override.items ?? []).map((data, index) => ({ id: `override-${key}-${index}`, data }));
  const targetWeekday = override?.mode === 'daySwap' && override.sourceWeekday ? override.sourceWeekday : weekday;
  const parity = weekParity(date, weekStartsOn);
  const legacy = schedules.filter((item) => item.data.overrideDate === key);
  const replacedPeriods = new Set(legacy.map((item) => item.data.period));
  return [...legacy, ...schedules.filter((item) =>
    !item.data.overrideDate
    && item.data.weekday === targetWeekday
    && !replacedPeriods.has(item.data.period)
    && (!item.data.weekType || item.data.weekType === 'all' || item.data.weekType === parity)
  )].sort((a, b) => a.data.period - b.data.period);
}

export function countdownDays(examDate: string, now = new Date()) {
  const target = new Date(`${examDate}T00:00:00`);
  const today = new Date(`${dateKey(now)}T00:00:00`);
  return Math.max(0, Math.ceil((target.getTime() - today.getTime()) / 86_400_000));
}

export function leaveDynamics(records: WorkbenchRecord<DailyData>[], date: Date) {
  const key = dateKey(date);
  const leaves = records.filter((record) => record.data.category === 'leave' && record.data.occurredAt.startsWith(key));
  return {
    total: new Set(leaves.flatMap((record) => record.data.studentIds)).size,
    awaitingReturn: leaves.filter((record) => !record.data.returned).length,
    returned: leaves.filter((record) => record.data.returned).length
  };
}
