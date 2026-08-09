import { pinyin } from 'pinyin-pro';
import type {
  ClassData,
  DailyData,
  ExamCountdownData,
  ExamData,
  ScheduleData,
  ScheduleProfileData,
  SeatPlanData,
  SeatRelationData,
  ScoreData,
  StudentData,
  ServiceCheckInData,
  TodoData,
  TraceData
} from '../domain/types';
import { localRepository } from '../data/localRepository';
import { createId } from '../security/id';

const demoNames = [
  '林星澈', '周书言', '许知夏', '沈安禾', '陆景明', '顾云舟', '苏念初', '江予宁', '程砚秋',
  '叶清和', '唐舒然', '宋亦辰', '梁嘉树', '陈语桐', '温向晴', '乔若安', '徐沐阳', '韩知远',
  '罗清越', '何映雪', '方可昕', '白子谦', '蒋星野', '邓雨眠', '谭嘉禾', '秦望舒', '汪予墨',
  '袁安澜', '夏南乔', '潘云舒', '黎景行', '姜听澜', '易书瑶', '钟明川', '廖言蹊', '熊若水',
  '严知意', '石清欢', '范星遥', '贺云开', '邱沐辰', '魏以宁', '雷舒窈', '杜嘉言', '孔望晴',
  '曹砚青', '龚安然', '毛景初', '郝知微', '任云帆', '金舒月', '卢明哲', '孟星晚', '章若川'
];

const subjects = ['语文', '数学', '英语', '物理', '化学', '生物', '政治', '历史', '地理'];

function deterministicScore(studentIndex: number, subjectIndex: number, examIndex: number) {
  return 56 + ((studentIndex * 13 + subjectIndex * 7 + examIndex * 11) % 43);
}

export async function seedDemo(userId: string, deviceId: string) {
  const [existingClasses, existingStudents] = await Promise.all([
    localRepository.list(userId, 'class'),
    localRepository.list(userId, 'student')
  ]);
  if (existingClasses.length || existingStudents.length) return false;

  const classId = createId();
  const studentIds = demoNames.map(() => createId());
  await localRepository.batchMutate<ClassData>(userId, deviceId, 'class', [{
    kind: 'create', id: classId, isDemo: true,
    data: { name: '高一（7）班', schoolYear: '2026-2027', semester: '第一学期' }
  }]);
  await localRepository.batchMutate<StudentData>(userId, deviceId, 'student', demoNames.map((name, index) => {
    const fullPinyin = pinyin(name, { toneType: 'none', type: 'array' });
    return {
      kind: 'create' as const,
      id: studentIds[index],
      isDemo: true,
      data: {
        classId,
        name,
        studentNo: `G107${String(index + 1).padStart(2, '0')}`,
        pinyin: fullPinyin.join(''),
        initials: fullPinyin.map((part) => part[0]).join(''),
        gender: index % 2 ? '女' : '男',
        residence: index % 3 === 0 ? '走读' : '住校',
        group: `${(index % 6) + 1}组`,
        seat: `${Math.floor(index / 8) + 1}-${(index % 8) + 1}`,
        avatarColor: ['blue', 'green', 'orange', 'purple'][index % 4],
        seatingProfile: {
          heightCm: 150 + ((index * 7) % 31),
          visionMaxRow: [2, 11, 24, 35].includes(index) ? (index === 2 ? 1 : 2) : undefined,
          fixedSeat: index === 2 ? '1-3' : undefined,
          seatPreference: index === 11 ? '靠过道' : '无',
          strengthSubjects: [subjects[index % subjects.length]],
          supportSubjects: [subjects[(index + 3) % subjects.length]]
        }
      }
    };
  }));

  const seatAssignments = Object.fromEntries(studentIds.map((id, index) => [id, `${Math.floor(index / 8) + 1}-${(index % 8) + 1}`]));
  seatAssignments[studentIds[2]] = '1-3';
  await localRepository.batchMutate<SeatPlanData>(userId, deviceId, 'seatPlan', [{
    kind: 'create',
    isDemo: true,
    data: {
      classId,
      name: '样板座位表',
      rows: 7,
      columns: 8,
      assignments: seatAssignments,
      active: true,
      aislesAfterColumns: [2, 6],
      unavailableSeats: [],
      podiumPosition: 'front',
      priorityOrder: ['visionHeight', 'hardSeparation', 'talking', 'complement'],
      ruleSettings: {
        visionHeight: { enabled: true, hard: false, weight: 4 },
        hardSeparation: { enabled: true, hard: true, weight: 3 },
        talking: { enabled: true, hard: false, weight: 2 },
        complement: { enabled: true, hard: false, weight: 1 }
      },
      draft: false,
      seed: 20260805
    }
  }]);
  const relationData: SeatRelationData[] = [
    { classId, name: '课堂互动需分开', studentIds: [studentIds[0], studentIds[10]], type: 'hard-separate', separation: 'adjacent', hard: true, active: true, source: 'teacher' },
    { classId, name: '讲话分散 A', studentIds: [studentIds[3], studentIds[12]], type: 'talking-separate', separation: 'adjacent', hard: false, active: true, source: 'teacher' },
    { classId, name: '数理互补 A', studentIds: [studentIds[4], studentIds[5]], type: 'complement', hard: false, active: true, source: 'teacher' }
  ];
  await localRepository.batchMutate<SeatRelationData>(userId, deviceId, 'seatRelation', relationData.map((data) => ({ kind: 'create', data, isDemo: true })));

  const today = new Date();
  const todayDate = today.toISOString().slice(0, 10);
  const todoData: TodoData[] = [
    { classId, title: '确认本周主题班会材料', completed: false, dueAt: `${todayDate}T17:30`, priority: 'high', tags: ['班会'], studentIds: [] },
    { classId, title: '联系未返校学生监护人', completed: false, dueAt: `${todayDate}T12:00`, priority: 'high', tags: ['跟进'], studentIds: [studentIds[4]] },
    { classId, title: '整理月考成绩导入表', completed: true, priority: 'normal', tags: ['成绩'], studentIds: [] }
  ];
  await localRepository.batchMutate<TodoData>(userId, deviceId, 'todo', todoData.map((data) => ({ kind: 'create', data, isDemo: true })));

  const schedule: ScheduleData[] = Array.from({ length: 25 }, (_, index) => ({
    classId,
    weekday: Math.floor(index / 5) + 1,
    period: (index % 5) + 1,
    subject: subjects[(index * 2 + Math.floor(index / 5)) % subjects.length],
    teacher: ['王老师', '陈老师', '刘老师', '赵老师'][index % 4],
    room: index % 9 === 3 ? '实验室' : '高一（7）班',
    startTime: ['08:00', '08:55', '10:05', '11:00', '14:00'][index % 5],
    endTime: ['08:45', '09:40', '10:50', '11:45', '14:45'][index % 5],
    owner: index % 7 === 0 ? 'mine' : 'class',
    weekType: index === 8 ? 'odd' : index === 13 ? 'even' : 'all'
  }));
  await localRepository.batchMutate<ScheduleData>(userId, deviceId, 'schedule', schedule.map((data) => ({ kind: 'create', data, isDemo: true })));
  const monday = new Date(today);
  monday.setDate(monday.getDate() - (monday.getDay() || 7) + 1);
  const weekStartsOn = monday.toISOString().slice(0, 10);
  await localRepository.batchMutate<ScheduleProfileData>(userId, deviceId, 'scheduleProfile', [{ kind: 'create', isDemo: true, data: {
    classId,
    weekStartsOn,
    teacherName: '王老师',
    teacherSubject: '语文',
    serviceStartTime: '17:30',
    serviceEndTime: '19:00',
    serviceUnitPrice: 80,
    serviceReminderMinutes: 20,
    reminderEnabled: false,
    homeModules: ['countdown', 'todo', 'course', 'dynamics'],
    timeSlots: [
      { period: 1, label: '第一节', startTime: '08:00', endTime: '08:45' },
      { period: 2, label: '第二节', startTime: '08:55', endTime: '09:40' },
      { period: 3, label: '第三节', startTime: '10:05', endTime: '10:50' },
      { period: 4, label: '第四节', startTime: '11:00', endTime: '11:45' },
      { period: 5, label: '第五节', startTime: '14:00', endTime: '14:45' }
    ]
  } }]);
  const examDate = new Date(today);
  examDate.setDate(examDate.getDate() + 23);
  await localRepository.batchMutate<ExamCountdownData>(userId, deviceId, 'examCountdown', [{ kind: 'create', isDemo: true, data: { classId, name: '期中考试', examDate: examDate.toISOString().slice(0, 10), enabled: true, color: 'blue' } }]);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  await localRepository.batchMutate<ServiceCheckInData>(userId, deviceId, 'serviceCheckIn', [{ kind: 'create', isDemo: true, data: { classId, date: yesterday.toISOString().slice(0, 10), startTime: '17:30', endTime: '19:00', durationMinutes: 90, unitPrice: 80, amount: 120, status: 'checked-in', note: '样板签到' } }]);

  const daily: DailyData[] = [
    { classId, category: 'leave', studentIds: [studentIds[4]], occurredAt: `${todayDate}T07:30`, reason: '身体不适', leaveType: '病假', expectedReturnAt: `${todayDate}T14:00`, returned: false, missedPeriods: 4 },
    { classId, category: 'discipline', studentIds: [studentIds[12]], occurredAt: `${todayDate}T09:35`, reason: '课堂迟到', disciplineType: '课堂纪律', resolution: '课后谈话', needsFollowUp: true, followUpDate: todayDate },
    { classId, category: 'points', studentIds: [studentIds[1], studentIds[8]], occurredAt: `${todayDate}T10:10`, reason: '小组合作表现优秀', pointsDirection: 'add', points: 2, pointsItem: '课堂表现' }
  ];
  await localRepository.batchMutate<DailyData>(userId, deviceId, 'daily', daily.map((data) => ({ kind: 'create', data, isDemo: true })));

  const trace: TraceData = {
    classId,
    date: todayDate,
    type: '主题班会',
    title: '新学期目标与时间管理',
    note: '围绕目标拆解和一周计划进行小组讨论。',
    studentIds: [],
    attachmentIds: []
  };
  await localRepository.batchMutate<TraceData>(userId, deviceId, 'trace', [{ kind: 'create', data: trace, isDemo: true }]);

  const examIds = [createId(), createId()];
  await localRepository.batchMutate<ExamData>(userId, deviceId, 'exam', examIds.map((id, examIndex) => ({
    kind: 'create' as const,
    id,
    isDemo: true,
    data: {
        classId,
        name: examIndex === 0 ? '九月月考' : '十月阶段检测',
        date: `2026-${examIndex === 0 ? '09-25' : '10-28'}`,
        subjects,
        scoreLines: [{ name: '本科线', value: 630 }],
        tieRule: 'competition'
    }
  })));

  const scoreMutations: Array<{ kind: 'create'; data: ScoreData; isDemo: true }> = [];
  for (let examIndex = 0; examIndex < examIds.length; examIndex += 1) {
    for (let studentIndex = 0; studentIndex < studentIds.length; studentIndex += 1) {
      for (let subjectIndex = 0; subjectIndex < subjects.length; subjectIndex += 1) {
        const absent = examIndex === 1 && studentIndex === 17 && subjectIndex === 2;
        scoreMutations.push({ kind: 'create', isDemo: true, data: {
          examId: examIds[examIndex],
          studentId: studentIds[studentIndex],
          subject: subjects[subjectIndex],
          rawScore: absent ? null : deterministicScore(studentIndex, subjectIndex, examIndex),
          scaledScore: null,
          absent,
          classRank: null,
          gradeRank: null,
          districtRank: null,
          cityRank: null,
          jointRank: null
        } });
      }
    }
  }
  await localRepository.batchMutate<ScoreData>(userId, deviceId, 'score', scoreMutations);
  return true;
}
