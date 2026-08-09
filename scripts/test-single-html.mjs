import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const rootDir = fileURLToPath(new URL('../', import.meta.url));
const packageJson = JSON.parse(await readFile(path.join(rootDir, 'package.json'), 'utf8'));
const htmlPath = path.join(rootDir, 'dist', `class-workbench-v${packageJson.version}-offline.html`);
await access(htmlPath);

async function launchBrowser() {
  const requested = process.env.PLAYWRIGHT_CHANNEL;
  const channels = [...new Set([requested, 'msedge', 'chrome', undefined])];
  let lastError;
  for (const channel of channels) {
    try {
      return await chromium.launch({ headless: true, ...(channel ? { channel } : {}) });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

const browser = await launchBrowser();
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const externalRequests = [];
const pageErrors = [];

context.on('request', (request) => {
  if (/^https?:/i.test(request.url())) externalRequests.push(request.url());
});
await context.route(/^https?:/i, (route) => route.abort());

const page = await context.newPage();
page.on('pageerror', (error) => pageErrors.push(error.message));

try {
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: '当前班级' }).waitFor({ state: 'visible', timeout: 30_000 });
  const runtime = await page.evaluate(() => ({
    protocol: location.protocol,
    distribution: document.documentElement.dataset.distribution,
    indexedDB: typeof indexedDB !== 'undefined'
  }));
  assert.deepEqual(runtime, { protocol: 'file:', distribution: 'single-html', indexedDB: true });

  await page.getByLabel('班级名称').fill('单文件离线测试班');
  await page.getByRole('button', { name: '创建并进入工作台' }).click();
  await page.getByRole('heading', { name: '今天' }).waitFor({ state: 'visible' });

  await page.getByRole('button', { name: '学生', exact: true }).first().click();
  await page.getByRole('heading', { name: '学生', exact: true }).waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '添加学生' }).first().click();
  const editor = page.getByRole('dialog', { name: '添加学生' });
  await editor.getByLabel('姓名（必填）').fill('离线测试学生');
  await editor.getByLabel('学号').fill('HTML001');
  await editor.locator('input[type="file"][accept="image/*"]').setInputFiles({
    name: 'avatar.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZpWQAAAAASUVORK5CYII=', 'base64')
  });
  await editor.getByRole('button', { name: '保存档案' }).click();
  await page.getByText('离线测试学生', { exact: true }).waitFor({ state: 'visible' });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: '切换班级' }).waitFor({ state: 'visible', timeout: 30_000 });
  assert.match(await page.getByRole('button', { name: '切换班级' }).innerText(), /单文件离线测试班/);
  await page.getByRole('button', { name: '学生', exact: true }).first().click();
  await page.getByText('离线测试学生', { exact: true }).waitFor({ state: 'visible' });

  await page.getByRole('button', { name: '设置' }).first().click();
  const settings = page.getByRole('dialog', { name: '设置' });
  await settings.getByRole('button', { name: '备份与恢复' }).click();
  const preflight = settings.locator('.backup-preflight');
  await preflight.waitFor({ state: 'visible' });
  assert.equal(await preflight.locator('div').filter({ hasText: '缺少本机内容' }).getByText('0', { exact: true }).count(), 1);

  const downloadEvent = page.waitForEvent('download');
  await settings.getByRole('button', { name: '导出 .cwbak 完整备份' }).click();
  const download = await downloadEvent;
  const backupPath = await download.path();
  assert.ok(backupPath);
  assert.match(download.suggestedFilename(), /\.cwbak$/);

  await settings.getByLabel('选择 .cwbak').setInputFiles(backupPath);
  await settings.getByRole('button', { name: '校验并预览' }).click();
  await settings.getByText(/备份时间：.*格式 v3/).waitFor({ state: 'visible' });
  await settings.getByRole('button', { name: '合并恢复' }).click();
  await settings.getByText(/恢复完成：写入/).waitFor({ state: 'visible' });

  assert.deepEqual(externalRequests, [], `单文件发起了外部请求：${externalRequests.join(', ')}`);
  assert.deepEqual(pageErrors, [], `页面异常：${pageErrors.join('; ')}`);
  console.log('Single HTML QA passed: file:// launch, offline, IndexedDB reload, attachment, backup and restore.');
} finally {
  await context.close();
  await browser.close();
}
