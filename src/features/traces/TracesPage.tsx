import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  IconCamera,
  IconDownload,
  IconEdit,
  IconFile,
  IconPhoto,
  IconPlus,
  IconSearch,
  IconShare,
  IconTrash
} from '@tabler/icons-react';
import { useApp } from '../../app/AppContext';
import { attachmentService } from '../../data/attachmentService';
import { db } from '../../data/database';
import { localRepository, repositoryEvents } from '../../data/localRepository';
import type { AttachmentRecord, StudentData, TraceData, WorkbenchRecord } from '../../domain/types';
import { useClassRecords } from '../../hooks/useRecords';
import { Field, FormActions, SelectInput, TextArea, TextInput } from '../../ui/Form';
import { Modal } from '../../ui/Modal';
import { EmptyState } from '../../ui/States';
import { downloadBlob } from '../../backup/backupService';

const traceTypes: TraceData['type'][] = ['班级活动', '主题班会', '安全教育', '学生检讨', '学生谈话', '心理关注', '家长沟通', '其他'];

function Thumbnail({ attachment }: { attachment?: AttachmentRecord }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const blob = attachment?.thumbnail ?? attachment?.blob;
    if (!blob || !attachment?.mimeType.startsWith('image/')) return;
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [attachment]);
  return url ? <img src={url} alt="留痕缩略图" /> : <IconFile size={24} stroke={1.5} />;
}

function TraceForm({ onClose, cameraFirst = false, record }: { onClose: () => void; cameraFirst?: boolean; record?: WorkbenchRecord<TraceData> | null }) {
  const { userId, deviceId, currentClassId, notify, syncEngine } = useApp();
  const { records: students } = useClassRecords<StudentData>('student');
  const [date, setDate] = useState(record?.data.date ?? new Date().toISOString().slice(0, 10));
  const [type, setType] = useState<TraceData['type']>(record?.data.type ?? '班级活动');
  const [title, setTitle] = useState(record?.data.title ?? '');
  const [note, setNote] = useState(record?.data.note ?? '');
  const [studentIds, setStudentIds] = useState<string[]>(record?.data.studentIds ?? []);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState('');
  const cameraRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (cameraFirst) window.setTimeout(() => cameraRef.current?.click(), 250);
  }, [cameraFirst]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return setError('请输入留痕标题');
    try {
      const attachments = [];
      for (const file of files) attachments.push(await attachmentService.saveLocal(userId, deviceId, file));
      const data: TraceData = {
        classId: currentClassId,
        date,
        type,
        title: title.trim(),
        note: note.trim() || undefined,
        studentIds,
        attachmentIds: [...(record?.data.attachmentIds ?? []), ...attachments.map((attachment) => attachment.id)]
      };
      if (record) await localRepository.update<TraceData>(record.id, data);
      else await localRepository.create<TraceData>(userId, deviceId, 'trace', data);
      notify(record ? '留痕已更新到本机' : '留痕与附件已保存到本机', 'success');
      window.setTimeout(() => void syncEngine.sync('附件待上传'), 600);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '保存失败');
    }
  }

  return (
    <form className="stack-form" onSubmit={submit}>
      <div className="form-grid two">
        <Field label="日期"><TextInput type="date" required value={date} onChange={(event) => setDate(event.target.value)} /></Field>
        <Field label="类型"><SelectInput value={type} onChange={(event) => setType(event.target.value as TraceData['type'])}>{traceTypes.map((item) => <option key={item}>{item}</option>)}</SelectInput></Field>
      </div>
      <Field label="标题" error={error}><TextInput value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
      <Field label="关联学生" hint={`已选择 ${studentIds.length} 人`}>
        <select className="input multi-select" multiple value={studentIds} onChange={(event) => setStudentIds([...event.currentTarget.selectedOptions].map((option) => option.value))}>
          {students.map((student) => <option value={student.id} key={student.id}>{student.data.name}（{student.data.studentNo}）</option>)}
        </select>
      </Field>
      <Field label="备注"><TextArea value={note} onChange={(event) => setNote(event.target.value)} /></Field>
      <Field label="照片、录音或文件" hint="文件先保存到本机，联网后再上传私有云端。">
        <div className="file-actions">
          <label className="button secondary"><IconPhoto size={18} />选择文件<input hidden type="file" multiple accept="image/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx" onChange={(event) => setFiles([...event.target.files ?? []])} /></label>
          <label className="button secondary"><IconCamera size={18} />直接拍照<input ref={cameraRef} hidden type="file" accept="image/*" capture="environment" onChange={(event) => setFiles([...event.target.files ?? []])} /></label>
        </div>
        {files.length > 0 && <div className="selected-files">{files.map((file) => <span key={`${file.name}-${file.lastModified}`}>{file.name}<small>{(file.size / 1024 / 1024).toFixed(1)} MiB</small></span>)}</div>}
      </Field>
      <FormActions><button type="button" className="button secondary" onClick={onClose}>取消</button><button type="submit" className="button primary">保存留痕</button></FormActions>
    </form>
  );
}

export function TracesPage() {
  const { notify } = useApp();
  const { records } = useClassRecords<TraceData>('trace');
  const { records: students } = useClassRecords<StudentData>('student');
  const [attachments, setAttachments] = useState<AttachmentRecord[]>([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('全部');
  const [adding, setAdding] = useState(new URLSearchParams(location.search).get('quick') === 'camera');
  const [cameraFirst, setCameraFirst] = useState(adding);
  const [editing, setEditing] = useState<WorkbenchRecord<TraceData> | null>(null);
  const studentNames = useMemo(() => new Map(students.map((student) => [student.id, student.data.name])), [students]);

  useEffect(() => {
    const load = () => void db.attachments.toArray().then(setAttachments);
    load();
    repositoryEvents.addEventListener('changed', load);
    return () => repositoryEvents.removeEventListener('changed', load);
  }, []);

  const attachmentMap = useMemo(() => new Map(attachments.map((item) => [item.id, item])), [attachments]);
  const filtered = records.filter((record) => {
    const matchesSearch = `${record.data.title} ${record.data.note ?? ''}`.toLowerCase().includes(search.toLowerCase());
    return matchesSearch && (filter === '全部' || record.data.type === filter);
  });

  function openCamera() {
    setCameraFirst(true);
    setAdding(true);
  }

  async function share(record: WorkbenchRecord<TraceData>) {
    const text = `${record.data.title}\n${record.data.type} · ${record.data.date}\n${record.data.note ?? ''}`;
    try {
      if (navigator.share) await navigator.share({ title: record.data.title, text });
      else {
        await navigator.clipboard.writeText(text);
        notify('当前平台不支持系统分享，内容已复制', 'success');
      }
    } catch (error) {
      if ((error as DOMException).name !== 'AbortError') notify('分享未完成', 'error');
    }
  }

  function exportTrace(record: WorkbenchRecord<TraceData>) {
    downloadBlob(new Blob([JSON.stringify(record.data, null, 2)], { type: 'application/json' }), `${record.data.date}-${record.data.title}.json`);
    notify('留痕记录已导出', 'success');
  }

  return (
    <div className="page-content traces-page">
      <header className="page-heading"><div><p>可回溯的工作记录</p><h1>留痕</h1></div><button className="button primary" onClick={() => { setCameraFirst(false); setAdding(true); }}><IconPlus size={18} />新增</button></header>
      <section className="filter-bar surface compact-surface">
        <label className="search-box"><IconSearch size={18} /><span className="sr-only">搜索留痕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索标题和备注" /></label>
        <select className="input inline-select" value={filter} onChange={(event) => setFilter(event.target.value)}><option>全部</option>{traceTypes.map((type) => <option key={type}>{type}</option>)}</select>
      </section>

      {filtered.length ? <section className="trace-grid">{filtered.map((record) => {
        const firstAttachment = attachmentMap.get(record.data.attachmentIds[0]);
        return (
          <article key={record.id} className="trace-card surface">
            <div className="trace-thumb"><Thumbnail attachment={firstAttachment} /></div>
            <div className="trace-card-body">
              <div><span className="trace-type">{record.data.type}</span>{record.isDemo && <span className="demo-label">演示数据</span>}</div>
              <h2>{record.data.title}</h2>
              <p>{record.data.note || '暂无备注'}</p>
              <small>{record.data.date}{record.data.studentIds.length ? ` · ${record.data.studentIds.map((id) => studentNames.get(id)).filter(Boolean).join('、')}` : ''}</small>
            </div>
            <div className="trace-actions">
              <button className="icon-button subtle" aria-label="编辑留痕" onClick={() => setEditing(record)}><IconEdit size={18} /></button>
              <button className="icon-button subtle" aria-label="分享留痕" onClick={() => void share(record)}><IconShare size={18} /></button>
              <button className="icon-button subtle" aria-label="导出留痕" onClick={() => exportTrace(record)}><IconDownload size={18} /></button>
              <button className="icon-button subtle danger" aria-label="删除留痕" onClick={() => void localRepository.softDelete(record.id).then(() => notify('已移入最近删除', 'success'))}><IconTrash size={18} /></button>
            </div>
          </article>
        );
      })}</section> : <section className="surface"><EmptyState title="还没有匹配的留痕" detail="拍照或新增记录后，会先保存在本机。" /></section>}

      <button className="camera-fab" onClick={openCamera} aria-label="快捷拍照"><IconCamera size={25} /><span>快捷拍照</span></button>
      <Modal open={adding} title={cameraFirst ? '快捷拍照留痕' : '新增留痕'} onClose={() => setAdding(false)} wide><TraceForm onClose={() => setAdding(false)} cameraFirst={cameraFirst} /></Modal>
      <Modal open={Boolean(editing)} title="编辑留痕" onClose={() => setEditing(null)} wide>{editing && <TraceForm record={editing} onClose={() => setEditing(null)} />}</Modal>
    </div>
  );
}
