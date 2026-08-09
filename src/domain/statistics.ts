import type { DailyData, ScoreData, TodoData, WorkbenchRecord } from './types';

const valid = (score: ScoreData) => !score.absent && score.rawScore !== null && Number.isFinite(score.rawScore);

export function sortTodos(records: WorkbenchRecord<TodoData>[], currentTime = Date.now()) {
  const score = (todo: WorkbenchRecord<TodoData>) => {
    if (todo.data.completed) return 5;
    if (todo.data.dueAt) {
      const due = new Date(todo.data.dueAt).getTime();
      if (due < currentTime) return 1;
      if (due - currentTime <= 24 * 60 * 60 * 1000) return 2;
    }
    if (todo.data.priority === 'high') return 3;
    return 4;
  };
  return [...records].sort(
    (a, b) => score(a) - score(b) || (a.data.dueAt ?? '9999').localeCompare(b.data.dueAt ?? '9999')
  );
}

export function scoreSummary(scores: ScoreData[]) {
  const values = scores.filter(valid).map((item) => item.rawScore as number).sort((a, b) => a - b);
  if (!values.length) return { count: 0, average: null, median: null, highest: null, lowest: null };
  const middle = Math.floor(values.length / 2);
  return {
    count: values.length,
    average: values.reduce((sum, value) => sum + value, 0) / values.length,
    median: values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2,
    highest: values.at(-1) as number,
    lowest: values[0]
  };
}

export function competitionRanks(values: Array<number | null>) {
  const sorted = values
    .map((value, index) => ({ value, index }))
    .filter((item): item is { value: number; index: number } => item.value !== null && Number.isFinite(item.value))
    .sort((a, b) => b.value - a.value);
  const result: Array<number | null> = values.map(() => null);
  let previous: number | undefined;
  let rank = 0;
  sorted.forEach((item, index) => {
    if (item.value !== previous) rank = index + 1;
    result[item.index] = rank;
    previous = item.value;
  });
  return result;
}

export function scoreDistribution(scores: ScoreData[], binSize = 10) {
  const bins = new Map<number, number>();
  scores.filter(valid).forEach((score) => {
    const start = Math.floor((score.rawScore as number) / binSize) * binSize;
    bins.set(start, (bins.get(start) ?? 0) + 1);
  });
  return [...bins.entries()].sort(([a], [b]) => a - b).map(([start, count]) => ({
    label: `${start}-${start + binSize - 1}`,
    count
  }));
}

export function rankChange(previous: number | null | undefined, current: number | null | undefined) {
  if (previous == null || current == null) return null;
  return previous - current;
}

export function isCriticalStudent(score: number | null, line: number, range = 10) {
  return score !== null && score < line && score >= line - range;
}

export function dailySummary(records: WorkbenchRecord<DailyData>[], date: string) {
  const sameDay = records.filter((record) => record.data.occurredAt.slice(0, 10) === date);
  return {
    leaveStudentCount: new Set(
      sameDay.filter((record) => record.data.category === 'leave').flatMap((record) => record.data.studentIds)
    ).size,
    disciplineStudentCount: new Set(
      sameDay
        .filter((record) => record.data.category === 'discipline')
        .flatMap((record) => record.data.studentIds)
    ).size,
    points: sameDay
      .filter((record) => record.data.category === 'points')
      .reduce(
        (sum, record) =>
          sum + (record.data.pointsDirection === 'subtract' ? -1 : 1) * (record.data.points ?? 0),
        0
      )
  };
}
