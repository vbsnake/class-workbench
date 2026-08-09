import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const cwd = process.cwd();
const viteCli = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const outputDir = new URL('../test-results/visual-qa/', import.meta.url);
const port = process.env.VISUAL_QA_PORT || '4176';
const baseURL = `http://127.0.0.1:${port}`;
const preview = spawn(process.execPath, [viteCli, 'preview', '--host', '127.0.0.1', '--port', port, '--strictPort', '--configLoader', 'runner'], {
  cwd,
  stdio: ['ignore', 'inherit', 'inherit'],
  windowsHide: true
});

async function waitForPreview() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(baseURL);
      if (response.ok) return;
    } catch {
      // 服务仍在启动。
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('视觉检查预览服务启动超时');
}

async function openSample(page) {
  await page.goto(baseURL);
  await page.getByRole('heading', { name: '当前班级' }).waitFor();
  await page.getByRole('button', { name: '一键生成样板班级' }).click();
  await page.getByRole('heading', { name: /今天/ }).waitFor();
  await page.waitForTimeout(3_500);
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function captureReleaseSettings(page, prefix) {
  await page.getByRole('button', { name: '设置' }).first().click();
  const settings = page.getByRole('dialog', { name: '设置' });
  await settings.getByRole('button', { name: '备份与恢复' }).click();
  await settings.getByText('使用密码保护备份').click();
  await page.screenshot({ path: fileURLToPath(new URL(`${prefix}-backup-security.png`, outputDir)), fullPage: true });
  await settings.getByRole('button', { name: '安装与隐私' }).click();
  await page.screenshot({ path: fileURLToPath(new URL(`${prefix}-privacy-settings.png`, outputDir)), fullPage: true });
  await settings.getByRole('button', { name: '关闭' }).click();

  const privacyPage = await page.context().newPage();
  await privacyPage.goto(`${baseURL}/privacy.html`);
  await privacyPage.screenshot({ path: fileURLToPath(new URL(`${prefix}-privacy-page.png`, outputDir)), fullPage: true });
  await privacyPage.close();
}

async function captureV4Screens(page, prefix) {
  await page.getByRole('button', { name: '学生', exact: true }).first().click();
  await page.getByRole('heading', { name: '学生', exact: true }).waitFor();
  await page.getByRole('button', { name: /林星澈/ }).click();
  await page.getByRole('heading', { name: '统一时间线' }).waitFor();
  await page.screenshot({ path: fileURLToPath(new URL(`${prefix}-student-timeline-viewport.png`, outputDir)) });
  await page.screenshot({ path: fileURLToPath(new URL(`${prefix}-student-timeline.png`, outputDir)), fullPage: true });
  await page.getByRole('dialog', { name: '学生档案' }).getByRole('button', { name: '关闭' }).click();

  await page.getByRole('button', { name: '日常', exact: true }).first().click();
  await page.getByRole('heading', { name: '日常', exact: true }).waitFor();
  await page.getByRole('tab', { name: '班务', exact: true }).click();
  await page.locator('.classwork-hub').waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: fileURLToPath(new URL(`${prefix}-classwork.png`, outputDir)), fullPage: true });

  await page.getByRole('button', { name: '学生', exact: true }).first().click();
  await page.getByRole('heading', { name: '学生', exact: true }).waitFor();
  await page.getByRole('button', { name: '排座位' }).click();
  await page.getByRole('heading', { name: '智能排座' }).waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: fileURLToPath(new URL(`${prefix}-seating.png`, outputDir)), fullPage: true });
  await page.getByRole('button', { name: '编辑布局与范围' }).click();
  await page.screenshot({ path: fileURLToPath(new URL(`${prefix}-seating-layout-editor.png`, outputDir)), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  if (overflow) throw new Error(`${prefix} 新增页面发生横向页面溢出`);
}

await mkdir(outputDir, { recursive: true });
let browser;
try {
  await waitForPreview();
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge', headless: true });
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const desktopPage = await desktop.newPage();
  await openSample(desktopPage);
  await desktopPage.screenshot({ path: fileURLToPath(new URL('today-desktop.png', outputDir)), fullPage: true });
  await captureReleaseSettings(desktopPage, 'desktop');
  await desktopPage.getByRole('button', { name: '切换班级' }).click();
  await desktopPage.screenshot({ path: fileURLToPath(new URL('desktop-class-switcher.png', outputDir)) });
  await desktopPage.getByRole('button', { name: '切换班级' }).click();
  await captureV4Screens(desktopPage, 'desktop');
  await desktop.close();

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const mobilePage = await mobile.newPage();
  await openSample(mobilePage);
  const overflows = await mobilePage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  if (overflows) throw new Error('今日页在 390px 视口发生横向溢出');
  const heroTitleLines = await mobilePage.locator('.today-hero h1').evaluate((element) => {
    const styles = getComputedStyle(element);
    return Math.round(element.getBoundingClientRect().height / Number.parseFloat(styles.lineHeight));
  });
  if (heroTitleLines > 2) throw new Error(`今日页标题在 390px 视口超过两行：${heroTitleLines} 行`);
  await mobilePage.screenshot({ path: fileURLToPath(new URL('today-mobile.png', outputDir)) });
  await captureReleaseSettings(mobilePage, 'mobile');
  await mobilePage.getByRole('button', { name: '切换班级' }).click();
  await mobilePage.screenshot({ path: fileURLToPath(new URL('mobile-class-switcher.png', outputDir)) });
  await mobilePage.getByRole('button', { name: '切换班级' }).click();
  await mobilePage.getByRole('button', { name: '日常', exact: true }).first().click();
  await mobilePage.getByRole('heading', { name: '日常', exact: true }).waitFor();
  await mobilePage.waitForTimeout(250);
  await mobilePage.evaluate(() => window.scrollTo(0, 0));
  await mobilePage.screenshot({ path: fileURLToPath(new URL('daily-mobile.png', outputDir)) });
  await captureV4Screens(mobilePage, 'mobile');
  await mobile.close();
} finally {
  await browser?.close();
  preview.kill();
  if (preview.exitCode === null) {
    await new Promise((resolve) => {
      preview.once('exit', resolve);
      setTimeout(resolve, 2_000);
    });
  }
}
