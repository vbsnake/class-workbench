import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  IconArrowDown, IconArrowUp, IconMicrophone, IconPlayerPause, IconPlayerStop,
  IconPlus, IconTrash, IconUpload
} from '@tabler/icons-react';
import { useApp } from '../../app/AppContext';
import { attachmentService } from '../../data/attachmentService';
import { db } from '../../data/database';
import { localRepository } from '../../data/localRepository';
import { syncRelatedTodo } from '../../domain/followUps';
import type { AttachmentRecord, StudentConversationData, StudentData, WorkbenchRecord } from '../../domain/types';
import { useClassRecords } from '../../hooks/useRecords';
import { createId } from '../../security/id';
import { Field, FormActions, TextArea, TextInput } from '../../ui/Form';
import { Modal } from '../../ui/Modal';

function localDateTime() {
  const date = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000);
  return date.toISOString().slice(0, 16);
}

function preferredAudioType() {
  if (typeof MediaRecorder === 'undefined') return '';
  return ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm']
    .find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}

function formatDuration(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function SavedAudio({ id }: { id: string }) {
  const [attachment, setAttachment] = useState<AttachmentRecord>();
  const [url, setUrl] = useState('');
  useEffect(() => {
    let objectUrl = '';
    void db.attachments.get(id).then((item) => {
      setAttachment(item);
      if (item?.blob) {
        objectUrl = URL.createObjectURL(item.blob);
        setUrl(objectUrl);
      }
    });
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [id]);
  return <div className="saved-audio"><div><strong>{attachment?.fileName ?? '录音附件'}</strong><small>{attachment ? `${(attachment.size / 1024 / 1024).toFixed(1)} MiB` : '正在读取'}</small></div>{url ? <audio controls preload="metadata" src={url} /> : <span className="status-chip">仅有附件元数据</span>}</div>;
}

export function StudentConversationModal({
  open,
  onClose,
  initialStudentId,
  record
}: {
  open: boolean;
  onClose: () => void;
  initialStudentId: string;
  record?: WorkbenchRecord<StudentConversationData> | null;
}) {
  const { userId, deviceId, currentClassId, notify } = useApp();
  const { records: students } = useClassRecords<StudentData>('student');
  const [occurredAt, setOccurredAt] = useState(localDateTime());
  const [topic, setTopic] = useState('学习与近期状态');
  const [summary, setSummary] = useState('');
  const [keyPoints, setKeyPoints] = useState<string[]>(['']);
  const [participantIds, setParticipantIds] = useState<string[]>([initialStudentId]);
  const [files, setFiles] = useState<File[]>([]);
  const [recordedBlob, setRecordedBlob] = useState<Blob>();
  const [recordedUrl, setRecordedUrl] = useState('');
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [followUpRequired, setFollowUpRequired] = useState(false);
  const [followUpDueAt, setFollowUpDueAt] = useState(localDateTime());
  const [followUpStatus, setFollowUpStatus] = useState<StudentConversationData['followUpStatus']>('none');
  const [followUpNote, setFollowUpNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const recorderRef = useRef<MediaRecorder | undefined>(undefined);
  const streamRef = useRef<MediaStream | undefined>(undefined);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!open) return;
    const data = record?.data;
    setOccurredAt(data?.occurredAt.slice(0, 16) ?? localDateTime());
    setTopic(data?.topic ?? '学习与近期状态');
    setSummary(data?.summary ?? '');
    setKeyPoints(data?.keyPoints.length ? data.keyPoints : ['']);
    setParticipantIds(data?.participantStudentIds.length ? data.participantStudentIds : [initialStudentId]);
    setFiles([]);
    setRecordedBlob(undefined);
    setSeconds(0);
    setFollowUpRequired(data?.followUpRequired ?? false);
    setFollowUpDueAt(data?.followUpDueAt?.slice(0, 16) ?? localDateTime());
    setFollowUpStatus(data?.followUpStatus ?? 'none');
    setFollowUpNote(data?.followUpNote ?? '');
    setError('');
  }, [initialStudentId, open, record]);

  useEffect(() => {
    if (!recordedBlob) {
      setRecordedUrl('');
      return;
    }
    const url = URL.createObjectURL(recordedBlob);
    setRecordedUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [recordedBlob]);

  function stopStream() {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = undefined;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = undefined;
    setRecording(false);
  }

  useEffect(() => () => stopStream(), []);

  async function startRecording() {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      return setError('当前浏览器不支持网页录音。仍可填写要点，或选择已有音频文件。');
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = preferredAudioType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      streamRef.current = stream;
      recorderRef.current = recorder;
      chunksRef.current = [];
      setRecordedBlob(undefined);
      setSeconds(0);
      recorder.addEventListener('dataavailable', (event) => { if (event.data.size) chunksRef.current.push(event.data); });
      recorder.addEventListener('stop', () => {
        const type = recorder.mimeType || mimeType || 'audio/webm';
        if (chunksRef.current.length) setRecordedBlob(new Blob(chunksRef.current, { type }));
        stopStream();
      }, { once: true });
      recorder.start(1_000);
      setRecording(true);
      timerRef.current = window.setInterval(() => setSeconds((value) => value + 1), 1_000);
    } catch (cause) {
      stopStream();
      const denied = cause instanceof DOMException && (cause.name === 'NotAllowedError' || cause.name === 'SecurityError');
      setError(denied ? '没有获得麦克风权限。可以继续手工填写要点，或选择已有音频文件。' : '录音没有启动，请检查麦克风是否被其他应用占用。');
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    else stopStream();
  }

  function cancelRecording() {
    chunksRef.current = [];
    setRecordedBlob(undefined);
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    else stopStream();
  }

  function movePoint(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= keyPoints.length) return;
    const next = [...keyPoints];
    [next[index], next[target]] = [next[target], next[index]];
    setKeyPoints(next);
  }

  const participantNames = useMemo(() => students.filter((student) => participantIds.includes(student.id)).map((student) => student.data.name), [participantIds, students]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (recording) return setError('请先停止录音，再保存谈话。');
    if (!topic.trim()) return setError('请填写谈话主题。');
    if (!participantIds.includes(initialStudentId)) return setError('主学生不能从谈话中移除。');
    setSaving(true);
    try {
      const recordingIds = [...(record?.data.recordingAttachmentIds ?? [])];
      if (recordedBlob) {
        const extension = recordedBlob.type.includes('mp4') ? 'm4a' : recordedBlob.type.includes('ogg') ? 'ogg' : 'webm';
        const file = new File([recordedBlob], `学生谈话-${occurredAt.slice(0, 10)}.${extension}`, { type: recordedBlob.type });
        recordingIds.push((await attachmentService.saveLocal(userId, deviceId, file)).id);
      }
      const savedFiles = [];
      for (const file of files) savedFiles.push(await attachmentService.saveLocal(userId, deviceId, file));
      const id = record?.id ?? createId();
      const nextStatus: StudentConversationData['followUpStatus'] = followUpRequired ? (followUpStatus === 'done' ? 'done' : 'pending') : 'none';
      const data: StudentConversationData = {
        classId: currentClassId,
        primaryStudentId: initialStudentId,
        participantStudentIds: participantIds,
        occurredAt: new Date(occurredAt).toISOString(),
        topic: topic.trim(),
        summary: summary.trim() || undefined,
        keyPoints: keyPoints.map((item) => item.trim()).filter(Boolean),
        recordingAttachmentIds: recordingIds,
        attachmentIds: [...(record?.data.attachmentIds ?? []), ...savedFiles.map((item) => item.id)],
        followUpRequired,
        followUpDueAt: followUpRequired ? new Date(followUpDueAt).toISOString() : undefined,
        followUpStatus: nextStatus,
        followUpCompletedAt: nextStatus === 'done' ? (record?.data.followUpCompletedAt ?? new Date().toISOString()) : undefined,
        followUpNote: followUpNote.trim() || undefined
      };
      if (record) await localRepository.update<StudentConversationData>(record.id, data);
      else await localRepository.create<StudentConversationData>(userId, deviceId, 'studentConversation', data, { id });
      await syncRelatedTodo({
        userId, deviceId, classId: currentClassId, relatedRecordId: id,
        title: `跟进学生谈话：${data.topic}`,
        studentIds: participantIds,
        required: followUpRequired,
        dueAt: data.followUpDueAt,
        done: nextStatus === 'done',
        tags: ['谈话跟进']
      });
      notify(record ? '谈话记录已更新' : `已保存与${participantNames.join('、')}的谈话`, 'success');
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '谈话保存失败');
    } finally {
      setSaving(false);
    }
  }

  return <Modal open={open} title={record ? '编辑学生谈话' : '记录学生谈话'} onClose={() => { if (!recording) onClose(); }} wide>
    <form className="stack-form conversation-form" onSubmit={submit}>
      <div className="privacy-callout"><IconMicrophone size={22} /><div><strong>录音和要点先保存在本机</strong><p>本功能不做自动转写，也不会把学生录音发送给第三方服务。离开页面或锁屏可能中断网页录音。</p></div></div>
      <div className="form-grid two"><Field label="谈话时间"><TextInput type="datetime-local" required value={occurredAt} onChange={(event) => setOccurredAt(event.target.value)} /></Field><Field label="主题" error={error}><TextInput value={topic} onChange={(event) => setTopic(event.target.value)} /></Field></div>
      <Field label="参与学生" hint={`主学生固定为 ${students.find((student) => student.id === initialStudentId)?.data.name ?? '当前学生'}`}><div className="student-picker">{students.map((student) => <label key={student.id} className={participantIds.includes(student.id) ? 'selected' : ''}><input type="checkbox" checked={participantIds.includes(student.id)} disabled={student.id === initialStudentId} onChange={(event) => setParticipantIds(event.target.checked ? [...participantIds, student.id] : participantIds.filter((id) => id !== student.id))} />{student.data.name}</label>)}</div></Field>
      <Field label="谈话摘要"><TextArea value={summary} onChange={(event) => setSummary(event.target.value)} placeholder="用一两句话说明背景和结论" /></Field>
      <section className="key-points-editor"><header><div><strong>要点</strong><p>逐条记录，便于后续回看。</p></div><button type="button" className="button tertiary compact" onClick={() => setKeyPoints([...keyPoints, ''])}><IconPlus size={16} />添加要点</button></header>{keyPoints.map((point, index) => <div key={index}><span>{index + 1}</span><TextInput aria-label={`第${index + 1}条要点`} value={point} onChange={(event) => setKeyPoints(keyPoints.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} /><button type="button" className="icon-button subtle" disabled={index === 0} onClick={() => movePoint(index, -1)} aria-label="上移要点"><IconArrowUp size={16} /></button><button type="button" className="icon-button subtle" disabled={index === keyPoints.length - 1} onClick={() => movePoint(index, 1)} aria-label="下移要点"><IconArrowDown size={16} /></button><button type="button" className="icon-button subtle danger" onClick={() => setKeyPoints(keyPoints.length === 1 ? [''] : keyPoints.filter((_, itemIndex) => itemIndex !== index))} aria-label="删除要点"><IconTrash size={16} /></button></div>)}</section>
      <section className={`recorder-panel ${recording ? 'recording' : ''}`} aria-live="polite"><div><span className="recording-dot" /><div><strong>{recording ? '正在录音' : recordedBlob ? '录音已停止' : '谈话录音'}</strong><p>{recording || recordedBlob ? formatDuration(seconds) : '开始后请保持页面在前台'}</p></div></div>{recordedUrl && <audio controls preload="metadata" src={recordedUrl} />}{record?.data.recordingAttachmentIds.map((id) => <SavedAudio key={id} id={id} />)}<div className="row-actions">{recording ? <><button type="button" className="button danger" onClick={stopRecording}><IconPlayerStop size={18} />停止录音</button><button type="button" className="button secondary" onClick={cancelRecording}><IconPlayerPause size={18} />取消本次</button></> : <button type="button" className="button secondary" onClick={() => void startRecording()}><IconMicrophone size={18} />{recordedBlob ? '重新录音' : '开始录音'}</button>}{recordedBlob && !recording && <button type="button" className="button tertiary" onClick={() => setRecordedBlob(undefined)}><IconTrash size={17} />删除本次</button>}</div></section>
      <Field label="照片、音频和附件"><label className="button secondary file-picker"><IconUpload size={18} />选择文件<input hidden type="file" multiple accept="image/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx" onChange={(event) => setFiles([...event.target.files ?? []])} /></label>{files.length > 0 && <div className="selected-files">{files.map((file) => <span key={`${file.name}-${file.lastModified}`}>{file.name}<small>{(file.size / 1024 / 1024).toFixed(1)} MiB</small></span>)}</div>}</Field>
      <section className="follow-up-panel"><label className="check-field"><input type="checkbox" checked={followUpRequired} onChange={(event) => { setFollowUpRequired(event.target.checked); setFollowUpStatus(event.target.checked ? 'pending' : 'none'); }} />需要后续跟进</label>{followUpRequired && <><div className="form-grid two"><Field label="跟进时间"><TextInput type="datetime-local" value={followUpDueAt} onChange={(event) => setFollowUpDueAt(event.target.value)} /></Field><Field label="跟进状态"><select className="input" value={followUpStatus} onChange={(event) => setFollowUpStatus(event.target.value as StudentConversationData['followUpStatus'])}><option value="pending">待跟进</option><option value="done">已完成</option></select></Field></div><Field label="处理结果"><TextArea value={followUpNote} onChange={(event) => setFollowUpNote(event.target.value)} /></Field></>}</section>
      {error && <p className="field-error" role="alert">{error}</p>}
      <FormActions><button type="button" className="button secondary" disabled={recording || saving} onClick={onClose}>取消</button><button type="submit" className="button primary" disabled={recording || saving}>{saving ? '保存中…' : '保存谈话'}</button></FormActions>
    </form>
  </Modal>;
}
