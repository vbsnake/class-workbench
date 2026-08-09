import { useEffect, useState } from 'react';
import {
  IconArrowDown, IconArrowUp, IconFileExport, IconFileImport, IconPhoto,
  IconPlus, IconSearch, IconSettings, IconUser, IconUsers, IconUsersGroup
} from '@tabler/icons-react';
import { useApp } from '../../app/AppContext';
import { downloadBlob } from '../../backup/backupService';
import { db } from '../../data/database';
import type { StudentData, WorkbenchRecord } from '../../domain/types';
import { useClassRecords } from '../../hooks/useRecords';
import { Modal } from '../../ui/Modal';
import { EmptyState } from '../../ui/States';
import { ExamsPanel } from './ExamsPanel';
import { RosterImageAssist, RosterImport } from './RosterImport';
import { SeatingTool } from './SeatingTool';
import { StudentAvatar, StudentEditor, StudentProfile } from './StudentEditor';
import { StudentConversationModal } from './StudentConversation';
import type { StudentConversationData } from '../../domain/types';
import { GroupingTool, InterventionTool } from './StudentTools';
import { groupedStudents, safeFileName, studentMatches } from './studentDomain';

type View = 'roster' | 'exams' | 'grouping' | 'intervention' | 'seating';
type ToolId = 'exams' | 'grouping' | 'intervention' | 'seating' | 'import' | 'image' | 'template' | 'add' | 'export';

const DEFAULT_COMMON: ToolId[] = ['exams', 'grouping', 'intervention', 'seating'];

export function StudentsPage() {
  const { currentClassId, currentClass, notify } = useApp();
  const { records: students, loading } = useClassRecords<StudentData>('student');
  const classId = currentClass?.id ?? currentClassId;
  const className = currentClass?.data.name ?? '当前班级';
  const [view, setView] = useState<View>('roster');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<WorkbenchRecord<StudentData> | null>(null);
  const [selected, setSelected] = useState<WorkbenchRecord<StudentData> | null>(null);
  const [conversationStudentId, setConversationStudentId] = useState('');
  const [conversationRecord, setConversationRecord] = useState<WorkbenchRecord<StudentConversationData> | null>(null);
  const [importing, setImporting] = useState(false);
  const [imageAssist, setImageAssist] = useState(false);
  const [allTools, setAllTools] = useState(false);
  const [editingCommon, setEditingCommon] = useState(false);
  const [common, setCommon] = useState<ToolId[]>(DEFAULT_COMMON);
  const filtered = students.filter((student) => studentMatches(student, query));
  const groups = groupedStudents(filtered);

  useEffect(() => {
    if (!classId) return;
    void db.settings.get(`student-common-tools:${classId}`).then((setting) => {
      if (Array.isArray(setting?.value)) setCommon((setting.value as ToolId[]).filter((id) => DEFAULT_COMMON.includes(id)).slice(0, 4));
    });
  }, [classId]);

  const tools: Array<{ id: ToolId; label: string; detail: string; icon: typeof IconUsers; action: () => void }> = [
    { id: 'exams', label: '考试与成绩', detail: '导入、分析与进退表', icon: IconFileExport, action: () => setView('exams') },
    { id: 'grouping', label: '分组管理', detail: '均分、调整与组长', icon: IconUsersGroup, action: () => setView('grouping') },
    { id: 'intervention', label: '培优辅差', detail: '目标与跟进计划', icon: IconUsers, action: () => setView('intervention') },
    { id: 'seating', label: '排座位', detail: '触屏排座与打印', icon: IconSettings, action: () => setView('seating') },
    { id: 'import', label: '导入名单', detail: 'Excel、XLS 或 CSV', icon: IconFileImport, action: () => setImporting(true) },
    { id: 'image', label: '名单图片', detail: '拍照预览与手工校正', icon: IconPhoto, action: () => setImageAssist(true) },
    { id: 'template', label: '获取名单模板', detail: '下载标准 Excel 模板', icon: IconFileExport, action: () => void downloadTemplate() },
    { id: 'add', label: '添加学生', detail: '建立单个学生档案', icon: IconUser, action: () => setAdding(true) },
    { id: 'export', label: '导出学生名单', detail: '生成当前班级 Excel', icon: IconFileExport, action: () => void exportRoster() }
  ];

  async function downloadTemplate() {
    const XLSX = await import('xlsx');
    const headers = ['姓名', '学号', '性别', '民族', '生日', '住校/走读', '家庭住址', '小组', '座位', '班级角色', '监护人', '联系电话'];
    const notes = ['必填', '同班级建议唯一', '男/女/未填写', '可选', 'YYYY-MM-DD', '住校或走读', '可选', '可选', '例如3-2', '例如学习委员', '可选', '可选'];
    const sample = ['示例学生（请删除）', '2026001', '未填写', '', '2010-01-01', '住校', '', '1组', '1-1', '', '', ''];
    const sheet = XLSX.utils.aoa_to_sheet([headers, notes, sample]);
    const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, '学生名单');
    const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx' });
    downloadBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${safeFileName(className)}-学生名单模板.xlsx`);
    notify('名单模板已生成，请在下载或系统分享中查看', 'success');
  }

  async function exportRoster() {
    const XLSX = await import('xlsx');
    const rows = students.map((student) => ({ 姓名: student.data.name, 学号: student.data.studentNo, 性别: student.data.gender ?? '', 民族: student.data.ethnicity ?? '', 生日: student.data.birthDate ?? '', 住校状态: student.data.residence, 家庭住址: student.data.address ?? '', 小组: student.data.group ?? '', 座位: student.data.seat ?? '', 班级角色: student.data.role ?? '', 监护人: student.data.guardian ?? '', 联系电话: student.data.guardianPhone ?? '' }));
    const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), '学生名单');
    const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx' });
    downloadBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${safeFileName(className)}-学生名单-${new Date().toISOString().slice(0, 10)}.xlsx`);
    notify(`已生成 ${students.length} 名学生的名单`, 'success');
  }

  async function saveCommon(next: ToolId[]) {
    const value = next.slice(0, 4);
    setCommon(value);
    await db.settings.put({ key: `student-common-tools:${classId}`, value });
  }

  function moveTool(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= common.length) return;
    const next = [...common]; [next[index], next[target]] = [next[target], next[index]]; void saveCommon(next);
  }

  if (view === 'exams') return <ExamsPanel students={students} classId={classId} className={className} onBack={() => setView('roster')} />;
  if (view === 'grouping') return <GroupingTool students={students} classId={classId} onBack={() => setView('roster')} />;
  if (view === 'intervention') return <InterventionTool students={students} classId={classId} onBack={() => setView('roster')} />;
  if (view === 'seating') return <SeatingTool students={students} classId={classId} className={className} onBack={() => setView('roster')} />;

  return <div className="page-content students-home">
    <header className="student-page-heading"><div><h1>学生</h1><p>{students.length} 名学生 · {className}</p></div><button className="icon-button student-add-button" onClick={() => setAdding(true)} aria-label="添加学生"><IconPlus size={24} /></button></header>
    <label className="student-search"><IconSearch size={21} /><span className="sr-only">搜索学生</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索中文、拼音、首字母或学号" /></label>
    {students.length > 0 && <>
      <section className="student-quick-tools">{common.map((id) => { const tool = tools.find((item) => item.id === id); if (!tool) return null; return <button key={id} onClick={tool.action}><tool.icon size={25} stroke={1.65} /><span>{tool.label}</span></button>; })}</section>
      <div className="student-tools-row"><button onClick={() => setAllTools(true)}><IconSettings size={21} />全部工具</button><button onClick={() => setEditingCommon(true)}><IconSettings size={20} />编辑常用</button></div>
    </>}
    {loading ? <section className="student-list surface"><div className="skeleton-row" /><div className="skeleton-row" /></section> : students.length === 0 ? <section className="surface student-empty"><EmptyState title="先建立学生名单" detail="可从 Excel 批量导入，也可以拍照参考或逐个添加。" action={<IconUsers size={32} />} /><button className="button primary full" onClick={() => setImporting(true)}><IconFileImport size={18} />导入 Excel 名单</button><div className="empty-tool-grid">{tools.filter((tool) => ['image', 'template', 'add', 'seating'].includes(tool.id)).map((tool) => <button key={tool.id} onClick={tool.action}><tool.icon size={21} /><span>{tool.label}</span></button>)}</div></section> : filtered.length === 0 ? <section className="surface"><EmptyState title="没有匹配的学生" detail="可尝试姓名、全拼、首字母或学号。" /></section> : <div className="student-directory"><section className="student-list surface">{groups.map(([initial, members]) => <div className="student-letter-group" id={`student-letter-${initial}`} key={initial}><h2>{initial}</h2>{members.map((student) => <button className="student-row" key={student.id} onClick={() => setSelected(student)}><StudentAvatar student={student} /><span className="student-row-copy"><strong>{student.data.name}</strong><small>学号 {student.data.studentNo || '未填写'} · {student.data.residence}{student.data.role ? ` · ${student.data.role}` : ''}</small></span><span aria-hidden>›</span></button>)}</div>)}</section><nav className="alphabet-rail" aria-label="学生首字母索引">{groups.map(([initial]) => <a key={initial} href={`#student-letter-${initial}`}>{initial}</a>)}</nav></div>}

    <StudentEditor open={adding || Boolean(editing)} record={editing} classId={classId} onClose={() => { setAdding(false); setEditing(null); }} />
    <StudentProfile record={selected} onClose={() => setSelected(null)} onEdit={() => { setEditing(selected); setSelected(null); }} onConversation={(conversation) => { setConversationStudentId(selected?.id ?? conversation?.data.primaryStudentId ?? ''); setConversationRecord(conversation ?? null); setSelected(null); }} />
    <StudentConversationModal open={Boolean(conversationStudentId)} initialStudentId={conversationStudentId} record={conversationRecord} onClose={() => { setConversationStudentId(''); setConversationRecord(null); }} />
    <RosterImport open={importing} onClose={() => setImporting(false)} students={students} classId={classId} />
    <RosterImageAssist open={imageAssist} onClose={() => setImageAssist(false)} onManualAdd={() => setAdding(true)} />

    <Modal open={allTools} title="全部工具" onClose={() => setAllTools(false)}><div className="all-tools-grid">{tools.map((tool) => <button key={tool.id} onClick={() => { setAllTools(false); tool.action(); }}><tool.icon size={24} /><span><strong>{tool.label}</strong><small>{tool.detail}</small></span></button>)}</div></Modal>
    <Modal open={editingCommon} title="编辑常用工具" onClose={() => setEditingCommon(false)}><div className="stack-form"><p className="muted">最多选择 4 个入口，并用箭头调整顺序。设置仅保存在当前班级。</p><div className="common-tools-editor">{DEFAULT_COMMON.map((id) => { const tool = tools.find((item) => item.id === id)!; const index = common.indexOf(id); const checked = index >= 0; return <div key={id}><label><input type="checkbox" checked={checked} onChange={(event) => { const next = event.target.checked ? [...common, id].slice(0, 4) : common.filter((item) => item !== id); void saveCommon(next); }} /><tool.icon size={20} /><span>{tool.label}</span></label><div><button className="icon-button" disabled={!checked || index === 0} onClick={() => moveTool(index, -1)} aria-label={`${tool.label}上移`}><IconArrowUp size={17} /></button><button className="icon-button" disabled={!checked || index === common.length - 1} onClick={() => moveTool(index, 1)} aria-label={`${tool.label}下移`}><IconArrowDown size={17} /></button></div></div>; })}</div><button className="button primary full" onClick={() => setEditingCommon(false)}>完成</button></div></Modal>
  </div>;
}
