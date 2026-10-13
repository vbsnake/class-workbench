import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import * as XLSX from 'xlsx';

type Matrix = Array<Array<string | number>>;
const examName = '身份匹配回归考试';
const standardRoster: Matrix = [
  ['姓名', '学号'],
  ['张三', '001'],
  ['李四', '002'],
  ['王五', '003']
];

function xlsxFile(name: string, rows: Matrix) {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), '数据');
  return {
    name,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer
  };
}

async function openExams(page: Page) {
  await page.getByRole('button', { name: '学生', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: '学生', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '考试与成绩' }).click();
}

async function prepareExam(page: Page, roster: Matrix = standardRoster) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '当前班级' })).toBeVisible();
  await page.getByLabel('班级名称').fill('成绩匹配测试班');
  await page.getByRole('button', { name: '创建并进入工作台' }).click();
  await expect(page.getByRole('heading', { name: '今天' })).toBeVisible();
  await page.getByRole('button', { name: '学生', exact: true }).first().click();
  await page.getByRole('button', { name: /导入 Excel 名单/ }).click();
  const rosterDialog = page.getByRole('dialog', { name: '导入学生名单', exact: true });
  await rosterDialog.locator('input[type="file"]').setInputFiles(xlsxFile('虚构学生名单.xlsx', roster));
  await expect(rosterDialog.getByRole('button', { name: '确认合并' })).toBeEnabled();
  await rosterDialog.getByRole('button', { name: '确认合并' }).click();
  await expect(rosterDialog).not.toBeVisible();
  await expect(page.locator('.student-page-heading p')).toContainText(`${roster.length - 1} 名学生`);
  await page.getByRole('button', { name: '考试与成绩' }).click();
  await page.getByRole('button', { name: '新增考试' }).click();
  await page.getByLabel('考试名称').fill(examName);
  await page.getByRole('button', { name: '保存并继续' }).click();
  await expect(page.getByRole('heading', { name: examName, exact: true })).toBeVisible();
}

async function previewScores(page: Page, fileName: string, rows: Matrix) {
  await page.getByRole('button', { name: '导入成绩', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: `确认导入成绩 · ${examName}`, exact: true });
  await dialog.locator('input[type="file"]').setInputFiles(xlsxFile(fileName, rows));
  await expect(dialog.locator('.import-file-card strong')).toHaveText(fileName);
  return dialog;
}

async function expectCounts(dialog: Locator, valid: number, invalid: number) {
  await expect(dialog.locator('.import-summary-grid > div').filter({ hasText: '有效记录' }).locator('strong')).toHaveText(String(valid));
  await expect(dialog.locator('.import-summary-grid > div').filter({ hasText: '错误/未匹配' }).locator('strong')).toHaveText(String(invalid));
  await expect(dialog.locator('.import-preview tbody tr')).toHaveCount(valid + invalid);
  if (valid) await expect(dialog.getByRole('button', { name: '确认导入', exact: true })).toBeEnabled();
  else await expect(dialog.getByRole('button', { name: '确认导入', exact: true })).toBeDisabled();
}

test('有效行与姓名学号冲突行混合导入后，刷新和导出均不会把成绩记给冲突学生', async ({ page }, testInfo) => {
  await prepareExam(page);
  const dialog = await previewScores(page, '混合有效和冲突.xlsx', [
    ['姓名', '学号', '语文'],
    ['王五', '003', 88],
    ['张三', '002', 99]
  ]);
  await expectCounts(dialog, 1, 1);
  const rows = dialog.locator('.import-preview tbody tr');
  await expect(rows.nth(0).locator('td').nth(6)).toHaveText('通过');
  await expect(rows.nth(1).locator('td').nth(1)).toHaveText('张三');
  await expect(rows.nth(1).locator('td').nth(6)).toContainText('姓名与');
  await expect(rows.nth(1).locator('td').nth(6)).toContainText('不一致');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('score-identity-conflict.png'), fullPage: true });
  await dialog.getByRole('button', { name: '确认导入', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.exam-metrics > div').filter({ hasText: '参考人数' }).locator('strong')).toHaveText('1');

  await page.reload();
  await openExams(page);
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: '全班进退表', exact: true }).click();
  const download = await downloadEvent;
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();
  const workbook = XLSX.read(await readFile(downloadPath!), { type: 'buffer' });
  const details = XLSX.utils.sheet_to_json(workbook.Sheets['学生历次明细']);
  expect(details).toEqual([
    expect.objectContaining({ 考试: examName, 姓名: '王五', 学号: '003', 科目: '语文', 原始分: 88 })
  ]);
  const totals = XLSX.utils.sheet_to_json(workbook.Sheets['全班横向对比'], { defval: '' });
  expect(totals).toHaveLength(3);
  expect(totals).toContainEqual(expect.objectContaining({ 姓名: '张三', [`${examName}总分`]: '' }));
  expect(totals).toContainEqual(expect.objectContaining({ 姓名: '李四', [`${examName}总分`]: '' }));
  expect(totals).toContainEqual(expect.objectContaining({ 姓名: '王五', [`${examName}总分`]: 88 }));
});

test('同时存在考号和学号时始终按学号匹配，其他身份列不生成科目', async ({ page }) => {
  await prepareExam(page);
  const scenarios: Array<{ name: string; rows: Matrix }> = [
    { name: '考号在学号前.xlsx', rows: [['考号', '姓名', '学号', '语文', '数学'], ['E001', '张三', '001', 91, 82]] },
    { name: '学号在考号前.xlsx', rows: [['姓名', '学号', '考号', '准考证号', '语文', '数学'], ['张三', '001', 'E001', 'Z001', 91, 82]] }
  ];
  for (const scenario of scenarios) {
    await test.step(scenario.name, async () => {
      const dialog = await previewScores(page, scenario.name, scenario.rows);
      await expectCounts(dialog, 2, 0);
      const rows = dialog.locator('.import-preview tbody tr');
      await expect(rows.locator('td:nth-child(4)')).toHaveText(['语文', '数学']);
      await expect(rows.locator('td:nth-child(3)')).toHaveText(['001', '001']);
      await expect(rows.locator('td:nth-child(7)')).toHaveText(['通过', '通过']);
      await dialog.getByRole('button', { name: '取消', exact: true }).click();
      await expect(dialog).not.toBeVisible();
    });
  }
});

test('姓名匹配忽略两侧和中间空白，但规范化后重名必须拒绝', async ({ page }) => {
  await prepareExam(page, [
    ['姓名', '学号'], ['张三', '001'], ['李 四', '002'], ['赵六', '006'], ['赵 六', '007'], ['孙八', '']
  ]);
  const dialog = await previewScores(page, '姓名空白与重名.xlsx', [
    ['姓名', '语文'], [' 张\u3000三 ', 90], ['李四', 91], ['赵六', 92], ['孙八', 93]
  ]);
  await expectCounts(dialog, 3, 1);
  const rows = dialog.locator('.import-preview tbody tr');
  await expect(rows.nth(0).locator('td').nth(6)).toHaveText('通过');
  await expect(rows.nth(1).locator('td').nth(6)).toHaveText('通过');
  await expect(rows.nth(2).locator('td').nth(6)).toContainText('姓名有重名（忽略空格后）');
  await expect(rows.nth(3).locator('td').nth(6)).toHaveText('通过');
});

test('号码不匹配不会自动按姓名导入，并显示前导零、名单缺号及不同号码的原因', async ({ page }) => {
  await prepareExam(page, [
    ['姓名', '学号'], ['张三', '001'], ['李四', '002'], ['孙八', '']
  ]);
  const dialog = await previewScores(page, '号码不匹配.xlsx', [
    ['姓名', '学号', '语文'], ['张三', 1, 91], ['李四', 'E002', 92], ['孙八', '808', 93]
  ]);
  await expectCounts(dialog, 0, 3);
  const rows = dialog.locator('.import-preview tbody tr');
  await expect(rows.nth(0).locator('td').nth(6)).toContainText('前导零不同');
  await expect(rows.nth(1).locator('td').nth(6)).toContainText('不一致');
  await expect(rows.nth(2).locator('td').nth(6)).toContainText('同名学生在名单中未填写学号');
});
