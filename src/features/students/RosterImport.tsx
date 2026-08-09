import { useMemo, useState } from 'react';
import { IconAlertTriangle, IconCamera, IconFileSpreadsheet, IconPhoto } from '@tabler/icons-react';
import { useApp } from '../../app/AppContext';
import { localRepository, type BatchMutation } from '../../data/localRepository';
import type { StudentData, WorkbenchRecord } from '../../domain/types';
import { Field, FormActions, SelectInput, TextInput } from '../../ui/Form';
import { Modal } from '../../ui/Modal';
import { parseRosterMatrix, planRosterMerge, studentDataFromRoster, type RosterPlanRow, type SheetMatrix } from './studentDomain';

interface WorkbookData { fileName: string; sheets: Record<string, SheetMatrix> }

export function RosterImport({ open, onClose, students, classId }: {
  open: boolean;
  onClose: () => void;
  students: WorkbenchRecord<StudentData>[];
  classId: string;
}) {
  const { userId, deviceId, notify } = useApp();
  const [workbook, setWorkbook] = useState<WorkbookData | null>(null);
  const [sheetName, setSheetName] = useState('');
  const [plan, setPlan] = useState<RosterPlanRow[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function readFile(file: File) {
    setBusy(true); setError(''); setPlan([]);
    try {
      const XLSX = await import('xlsx');
      const book = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
      const sheets = Object.fromEntries(book.SheetNames.map((name) => [name, XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, defval: '', raw: false }) as SheetMatrix]));
      if (!book.SheetNames.length) throw new Error('文件中没有工作表');
      const next = { fileName: file.name, sheets };
      setWorkbook(next);
      setSheetName(book.SheetNames[0]);
      setPlan(planRosterMerge(parseRosterMatrix(sheets[book.SheetNames[0]]).rows, students, classId));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '无法读取名单文件');
    } finally { setBusy(false); }
  }

  function chooseSheet(name: string) {
    setSheetName(name); setError('');
    try { setPlan(planRosterMerge(parseRosterMatrix(workbook?.sheets[name] ?? []).rows, students, classId)); }
    catch (caught) { setPlan([]); setError(caught instanceof Error ? caught.message : '工作表无法识别'); }
  }

  const counts = useMemo(() => ({
    total: plan.length,
    new: plan.filter((row) => row.action === 'new').length,
    update: plan.filter((row) => row.action === 'update').length,
    conflict: plan.filter((row) => row.action === 'conflict' || row.action === 'invalid').length,
    ignore: plan.filter((row) => row.action === 'ignore').length
  }), [plan]);

  async function confirm() {
    const unresolved = plan.filter((row) => row.action === 'conflict' || row.action === 'invalid');
    if (unresolved.length) return setError(`还有 ${unresolved.length} 行冲突或错误，请改为“新增/忽略”后再合并`);
    const mutations: BatchMutation<StudentData>[] = [];
    for (const row of plan) {
      if (row.action === 'ignore') continue;
      if (row.action === 'update' && row.existingId) {
        const current = students.find((student) => student.id === row.existingId);
        if (current) mutations.push({ kind: 'update', id: current.id, data: studentDataFromRoster(row, classId, current.data) });
      } else if (row.action === 'new') {
        mutations.push({ kind: 'create', data: studentDataFromRoster(row, classId) });
      }
    }
    setBusy(true); setError('');
    try {
      await localRepository.batchMutate(userId, deviceId, 'student', mutations);
      notify(`读取 ${counts.total} 条，新增 ${counts.new} 名、更新 ${counts.update} 名、忽略 ${counts.ignore} 条`, 'success');
      setWorkbook(null); setPlan([]); onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '名单合并失败，已回滚');
    } finally { setBusy(false); }
  }

  function setAction(index: number, action: RosterPlanRow['action']) {
    setPlan((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, action, reason: action === 'new' ? '人工确认新增' : action === 'ignore' ? '人工忽略' : row.reason } : row));
  }

  return <Modal open={open} title="导入学生名单" onClose={onClose} wide>
    <div className="stack-form">
      <Field label="选择 Excel 或 CSV" hint="解析和合并都在本机完成；确认前不会写入正式数据。" error={error}>
        <input className="input" type="file" accept=".xlsx,.xls,.csv" onChange={(event) => event.target.files?.[0] && void readFile(event.target.files[0])} />
      </Field>
      {busy && !plan.length && <div className="inline-loading"><span />正在读取名单…</div>}
      {workbook && <>
        <div className="import-file-card"><IconFileSpreadsheet size={24} /><div><strong>{workbook.fileName}</strong><p>文件仅用于本次解析，不会自动上传或归档。</p></div><Field label="工作表"><SelectInput value={sheetName} onChange={(event) => chooseSheet(event.target.value)}>{Object.keys(workbook.sheets).map((name) => <option key={name}>{name}</option>)}</SelectInput></Field></div>
        <section className="import-summary-grid"><div><span>识别</span><strong>{counts.total}</strong></div><div className="success"><span>新增</span><strong>{counts.new}</strong></div><div><span>更新</span><strong>{counts.update}</strong></div><div className={counts.conflict ? 'danger' : ''}><span>冲突/错误</span><strong>{counts.conflict}</strong></div><div><span>忽略</span><strong>{counts.ignore}</strong></div><div><span>合并后</span><strong>{students.length + counts.new}</strong></div></section>
        <div className="table-scroll import-preview"><table className="data-table"><thead><tr><th>行</th><th>姓名</th><th>学号</th><th>住校</th><th>处理</th><th>说明</th></tr></thead><tbody>{plan.map((row, index) => <tr key={`${row.rowNumber}-${index}`} className={row.action === 'conflict' || row.action === 'invalid' ? 'row-error' : ''}><td>{row.rowNumber}</td><td>{row.name || '空'}</td><td>{row.studentNo || '未填写'}</td><td>{row.residence || '未填写'}</td><td><SelectInput aria-label={`第${row.rowNumber}行处理方式`} value={row.action} onChange={(event) => setAction(index, event.target.value as RosterPlanRow['action'])}><option value="new">新增</option>{row.existingId && <option value="update">合并</option>}<option value="ignore">忽略</option>{(row.action === 'conflict' || row.action === 'invalid') && <option value={row.action}>{row.action === 'conflict' ? '待处理冲突' : '无效行'}</option>}</SelectInput></td><td>{row.reason}{row.changes.length ? `：${row.changes.join('、')}` : ''}</td></tr>)}</tbody></table></div>
        {counts.conflict > 0 && <p className="warning-note"><IconAlertTriangle size={18} />冲突行不会被自动覆盖。请核对后选择新增或忽略。</p>}
        <FormActions><button className="button secondary" onClick={onClose}>取消</button><button className="button primary" disabled={busy || !plan.length || counts.conflict > 0} onClick={() => void confirm()}>{busy ? '正在合并…' : '确认合并'}</button></FormActions>
      </>}
    </div>
  </Modal>;
}

export function RosterImageAssist({ open, onClose, onManualAdd }: { open: boolean; onClose: () => void; onManualAdd: () => void }) {
  const [image, setImage] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  function choose(file: File) {
    if (url) URL.revokeObjectURL(url);
    setImage(file); setUrl(URL.createObjectURL(file));
  }
  return <Modal open={open} title="识别名单图片" onClose={() => { if (url) URL.revokeObjectURL(url); onClose(); }} wide>
    <div className="stack-form">
      <div className="privacy-callout"><IconPhoto size={24} /><div><strong>本地校正模式</strong><p>当前版本没有打包可靠的离线中文表格 OCR，因此不会把学生图片上传到第三方，也不会伪造识别结果。可先拍照预览，再手工建档；批量名单建议使用 Excel。</p></div></div>
      <Field label="拍摄或选择名单图片"><input className="input" type="file" accept="image/*" capture="environment" onChange={(event) => event.target.files?.[0] && choose(event.target.files[0])} /></Field>
      {url && <figure className="roster-image-preview"><img src={url} alt="待录入的名单图片预览" /><figcaption>{image?.name}</figcaption></figure>}
      <FormActions><button className="button secondary" onClick={onClose}>取消</button><button className="button primary" onClick={() => { onClose(); onManualAdd(); }}><IconCamera size={17} />转到手工建档</button></FormActions>
    </div>
  </Modal>;
}
