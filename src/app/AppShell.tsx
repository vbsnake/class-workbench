import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  IconCalendarCheck,
  IconCheck,
  IconChevronDown,
  IconCloud,
  IconCloudOff,
  IconPlus,
  IconRefresh,
  IconSchool,
  IconSettings,
  IconUsers,
  IconWriting,
  IconClipboardList
} from '@tabler/icons-react';
import { AppContext, type DailyIntent } from './AppContext';
import { SyncEngine, type EngineState } from '../sync/syncEngine';
import { SupabaseCloudRepository } from '../cloud/supabaseCloudRepository';
import { cloudConfigured } from '../cloud/supabaseClient';
import type { ClassData, WorkbenchRecord } from '../domain/types';
import { localRepository, repositoryEvents } from '../data/localRepository';
import { db } from '../data/database';
import { Field, FormActions, TextInput } from '../ui/Form';
import { Modal } from '../ui/Modal';
import { isLocalWorkspaceUser } from '../security/localAccess';
import { seedDemo } from '../demo/demoData';

const TodayPage = lazy(() => import('../features/today/TodayPage').then((module) => ({ default: module.TodayPage })));
const DailyPage = lazy(() => import('../features/daily/DailyPage').then((module) => ({ default: module.DailyPage })));
const TracesPage = lazy(() => import('../features/traces/TracesPage').then((module) => ({ default: module.TracesPage })));
const StudentsPage = lazy(() => import('../features/students/StudentsPage').then((module) => ({ default: module.StudentsPage })));
const SettingsPage = lazy(() => import('../features/settings/SettingsPage').then((module) => ({ default: module.SettingsPage })));

type NavKey = 'today' | 'daily' | 'traces' | 'students';
const navItems = [
  { key: 'today' as const, label: '今日', icon: IconCalendarCheck },
  { key: 'daily' as const, label: '日常', icon: IconClipboardList },
  { key: 'traces' as const, label: '留痕', icon: IconWriting },
  { key: 'students' as const, label: '学生', icon: IconUsers }
];

interface Props {
  userId: string;
  email: string;
  deviceId: string;
  onLock: () => void;
  onLogout: (clearLocal: boolean) => Promise<void>;
}

function ClassSetup({
  userId,
  deviceId,
  sampleLoading,
  onSampleLoading,
  showSample,
  onCreated
}: {
  userId: string;
  deviceId: string;
  sampleLoading: boolean;
  onSampleLoading: (loading: boolean) => void;
  showSample: boolean;
  onCreated: (classId: string) => void;
}) {
  const [name, setName] = useState('');
  const [schoolYear, setSchoolYear] = useState('2026-2027');
  const [semester, setSemester] = useState('第一学期');
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError('请输入当前班级名称');
    const created = await localRepository.create<ClassData>(userId, deviceId, 'class', {
      name: name.trim(),
      schoolYear: schoolYear.trim(),
      semester: semester.trim()
    });
    onCreated(created.id);
  }

  async function createSample() {
    setError('');
    onSampleLoading(true);
    try {
      const created = await seedDemo(userId, deviceId);
      if (!created) setError('当前设备已经有班级或学生，未重复生成样板。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '样板班级生成失败');
    } finally {
      onSampleLoading(false);
    }
  }

  return <main className="access-page">
    <section className="access-intro">
      <div className="brand-mark"><IconSchool size={30} stroke={1.7} /></div>
      <div><p className="product-name">班级工作台</p><h1>建立你的第一个班级。</h1><p>班级信息只写入当前设备，创建后即可离线使用。</p></div>
    </section>
    <section className="access-panel">
      <div><h2>当前班级</h2><p className="muted">以后可在设置中修改，不会影响已有学生和记录。</p></div>
      <form className="stack-form" onSubmit={submit}>
        <Field label="班级名称" error={error}><TextInput value={name} onChange={(event) => setName(event.target.value)} placeholder="例如：高一（7）班" autoFocus /></Field>
        <Field label="学年"><TextInput value={schoolYear} onChange={(event) => setSchoolYear(event.target.value)} /></Field>
        <Field label="学期"><TextInput value={semester} onChange={(event) => setSemester(event.target.value)} /></Field>
        <FormActions><button className="button primary" type="submit" disabled={sampleLoading}>创建并进入工作台</button></FormActions>
      </form>
      {showSample && <section className="sample-class-option">
        <div><strong>先看看完整效果</strong><p>一键生成高一（7）班、54 名虚构学生、两次考试与九科成绩，并附带课表、待办和日常记录。</p></div>
        <button className="button secondary full" type="button" disabled={sampleLoading} onClick={() => void createSample()}>
          <IconUsers size={19} />{sampleLoading ? '正在生成样板班级…' : '一键生成样板班级'}
        </button>
        <small>所有人物和成绩均为虚构，数据只保存在当前设备，可在设置中清空。</small>
      </section>}
    </section>
  </main>;
}

function NewClassForm({ userId, deviceId, onCreated, onClose }: {
  userId: string;
  deviceId: string;
  onCreated: (classId: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [schoolYear, setSchoolYear] = useState('2026-2027');
  const [semester, setSemester] = useState('第一学期');
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError('请输入班级名称');
    const created = await localRepository.create<ClassData>(userId, deviceId, 'class', {
      name: name.trim(), schoolYear: schoolYear.trim(), semester: semester.trim()
    });
    onCreated(created.id);
    onClose();
  }

  return <form className="stack-form" onSubmit={submit}>
    <Field label="班级名称" error={error}><TextInput value={name} onChange={(event) => setName(event.target.value)} placeholder="例如：高二（3）班" autoFocus /></Field>
    <div className="form-grid two"><Field label="学年"><TextInput value={schoolYear} onChange={(event) => setSchoolYear(event.target.value)} /></Field><Field label="学期"><TextInput value={semester} onChange={(event) => setSemester(event.target.value)} /></Field></div>
    <FormActions><button className="button secondary" type="button" onClick={onClose}>取消</button><button className="button primary" type="submit">创建并切换</button></FormActions>
  </form>;
}

export function AppShell({ userId, email, deviceId, onLock, onLogout }: Props) {
  const [nav, setNav] = useState<NavKey>('today');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dailyIntent, setDailyIntent] = useState<DailyIntent | null>(null);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: string; action?: { label: string; run: () => void } } | null>(null);
  const localWorkspace = isLocalWorkspaceUser(userId);
  const cloudAvailable = cloudConfigured && !localWorkspace;
  const engine = useMemo(
    () => new SyncEngine(userId, deviceId, cloudAvailable ? new SupabaseCloudRepository() : null),
    [cloudAvailable, deviceId, userId]
  );
  const [syncState, setSyncState] = useState<EngineState>(engine.state);
  const [classes, setClasses] = useState<WorkbenchRecord<ClassData>[]>([]);
  const [classesLoading, setClassesLoading] = useState(true);
  const [activeClassId, setActiveClassId] = useState('');
  const [classMenuOpen, setClassMenuOpen] = useState(false);
  const [newClassOpen, setNewClassOpen] = useState(false);
  const classSwitcherRef = useRef<HTMLDivElement>(null);
  const activeClassSettingKey = `class-workbench-active-class:${userId}`;
  const currentClass = classes.find((record) => record.id === activeClassId) ?? null;

  useEffect(() => {
    let cancelled = false;
    const loadClasses = () => void Promise.all([
      localRepository.list<ClassData>(userId, 'class'),
      db.settings.get(activeClassSettingKey)
    ]).then(([records, setting]) => {
      if (cancelled) return;
      setClasses(records);
      setActiveClassId((current) => {
        const saved = typeof setting?.value === 'string' ? setting.value : '';
        const next = records.some((record) => record.id === current)
          ? current
          : records.some((record) => record.id === saved) ? saved : records[0]?.id ?? '';
        if (next && next !== saved) void db.settings.put({ key: activeClassSettingKey, value: next });
        return next;
      });
      setClassesLoading(false);
    });
    loadClasses();
    repositoryEvents.addEventListener('changed', loadClasses);
    return () => {
      cancelled = true;
      repositoryEvents.removeEventListener('changed', loadClasses);
    };
  }, [activeClassSettingKey, userId]);

  useEffect(() => {
    if (!classMenuOpen) return;
    const close = (event: PointerEvent) => {
      if (!classSwitcherRef.current?.contains(event.target as Node)) setClassMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setClassMenuOpen(false); };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', escape);
    };
  }, [classMenuOpen]);

  useEffect(() => {
    const update = (event: Event) => setSyncState((event as CustomEvent<EngineState>).detail);
    const requireLogin = () => onLock();
    engine.addEventListener('state', update);
    engine.addEventListener('reauth-required', requireLogin);
    const stop = engine.start();
    return () => {
      stop();
      engine.removeEventListener('state', update);
      engine.removeEventListener('reauth-required', requireLogin);
    };
  }, [engine, onLock]);

  useEffect(() => {
    if (!toast || toast.action) return;
    const timer = window.setTimeout(() => setToast(null), 3_200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const offlineReady = () => setToast({ message: '离线资源已准备完成', tone: 'success' });
    const updateReady = (event: Event) => {
      const update = (event as CustomEvent<(reload?: boolean) => Promise<void>>).detail;
      setToast({ message: '发现新版本', tone: 'default', action: { label: '刷新更新', run: () => void update(true) } });
    };
    window.addEventListener('workbench-offline-ready', offlineReady);
    window.addEventListener('workbench-update-ready', updateReady);
    return () => {
      window.removeEventListener('workbench-offline-ready', offlineReady);
      window.removeEventListener('workbench-update-ready', updateReady);
    };
  }, []);

  const notify = (message: string, tone: 'default' | 'error' | 'success' = 'default') =>
    setToast({ message, tone });

  const openDaily = (tab: DailyIntent['tab'] = 'leave', status: DailyIntent['status'] = 'all') => {
    setDailyIntent({ tab, status, token: Date.now() });
    setNav('daily');
  };
  const selectClass = async (classId: string) => {
    if (!classId) return;
    setActiveClassId(classId);
    setClassMenuOpen(false);
    await db.settings.put({ key: activeClassSettingKey, value: classId });
  };
  const value = { userId, email, deviceId, currentClassId: currentClass?.id ?? '', currentClass, classes, selectClass, syncEngine: engine, syncState, notify, dailyIntent, openDaily, lock: onLock, logout: onLogout };
  const Page = nav === 'today' ? TodayPage : nav === 'daily' ? DailyPage : nav === 'traces' ? TracesPage : StudentsPage;

  if (!classesLoading && (!currentClass || sampleLoading)) {
    return <AppContext.Provider value={value}><ClassSetup userId={userId} deviceId={deviceId} sampleLoading={sampleLoading} onSampleLoading={setSampleLoading} showSample={isLocalWorkspaceUser(userId)} onCreated={(classId) => void selectClass(classId)} /></AppContext.Provider>;
  }

  return (
    <AppContext.Provider value={value}>
      <div className="app-shell">
        <aside className="desktop-sidebar" aria-label="主导航">
          <div className="sidebar-brand"><IconSchool size={25} stroke={1.7} /><span>班级工作台</span></div>
          <nav>
            {navItems.map((item) => (
              <button key={item.key} className={nav === item.key ? 'active' : ''} onClick={() => setNav(item.key)}>
                <item.icon size={21} stroke={1.7} /><span>{item.label}</span>
              </button>
            ))}
          </nav>
          <button className="sidebar-settings" onClick={() => setSettingsOpen(true)}>
            <IconSettings size={21} stroke={1.7} /><span>设置</span>
          </button>
        </aside>

        <div className="workspace">
          <header className="topbar">
            <div className="topbar-context">
              <div className="class-switcher" ref={classSwitcherRef}>
                <button className="class-switcher-trigger" type="button" aria-label="切换班级" aria-expanded={classMenuOpen} onClick={() => setClassMenuOpen((open) => !open)}>
                  <span>{currentClass?.data.name ?? '正在读取班级…'}</span><IconChevronDown size={17} />
                </button>
                {classMenuOpen && <div className="class-switcher-menu" role="menu">
                  <div className="class-switcher-heading"><strong>我的班级</strong><span>{classes.length} 个</span></div>
                  {classes.map((record) => <button key={record.id} className={record.id === currentClass?.id ? 'active' : ''} role="menuitemradio" aria-checked={record.id === currentClass?.id} onClick={() => void selectClass(record.id)}>
                    <span><strong>{record.data.name}</strong><small>{record.data.schoolYear} · {record.data.semester}</small></span>{record.id === currentClass?.id && <IconCheck size={18} />}
                  </button>)}
                  <button className="class-switcher-new" onClick={() => { setClassMenuOpen(false); setNewClassOpen(true); }}><IconPlus size={18} /><span>新建班级</span></button>
                </div>}
              </div>
              <span className={`sync-brief ${localWorkspace ? 'local' : syncState.status}`}>
                {localWorkspace ? <IconCloudOff size={16} /> : syncState.status === 'offline' ? <IconCloudOff size={16} /> : <IconCloud size={16} />}
                {localWorkspace ? '仅保存在本机' : syncState.message}
              </span>
            </div>
            <div className="top-actions">
              {!localWorkspace && <button className="icon-button" onClick={() => void engine.sync('手动同步')} aria-label="立即同步">
                <IconRefresh size={20} stroke={1.8} />
              </button>}
              <button className="icon-button mobile-settings" onClick={() => setSettingsOpen(true)} aria-label="设置">
                <IconSettings size={21} stroke={1.8} />
              </button>
            </div>
          </header>
          <main className="page-scroll">
            <Suspense fallback={<div className="page-content"><div className="skeleton-row" /><div className="skeleton-row" /></div>}><Page /></Suspense>
            <footer className="site-legal" aria-label="网站备案信息">
              <a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer">粤ICP备2026119715号</a>
              <span aria-hidden="true">·</span>
              <a href="./privacy.html" target="_blank" rel="noreferrer">隐私与数据说明</a>
            </footer>
          </main>
          <nav className="mobile-nav" aria-label="主导航">
            {navItems.map((item) => (
              <button key={item.key} className={nav === item.key ? 'active' : ''} onClick={() => setNav(item.key)}>
                <item.icon size={22} stroke={1.7} /><span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <aside className="desktop-status">
          <h2>{localWorkspace ? '本机状态' : '同步状态'}</h2>
          {localWorkspace ? <>
            <dl>
              <div><dt>数据位置</dt><dd>当前浏览器</dd></div>
              <div><dt>业务联网</dt><dd>不需要</dd></div>
              <div><dt>云端上传</dt><dd>未启用</dd></div>
              <div><dt>离线使用</dt><dd>已支持</dd></div>
            </dl>
            <button className="button secondary full" onClick={() => setSettingsOpen(true)}><IconSettings size={18} />备份与设置</button>
            <p className="status-note">程序更新只替换静态资源；学生数据和附件继续保存在本机。</p>
          </> : <>
            <dl>
              <div><dt>网络</dt><dd>{navigator.onLine ? '在线' : '离线'}</dd></div>
              <div><dt>待同步</dt><dd>{syncState.pending}</dd></div>
              <div><dt>失败</dt><dd>{syncState.failed}</dd></div>
              <div><dt>冲突</dt><dd>{syncState.conflicts}</dd></div>
              <div><dt>最后同步</dt><dd>{syncState.lastSyncAt ? new Date(syncState.lastSyncAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '尚未同步'}</dd></div>
            </dl>
            <button className="button secondary full" onClick={() => void engine.sync('手动同步')}><IconRefresh size={18} />立即同步</button>
          </>}
        </aside>

        <Suspense fallback={null}>{settingsOpen && <SettingsPage open={settingsOpen} onClose={() => setSettingsOpen(false)} />}</Suspense>
        <Modal open={newClassOpen} title="新建班级" onClose={() => setNewClassOpen(false)}><NewClassForm userId={userId} deviceId={deviceId} onCreated={(classId) => void selectClass(classId)} onClose={() => setNewClassOpen(false)} /></Modal>
        {toast && <div className={`toast ${toast.tone}`} role="status"><span>{toast.message}</span>{toast.action && <button onClick={toast.action.run}>{toast.action.label}</button>}</div>}
      </div>
    </AppContext.Provider>
  );
}
