import type {
  SeatRelationData,
  SeatRuleSetting,
  SeatingRuleId,
  StudentData,
  WorkbenchRecord
} from '../../domain/types';

export const DEFAULT_SEATING_PRIORITIES: SeatingRuleId[] = [
  'visionHeight',
  'hardSeparation',
  'talking',
  'complement'
];

export const DEFAULT_SEATING_SETTINGS: Record<SeatingRuleId, SeatRuleSetting> = {
  visionHeight: { enabled: true, hard: false, weight: 4 },
  hardSeparation: { enabled: true, hard: true, weight: 3 },
  talking: { enabled: true, hard: false, weight: 2 },
  complement: { enabled: true, hard: false, weight: 1 }
};

export interface SeatPosition {
  seat: string;
  row: number;
  column: number;
}

export interface SeatingRuleMetric {
  total: number;
  satisfied: number;
}

export interface SeatingReport {
  assignedCount: number;
  unassignedStudentIds: string[];
  emptySeats: number;
  duplicateSeats: string[];
  invalidStudentIds: string[];
  hardViolations: string[];
  vision: SeatingRuleMetric;
  height: SeatingRuleMetric;
  hardSeparation: SeatingRuleMetric;
  talking: SeatingRuleMetric;
  complement: SeatingRuleMetric;
  score: number;
}

export interface SeatingIssue {
  code: 'capacity' | 'fixed-seat-missing' | 'fixed-seat-duplicate' | 'hard-relation' | 'unassigned' | 'invalid-assignment' | 'duplicate-assignment';
  severity: 'warning' | 'error';
  message: string;
  studentIds: string[];
  seatIds: string[];
  suggestions: string[];
}

export interface SeatingLayout {
  rows: number;
  columns: number;
  aislesAfterColumns?: number[];
  unavailableSeats?: string[];
}

export interface SeatingGenerationResult {
  assignments: Record<string, string>;
  report: SeatingReport;
  conflicts: string[];
  seed: number;
}

function uniqueSorted(values: number[] | undefined, columns: number) {
  return [...new Set(values ?? [])].filter((value) => value > 0 && value < columns).sort((a, b) => a - b);
}

export function createSeats(rows: number, columns: number, unavailableSeats: string[] = []) {
  const unavailable = new Set(unavailableSeats);
  return Array.from({ length: Math.max(0, rows * columns) }, (_, index): SeatPosition => ({
    seat: `${Math.floor(index / columns) + 1}-${(index % columns) + 1}`,
    row: Math.floor(index / columns) + 1,
    column: (index % columns) + 1
  })).filter((position) => !unavailable.has(position.seat));
}

export function requiredRows(studentCount: number, columns: number, unavailableSeats: string[] = []) {
  const safeColumns = Math.max(1, columns);
  let rows = Math.max(1, Math.ceil(studentCount / safeColumns));
  while (createSeats(rows, safeColumns, unavailableSeats).length < studentCount) rows += 1;
  return rows;
}

export function cleanAssignments(
  students: WorkbenchRecord<StudentData>[],
  layout: SeatingLayout,
  assignments: Record<string, string>
) {
  const studentIds = new Set(students.map((student) => student.id));
  const validSeats = new Set(createSeats(layout.rows, layout.columns, layout.unavailableSeats).map((seat) => seat.seat));
  const usedSeats = new Set<string>();
  const cleaned: Record<string, string> = {};
  for (const student of students) {
    const seat = assignments[student.id];
    if (!studentIds.has(student.id) || !seat || !validSeats.has(seat) || usedSeats.has(seat)) continue;
    cleaned[student.id] = seat;
    usedSeats.add(seat);
  }
  return cleaned;
}

function parseSeat(seat: string): SeatPosition | null {
  const match = /^(\d+)-(\d+)$/.exec(seat);
  if (!match) return null;
  return { seat, row: Number(match[1]), column: Number(match[2]) };
}

function segmentFor(column: number, columns: number, aislesAfterColumns?: number[]) {
  const aisles = uniqueSorted(aislesAfterColumns, columns);
  let start = 1;
  for (const aisle of aisles) {
    if (column <= aisle) return { start, end: aisle };
    start = aisle + 1;
  }
  return { start, end: columns };
}

export function sameDesk(firstSeat: string, secondSeat: string, columns: number, aislesAfterColumns?: number[]) {
  const first = parseSeat(firstSeat);
  const second = parseSeat(secondSeat);
  if (!first || !second || first.row !== second.row) return false;
  const firstSegment = segmentFor(first.column, columns, aislesAfterColumns);
  const secondSegment = segmentFor(second.column, columns, aislesAfterColumns);
  if (firstSegment.start !== secondSegment.start) return false;
  return Math.floor((first.column - firstSegment.start) / 2) === Math.floor((second.column - secondSegment.start) / 2);
}

export function adjacentSeats(firstSeat: string, secondSeat: string, columns: number, aislesAfterColumns?: number[]) {
  const first = parseSeat(firstSeat);
  const second = parseSeat(secondSeat);
  if (!first || !second) return false;
  if (first.column === second.column && Math.abs(first.row - second.row) === 1) return true;
  if (first.row !== second.row || Math.abs(first.column - second.column) !== 1) return false;
  return !uniqueSorted(aislesAfterColumns, columns).includes(Math.min(first.column, second.column));
}

function seatDistance(firstSeat: string, secondSeat: string) {
  const first = parseSeat(firstSeat);
  const second = parseSeat(secondSeat);
  return first && second ? Math.abs(first.row - second.row) + Math.abs(first.column - second.column) : 0;
}

function pairs(ids: string[]) {
  const result: Array<[string, string]> = [];
  for (let first = 0; first < ids.length; first += 1) {
    for (let second = first + 1; second < ids.length; second += 1) result.push([ids[first], ids[second]]);
  }
  return result;
}

function relationPairSatisfied(
  relation: SeatRelationData,
  firstSeat: string,
  secondSeat: string,
  layout: SeatingLayout
) {
  if (relation.type === 'fixed-pair' || relation.type === 'complement') {
    return sameDesk(firstSeat, secondSeat, layout.columns, layout.aislesAfterColumns)
      || (relation.type === 'complement' && adjacentSeats(firstSeat, secondSeat, layout.columns, layout.aislesAfterColumns));
  }
  if (relation.type === 'talking-separate') {
    return !sameDesk(firstSeat, secondSeat, layout.columns, layout.aislesAfterColumns)
      && !adjacentSeats(firstSeat, secondSeat, layout.columns, layout.aislesAfterColumns);
  }
  const separation = relation.separation ?? 'desk';
  if (separation === 'desk') return !sameDesk(firstSeat, secondSeat, layout.columns, layout.aislesAfterColumns);
  if (separation === 'adjacent') {
    return !sameDesk(firstSeat, secondSeat, layout.columns, layout.aislesAfterColumns)
      && !adjacentSeats(firstSeat, secondSeat, layout.columns, layout.aislesAfterColumns);
  }
  return seatDistance(firstSeat, secondSeat) >= Math.max(2, relation.minDistance ?? 2);
}

function relationSatisfied(relation: SeatRelationData, assignments: Record<string, string>, layout: SeatingLayout) {
  const relationPairs = pairs(relation.studentIds).filter(([first, second]) => assignments[first] && assignments[second]);
  return relationPairs.length > 0 && relationPairs.every(([first, second]) => relationPairSatisfied(relation, assignments[first], assignments[second], layout));
}

export function evaluateSeatingPlan(
  students: WorkbenchRecord<StudentData>[],
  relations: WorkbenchRecord<SeatRelationData>[],
  assignments: Record<string, string>,
  layout: SeatingLayout
): SeatingReport {
  const seats = createSeats(layout.rows, layout.columns, layout.unavailableSeats);
  const validSeatIds = new Set(seats.map((seat) => seat.seat));
  const activeStudentIds = new Set(students.map((student) => student.id));
  const used = new Map<string, string[]>();
  const invalidStudentIds: string[] = [];
  for (const [studentId, seat] of Object.entries(assignments)) {
    if (!activeStudentIds.has(studentId) || !validSeatIds.has(seat)) invalidStudentIds.push(studentId);
    used.set(seat, [...(used.get(seat) ?? []), studentId]);
  }
  const duplicateSeats = [...used.entries()].filter(([, ids]) => ids.length > 1).map(([seat]) => seat);
  const assignedIds = students.filter((student) => validSeatIds.has(assignments[student.id]) && !duplicateSeats.includes(assignments[student.id])).map((student) => student.id);
  const unassignedStudentIds = students.filter((student) => !assignedIds.includes(student.id)).map((student) => student.id);
  const hardViolations: string[] = [];

  if (duplicateSeats.length) hardViolations.push(`存在重复座位：${duplicateSeats.join('、')}`);
  if (invalidStudentIds.length) hardViolations.push(`存在 ${invalidStudentIds.length} 条无效学生或座位记录`);
  if (unassignedStudentIds.length) hardViolations.push(`仍有 ${unassignedStudentIds.length} 名学生未安排`);

  let visionTotal = 0;
  let visionSatisfied = 0;
  for (const student of students) {
    const maxRow = student.data.seatingProfile?.visionMaxRow;
    if (!maxRow) continue;
    visionTotal += 1;
    const position = parseSeat(assignments[student.id] ?? '');
    if (position && position.row <= maxRow) visionSatisfied += 1;
  }

  const heightStudents = students
    .filter((student) => Number.isFinite(student.data.seatingProfile?.heightCm) && !student.data.seatingProfile?.ignoreHeightOrder)
    .sort((a, b) => (a.data.seatingProfile?.heightCm ?? 0) - (b.data.seatingProfile?.heightCm ?? 0));
  let heightSatisfied = 0;
  heightStudents.forEach((student, index) => {
    const position = parseSeat(assignments[student.id] ?? '');
    const idealRow = Math.floor(index / Math.max(1, layout.columns)) + 1;
    if (position && Math.abs(position.row - idealRow) <= 1) heightSatisfied += 1;
  });

  const metrics: Record<'hardSeparation' | 'talking' | 'complement', SeatingRuleMetric> = {
    hardSeparation: { total: 0, satisfied: 0 },
    talking: { total: 0, satisfied: 0 },
    complement: { total: 0, satisfied: 0 }
  };
  for (const record of relations.filter((item) => item.data.active)) {
    const relation = record.data;
    const validIds = relation.studentIds.filter((id) => activeStudentIds.has(id));
    if (validIds.length < 2) continue;
    const ready = validIds.every((id) => Boolean(assignments[id]));
    const satisfied = ready && relationSatisfied({ ...relation, studentIds: validIds }, assignments, layout);
    const metric = relation.type === 'hard-separate' || relation.type === 'fixed-pair'
      ? metrics.hardSeparation
      : relation.type === 'talking-separate' ? metrics.talking : metrics.complement;
    metric.total += 1;
    if (satisfied) metric.satisfied += 1;
    if (relation.hard && !satisfied) hardViolations.push(`${relation.name || '学生关系'}未满足`);
  }

  for (const student of students) {
    const fixedSeat = student.data.seatingProfile?.fixedSeat;
    if (fixedSeat && assignments[student.id] !== fixedSeat) hardViolations.push(`${student.data.name}未安排到固定座位 ${fixedSeat}`);
  }

  const emptySeats = Math.max(0, seats.length - new Set(assignedIds.map((id) => assignments[id])).size);
  const score = assignedIds.length * 1000
    - hardViolations.length * 10000
    + visionSatisfied * 100
    + heightSatisfied * 18
    + metrics.hardSeparation.satisfied * 120
    + metrics.talking.satisfied * 65
    + metrics.complement.satisfied * 40;
  return {
    assignedCount: assignedIds.length,
    unassignedStudentIds,
    emptySeats,
    duplicateSeats,
    invalidStudentIds,
    hardViolations,
    vision: { total: visionTotal, satisfied: visionSatisfied },
    height: { total: heightStudents.length, satisfied: heightSatisfied },
    ...metrics,
    score
  };
}

export function explainSeatingIssues(
  students: WorkbenchRecord<StudentData>[],
  relations: WorkbenchRecord<SeatRelationData>[],
  assignments: Record<string, string>,
  layout: SeatingLayout,
  report: SeatingReport = evaluateSeatingPlan(students, relations, assignments, layout)
) {
  const issues: SeatingIssue[] = [];
  const seats = createSeats(layout.rows, layout.columns, layout.unavailableSeats);
  const validSeats = new Set(seats.map((seat) => seat.seat));
  const activeStudentIds = new Set(students.map((student) => student.id));
  if (seats.length < students.length) {
    issues.push({
      code: 'capacity', severity: 'error',
      message: `当前 ${students.length} 人，只有 ${seats.length} 个可用座位，还差 ${students.length - seats.length} 个`,
      studentIds: report.unassignedStudentIds, seatIds: [],
      suggestions: ['增加必要行数', '减少固定空位']
    });
  }
  const owners = new Map<string, WorkbenchRecord<StudentData>[]>();
  for (const student of students) {
    const fixedSeat = student.data.seatingProfile?.fixedSeat;
    if (!fixedSeat) continue;
    owners.set(fixedSeat, [...(owners.get(fixedSeat) ?? []), student]);
    if (!validSeats.has(fixedSeat)) {
      issues.push({
        code: 'fixed-seat-missing', severity: 'error',
        message: `${student.data.name}的固定座位 ${fixedSeat} 不存在或已设为固定空位`,
        studentIds: [student.id], seatIds: [fixedSeat],
        suggestions: ['编辑该学生的固定座位', '恢复该座位为可用']
      });
    }
  }
  for (const [seat, studentsAtSeat] of owners) {
    if (studentsAtSeat.length < 2) continue;
    issues.push({
      code: 'fixed-seat-duplicate', severity: 'error',
      message: `${seat} 同时固定给了 ${studentsAtSeat.map((student) => student.data.name).join('、')}`,
      studentIds: studentsAtSeat.map((student) => student.id), seatIds: [seat],
      suggestions: ['分别编辑学生的固定座位']
    });
  }
  for (const relation of relations.filter((item) => item.data.active && item.data.hard)) {
    const relevantStudentIds = relation.data.studentIds.filter((id) => activeStudentIds.has(id));
    if (relevantStudentIds.length < 2) continue;
    const [firstId, secondId] = relevantStudentIds;
    const firstSeat = assignments[firstId];
    const secondSeat = assignments[secondId];
    const relevantRelation = { ...relation.data, studentIds: relevantStudentIds };
    if (firstSeat && secondSeat && relationSatisfied(relevantRelation, assignments, layout)) continue;
    const names = relevantStudentIds.map((id) => students.find((student) => student.id === id)?.data.name ?? '已转出学生');
    issues.push({
      code: 'hard-relation', severity: 'error',
      message: `${relation.data.name || names.join(' / ')}的硬约束尚未满足`,
      studentIds: relevantStudentIds,
      seatIds: [firstSeat, secondSeat].filter((seat): seat is string => Boolean(seat)),
      suggestions: ['查看相关学生关系', '增加座位后重排', '转为手工安排']
    });
  }
  if (report.duplicateSeats.length) {
    issues.push({
      code: 'duplicate-assignment', severity: 'error',
      message: `存在重复座位：${report.duplicateSeats.join('、')}`,
      studentIds: students.filter((student) => report.duplicateSeats.includes(assignments[student.id])).map((student) => student.id),
      seatIds: report.duplicateSeats, suggestions: ['手工移动重复座位上的学生']
    });
  }
  if (report.invalidStudentIds.length) {
    issues.push({
      code: 'invalid-assignment', severity: 'error',
      message: `存在 ${report.invalidStudentIds.length} 条无效学生或座位记录`,
      studentIds: report.invalidStudentIds, seatIds: [], suggestions: ['清理已转出学生或无效座位']
    });
  }
  for (const studentId of report.unassignedStudentIds) {
    if (issues.some((issue) => issue.studentIds.includes(studentId))) continue;
    const student = students.find((item) => item.id === studentId);
    issues.push({
      code: 'unassigned', severity: 'warning',
      message: `${student?.data.name ?? '学生'}尚未安排：当前组合没有找到满足全部硬约束的座位`,
      studentIds: [studentId], seatIds: [], suggestions: ['检查固定座位和强互斥', '转为手工安排']
    });
  }
  return issues.filter((issue, index) => issues.findIndex((item) => item.code === issue.code && item.message === issue.message) === index);
}

function randomFor(seed: number) {
  let value = seed >>> 0;
  return () => {
    value += 0x6D2B79F5;
    let result = value;
    result = Math.imul(result ^ (result >>> 15), result | 1);
    result ^= result + Math.imul(result ^ (result >>> 7), result | 61);
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
}

function mergedSettings(settings?: Partial<Record<SeatingRuleId, SeatRuleSetting>>, priorityOrder: SeatingRuleId[] = DEFAULT_SEATING_PRIORITIES) {
  const result = Object.fromEntries(DEFAULT_SEATING_PRIORITIES.map((id) => [id, { ...DEFAULT_SEATING_SETTINGS[id], ...settings?.[id] }])) as Record<SeatingRuleId, SeatRuleSetting>;
  priorityOrder.forEach((id, index) => {
    const priorityMultiplier = Math.max(1, priorityOrder.length - index);
    result[id] = { ...result[id], weight: result[id].weight * priorityMultiplier };
  });
  return result;
}

function candidateScore(
  student: WorkbenchRecord<StudentData>,
  candidate: SeatPosition,
  assignments: Record<string, string>,
  freeSeats: SeatPosition[],
  relations: WorkbenchRecord<SeatRelationData>[],
  layout: SeatingLayout,
  settings: Record<SeatingRuleId, SeatRuleSetting>,
  idealHeightRows: Map<string, number>
) {
  let score = 0;
  const profile = student.data.seatingProfile;
  if (settings.visionHeight.enabled) {
    if (profile?.visionMaxRow) {
      if (candidate.row <= profile.visionMaxRow) score += 420 * settings.visionHeight.weight;
      else if (settings.visionHeight.hard) return Number.NEGATIVE_INFINITY;
      else score -= (candidate.row - profile.visionMaxRow) * 700 * settings.visionHeight.weight;
    }
    const idealRow = idealHeightRows.get(student.id);
    if (idealRow) score -= Math.abs(candidate.row - idealRow) * 25 * settings.visionHeight.weight;
  }
  if (profile?.seatPreference === '靠左') score -= candidate.column * 8;
  if (profile?.seatPreference === '靠右') score += candidate.column * 8;
  if (profile?.seatPreference === '靠过道') {
    const aisles = uniqueSorted(layout.aislesAfterColumns, layout.columns);
    if (aisles.some((aisle) => candidate.column === aisle || candidate.column === aisle + 1)) score += 80;
  }

  for (const record of relations.filter((item) => item.data.active && item.data.studentIds.includes(student.id))) {
    const relation = record.data;
    const others = relation.studentIds.filter((id) => id !== student.id);
    for (const otherId of others) {
      const otherSeat = assignments[otherId];
      if (!otherSeat) {
        if (relation.type === 'fixed-pair' && relation.hard) {
          const hasMate = freeSeats.some((seat) => seat.seat !== candidate.seat && sameDesk(candidate.seat, seat.seat, layout.columns, layout.aislesAfterColumns));
          if (!hasMate) return Number.NEGATIVE_INFINITY;
        }
        continue;
      }
      const satisfied = relationPairSatisfied(relation, candidate.seat, otherSeat, layout);
      if (relation.hard && !satisfied) return Number.NEGATIVE_INFINITY;
      if (relation.type === 'hard-separate' && settings.hardSeparation.enabled) score += satisfied ? 180 * settings.hardSeparation.weight : -520 * settings.hardSeparation.weight;
      if (relation.type === 'talking-separate' && settings.talking.enabled) score += satisfied ? 95 * settings.talking.weight : -310 * settings.talking.weight;
      if ((relation.type === 'complement' || relation.type === 'fixed-pair') && settings.complement.enabled) score += satisfied ? 135 * settings.complement.weight : -80 * settings.complement.weight;
    }
  }
  return score;
}

export function generateSeatingPlan(
  students: WorkbenchRecord<StudentData>[],
  relations: WorkbenchRecord<SeatRelationData>[],
  layout: SeatingLayout,
  options: {
    seed?: number;
    settings?: Partial<Record<SeatingRuleId, SeatRuleSetting>>;
    priorityOrder?: SeatingRuleId[];
    lockedAssignments?: Record<string, string>;
  } = {}
): SeatingGenerationResult {
  const seed = options.seed ?? Date.now();
  const seats = createSeats(layout.rows, layout.columns, layout.unavailableSeats);
  const conflicts: string[] = [];
  if (seats.length < students.length) conflicts.push(`当前 ${students.length} 人，只有 ${seats.length} 个可用座位，还差 ${students.length - seats.length} 个`);

  const fixedAssignments: Record<string, string> = {};
  const fixedSeatOwners = new Map<string, string>();
  const validSeatIds = new Set(seats.map((seat) => seat.seat));
  const studentMap = new Map(students.map((student) => [student.id, student]));
  for (const [studentId, lockedSeat] of Object.entries(options.lockedAssignments ?? {})) {
    const student = studentMap.get(studentId);
    if (!student) continue;
    if (!validSeatIds.has(lockedSeat)) conflicts.push(`${student.data.name}的锁定座位 ${lockedSeat} 不存在或不可用`);
    else if (fixedSeatOwners.has(lockedSeat)) conflicts.push(`${lockedSeat} 同时锁定给了 ${fixedSeatOwners.get(lockedSeat)} 和 ${student.data.name}`);
    else {
      fixedAssignments[student.id] = lockedSeat;
      fixedSeatOwners.set(lockedSeat, student.data.name);
    }
  }
  for (const student of students) {
    const fixedSeat = student.data.seatingProfile?.fixedSeat;
    if (!fixedSeat) continue;
    if (fixedAssignments[student.id]) {
      if (fixedAssignments[student.id] !== fixedSeat) conflicts.push(`${student.data.name}的锁定座位 ${fixedAssignments[student.id]} 与档案固定座位 ${fixedSeat} 冲突`);
      continue;
    }
    if (!validSeatIds.has(fixedSeat)) conflicts.push(`${student.data.name}的固定座位 ${fixedSeat} 不存在或不可用`);
    else if (fixedSeatOwners.has(fixedSeat)) conflicts.push(`${fixedSeat} 同时固定给了 ${fixedSeatOwners.get(fixedSeat)} 和 ${student.data.name}`);
    else {
      fixedAssignments[student.id] = fixedSeat;
      fixedSeatOwners.set(fixedSeat, student.data.name);
    }
  }
  if (conflicts.length) {
    const report = evaluateSeatingPlan(students, relations, fixedAssignments, layout);
    return { assignments: fixedAssignments, report: { ...report, hardViolations: [...new Set([...report.hardViolations, ...conflicts])] }, conflicts, seed };
  }

  const settings = mergedSettings(options.settings, options.priorityOrder);
  const heightStudents = students
    .filter((student) => Number.isFinite(student.data.seatingProfile?.heightCm) && !student.data.seatingProfile?.ignoreHeightOrder)
    .sort((a, b) => (a.data.seatingProfile?.heightCm ?? 0) - (b.data.seatingProfile?.heightCm ?? 0));
  const idealHeightRows = new Map(heightStudents.map((student, index) => [student.id, Math.floor(index / Math.max(1, layout.columns)) + 1]));
  let best: SeatingGenerationResult | null = null;

  for (let attempt = 0; attempt < 36; attempt += 1) {
    const random = randomFor(seed + attempt * 7919);
    const assignments = { ...fixedAssignments };
    const usedSeats = new Set(Object.values(assignments));
    const order = students
      .filter((student) => !assignments[student.id])
      .map((student) => ({ student, tie: random() }))
      .sort((a, b) => {
        const aPair = relations.some((relation) => relation.data.active && relation.data.hard && relation.data.type === 'fixed-pair' && relation.data.studentIds.includes(a.student.id)) ? 0 : 1;
        const bPair = relations.some((relation) => relation.data.active && relation.data.hard && relation.data.type === 'fixed-pair' && relation.data.studentIds.includes(b.student.id)) ? 0 : 1;
        return aPair - bPair
          || (a.student.data.seatingProfile?.visionMaxRow ?? 99) - (b.student.data.seatingProfile?.visionMaxRow ?? 99)
          || (a.student.data.seatingProfile?.heightCm ?? 999) - (b.student.data.seatingProfile?.heightCm ?? 999)
          || a.tie - b.tie;
      })
      .map((item) => item.student);

    let failed = false;
    for (const student of order) {
      const freeSeats = seats.filter((seat) => !usedSeats.has(seat.seat));
      const candidates = freeSeats.map((seat) => ({
        seat,
        score: candidateScore(student, seat, assignments, freeSeats, relations, layout, settings, idealHeightRows) + random() * 3
      })).filter((item) => Number.isFinite(item.score)).sort((a, b) => b.score - a.score);
      if (!candidates.length) { failed = true; break; }
      const pick = candidates[Math.floor(random() * Math.min(3, candidates.length))];
      assignments[student.id] = pick.seat.seat;
      usedSeats.add(pick.seat.seat);
    }
    if (failed) continue;
    const report = evaluateSeatingPlan(students, relations, assignments, layout);
    const result = { assignments, report, conflicts: report.hardViolations, seed: seed + attempt * 7919 };
    if (!best || result.report.score > best.report.score) best = result;
    if (!report.hardViolations.length && report.vision.satisfied === report.vision.total && report.talking.satisfied === report.talking.total && report.complement.satisfied === report.complement.total) break;
  }

  if (best) return best;
  const report = evaluateSeatingPlan(students, relations, fixedAssignments, layout);
  const noSolution = '当前硬约束无法同时满足，请检查固定座位、强互斥、固定同桌或扩大座位数';
  return {
    assignments: fixedAssignments,
    report: { ...report, hardViolations: [...new Set([...report.hardViolations, noSolution])] },
    conflicts: [noSolution],
    seed
  };
}
