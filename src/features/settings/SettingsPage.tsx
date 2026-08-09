import { useEffect, useState } from 'react';
import {
  IconAlertTriangle,
  IconArchive,
  IconCloud,
  IconDatabaseExport,
  IconDatabaseImport,
  IconDeviceMobile,
  IconDownload,
  IconKey,
  IconLock,
  IconMoon,
  IconRefresh,
  IconRestore,
  IconSun,
  IconTrash,
  IconUserX
} from '@tabler/icons-react';
import { useApp } from '../../app/AppContext';
import {
  BackupPasswordRequiredError, backupPreflight, createBackup, downloadBlob, inspectBackup,
  restoreBackup, restoreCheckpointInfo, safeBackupBeforeRestore, undoLastRestore,
  type BackupPayload, type BackupPreflight
} from '../../backup/backupService';
import { authService } from '../../cloud/authService';
import type { CloudDevice } from '../../cloud/syncAdapter';
import { cloudConfigured } from '../../cloud/supabaseClient';
import { db } from '../../data/database';
import { localRepository, repositoryEvents } from '../../data/localRepository';
import type { AnyRecord, ClassData, ConflictRecord, DeviceState, OutboxOperation } from '../../domain/types';
import { currentDevice, isLocalWorkspaceUser, setLocalPin } from '../../security/localAccess';
import { Field, FormActions, SelectInput, TextInput } from '../../ui/Form';
import { Modal } from '../../ui/Modal';
import { EmptyState } from '../../ui/States';
import { WorkbenchSettings } from './WorkbenchSettings';

type SettingsTab = 'account' | 'workbench' | 'sync' | 'backup' | 'deleted' | 'install';

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

export function SettingsPage({ open, onClose }: { open: boolean; onClose: () => void }) {
  const app = useApp();
  const localWorkspace = isLocalWorkspaceUser(app.userId);
  const [tab, setTab] = useState<SettingsTab>('account');
  const [device, setDevice] = useState<DeviceState>();
  const [pin, setPin] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [outbox, setOutbox] = useState<OutboxOperation[]>([]);
  const [conflicts, setConflicts] = useState<ConflictRecord[]>([]);
  const [deleted, setDeleted] = useState<AnyRecord[]>([]);
  const [storage, setStorage] = useState<{ usage: number; quota: number }>();
  const [protectBackup, setProtectBackup] = useState(false);
  const [backupPassword, setBackupPassword] = useState('');
  const [backupPasswordConfirm, setBackupPasswordConfirm] = useState('');
  const [restorePassword, setRestorePassword] = useState('');
  const [backupPasswordRequired, setBackupPasswordRequired] = useState(false);
  const [restoreCheckpoint, setRestoreCheckpoint] = useState<{ createdAt: string; size: number } | null>(null);
  const [restoreFile, setRestoreFile] = useState<File>();
  const [restorePayload, setRestorePayload] = useState<BackupPayload>();
  const [backupSummary, setBackupSummary] = useState<BackupPreflight>();
  const [message, setMessage] = useState('');
  const [theme, setTheme] = useState(localStorage.getItem('class-workbench-theme') || 'system');
  const currentClass = app.currentClass;
  const [className, setClassName] = useState('');
  const [schoolYear, setSchoolYear] = useState('');
  const [semester, setSemester] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [cloudDevices, setCloudDevices] = useState<CloudDevice[]>([]);

  useEffect(() => {
    if (!currentClass) return;
    setClassName(currentClass.data.name);
    setSchoolYear(currentClass.data.schoolYear);
    setSemester(currentClass.data.semester);
  }, [currentClass?.id, currentClass?.updatedAt]);

  useEffect(() => {
    if (!open) return;
    const refresh = () => {
      void currentDevice().then(setDevice);
      void db.outbox.where('userId').equals(app.userId).sortBy('createdAt').then(setOutbox);
      void db.conflicts.where('userId').equals(app.userId).filter((item) => !item.resolvedAt).toArray().then(setConflicts);
      void db.records.where('userId').equals(app.userId).filter((item) => Boolean(item.deletedAt)).toArray().then(setDeleted);
      void navigator.storage?.estimate().then((estimate) => setStorage({ usage: estimate.usage ?? 0, quota: estimate.quota ?? 0 }));
      void backupPreflight(app.userId).then(setBackupSummary);
      void restoreCheckpointInfo(app.userId).then(setRestoreCheckpoint);
      if (cloudConfigured) void app.syncEngine.listCloudDevices().then(setCloudDevices).catch(() => setCloudDevices([]));
    };
    refresh();
    repositoryEvents.addEventListener('changed', refresh);
    return () => repositoryEvents.removeEventListener('changed', refresh);
  }, [app.userId, open]);

  async function savePin() {
    setMessage('');
    if (pin !== pinConfirm) return setMessage('两次输入的 PIN 不一致');
    try {
      await setLocalPin(pin);
      setDevice(await currentDevice());
      setPin(''); setPinConfirm(''); setMessage('本地 PIN 已更新');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'PIN 设置失败');
    }
  }

  async function saveClass() {
    if (!currentClass || !className.trim()) return setMessage('班级名称不能为空');
    await localRepository.update<ClassData>(currentClass.id, {
      name: className.trim(),
      schoolYear: schoolYear.trim(),
      semester: semester.trim()
    });
    setMessage('班级信息已保存到本机');
  }

  async function changePassword() {
    if (newPassword.length < 8) return setMessage('新密码至少需要 8 位');
    try {
      await authService.updatePassword(newPassword);
      setNewPassword('');
      setMessage('云端密码已更新');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '修改密码失败');
    }
  }

  async function removeDevice(deviceId: string) {
    if (!window.confirm('移除后，该设备下次联网时必须重新登录。是否继续？')) return;
    try {
      await app.syncEngine.revokeDevice(deviceId);
      setCloudDevices(await app.syncEngine.listCloudDevices());
      setMessage('设备已移除');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '移除设备失败');
    }
  }

  async function mergeConflict(conflict: ConflictRecord) {
    const input = window.prompt('编辑合并后的 JSON 内容：', JSON.stringify(conflict.localRecord.data, null, 2));
    if (!input) return;
    try {
      const data = JSON.parse(input) as Record<string, unknown>;
      await app.syncEngine.resolveConflict(conflict.id, 'local', { ...conflict.localRecord, data });
      setMessage('冲突已按手动合并内容处理');
    } catch {
      setMessage('合并内容不是有效 JSON，未保存');
    }
  }

  async function exportBackup() {
    if (protectBackup && backupPassword.length < 8) return setMessage('备份密码至少需要 8 位');
    if (protectBackup && backupPassword !== backupPasswordConfirm) return setMessage('两次输入的备份密码不一致');
    setMessage('正在整理完整备份…');
    try {
      const cached = await app.syncEngine.cacheAttachmentsForBackup();
      if (cached.downloaded) setMessage(`已取回 ${cached.downloaded} 个附件，正在整理…`);
      const blob = await createBackup(app.userId, protectBackup ? backupPassword : undefined);
      downloadBlob(blob, `班级工作台-${protectBackup ? '加密-' : ''}${new Date().toISOString().slice(0, 10)}.cwbak`);
      setBackupSummary(await backupPreflight(app.userId));
      if (protectBackup) {
        setBackupPassword('');
        setBackupPasswordConfirm('');
        setMessage('密码保护的完整备份已生成。请妥善保存密码，密码遗失后无法恢复。');
      } else {
        setMessage('完整备份已生成。文件未加密且包含学生隐私，请勿发送到公共群或公共网盘。');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '备份失败');
    }
  }

  async function previewRestore() {
    if (!restoreFile) return setMessage('请先选择备份文件');
    try {
      const payload = await inspectBackup(restoreFile, restorePassword || undefined);
      setRestorePayload(payload);
      setBackupPasswordRequired(false);
      setMessage('文件校验通过，请选择恢复方式。');
    } catch (error) {
      setRestorePayload(undefined);
      if (error instanceof BackupPasswordRequiredError) setBackupPasswordRequired(true);
      setMessage(error instanceof Error ? error.message : '备份校验失败');
    }
  }

  async function doRestore(mode: 'merge' | 'replace') {
    if (!restorePayload) return;
    if (mode === 'replace' && !window.confirm('替换将清除当前本机业务数据。是否继续生成安全备份并替换？')) return;
    try {
      await app.syncEngine.cacheAttachmentsForBackup();
      await safeBackupBeforeRestore(app.userId);
      const result = await restoreBackup(restorePayload, app.userId, app.deviceId, mode);
      setRestoreCheckpoint(await restoreCheckpointInfo(app.userId));
      setMessage(`恢复完成：写入 ${result.restored} 条，跳过 ${result.skipped} 条。需要时可撤销本次恢复。`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '恢复失败');
    }
  }

  async function undoRestore() {
    if (!window.confirm('将用恢复前检查点替换当前本机数据，确认撤销上次恢复？')) return;
    try {
      const result = await undoLastRestore(app.userId, app.deviceId);
      setRestoreCheckpoint(null);
      setMessage(`已撤销上次恢复：写入 ${result.restored} 条。`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '撤销恢复失败');
    }
  }

  function setThemeMode(value: string) {
    setTheme(value);
    localStorage.setItem('class-workbench-theme', value);
    document.documentElement.dataset.theme = value;
  }

  async function logout(clearLocal: boolean) {
    const pending = await localRepository.pendingCount(app.userId);
    if (clearLocal && !window.confirm(`当前有 ${pending} 条未同步操作。清除后无法恢复，是否继续？`)) return;
    await app.logout(clearLocal);
  }

  async function deleteAccount() {
    if (!cloudConfigured || localWorkspace) return setMessage('本机工作台没有云端账号可删除');
    const password = window.prompt('删除账号需要在线重新验证。请输入当前密码：');
    if (!password) return;
    if (!window.confirm('将删除云端业务数据、私有附件和当前设备数据。此操作不可撤销，确认继续？')) return;
    try {
      await authService.deleteAccount(app.email, password);
      await app.logout(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '账号删除失败');
    }
  }

  const settingsTabs: Array<[SettingsTab, string]> = localWorkspace
    ? [['account', '本机与班级'], ['workbench', '今日与课务'], ['backup', '备份与恢复'], ['deleted', '最近删除'], ['install', '安装与隐私']]
    : [['account', '账号与设备'], ['workbench', '今日与课务'], ['sync', '同步中心'], ['backup', '备份与恢复'], ['deleted', '最近删除'], ['install', '安装与隐私']];

  return <Modal open={open} title="设置" onClose={onClose} wide>
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="设置分类">
        {settingsTabs.map(([key, label]) => <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>)}
      </nav>
      <div className="settings-content">
        {tab === 'account' && <>
          <section className="settings-section"><h3>{localWorkspace ? '本机工作台' : '当前账号'}</h3><dl className="detail-list"><div><dt>{localWorkspace ? '数据位置' : '账号'}</dt><dd>{localWorkspace ? '当前浏览器的 IndexedDB' : app.email}</dd></div><div><dt>使用方式</dt><dd>{localWorkspace ? '免登录，打开即可使用' : '云端账号'}</dd></div><div><dt>业务数据联网</dt><dd>{localWorkspace ? '默认不上传' : cloudConfigured ? '已配置同步' : '不可用'}</dd></div></dl></section>
          {cloudConfigured && !localWorkspace && <section className="settings-section"><h3>修改密码</h3><Field label="新密码" hint="至少 8 位，修改需要有效云端会话。"><TextInput type="password" minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></Field><button className="button secondary" onClick={() => void changePassword()}>更新密码</button></section>}
          <section className="settings-section"><h3>当前班级</h3><div className="form-grid three"><Field label="班级名称"><TextInput value={className} onChange={(event) => setClassName(event.target.value)} /></Field><Field label="学年"><TextInput value={schoolYear} onChange={(event) => setSchoolYear(event.target.value)} /></Field><Field label="学期"><TextInput value={semester} onChange={(event) => setSemester(event.target.value)} /></Field></div><button className="button secondary" onClick={() => void saveClass()}>保存班级信息</button></section>
          <section className="settings-section"><h3>本地 PIN</h3><p>PIN 只用于本设备离线解锁，不是账号密码，也不代表磁盘已加密。</p><div className="form-grid two"><Field label="新 PIN"><TextInput type="password" inputMode="numeric" minLength={4} maxLength={8} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))} /></Field><Field label="再次输入"><TextInput type="password" inputMode="numeric" minLength={4} maxLength={8} value={pinConfirm} onChange={(event) => setPinConfirm(event.target.value.replace(/\D/g, ''))} /></Field></div><button className="button secondary" onClick={() => void savePin()}><IconKey size={18} />设置 PIN</button></section>
          <section className="settings-section"><h3>当前设备</h3>{device && <dl className="detail-list"><div><dt>名称</dt><dd>{device.deviceName}</dd></div><div><dt>deviceId</dt><dd className="mono break">{device.id}</dd></div><div><dt>首次使用</dt><dd>{new Date(device.firstLoginAt).toLocaleString('zh-CN')}</dd></div>{!localWorkspace && <div><dt>最近同步</dt><dd>{device.lastSyncAt ? new Date(device.lastSyncAt).toLocaleString('zh-CN') : '尚未同步'}</dd></div>}</dl>}<p className="warning-note"><IconAlertTriangle size={18} />浏览器清理站点数据可能删除本机内容，请定期导出完整备份。</p></section>
          {cloudConfigured && !localWorkspace && <section className="settings-section"><h3>设备管理</h3>{cloudDevices.length ? <div className="deleted-list">{cloudDevices.map((item) => <article key={item.id}><div><strong>{item.name}{item.id === app.deviceId ? '（当前设备）' : ''}</strong><p>{item.revokedAt ? '已移除' : item.lastSyncAt ? `最近同步 ${new Date(item.lastSyncAt).toLocaleString('zh-CN')}` : '尚未同步'}</p><small className="mono break">{item.id}</small></div>{item.id !== app.deviceId && !item.revokedAt && <button className="button danger ghost" onClick={() => void removeDevice(item.id)}>移除</button>}</article>)}</div> : <p>完成首次云端同步后会显示设备。</p>}</section>}
          <section className="settings-section"><h3>主题模式</h3><div className="theme-switch"><button className={theme === 'light' ? 'active' : ''} onClick={() => setThemeMode('light')}><IconSun size={18} />浅色</button><button className={theme === 'system' ? 'active' : ''} onClick={() => setThemeMode('system')}>跟随系统</button><button className={theme === 'dark' ? 'active' : ''} onClick={() => setThemeMode('dark')}><IconMoon size={18} />深色</button></div></section>
          <section className="settings-section danger-zone"><h3>退出与删除</h3><div className="button-stack"><button className="button secondary" disabled={!device?.pinHash} onClick={() => { onClose(); app.lock(); }}><IconLock size={18} />立即锁定</button>{!device?.pinHash && <p className="muted">设置本地 PIN 后即可锁定。</p>}<button className="button secondary" onClick={() => void logout(false)}>{localWorkspace ? '返回进入页面，保留本机数据' : '仅退出账号，保留本机数据'}</button><button className="button danger" onClick={() => void logout(true)}><IconTrash size={18} />退出并清除本机数据</button>{!localWorkspace && <button className="button danger ghost" onClick={() => void deleteAccount()} disabled={!cloudConfigured}><IconUserX size={18} />删除云端账号</button>}</div></section>
        </>}

        {tab === 'workbench' && <WorkbenchSettings />}

        {tab === 'sync' && <>
          <section className="settings-section"><div className="section-header"><div><h3>同步状态</h3><p>{app.syncState.message}</p></div><button className="button primary" onClick={() => void app.syncEngine.sync('手动同步')}><IconRefresh size={18} />立即同步</button></div><div className="sync-metrics"><div><span>待同步</span><strong>{app.syncState.pending}</strong></div><div><span>失败</span><strong>{app.syncState.failed}</strong></div><div><span>冲突</span><strong>{app.syncState.conflicts}</strong></div></div></section>
          <section className="settings-section"><h3>Outbox 队列</h3>{outbox.length ? <div className="operation-list">{outbox.slice(0, 100).map((operation) => <article key={operation.operationId}><div><strong>{operation.entityType} · {operation.operationType}</strong><small className="mono">{operation.operationId}</small>{operation.lastError && <p className="field-error">{operation.lastError}</p>}</div><span className={`status-chip ${operation.status}`}>{operation.status}</span>{operation.status === 'failed' && <button className="button secondary compact" onClick={() => void app.syncEngine.retryOperation(operation.operationId)}>重试</button>}</article>)}</div> : <EmptyState title="没有待同步操作" detail={cloudConfigured ? '所有本地操作已推送。' : '云端未配置时，新操作仍会保留在队列中。'} />}</section>
          <section className="settings-section"><h3>冲突中心</h3>{conflicts.length ? <div className="conflict-list">{conflicts.map((conflict) => <article key={conflict.id}><div><strong>{conflict.entityType} 冲突</strong><p>本机版本 {conflict.localRecord.version}，云端版本 {conflict.remoteRecord.version}</p></div><details><summary>比较内容</summary><div className="conflict-compare"><pre>{JSON.stringify(conflict.localRecord.data, null, 2)}</pre><pre>{JSON.stringify(conflict.remoteRecord.data, null, 2)}</pre></div></details><div className="row-actions"><button className="button secondary" onClick={() => void app.syncEngine.resolveConflict(conflict.id, 'local')}>保留本机</button><button className="button secondary" onClick={() => void app.syncEngine.resolveConflict(conflict.id, 'remote')}>保留云端</button><button className="button secondary" onClick={() => void mergeConflict(conflict)}>手动合并</button></div></article>)}</div> : <EmptyState title="没有冲突" detail="重要字段的并发修改会保留两个版本并出现在这里。" />}</section>
        </>}

        {tab === 'backup' && <>
          <section className="settings-section"><h3>一键完整备份</h3><p>包含结构化数据、照片、录音、文档和数据库版本。默认可直接恢复，也可以选择使用密码保护。</p>{backupSummary && <div className="backup-preflight"><div><span>照片</span><strong>{backupSummary.photos}</strong></div><div><span>录音</span><strong>{backupSummary.recordings}</strong></div><div><span>其他文件</span><strong>{backupSummary.otherFiles}</strong></div><div><span>附件总量</span><strong>{formatBytes(backupSummary.totalBytes)}</strong></div><div className={backupSummary.missingBlobs ? 'warning' : ''}><span>缺少本机内容</span><strong>{backupSummary.missingBlobs}</strong></div><div className={backupSummary.invalidReferences ? 'warning' : ''}><span>无效引用</span><strong>{backupSummary.invalidReferences}</strong></div></div>}<label className={`backup-protection-toggle ${protectBackup ? 'selected' : ''}`}><input type="checkbox" checked={protectBackup} onChange={(event) => { setProtectBackup(event.target.checked); if (!event.target.checked) { setBackupPassword(''); setBackupPasswordConfirm(''); } }} /><IconLock size={20} /><span><strong>使用密码保护备份</strong><small>推荐用于包含照片、录音或健康信息的正式数据</small></span></label>{protectBackup && <div className="form-grid two"><Field label="设置备份密码" hint="至少 8 位；密码遗失后无法找回。"><TextInput type="password" minLength={8} autoComplete="new-password" value={backupPassword} onChange={(event) => setBackupPassword(event.target.value)} /></Field><Field label="确认备份密码"><TextInput type="password" minLength={8} autoComplete="new-password" value={backupPasswordConfirm} onChange={(event) => setBackupPasswordConfirm(event.target.value)} /></Field></div>}<div className="privacy-callout"><IconAlertTriangle size={22} /><div><strong>备份不会自动上传</strong><p>不设置密码的备份可直接读取。无论是否加密，都请勿发送到公共群或公共网盘。</p></div></div><button className="button primary" onClick={() => void exportBackup()}><IconDatabaseExport size={18} />{protectBackup ? '导出密码保护备份' : '导出 .cwbak 完整备份'}</button></section>
          <section className="settings-section"><h3>恢复备份</h3><Field label="选择 .cwbak"><input className="input" type="file" accept=".cwbak,.workbench-backup,application/octet-stream,application/zip" onChange={(event) => { setRestoreFile(event.target.files?.[0]); setRestorePayload(undefined); setBackupPasswordRequired(false); setRestorePassword(''); }} /></Field>{backupPasswordRequired && <Field label="输入备份密码" hint="请输入导出加密备份时设置的密码，也兼容旧版加密备份。"><TextInput type="password" value={restorePassword} onChange={(event) => setRestorePassword(event.target.value)} /></Field>}<button className="button secondary" onClick={() => void previewRestore()}><IconDatabaseImport size={18} />校验并预览</button>{restorePayload && <div className="backup-preview"><strong>备份时间：{new Date(restorePayload.manifest.exportedAt).toLocaleString('zh-CN')} · 格式 v{restorePayload.manifest.version}</strong>{restorePayload.manifest.attachmentSummary && <p>照片 {restorePayload.manifest.attachmentSummary.photos} · 录音 {restorePayload.manifest.attachmentSummary.recordings} · 其他文件 {restorePayload.manifest.attachmentSummary.otherFiles} · {formatBytes(restorePayload.manifest.attachmentSummary.totalBytes)}</p>}<dl>{Object.entries(restorePayload.manifest.counts).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}<div><dt>附件</dt><dd>{restorePayload.attachments.length}</dd></div></dl><FormActions><button className="button secondary" onClick={() => void doRestore('merge')}>合并恢复</button><button className="button danger" onClick={() => void doRestore('replace')}>替换本机数据</button></FormActions></div>}{restoreCheckpoint && <div className="restore-checkpoint"><div><strong>可撤销上次恢复</strong><p>{new Date(restoreCheckpoint.createdAt).toLocaleString('zh-CN')} · {formatBytes(restoreCheckpoint.size)}</p></div><button className="button secondary" onClick={() => void undoRestore()}><IconRestore size={17} />撤销恢复</button></div>}</section>
          <section className="settings-section"><h3>存储空间</h3>{storage ? <><div className="storage-number"><strong>{formatBytes(storage.usage)}</strong><span>已使用，共约 {formatBytes(storage.quota)}</span></div>{storage.quota > 0 && storage.usage / storage.quota > 0.8 && <p className="warning-note"><IconAlertTriangle size={18} />存储空间接近上限，请立即导出备份并清理不需要的附件。</p>}</> : <p>当前浏览器未提供存储估算。</p>}</section>
        </>}

        {tab === 'deleted' && <section className="settings-section"><h3>最近删除</h3><p>云端墓碑默认保留 30 天。永久删除前会检查有效引用。</p>{deleted.length ? <div className="deleted-list">{deleted.map((record) => <article key={record.id}><div><strong>{record.entityType}</strong><p>{String((record.data as Record<string, unknown>).title ?? (record.data as Record<string, unknown>).name ?? record.id)}</p><small>{record.deletedAt ? new Date(record.deletedAt).toLocaleString('zh-CN') : ''}</small></div><div className="row-actions"><button className="button secondary" onClick={() => void localRepository.restore(record.id)}><IconRestore size={17} />恢复</button><button className="icon-button danger" aria-label="永久删除" onClick={() => window.confirm('永久删除不可撤销，是否继续？') && void localRepository.permanentlyDelete(record.id).catch((error) => app.notify(error.message, 'error'))}><IconTrash size={18} /></button></div></article>)}</div> : <EmptyState title="最近删除为空" detail="删除的记录会先进入这里，不会立即永久丢失。" />}</section>}

        {tab === 'install' && <>
          <section className="settings-section install-guide"><h3>安装到手机或电脑</h3><article><IconDeviceMobile size={24} /><div><strong>iPhone / iPad</strong><p>用 Safari 打开 HTTPS 地址，点“分享”，选择“添加到主屏幕”。iOS 不支持浏览器自动弹出安装按钮。</p></div></article><article><IconDownload size={24} /><div><strong>Android / 电脑</strong><p>用 Chrome 或 Edge 打开 HTTPS 地址，点击地址栏中的安装图标，或在浏览器菜单选择“安装应用”。</p></div></article></section>
          <section className="settings-section"><h3>隐私与安全边界</h3><ul className="plain-list"><li>中国大陆用户打开网址即可使用，不依赖 Google、海外字体或境外登录组件。</li><li>学生数据默认保存在当前浏览器的 IndexedDB，静态托管服务不接收业务数据。</li><li>默认本机版本不自动上传学生数据、附件、OCR 图片或录音。</li><li>应用不接入广告或不必要的统计 SDK，也不会把学生数据发送给第三方 AI。</li><li>教师或学校应确认处理学生信息的合法依据；涉及未满 14 周岁学生和敏感个人信息时，应遵守更严格的保护要求。</li><li>PIN 是界面锁，不等于操作系统磁盘加密；浏览器清理站点数据也可能删除本机副本。</li></ul><a className="button secondary privacy-link" href="./privacy.html" target="_blank" rel="noreferrer">查看完整《隐私与数据说明》</a></section>
          <section className="settings-section"><h3>演示数据</h3><p>演示数据均为虚构，可一键清除，不影响用户自行创建的记录。</p><button className="button danger ghost" onClick={() => window.confirm('确认清空全部演示数据？') && void localRepository.clearDemo(app.userId).then((count) => setMessage(`已清除 ${count} 条演示记录`))}><IconArchive size={18} />清空演示数据</button></section>
        </>}
        {message && <div className="settings-message" role="status">{message}</div>}
      </div>
    </div>
  </Modal>;
}
