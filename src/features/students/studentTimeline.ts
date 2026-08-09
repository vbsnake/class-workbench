import type {
  ClassModuleRecordData,
  DailyData,
  ExamData,
  HomeworkPerformanceData,
  HomeworkTaskData,
  ScoreData,
  StudentConversationData,
  TodoData,
  TraceData,
  WorkbenchRecord
} from '../../domain/types';

export type TimelineCategory = 'daily' | 'trace' | 'conversation' | 'homework' | 'exam' | 'todo' | 'module';

export interface StudentTimelineEvent {
  id: string;
  sourceType: TimelineCategory;
  sourceRecordId: string;
  occurredAt: string;
  title: string;
  summary?: string;
  status?: 'info' | 'pending' | 'done' | 'warning';
  studentIds: string[];
  attachmentIds: string[];
}

interface TimelineSources {
  studentId: string;
  daily: WorkbenchRecord<DailyData>[];
  traces: WorkbenchRecord<TraceData>[];
  conversations: WorkbenchRecord<StudentConversationData>[];
  homeworkTasks: WorkbenchRecord<HomeworkTaskData>[];
  homeworkPerformance: WorkbenchRecord<HomeworkPerformanceData>[];
  exams: WorkbenchRecord<ExamData>[];
  scores: WorkbenchRecord<ScoreData>[];
  todos: WorkbenchRecord<TodoData>[];
  modules: WorkbenchRecord<ClassModuleRecordData>[];
}

const homeworkLabels: Record<HomeworkPerformanceData['status'], string> = {
  excellent: '优秀', completed: '已完成', late: '迟交', missing: '未交', 'needs-correction': '需订正'
};

function active<T extends object>(records: WorkbenchRecord<T>[]) {
  return records.filter((record) => !record.deletedAt);
}

export function buildStudentTimeline(sources: TimelineSources): StudentTimelineEvent[] {
  const events: StudentTimelineEvent[] = [];
  for (const record of active(sources.daily).filter((item) => item.data.studentIds.includes(sources.studentId))) {
    const categoryLabel = record.data.category === 'leave' ? '请假' : record.data.category === 'discipline' ? '违纪' : '积分';
    events.push({
      id: `daily:${record.id}`, sourceType: 'daily', sourceRecordId: record.id,
      occurredAt: record.data.occurredAt, title: `${categoryLabel} · ${record.data.reason}`,
      summary: record.data.details,
      status: record.data.category === 'leave' ? (record.data.returned ? 'done' : 'pending') : record.data.needsFollowUp ? 'warning' : 'info',
      studentIds: record.data.studentIds, attachmentIds: record.data.attachmentIds ?? []
    });
  }
  for (const record of active(sources.traces).filter((item) => item.data.studentIds.includes(sources.studentId))) {
    events.push({
      id: `trace:${record.id}`, sourceType: 'trace', sourceRecordId: record.id,
      occurredAt: `${record.data.date}T12:00:00`, title: `${record.data.type} · ${record.data.title}`,
      summary: record.data.note, status: 'info', studentIds: record.data.studentIds,
      attachmentIds: record.data.attachmentIds
    });
  }
  for (const record of active(sources.conversations).filter((item) => item.data.participantStudentIds.includes(sources.studentId))) {
    events.push({
      id: `conversation:${record.id}`, sourceType: 'conversation', sourceRecordId: record.id,
      occurredAt: record.data.occurredAt, title: `学生谈话 · ${record.data.topic}`,
      summary: record.data.summary ?? record.data.keyPoints.slice(0, 2).join('；'),
      status: record.data.followUpStatus === 'pending' ? 'pending' : record.data.followUpStatus === 'done' ? 'done' : 'info',
      studentIds: record.data.participantStudentIds,
      attachmentIds: [...record.data.recordingAttachmentIds, ...record.data.attachmentIds]
    });
  }
  const tasks = new Map(active(sources.homeworkTasks).map((task) => [task.id, task]));
  for (const record of active(sources.homeworkPerformance).filter((item) => item.data.studentId === sources.studentId)) {
    const task = tasks.get(record.data.homeworkId);
    const history = record.data.followUpHistory ?? [];
    const latest = history[history.length - 1];
    const progressLabel = latest?.action === 'talked' ? '已谈话' : latest?.action === 'tutored' ? '已辅导' : latest?.action === 'resubmitted' ? '已补交/重交' : latest?.action === 'observe' ? '继续观察' : '';
    const progressSummary = latest ? ` · 跟进${history.length}次：${progressLabel}${latest.note ? `（${latest.note}）` : ''}` : '';
    events.push({
      id: `homework:${record.id}`, sourceType: 'homework', sourceRecordId: record.id,
      occurredAt: record.data.recordedAt, title: `作业 · ${task?.data.title ?? '原作业已删除'}`,
      summary: `${task?.data.subject ? `${task.data.subject} · ` : ''}${homeworkLabels[record.data.status]}${record.data.comment ? ` · ${record.data.comment}` : ''}${progressSummary}`,
      status: record.data.followUpStatus === 'pending' ? 'pending' : record.data.followUpStatus === 'done' ? 'done' : ['late', 'missing', 'needs-correction'].includes(record.data.status) ? 'warning' : 'info',
      studentIds: [sources.studentId], attachmentIds: []
    });
  }
  const scoreGroups = new Map<string, WorkbenchRecord<ScoreData>[]>();
  for (const score of active(sources.scores).filter((item) => item.data.studentId === sources.studentId)) {
    scoreGroups.set(score.data.examId, [...(scoreGroups.get(score.data.examId) ?? []), score]);
  }
  for (const exam of active(sources.exams)) {
    const rows = scoreGroups.get(exam.id) ?? [];
    if (!rows.length) continue;
    const numeric = rows.filter((row) => !row.data.absent && row.data.rawScore !== null);
    const total = numeric.reduce((sum, row) => sum + (row.data.rawScore ?? 0), 0);
    events.push({
      id: `exam:${exam.id}`, sourceType: 'exam', sourceRecordId: exam.id,
      occurredAt: `${exam.data.date}T12:00:00`, title: `考试 · ${exam.data.name}`,
      summary: `${rows.length} 科 · ${numeric.length ? `总分 ${total}` : '全部缺考'}`,
      status: 'info', studentIds: [sources.studentId], attachmentIds: []
    });
  }
  const representedSourceIds = new Set(events.map((event) => event.sourceRecordId));
  for (const record of active(sources.todos).filter((item) => item.data.studentIds.includes(sources.studentId))) {
    if (record.data.relatedRecordId && representedSourceIds.has(record.data.relatedRecordId)) continue;
    events.push({
      id: `todo:${record.id}`, sourceType: 'todo', sourceRecordId: record.id,
      occurredAt: record.data.dueAt ?? record.createdAt, title: `待办 · ${record.data.title}`,
      status: record.data.completed ? 'done' : 'pending', studentIds: record.data.studentIds, attachmentIds: []
    });
  }
  for (const record of active(sources.modules).filter((item) => item.data.studentIds.includes(sources.studentId))) {
    const label = record.data.module === 'duty' ? '值日' : record.data.module === 'dormitory' ? '宿舍' : '晚自习';
    const scope = record.data.module === 'duty' ? [record.data.groupName, record.data.area].filter(Boolean).join(' · ')
      : record.data.module === 'dormitory' ? record.data.location : record.data.session;
    events.push({
      id: `module:${record.id}`, sourceType: 'module', sourceRecordId: record.id,
      occurredAt: record.data.occurredAt, title: `${label} · ${record.data.title}`,
      summary: [scope, record.data.result, record.data.note].filter(Boolean).join(' · ') || undefined,
      status: record.data.result === '需改进' || record.data.result === '提醒' || record.data.result === '需跟进' || record.data.result === '迟到' || record.data.result === '缺席' ? 'warning' : 'info',
      studentIds: record.data.studentIds, attachmentIds: []
    });
  }
  return events.sort((first, second) => second.occurredAt.localeCompare(first.occurredAt) || first.id.localeCompare(second.id));
}
