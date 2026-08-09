import { useEffect, useState, type FormEvent } from 'react';
import { IconCloudOff, IconLock, IconSchool } from '@tabler/icons-react';
import { authService } from '../cloud/authService';
import { cloudConfigured } from '../cloud/supabaseClient';
import { checkLocalPin, currentDevice, initializeDevice, initializeLocalWorkspace, isLocalWorkspaceUser } from '../security/localAccess';
import { Field, FormActions, TextInput } from '../ui/Form';

type AccessResult = { userId: string; email: string; deviceId: string };

export function AccessGate({ onAccess }: { onAccess: (result: AccessResult) => void }) {
  const [mode, setMode] = useState<'local' | 'login' | 'register' | 'reset' | 'pin'>('local');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [deviceId, setDeviceId] = useState<string | null>(null);

  useEffect(() => {
    void currentDevice().then((device) => {
      if (device?.pinHash && device.offlineInitialized && !device.revokedAt) {
        setMode('pin');
        setDeviceId(device.id);
        setEmail(isLocalWorkspaceUser(device.userId) ? '本机工作台' : '已初始化账号');
      }
    });
  }, [onAccess]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (mode === 'pin') {
        if (!(await checkLocalPin(pin))) throw new Error('PIN 不正确');
        const device = await currentDevice();
        if (!device) throw new Error('本机数据尚未初始化');
        onAccess({ userId: device.userId, email, deviceId: device.id });
      } else if (mode === 'reset') {
        await authService.resetPassword(email);
        setNotice('重置邮件已发送，请检查邮箱。');
      } else {
        if (password.length < 8) throw new Error('密码至少需要 8 位');
        const result = mode === 'register'
          ? await authService.signUp(email, password)
          : await authService.signIn(email, password);
        if (!result.user) {
          setNotice('请先完成邮箱验证，再返回登录。');
          return;
        }
        const device = await initializeDevice(result.user.id);
        onAccess({ userId: result.user.id, email: result.user.email ?? email, deviceId: device.id });
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  async function enterDemo() {
    setError('');
    setBusy(true);
    try {
      const device = await initializeLocalWorkspace();
      onAccess({ userId: device.userId, email: '本机工作台', deviceId: device.id });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '无法初始化本机工作台');
      setBusy(false);
    }
  }

  return (
    <main className="access-page">
      <section className="access-intro">
        <div className="brand-mark"><IconSchool size={30} stroke={1.7} /></div>
        <div>
          <p className="product-name">班级工作台</p>
          <h1>先保存到本机，再从容同步。</h1>
          <p>待办、学生、日常记录、留痕和成绩，在网络不稳定时仍可正常使用。</p>
        </div>
        <div className="access-promise">
          <span><IconCloudOff size={18} /> 离线可读写</span>
          <span><IconLock size={18} /> PIN 仅在本机校验</span>
        </div>
      </section>

      <section className="access-panel">
        <div>
          <h2>{mode === 'pin' ? '离线解锁' : mode === 'local' ? '直接进入工作台' : mode === 'register' ? '创建云端账号' : mode === 'reset' ? '找回密码' : '云端账号登录'}</h2>
          <p className="muted">
            {mode === 'pin'
              ? '当前设备已有完整本地数据，无网也能进入。'
              : mode === 'local'
                ? '无需注册，不依赖境外服务。数据先保存在这台设备上。'
              : cloudConfigured
                ? '首次登录和跨设备同步需要网络。'
                : '当前未配置云端账号服务，请使用本机工作台。'}
          </p>
        </div>
        {mode === 'local' ? (
          <div className="stack-form local-entry">
            <div className="local-entry-card">
              <strong>中国大陆网络可直接使用</strong>
              <p>学生名单、成绩、留痕和导出均在本机处理。以后可设置 PIN，无网也能解锁。</p>
            </div>
            {error && <p className="field-error">{error}</p>}
            <button className="button primary full" type="button" onClick={() => void enterDemo()} disabled={busy}>
              {busy ? '正在建立本机工作台…' : '直接进入本机工作台'}
            </button>
            {cloudConfigured && <button className="button secondary full" type="button" onClick={() => setMode('login')}>使用云端账号</button>}
          </div>
        ) : <form onSubmit={submit} className="stack-form">
          {mode === 'pin' ? (
            <Field label="本地 PIN" error={error}>
              <TextInput
                inputMode="numeric"
                type="password"
                autoComplete="off"
                minLength={4}
                maxLength={8}
                value={pin}
                onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))}
                autoFocus
              />
            </Field>
          ) : (
            <>
              <Field label="邮箱">
                <TextInput type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
              </Field>
              {mode !== 'reset' && (
                <Field label="密码" hint="至少 8 位，建议混合字母、数字和符号。" error={error}>
                  <TextInput type="password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} />
                </Field>
              )}
              {mode === 'reset' && error && <p className="field-error">{error}</p>}
            </>
          )}
          {notice && <p className="success-notice">{notice}</p>}
          <FormActions>
            <button className="button primary" disabled={busy || (!cloudConfigured && mode !== 'pin')} type="submit">
              {busy ? '处理中…' : mode === 'pin' ? '解锁' : mode === 'register' ? '注册' : mode === 'reset' ? '发送重置邮件' : '登录'}
            </button>
          </FormActions>
        </form>}

        {mode !== 'pin' && mode !== 'local' && (
          <div className="access-links">
            <button type="button" onClick={() => setMode(mode === 'register' ? 'login' : 'register')}>
              {mode === 'register' ? '已有账号，去登录' : '创建账号'}
            </button>
            <button type="button" onClick={() => setMode(mode === 'reset' ? 'login' : 'reset')}>
              {mode === 'reset' ? '返回登录' : '忘记密码'}
            </button>
            <button type="button" onClick={() => setMode('local')}>返回本机工作台</button>
          </div>
        )}
        {!cloudConfigured && mode !== 'pin' && mode !== 'local' && <button className="button secondary full" type="button" onClick={() => setMode('local')}>使用本机工作台</button>}
        {deviceId && <span className="sr-only">设备 {deviceId}</span>}
      </section>
    </main>
  );
}
