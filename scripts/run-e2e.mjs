import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = process.cwd();
const viteCli = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const playwrightCli = fileURLToPath(new URL('../node_modules/@playwright/test/cli.js', import.meta.url));
const port = process.env.E2E_PORT || '4175';
const baseURL = `http://127.0.0.1:${port}`;

const preview = spawn(process.execPath, [viteCli, 'preview', '--host', '127.0.0.1', '--port', port, '--strictPort', '--configLoader', 'runner'], {
  cwd,
  stdio: ['ignore', 'inherit', 'inherit'],
  windowsHide: true
});

async function waitForPreview() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (preview.exitCode !== null) throw new Error(`预览服务提前退出，代码 ${preview.exitCode}`);
    try {
      const response = await fetch(baseURL);
      if (response.ok) return;
    } catch {
      // 服务仍在启动。
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('预览服务启动超时');
}

try {
  await waitForPreview();
  const test = spawn(process.execPath, [playwrightCli, 'test', ...process.argv.slice(2)], {
    cwd,
    stdio: 'inherit',
    windowsHide: true,
    env: { ...process.env, PW_SKIP_SERVER: '1', E2E_BASE_URL: baseURL, E2E_PORT: port }
  });
  const code = await new Promise((resolve, reject) => {
    test.once('error', reject);
    test.once('exit', (exitCode) => resolve(exitCode ?? 1));
  });
  process.exitCode = code;
} finally {
  preview.kill();
  if (preview.exitCode === null) {
    await new Promise((resolve) => {
      preview.once('exit', resolve);
      setTimeout(resolve, 2_000);
    });
  }
}
