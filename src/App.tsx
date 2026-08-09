import { useCallback, useEffect, useState } from 'react';
import { AccessGate } from './app/AccessGate';
import { AppShell } from './app/AppShell';
import { authService } from './cloud/authService';
import { cloudConfigured } from './cloud/supabaseClient';
import { seedDemo } from './demo/demoData';
import { clearCurrentDevice, currentDevice, initializeDevice, initializeLocalWorkspace, isLocalWorkspaceUser } from './security/localAccess';

interface AccessState {
  userId: string;
  email: string;
  deviceId: string;
}

export default function App() {
  const [access, setAccess] = useState<AccessState | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState('');
  const [gateKey, setGateKey] = useState(0);

  useEffect(() => {
    const theme = localStorage.getItem('class-workbench-theme') || 'system';
    document.documentElement.dataset.theme = theme;
    void (async () => {
      try {
        if (cloudConfigured) {
          const session = await authService.session();
          if (session?.user) {
            const previousDevice = await currentDevice();
            if (previousDevice?.userId === session.user.id && previousDevice.revokedAt) {
              await authService.signOut();
              return;
            }
            const device = await initializeDevice(session.user.id);
            setAccess({ userId: session.user.id, email: session.user.email ?? '已登录账号', deviceId: device.id });
            return;
          }
        }
        const device = await currentDevice();
        if (device && isLocalWorkspaceUser(device.userId) && !device.pinHash && !device.revokedAt) {
          setAccess({ userId: device.userId, email: '本机工作台', deviceId: device.id });
        } else if (!device) {
          const localDevice = await initializeLocalWorkspace();
          setAccess({ userId: localDevice.userId, email: '本机工作台', deviceId: localDevice.id });
        }
      } catch (cause) {
        setBootError(cause instanceof Error ? cause.message : '浏览器没有成功打开本地数据库');
      } finally {
        setBooting(false);
      }
    })();
  }, []);

  const grant = useCallback(async (result: AccessState) => {
    setAccess(result);
    if (result.userId === 'local-demo-user') await seedDemo(result.userId, result.deviceId);
  }, []);

  async function logout(clearLocal: boolean) {
    if (cloudConfigured && access && !isLocalWorkspaceUser(access.userId)) await authService.signOut();
    if (clearLocal) await clearCurrentDevice();
    setAccess(null);
    setGateKey((value) => value + 1);
  }

  if (booting) return <div className="boot-screen"><div className="brand-mark">班</div><p>正在打开本地数据库…</p></div>;
  if (bootError) return <div className="boot-screen boot-error"><div className="brand-mark">班</div><h1>本地数据库没有打开</h1><p>{bootError}</p><button className="button primary" onClick={() => location.reload()}>重新加载</button></div>;
  if (!access) return <AccessGate key={gateKey} onAccess={(result) => void grant(result)} />;
  return <AppShell {...access} onLock={() => { setAccess(null); setGateKey((value) => value + 1); }} onLogout={logout} />;
}
