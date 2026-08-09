export type SyncStatus =
  | 'local-only'
  | 'pending'
  | 'syncing'
  | 'synced'
  | 'conflict'
  | 'failed';

export type EntityType =
  | 'class'
  | 'student'
  | 'todo'
  | 'schedule'
  | 'daily'
  | 'trace'
  | 'finance'
  | 'exam'
  | 'score'
  | 'questionScore'
  | 'groupPlan'
  | 'interventionPlan'
  | 'seatPlan'
  | 'seatRelation'
  | 'examCountdown'
  | 'scheduleProfile'
  | 'scheduleOverride'
  | 'serviceCheckIn'
  | 'studentConversation'
  | 'homeworkTask'
  | 'homeworkPerformance'
  | 'classModuleRecord';

export interface SyncEnvelope {
  id: string;
  userId: string;
  deviceId: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  version: number;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
}

export interface WorkbenchRecord<T = Record<string, unknown>> extends SyncEnvelope {
  entityType: EntityType;
  data: T;
  isDemo?: boolean;
}

export interface ClassData {
  name: string;
  schoolYear: string;
  semester: string;
  stage?: '小学' | '初中' | '高中' | '其他';
  grade?: string;
}

export interface StudentData {
  classId?: string;
  name: string;
  studentNo: string;
  pinyin: string;
  initials: string;
  gender?: '男' | '女' | '未填写';
  birthDate?: string;
  ethnicity?: string;
  phone?: string;
  guardian?: string;
  guardianPhone?: string;
  address?: string;
  residence: '住校' | '走读';
  group?: string;
  seat?: string;
  role?: string;
  avatarAttachmentId?: string;
  avatarColor?: string;
  seatingProfile?: StudentSeatingProfile;
}

export interface StudentSeatingProfile {
  heightCm?: number;
  visionMaxRow?: number;
  ignoreHeightOrder?: boolean;
  fixedSeat?: string;
  seatPreference?: '无' | '靠左' | '靠右' | '靠过道';
  strengthSubjects?: string[];
  supportSubjects?: string[];
  note?: string;
}

export interface TodoData {
  classId?: string;
  title: string;
  completed: boolean;
  dueAt?: string;
  reminderAt?: string;
  priority: 'high' | 'normal' | 'low';
  tags: string[];
  studentIds: string[];
  relatedRecordId?: string;
  sourceText?: string;
}

export interface ScheduleData {
  classId?: string;
  weekday: number;
  period: number;
  subject: string;
  teacher: string;
  room: string;
  startTime: string;
  endTime: string;
  owner: 'class' | 'mine';
  overrideDate?: string;
  weekType?: 'all' | 'odd' | 'even';
  note?: string;
}

export interface ExamCountdownData {
  classId: string;
  name: string;
  examDate: string;
  enabled: boolean;
  color?: 'blue' | 'orange' | 'red';
}

export interface ScheduleTimeSlot {
  period: number;
  label: string;
  startTime: string;
  endTime: string;
}

export interface ScheduleProfileData {
  classId: string;
  weekStartsOn: string;
  timeSlots: ScheduleTimeSlot[];
  teacherName?: string;
  teacherSubject?: string;
  serviceStartTime?: string;
  serviceEndTime?: string;
  serviceUnitPrice?: number;
  serviceReminderMinutes?: number;
  homeModules?: Array<'countdown' | 'todo' | 'course' | 'dynamics'>;
  enabledModules?: OptionalModuleKey[];
  reminderEnabled?: boolean;
}

export type OptionalModuleKey = 'duty' | 'dormitory' | 'eveningStudy' | 'afterSchoolService';

export type ScheduleOverrideMode = 'suspend' | 'daySwap' | 'custom';

export interface ScheduleOverrideItem {
  period: number;
  subject: string;
  teacher: string;
  room: string;
  startTime: string;
  endTime: string;
  owner: 'class' | 'mine';
}

export interface ScheduleOverrideData {
  classId: string;
  date: string;
  mode: ScheduleOverrideMode;
  sourceWeekday?: number;
  reason?: string;
  items?: ScheduleOverrideItem[];
}

export interface ServiceCheckInData {
  classId: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  unitPrice: number;
  amount: number;
  status: 'checked-in' | 'cancelled';
  note?: string;
}

export interface LeaveExtensionData {
  createdAt: string;
  previousExpectedReturnAt?: string;
  expectedReturnAt: string;
  note?: string;
}

export interface DailyData {
  classId?: string;
  category: 'leave' | 'discipline' | 'points';
  studentIds: string[];
  occurredAt: string;
  reason: string;
  details?: string;
  followUp?: string;
  followUpDate?: string;
  leaveType?: string;
  leaveSession?: string;
  pickupBy?: string;
  expectedReturnAt?: string;
  actualReturnAt?: string;
  returned?: boolean;
  leaveExtensions?: LeaveExtensionData[];
  missedPeriods?: number;
  disciplineType?: string;
  resolution?: string;
  needsFollowUp?: boolean;
  pointsDirection?: 'add' | 'subtract';
  points?: number;
  pointsItem?: string;
  attachmentIds?: string[];
}

export interface TraceData {
  classId?: string;
  date: string;
  type:
    | '班级活动'
    | '主题班会'
    | '安全教育'
    | '学生检讨'
    | '学生谈话'
    | '心理关注'
    | '家长沟通'
    | '其他';
  title: string;
  note?: string;
  studentIds: string[];
  attachmentIds: string[];
}

export interface StudentConversationData {
  classId: string;
  primaryStudentId: string;
  participantStudentIds: string[];
  occurredAt: string;
  topic: string;
  summary?: string;
  keyPoints: string[];
  recordingAttachmentIds: string[];
  attachmentIds: string[];
  followUpRequired: boolean;
  followUpDueAt?: string;
  followUpStatus: 'none' | 'pending' | 'done';
  followUpCompletedAt?: string;
  followUpNote?: string;
}

export interface HomeworkTaskData {
  classId: string;
  title: string;
  subject: string;
  assignedAt: string;
  dueAt?: string;
  note?: string;
  status: 'active' | 'closed';
}

export type HomeworkPerformanceStatus = 'excellent' | 'completed' | 'late' | 'missing' | 'needs-correction';

export interface HomeworkPerformanceData {
  classId: string;
  homeworkId: string;
  studentId: string;
  recordedAt: string;
  status: HomeworkPerformanceStatus;
  comment?: string;
  followUpRequired: boolean;
  followUpDueAt?: string;
  followUpStatus: 'none' | 'pending' | 'done';
  followUpCompletedAt?: string;
  followUpNote?: string;
  followUpProgress?: 'talked' | 'tutored' | 'resubmitted' | 'observe';
  followUpHistory?: Array<{
    at: string;
    action: 'talked' | 'tutored' | 'resubmitted' | 'observe';
    note?: string;
    completed: boolean;
  }>;
}

interface ClassModuleRecordBase {
  classId: string;
  occurredAt: string;
  title: string;
  studentIds: string[];
  note?: string;
}

export type ClassModuleRecordData =
  | (ClassModuleRecordBase & {
      module: 'duty';
      kind: 'plan' | 'check';
      rotation?: 'daily' | 'weekly';
      weekday?: number;
      area?: string;
      groupName?: string;
      roles?: Record<string, string>;
      result?: '待检查' | '良好' | '需改进';
    })
  | (ClassModuleRecordBase & {
      module: 'dormitory';
      kind: 'roster' | 'check';
      location: string;
      result: '正常' | '提醒' | '需跟进';
      wholeRoom?: boolean;
    })
  | (ClassModuleRecordBase & {
      module: 'eveningStudy';
      kind: 'roster' | 'session';
      session: string;
      result: '正常' | '迟到' | '缺席' | '需跟进';
    });

export interface FinanceData {
  classId?: string;
  direction: 'income' | 'expense';
  category: string;
  amount: number;
  date: string;
  handler: string;
  note?: string;
  receiptAttachmentId?: string;
}

export interface ExamData {
  classId?: string;
  name: string;
  date: string;
  subjects: string[];
  scoreLines?: { name: string; value: number }[];
  tieRule: 'competition';
}

export interface GroupPlanData {
  classId: string;
  name: string;
  groupCount: number;
  assignments: Record<string, string>;
  leaders: Record<string, string>;
  active: boolean;
}

export interface InterventionPlanData {
  classId: string;
  name: string;
  type: '培优' | '补弱' | '临界生跟进';
  studentIds: string[];
  subject?: string;
  basis: string;
  goal: string;
  measure: string;
  owner?: string;
  reviewDate?: string;
  status: '进行中' | '已完成' | '已暂停';
  followUps: Array<{ date: string; note: string }>;
}

export interface SeatPlanData {
  classId: string;
  name: string;
  rows: number;
  columns: number;
  assignments: Record<string, string>;
  active: boolean;
  aislesAfterColumns?: number[];
  unavailableSeats?: string[];
  specialSeats?: Record<string, { label: string; note?: string }>;
  independentSpecialSeats?: Array<{
    id: string;
    label: string;
    position: 'podium-left' | 'podium-right';
    fixed: boolean;
    studentId?: string;
  }>;
  participantStudentIds?: string[];
  lockedStudentIds?: string[];
  podiumPosition?: 'front' | 'back';
  priorityOrder?: SeatingRuleId[];
  ruleSettings?: Partial<Record<SeatingRuleId, SeatRuleSetting>>;
  draft?: boolean;
  seed?: number;
}

export type SeatingRuleId = 'visionHeight' | 'hardSeparation' | 'talking' | 'complement';

export interface SeatRuleSetting {
  enabled: boolean;
  hard: boolean;
  weight: number;
}

export type SeatRelationType = 'hard-separate' | 'talking-separate' | 'complement' | 'fixed-pair';

export interface SeatRelationData {
  classId: string;
  name?: string;
  studentIds: string[];
  type: SeatRelationType;
  separation?: 'desk' | 'adjacent' | 'distance';
  minDistance?: number;
  hard: boolean;
  active: boolean;
  source?: 'teacher' | 'subject-suggestion';
}

export interface ScoreData {
  examId: string;
  studentId: string;
  subject: string;
  rawScore: number | null;
  scaledScore: number | null;
  absent: boolean;
  classRank?: number | null;
  gradeRank?: number | null;
  districtRank?: number | null;
  cityRank?: number | null;
  jointRank?: number | null;
}

export interface QuestionScoreData {
  examId: string;
  studentId: string;
  questionNo: string;
  score: number;
  maxScore: number;
  knowledgePoint?: string;
}

export interface OutboxOperation {
  operationId: string;
  userId: string;
  deviceId: string;
  entityType: EntityType;
  entityId: string;
  operationType: 'upsert' | 'delete' | 'restore';
  baseVersion: number;
  payload: WorkbenchRecord;
  createdAt: string;
  retryCount: number;
  lastError: string | null;
  status: 'pending' | 'syncing' | 'failed';
}

export interface ConflictRecord {
  id: string;
  userId: string;
  entityType: EntityType;
  entityId: string;
  baseVersion: number;
  localRecord: WorkbenchRecord;
  remoteRecord: WorkbenchRecord;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AttachmentRecord {
  id: string;
  userId: string;
  deviceId: string;
  fileName: string;
  mimeType: string;
  size: number;
  sha256: string;
  blob: Blob | null;
  thumbnail: Blob | null;
  remotePath: string | null;
  uploadStatus: 'local-only' | 'pending' | 'uploading' | 'uploaded' | 'failed';
  retryCount: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeviceState {
  id: string;
  userId: string;
  deviceName: string;
  platform: string;
  firstLoginAt: string;
  lastSyncAt: string | null;
  lastSyncCursor: number;
  pinSalt: string | null;
  pinHash: string | null;
  offlineInitialized: boolean;
  revokedAt?: string | null;
}

export interface AppSetting {
  key: string;
  value: unknown;
}

export type AnyRecord = WorkbenchRecord<Record<string, unknown>>;
