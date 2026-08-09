import { describe, expect, it } from 'vitest';
import type {
  DailyData, ExamData, HomeworkPerformanceData, HomeworkTaskData, ScoreData,
  StudentConversationData, TodoData, WorkbenchRecord
} from '../../domain/types';
import { buildStudentTimeline } from './studentTimeline';

function record<T extends object>(id: string, entityType: WorkbenchRecord['entityType'], data: T, createdAt = '2026-01-01T00:00:00.000Z'): WorkbenchRecord<T> {
  return { id, userId: 'u', deviceId: 'd', entityType, data, createdAt, updatedAt: createdAt, deletedAt: null, version: 0, syncStatus: 'local-only', lastSyncedAt: null };
}

describe('学生统一时间线', () => {
  it('聚合谈话、日常、作业、成绩和待办并按时间倒序', () => {
    const conversation = record<StudentConversationData>('conversation', 'studentConversation', {
      classId: 'c', primaryStudentId: 's1', participantStudentIds: ['s1'], occurredAt: '2026-03-05T10:00:00.000Z',
      topic: '阶段沟通', summary: '状态稳定', keyPoints: ['继续保持'], recordingAttachmentIds: ['audio'], attachmentIds: ['file'],
      followUpRequired: true, followUpStatus: 'pending'
    });
    const daily = record<DailyData>('daily', 'daily', {
      category: 'leave', studentIds: ['s1'], occurredAt: '2026-03-04T08:00:00.000Z', reason: '病假', returned: false, attachmentIds: ['photo']
    });
    const task = record<HomeworkTaskData>('task', 'homeworkTask', {
      classId: 'c', title: '函数练习', subject: '数学', assignedAt: '2026-03-01T08:00:00.000Z', status: 'active'
    });
    const performance = record<HomeworkPerformanceData>('performance', 'homeworkPerformance', {
      classId: 'c', homeworkId: 'task', studentId: 's1', recordedAt: '2026-03-03T18:00:00.000Z', status: 'needs-correction',
      followUpRequired: true, followUpStatus: 'pending',
      followUpHistory: [{ at: '2026-03-04T09:00:00.000Z', action: 'talked', note: '已说明订正要求', completed: false }]
    });
    const exam = record<ExamData>('exam', 'exam', { classId: 'c', name: '三月月考', date: '2026-03-02', subjects: ['语文', '数学'], tieRule: 'competition' });
    const scores = [
      record<ScoreData>('score-cn', 'score', { examId: 'exam', studentId: 's1', subject: '语文', rawScore: 88, scaledScore: 88, absent: false }),
      record<ScoreData>('score-math', 'score', { examId: 'exam', studentId: 's1', subject: '数学', rawScore: 92, scaledScore: 92, absent: false })
    ];
    const todo = record<TodoData>('todo', 'todo', {
      title: '跟进订正', completed: false, dueAt: '2026-03-06T09:00:00.000Z', priority: 'normal', tags: ['作业'], studentIds: ['s1'], relatedRecordId: 'performance'
    });
    const standaloneTodo = record<TodoData>('standalone-todo', 'todo', {
      title: '准备家长会材料', completed: false, dueAt: '2026-03-07T09:00:00.000Z', priority: 'normal', tags: ['家校'], studentIds: ['s1']
    });
    const events = buildStudentTimeline({
      studentId: 's1', daily: [daily], traces: [], conversations: [conversation], homeworkTasks: [task],
      homeworkPerformance: [performance], exams: [exam], scores, todos: [todo, standaloneTodo], modules: []
    });
    expect(events.map((event) => event.sourceType)).toEqual(['todo', 'conversation', 'daily', 'homework', 'exam']);
    expect(events.some((event) => event.sourceRecordId === 'todo')).toBe(false);
    expect(events.some((event) => event.sourceRecordId === 'standalone-todo')).toBe(true);
    expect(events.find((event) => event.sourceType === 'conversation')?.attachmentIds).toEqual(['audio', 'file']);
    expect(events.find((event) => event.sourceType === 'homework')?.summary).toContain('跟进1次：已谈话（已说明订正要求）');
    expect(events.find((event) => event.sourceType === 'exam')?.summary).toBe('2 科 · 总分 180');
  });

  it('忽略已删除记录和其他学生记录', () => {
    const own = record<DailyData>('own', 'daily', { category: 'points', studentIds: ['s1'], occurredAt: '2026-01-02T00:00:00.000Z', reason: '课堂参与' });
    const other = record<DailyData>('other', 'daily', { category: 'points', studentIds: ['s2'], occurredAt: '2026-01-03T00:00:00.000Z', reason: '其他学生' });
    const deleted = { ...own, id: 'deleted', deletedAt: '2026-01-04T00:00:00.000Z' };
    const events = buildStudentTimeline({
      studentId: 's1', daily: [own, other, deleted], traces: [], conversations: [], homeworkTasks: [],
      homeworkPerformance: [], exams: [], scores: [], todos: [], modules: []
    });
    expect(events).toHaveLength(1);
    expect(events[0].sourceRecordId).toBe('own');
  });
});
