import { localRepository } from '../data/localRepository';
import type { TodoData } from './types';

export interface RelatedFollowUpInput {
  userId: string;
  deviceId: string;
  classId: string;
  relatedRecordId: string;
  title: string;
  studentIds: string[];
  required: boolean;
  dueAt?: string;
  done: boolean;
  tags: string[];
}

export async function syncRelatedTodo(input: RelatedFollowUpInput) {
  const todos = await localRepository.list<TodoData>(input.userId, 'todo');
  const related = todos.find((todo) => todo.data.classId === input.classId && todo.data.relatedRecordId === input.relatedRecordId);
  if (!input.required) {
    if (related && !related.data.completed) {
      return localRepository.update<TodoData>(related.id, { completed: true });
    }
    return related;
  }
  const data: TodoData = {
    classId: input.classId,
    title: input.title,
    completed: input.done,
    dueAt: input.dueAt,
    reminderAt: input.dueAt,
    priority: 'normal',
    tags: input.tags,
    studentIds: input.studentIds,
    relatedRecordId: input.relatedRecordId
  };
  if (related) return localRepository.update<TodoData>(related.id, data);
  return localRepository.create<TodoData>(input.userId, input.deviceId, 'todo', data);
}
