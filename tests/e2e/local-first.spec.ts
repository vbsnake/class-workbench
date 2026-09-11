import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import * as XLSX from 'xlsx';

async function enterWorkspace(page: Page, className = '高一2班') {
  await page.goto('/');
  const setup = page.getByRole('heading', { name: '当前班级' });
  await expect(setup).toBeVisible();
  await page.getByLabel('班级名称').fill(className);
  await page.getByRole('button', { name: '创建并进入工作台' }).click();
  await expect(page.getByRole('heading', { name: '今天' })).toBeVisible();
}

async function openStudents(page: Page) {
  await page.getByRole('button', { name: '学生', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: '学生', exact: true })).toBeVisible();
}

async function importRoster(page: Page) {
  const emptyImport = page.getByRole('button', { name: /导入 Excel 名单/ });
  if (await emptyImport.isVisible()) await emptyImport.click();
  else {
    await page.getByRole('button', { name: '全部工具' }).click();
    await page.getByRole('button', { name: /导入名单.*Excel/ }).click();
  }
  await page.locator('input[type="file"][accept=".xlsx,.xls,.csv"]').setInputFiles({
    name: '高一2班名单.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('\ufeff姓名,学号,住校/走读,班级角色\n张三,2026001,住校,班长\n李四,2026002,走读,\n王五,2026003,住校,', 'utf8')
  });
  await expect(page.getByText('合并后')).toBeVisible();
  await page.getByRole('button', { name: '确认合并' }).click();
  await expect(page.getByText('3 名学生')).toBeVisible();
}

test('量化积分支持十分之一分，按学生导出期间统计和累计且刷新后保留', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(10_000);
  await enterWorkspace(page);
  await openStudents(page);
  await importRoster(page);
  await page.getByRole('button', { name: '日常', exact: true }).first().click();
  await page.getByRole('tab', { name: '量化积分', exact: true }).click();

  async function addPoints(reason: string, amount: string, date: string, names = ['张三'], subtract = false) {
    await page.getByRole('button', { name: '新增', exact: true }).click();
    const form = page.getByRole('dialog', { name: '新增积分记录' });
    for (const name of names) await form.getByText(name, { exact: true }).click();
    await form.getByLabel('积分项目').fill(reason);
    await form.getByLabel('发生时间').fill(date);
    await form.getByRole('combobox', { name: /类型/ }).selectOption(subtract ? 'subtract' : 'add');
    const input = form.getByLabel('分值');
    if (reason === '小数一') {
      for (const invalid of ['0', '-0.1', '0.11']) {
        await input.fill(invalid);
        expect(await input.evaluate((element: HTMLInputElement) => element.checkValidity())).toBe(false);
      }
    }
    await input.fill(amount);
    expect(await input.evaluate((element: HTMLInputElement) => element.checkValidity())).toBe(true);
    if (reason === '小数一') await page.screenshot({ path: testInfo.outputPath('points-form.png'), fullPage: true });
    await form.getByRole('button', { name: '保存', exact: true }).click();
    await expect(form).not.toBeVisible();
  }
  await addPoints('小数一', '0.1', '2026-09-01T00:00', ['张三', '李四']);
  await addPoints('小数二', '0.2', '2026-09-11T23:59');
  await openStudents(page);
  await page.getByText('张三', { exact: true }).first().click();
  const profile = page.getByRole('dialog', { name: '学生档案', exact: true });
  await expect(profile.locator('.profile-metrics > div').filter({ hasText: '积分' }).locator('strong')).toHaveText('+0.3');
  await profile.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: '日常', exact: true }).first().click();
  await page.getByRole('tab', { name: '量化积分', exact: true }).click();
  await addPoints('期初积分', '2', '2026-08-31T23:59');
  await addPoints('小数扣分', '0.9', '2026-09-05T08:00', ['张三', '李四'], true);
  await addPoints('待删除积分', '9', '2026-09-06T08:00');
  await addPoints('截止日后积分', '100', '2026-09-12T00:00');
  await page.getByRole('button', { name: '筛选', exact: true }).click();
  await page.getByLabel('开始日期').fill('2026-09-01');
  await page.getByLabel('结束日期').fill('2026-09-11');
  const deletedRow = page.locator('.daily-record').filter({ hasText: '待删除积分' });
  await deletedRow.getByRole('button').click();
  await expect(deletedRow).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: '日常', exact: true }).first().click();
  await page.getByRole('tab', { name: '量化积分', exact: true }).click();
  await page.getByRole('button', { name: '筛选', exact: true }).click();
  await page.getByLabel('开始日期').fill('2026-09-01');
  await page.getByLabel('结束日期').fill('2026-09-11');
  await expect(page.locator('.daily-record').filter({ hasText: '小数扣分' }).locator('.points-value')).toHaveText('-0.9');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('points-summary.png'), fullPage: true });

  async function exportPoints() {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Excel', exact: true }).click();
    const file = await download;
    expect(file.suggestedFilename()).toContain('量化积分统计表-');
    return XLSX.read(await readFile((await file.path())!), { type: 'buffer' });
  }
  const book = await exportPoints();
  expect(book.SheetNames).toEqual(['学生汇总', '积分明细']);
  const rows = XLSX.utils.sheet_to_json(book.Sheets['学生汇总']);
  expect(rows).toHaveLength(3);
  expect(rows).toContainEqual(expect.objectContaining({ 姓名: '张三', 学号: '2026001', 加分次数: 2, 扣分次数: 1,
    加分合计: 0.3, 扣分合计: 0.9, 期间净得分: -0.6, 截至结束日期累计总分: 1.4 }));
  expect(rows).toContainEqual(expect.objectContaining({ 姓名: '李四', 加分次数: 1, 扣分次数: 1, 期间净得分: -0.8 }));
  expect(rows).toContainEqual(expect.objectContaining({ 姓名: '王五', 加分次数: 0, 扣分次数: 0, 截至结束日期累计总分: 0 }));
  expect(XLSX.utils.sheet_to_json(book.Sheets['积分明细'])).toHaveLength(5);
  expect(book.Sheets['学生汇总']['E2'].t).toBe('n');
  await page.getByRole('combobox', { name: /学生/ }).selectOption({ label: '李四' });
  const filteredBook = await exportPoints();
  expect(XLSX.utils.sheet_to_json(filteredBook.Sheets['学生汇总'])).toEqual([
    expect.objectContaining({ 姓名: '李四', 截至结束日期累计总分: -0.8 })
  ]);
  expect(XLSX.utils.sheet_to_json(filteredBook.Sheets['积分明细'])).toHaveLength(2);
  await page.getByLabel('开始日期').fill('2026-09-12');
  await page.getByRole('button', { name: 'Excel', exact: true }).click();
  await expect(page.getByText('请选择有效的起止日期，开始日期不能晚于结束日期')).toBeVisible();
});

test('首次打开无需账号即可直接建立本机工作台', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '当前班级' })).toBeVisible();
  await expect(page.getByText('班级信息只写入当前设备')).toBeVisible();
  await page.getByLabel('班级名称').fill('测试班级');
  await page.getByRole('button', { name: '创建并进入工作台' }).click();
  await expect(page.getByText('测试班级').first()).toBeVisible();
});

test('多班级可从左上角切换且学生、待办分别隔离并记住当前班级', async ({ page }) => {
  await enterWorkspace(page, '高一（1）班');
  await page.getByLabel('新增待办').fill('一班专属待办');
  await page.getByRole('button', { name: '直接添加' }).click();
  await expect(page.getByText('一班专属待办')).toBeVisible();
  await openStudents(page);
  await page.getByRole('button', { name: '添加学生' }).first().click();
  await page.getByLabel('姓名（必填）').fill('一班学生');
  await page.getByLabel('学号').fill('A001');
  await page.getByRole('button', { name: '保存档案' }).click();
  await expect(page.getByText('一班学生', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: '切换班级' }).click();
  await page.getByRole('button', { name: '新建班级' }).click();
  const createClass = page.getByRole('dialog', { name: '新建班级' });
  await createClass.getByLabel('班级名称').fill('高一（2）班');
  await createClass.getByRole('button', { name: '创建并切换' }).click();
  await expect(page.getByRole('button', { name: '切换班级' })).toContainText('高一（2）班');
  await expect(page.getByText('一班学生', { exact: true })).toHaveCount(0);
  await expect(page.getByText('0 名学生')).toBeVisible();
  await page.getByRole('button', { name: '添加学生' }).first().click();
  await page.getByLabel('姓名（必填）').fill('二班学生');
  await page.getByLabel('学号').fill('B001');
  await page.getByRole('button', { name: '保存档案' }).click();
  await page.getByRole('button', { name: '今日', exact: true }).first().click();
  await expect(page.getByText('一班专属待办')).toHaveCount(0);
  await page.getByLabel('新增待办').fill('二班专属待办');
  await page.getByRole('button', { name: '直接添加' }).click();

  await page.getByRole('button', { name: '切换班级' }).click();
  await page.getByRole('menuitemradio', { name: /高一（1）班/ }).click();
  await expect(page.getByText('一班专属待办')).toBeVisible();
  await expect(page.getByText('二班专属待办')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: '切换班级' })).toContainText('高一（1）班');
  await openStudents(page);
  await expect(page.getByText('一班学生', { exact: true })).toBeVisible();
  await expect(page.getByText('二班学生', { exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: '切换班级' }).click();
  await page.getByRole('menuitemradio', { name: /高一（2）班/ }).click();
  await expect(page.getByText('二班学生', { exact: true })).toBeVisible();
  await expect(page.getByText('一班学生', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('一键样板班级会生成完整虚构学生和考试数据', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '一键生成样板班级' }).click();
  await expect(page.getByText('高一（7）班').first()).toBeVisible();
  await openStudents(page);
  await expect(page.getByText('54 名学生')).toBeVisible();
  await page.getByRole('button', { name: '考试与成绩' }).click();
  await expect(page.getByText('九月月考', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '十月阶段检测' })).toBeVisible();
});

test('分组管理支持将52名学生均分为13组并保存', async ({ page }) => {
  await enterWorkspace(page);
  await openStudents(page);
  await page.getByRole('button', { name: /导入 Excel 名单/ }).click();
  const rows = Array.from({ length: 52 }, (_, index) => `测试学生${String(index + 1).padStart(2, '0')},${2026100 + index},走读`).join('\n');
  await page.locator('input[type="file"][accept=".xlsx,.xls,.csv"]').setInputFiles({
    name: '52人分组名单.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(`\ufeff姓名,学号,住校/走读\n${rows}`, 'utf8')
  });
  await expect(page.getByText('合并后')).toBeVisible();
  await page.getByRole('button', { name: '确认合并' }).click();
  await expect(page.getByText('52 名学生')).toBeVisible();

  await page.getByRole('button', { name: '分组管理' }).click();
  const groupCount = page.getByLabel('小组数量');
  await groupCount.fill('13');
  await expect(groupCount).toHaveValue('13');
  await page.getByRole('button', { name: '按姓名均分' }).click();
  await expect(page.locator('.group-column')).toHaveCount(13);
  for (let index = 0; index < 13; index += 1) {
    const group = page.locator('.group-column').nth(index);
    await expect(group.locator('header strong')).toHaveText(`${index + 1}组`);
    await expect(group.locator('header span')).toHaveText('4 人');
  }
  const firstGroupSelect = page.locator('.tool-student-row select').first();
  await expect(firstGroupSelect.locator('option')).toHaveCount(13);
  await expect(firstGroupSelect.locator('option').last()).toHaveText('13组');
  await page.getByRole('button', { name: '保存方案' }).click();
  await expect(page.getByText('分组方案已保存到本机')).toBeVisible();

  await page.reload();
  await openStudents(page);
  await page.getByRole('button', { name: '分组管理' }).click();
  await expect(page.getByLabel('小组数量')).toHaveValue('13');
  await expect(page.locator('.group-column')).toHaveCount(13);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('今日页可本机整理中文待办并预览导入课表', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '一键生成样板班级' }).click();
  await expect(page.getByText('期中考试')).toBeVisible();
  await expect(page.getByText(/自动应用单双周与临时调整/)).toBeVisible();
  await page.getByLabel('新增待办').fill('明天下午3点联系林星澈家长，务必确认返校');
  await page.getByRole('button', { name: '智能整理' }).click();
  const review = page.getByRole('dialog', { name: '确认智能整理结果' });
  await expect(review.getByText('林星澈', { exact: true })).toBeVisible();
  await expect(review.getByLabel('优先级')).toHaveValue('high');
  await review.getByRole('button', { name: '确认保存' }).click();
  await expect(page.getByText(/联系林星澈家长/).first()).toBeVisible();
  await page.getByRole('button', { name: '课务管理' }).click();
  const manager = page.getByRole('dialog', { name: '课务管理' });
  await manager.getByRole('button', { name: 'Excel 导入' }).click();
  await manager.locator('input[type="file"]').setInputFiles('tests/fixtures/schedule.csv');
  await expect(manager.getByText('班会', { exact: true })).toBeVisible();
  await manager.getByRole('button', { name: '确认导入 3 节' }).click();
  await expect(manager.getByText('语文', { exact: true }).first()).toBeVisible();
});

test('请假可编辑学生、显示起止时间、续假并销假，且保留凭证与月度三表', async ({ page }) => {
  await enterWorkspace(page);
  await openStudents(page);
  await importRoster(page);
  await page.getByRole('button', { name: '日常', exact: true }).first().click();
  await page.getByRole('button', { name: '新增', exact: true }).click();
  await page.getByRole('dialog').getByText('张三', { exact: true }).click();
  await page.getByRole('dialog').getByLabel('原因').fill('身体不适');
  await page.getByRole('dialog').getByLabel('请假时段').selectOption('上午');
  await page.getByRole('dialog').getByLabel('谁来接').fill('母亲');
  await page.getByRole('dialog').locator('input[type="file"][accept="image/*"]').setInputFiles({ name: '请假条.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('leave-proof') });
  await page.getByRole('dialog').getByLabel('预计缺课节数').fill('3');
  await page.getByRole('dialog').getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByText(/上午 · 母亲接 · 1张凭证/)).toBeVisible();
  await page.getByRole('button', { name: '编辑张三的请假记录' }).click();
  const editor = page.getByRole('dialog', { name: '编辑请假记录' });
  await editor.getByText('张三', { exact: true }).click();
  await editor.getByText('李四', { exact: true }).click();
  await editor.getByLabel('原因').fill('复诊观察');
  await editor.getByRole('button', { name: '保存修改' }).click();
  await expect(page.locator('.leave-record-card').getByRole('heading', { name: '李四' })).toBeVisible();
  await expect(page.getByText(/上午 · 母亲接 · 1张凭证/)).toBeVisible();
  await expect(page.getByText('请假时间', { exact: true })).toBeVisible();
  await expect(page.getByText(/当前预计返校/)).toBeVisible();
  await page.getByRole('button', { name: '续假', exact: true }).click();
  const extension = page.getByRole('dialog', { name: '续假' });
  const extendedReturnAt = await page.evaluate(() => {
    const date = new Date();
    date.setDate(date.getDate() + 1);
    date.setHours(8, 0, 0, 0);
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T08:00`;
  });
  await extension.getByLabel('新的预计返校时间').fill(extendedReturnAt);
  await extension.getByLabel('续假备注').fill('复诊时间延后');
  await extension.getByRole('button', { name: '确认续假' }).click();
  await expect(page.getByText('已续假 1 次', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: '确认返校' })).toBeVisible();
  await page.getByRole('button', { name: '确认返校' }).click();
  await page.getByRole('dialog', { name: '确认学生返校' }).getByRole('button', { name: '确认返校' }).click();
  await expect(page.getByText('已返校', { exact: true }).last()).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel', exact: true }).click();
  const completedDownload = await download;
  const downloadPath = await completedDownload.path();
  const workbook = XLSX.read(await readFile(downloadPath!), { type: 'buffer' });
  expect(workbook.SheetNames).toEqual(['请假明细', '学生汇总', '班级概览']);
});

test('点击化学班均可查看全班进退与个人历次趋势', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '一键生成样板班级' }).click();
  await openStudents(page);
  await page.getByRole('button', { name: '考试与成绩' }).click();
  await page.locator('.subject-stat-card').filter({ hasText: '化学' }).click();
  await expect(page.getByRole('heading', { name: '化学成绩' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '全班明细' })).toBeVisible();
  await expect(page.getByText('相对班均变化').first()).toBeVisible();
  const desktopStudent = page.locator('.student-link').first();
  const mobileStudent = page.locator('.subject-student-cards > button').first();
  if (await desktopStudent.isVisible()) await desktopStudent.click();
  else await mobileStudent.click();
  await expect(page.getByRole('dialog').getByText('如何判断进退')).toBeVisible();
  await expect(page.locator('.subject-history-list article')).toHaveCount(2);
  await page.getByRole('button', { name: '关闭' }).click();
  await page.getByRole('button', { name: '返回考试分析' }).click();
  await expect(page.getByRole('heading', { name: '十月阶段检测' })).toBeVisible();
});

test('54人样板班级座位容量完整并能按关系智能排座', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '一键生成样板班级' }).click();
  await openStudents(page);
  await page.getByRole('button', { name: '排座位' }).click();
  await expect(page.getByRole('heading', { name: '智能排座' })).toBeVisible();
  await expect(page.locator('.seat-capacity > div').filter({ hasText: '本次参与' }).getByText('54', { exact: true })).toBeVisible();
  await expect(page.locator('.seat-capacity > div').filter({ hasText: '可用座位' }).getByText('56', { exact: true })).toBeVisible();
  await expect(page.locator('.seat-capacity > div').filter({ hasText: '待安排' }).getByText('0', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '智能排座并预览' }).click();
  await expect(page.getByText('硬约束通过')).toBeVisible();
  await expect(page.locator('.seat-board button.occupied')).toHaveCount(54);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: '关系与规则' }).click();
  await expect(page.getByText('课堂互动需分开')).toBeVisible();
  await expect(page.getByText('视力与身高照顾', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: '保存方案' }).click();
  await expect(page.getByText('座位表已保存到本机')).toBeVisible();
  await page.reload();
  await openStudents(page);
  await page.getByRole('button', { name: '排座位' }).click();
  await expect(page.locator('.seat-capacity > div').filter({ hasText: '待安排' }).getByText('0', { exact: true })).toBeVisible();
});

test('名单导入会预检并且重复导入不产生重复学生', async ({ page }) => {
  await enterWorkspace(page);
  await openStudents(page);
  await importRoster(page);
  await page.getByRole('button', { name: '全部工具' }).click();
  await page.getByRole('button', { name: /导入名单.*Excel/ }).click();
  await page.locator('input[type="file"][accept=".xlsx,.xls,.csv"]').setInputFiles({
    name: '重复名单.csv', mimeType: 'text/csv',
    buffer: Buffer.from('\ufeff姓名,学号,住校/走读\n张三,2026001,住校\n李四,2026002,走读\n王五,2026003,住校', 'utf8')
  });
  await expect(page.locator('.import-summary-grid > div').filter({ hasText: '新增' }).getByText('0', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '确认合并' }).click();
  await expect(page.getByText('3 名学生')).toBeVisible();
});

test('可新增并编辑完整学生档案', async ({ page }) => {
  await enterWorkspace(page);
  await openStudents(page);
  await page.getByRole('button', { name: '添加学生' }).first().click();
  await page.getByLabel('姓名（必填）').fill('赵小满');
  await page.getByLabel('学号').fill('2026010');
  await page.getByLabel('班级角色').fill('学习委员');
  await page.getByRole('button', { name: '保存档案' }).click();
  await page.getByRole('button', { name: /赵小满/ }).click();
  await expect(page.getByText('学习委员', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await page.getByLabel('住校状态').selectOption('走读');
  await page.getByRole('button', { name: '保存档案' }).click();
  await expect(page.getByText(/走读/)).toBeVisible();
});

test('导入宽表成绩后生成班级统计并可导出历次表', async ({ page }) => {
  await enterWorkspace(page);
  await openStudents(page);
  await importRoster(page);
  await page.getByRole('button', { name: '考试与成绩' }).click();
  await page.getByRole('button', { name: '新增考试' }).click();
  await page.getByLabel('考试名称').fill('第一次月考');
  await page.getByRole('button', { name: '保存并继续' }).click();
  await page.getByRole('button', { name: '导入成绩' }).click();
  await page.locator('input[type="file"][accept=".xlsx,.xls,.csv"]').setInputFiles({
    name: '第一次月考.csv', mimeType: 'text/csv',
    buffer: Buffer.from('\ufeff姓名,学号,语文,数学\n张三,2026001,100,110\n李四,2026002,110,120\n王五,2026003,120,130', 'utf8')
  });
  await expect(page.getByText('班均总分')).toBeVisible();
  await page.getByRole('button', { name: '确认导入' }).click();
  await expect(page.locator('.exam-metrics').getByText('230.0', { exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '全班进退表' }).click();
  const completedDownload = await download;
  expect(completedDownload.suggestedFilename()).toContain('历次成绩');
  const downloadPath = await completedDownload.path();
  expect(downloadPath).toBeTruthy();
  const workbook = XLSX.read(await readFile(downloadPath!), { type: 'buffer' });
  expect(workbook.SheetNames).toEqual(['全班横向对比', '学生历次明细']);
});

test('离线刷新后学生名单仍保留', async ({ page, context }) => {
  await enterWorkspace(page);
  await openStudents(page);
  await importRoster(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: '学生', exact: true }).first().click();
  await expect(page.getByText('3 名学生')).toBeVisible();
  await expect(page.getByText('张三')).toBeVisible();
});

test('手机视口名单、工具与成绩页没有横向页面溢出', async ({ page }) => {
  await enterWorkspace(page);
  await openStudents(page);
  await importRoster(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: '考试与成绩' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('设置 PIN 后可以锁定并离线解锁', async ({ page }) => {
  await enterWorkspace(page);
  await page.getByRole('button', { name: '设置' }).first().click();
  await page.getByLabel('新 PIN').fill('2580');
  await page.getByLabel('再次输入').fill('2580');
  await page.getByRole('button', { name: '设置 PIN' }).click();
  await page.getByRole('button', { name: '立即锁定' }).click();
  await page.getByLabel('本地 PIN').fill('2580');
  await page.getByRole('button', { name: '解锁' }).click();
  await expect(page.getByRole('heading', { name: '今天' })).toBeVisible();
});

test('第四次改造：学生谈话会保存要点和媒体附件并进入统一时间线与待办', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '一键生成样板班级' }).click();
  await openStudents(page);
  await page.getByRole('button', { name: /林星澈/ }).click();
  const profile = page.getByRole('dialog', { name: '学生档案' });
  await expect(profile.getByRole('heading', { name: '统一时间线' })).toBeVisible();
  await profile.getByRole('button', { name: '记录谈话' }).click();
  const conversation = page.getByRole('dialog', { name: '记录学生谈话' });
  await expect(conversation.getByText('录音和要点先保存在本机')).toBeVisible();
  await expect(conversation.getByRole('button', { name: '开始录音' })).toBeVisible();
  await conversation.getByLabel('主题').fill('返校适应沟通');
  await conversation.getByLabel('谈话摘要').fill('学生反馈近期作息已有改善。');
  await conversation.getByLabel('第1条要点').fill('本周继续记录睡眠时间');
  await conversation.getByRole('button', { name: '添加要点' }).click();
  await conversation.getByLabel('第2条要点').fill('下周一复盘执行情况');
  await conversation.locator('input[type="file"]').setInputFiles([
    { name: '谈话现场.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('local-image') },
    { name: '补充录音.webm', mimeType: 'audio/webm', buffer: Buffer.from('local-audio') }
  ]);
  await conversation.getByText('需要后续跟进').click();
  await conversation.getByRole('button', { name: '保存谈话' }).click();
  await expect(page.getByText('已保存与林星澈的谈话')).toBeVisible();

  await page.getByRole('button', { name: /林星澈/ }).click();
  const updatedProfile = page.getByRole('dialog', { name: '学生档案' });
  await expect(updatedProfile.locator('.timeline-row').filter({ hasText: '学生谈话 · 返校适应沟通' })).toBeVisible();
  await expect(updatedProfile.getByText('谈话 1 次 · 待跟进 1 项')).toBeVisible();
  await updatedProfile.getByRole('button', { name: '关闭' }).click();
  await page.getByRole('button', { name: '今日', exact: true }).first().click();
  await expect(page.getByText('跟进学生谈话：返校适应沟通')).toBeVisible();

  await page.getByRole('button', { name: '设置' }).first().click();
  const settings = page.getByRole('dialog', { name: '设置' });
  await settings.getByRole('button', { name: '备份与恢复' }).click();
  const preflight = settings.locator('.backup-preflight');
  await expect(preflight.locator('div').filter({ hasText: '照片' }).getByText('1', { exact: true })).toBeVisible();
  await expect(preflight.locator('div').filter({ hasText: '录音' }).getByText('1', { exact: true })).toBeVisible();
  await expect(preflight.locator('div').filter({ hasText: '缺少本机内容' }).getByText('0', { exact: true })).toBeVisible();
  await expect(settings.getByLabel('输入备份密码')).toHaveCount(0);
  const backupDownload = page.waitForEvent('download');
  await settings.getByRole('button', { name: '导出 .cwbak 完整备份' }).click();
  expect((await backupDownload).suggestedFilename()).toMatch(/\.cwbak$/);

  await settings.getByText('使用密码保护备份').click();
  await settings.getByLabel('设置备份密码').fill('safe-pass-2026');
  await settings.getByLabel('确认备份密码').fill('safe-pass-2026');
  const protectedDownloadEvent = page.waitForEvent('download');
  await settings.getByRole('button', { name: '导出密码保护备份' }).click();
  const protectedDownload = await protectedDownloadEvent;
  expect(protectedDownload.suggestedFilename()).toMatch(/加密-.*\.cwbak$/);
  const protectedPath = await protectedDownload.path();
  expect(protectedPath).not.toBeNull();
  await settings.getByLabel('选择 .cwbak').setInputFiles(protectedPath!);
  await settings.getByRole('button', { name: '校验并预览' }).click();
  await expect(settings.getByLabel('输入备份密码')).toBeVisible();
  await settings.getByLabel('输入备份密码').fill('safe-pass-2026');
  await settings.getByRole('button', { name: '校验并预览' }).click();
  await expect(settings.getByText(/备份时间：.*格式 v3/)).toBeVisible();
});

test('第四次改造：作业待跟进与可选班务模块在关闭入口后仍保留数据', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '一键生成样板班级' }).click();
  await page.getByRole('button', { name: '设置' }).first().click();
  let settings = page.getByRole('dialog', { name: '设置' });
  await settings.getByRole('button', { name: '今日与课务' }).click();
  await settings.locator('.optional-module-toggles label').filter({ hasText: '值日' }).click();
  await settings.locator('.optional-module-toggles label').filter({ hasText: '宿舍' }).click();
  await settings.locator('.optional-module-toggles label').filter({ hasText: '晚自习' }).click();
  await settings.getByRole('button', { name: '保存今日与课务设置' }).click();
  await settings.getByRole('button', { name: '关闭' }).click();

  await page.getByRole('button', { name: '日常', exact: true }).first().click();
  await page.getByRole('tab', { name: '班务', exact: true }).click();
  const moduleStrip = page.locator('.classwork-module-strip');
  await expect(moduleStrip.getByRole('button', { name: /^作业/ })).toBeVisible();
  await expect(moduleStrip.getByRole('button', { name: /^值日/ })).toBeVisible();
  await expect(moduleStrip.getByRole('button', { name: /^宿舍/ })).toBeVisible();
  await expect(moduleStrip.getByRole('button', { name: /^晚自习/ })).toBeVisible();
  await page.getByRole('button', { name: '新建作业' }).click();
  let taskDialog = page.getByRole('dialog', { name: '新建作业' });
  await taskDialog.getByLabel('作业名称').fill('函数订正练习');
  await taskDialog.getByLabel('学科').fill('数学');
  await taskDialog.getByRole('button', { name: '保存作业' }).click();
  const task = page.locator('.homework-tasks article').filter({ hasText: '函数订正练习' });
  await task.getByRole('button', { name: '登记表现' }).click();
  const performance = page.getByRole('dialog', { name: '登记表现 · 函数订正练习' });
  const studentRow = performance.locator('.homework-student-matrix article').filter({ hasText: '林星澈' });
  await studentRow.locator('input[type="checkbox"]').first().check();
  await performance.getByLabel('林星澈的作业表现').selectOption('needs-correction');
  await performance.getByLabel('林星澈的备注').fill('步骤不完整');
  await performance.getByRole('button', { name: '保存 1 人表现' }).click();
  await expect(page.locator('.homework-followups').getByText('林星澈', { exact: true })).toBeVisible();
  await page.locator('.homework-followups article').filter({ hasText: '林星澈' }).getByRole('button', { name: '记录进展' }).click();
  let progress = page.getByRole('dialog', { name: '作业跟进 · 林星澈' });
  await progress.getByLabel('本次动作').selectOption('talked');
  await progress.getByLabel('过程备注').fill('已讲清订正要求');
  await progress.getByRole('button', { name: '仅保存进展' }).click();
  await expect(page.locator('.homework-followups').getByText(/已记录 1 次进展/)).toBeVisible();
  await page.locator('.homework-followups article').filter({ hasText: '林星澈' }).getByRole('button', { name: '记录进展' }).click();
  progress = page.getByRole('dialog', { name: '作业跟进 · 林星澈' });
  await progress.getByLabel('本次动作').selectOption('resubmitted');
  await progress.getByRole('button', { name: '保存并完成' }).click();
  await expect(page.locator('.homework-followups').getByText('林星澈', { exact: true })).toHaveCount(0);

  await moduleStrip.getByRole('button', { name: /^值日/ }).click();
  await page.getByRole('button', { name: '新增记录' }).click();
  let dutyDialog = page.getByRole('dialog', { name: '新增值日记录' });
  await dutyDialog.getByLabel('名称').fill('周二卫生检查');
  await dutyDialog.locator('.student-picker label').filter({ hasText: '林星澈' }).click();
  await dutyDialog.getByRole('button', { name: '保存记录' }).click();
  await expect(page.getByText('周二卫生检查')).toBeVisible();

  await moduleStrip.getByRole('button', { name: /^宿舍/ }).click();
  await page.getByRole('button', { name: '新增记录' }).click();
  const dormDialog = page.getByRole('dialog', { name: '新增宿舍记录' });
  await dormDialog.getByLabel('记录类型').selectOption('roster');
  await dormDialog.getByLabel('宿舍/房间').fill('3号楼 402');
  await expect(dormDialog.getByText('林星澈', { exact: true })).toHaveCount(0);
  await dormDialog.locator('.student-picker label').filter({ hasText: '周书言' }).click();
  await dormDialog.getByRole('button', { name: '保存记录' }).click();
  await expect(page.getByText('3号楼 402')).toBeVisible();

  await moduleStrip.getByRole('button', { name: /^晚自习/ }).click();
  await page.getByRole('button', { name: '新增记录' }).click();
  const eveningDialog = page.getByRole('dialog', { name: '新增晚自习记录' });
  await eveningDialog.getByLabel('记录类型').selectOption('roster');
  await eveningDialog.locator('.student-picker label').filter({ hasText: '林星澈' }).click();
  await eveningDialog.getByRole('button', { name: '保存记录' }).click();
  await expect(page.locator('.module-summary-strip').getByText('1', { exact: true }).last()).toBeVisible();

  await page.getByRole('button', { name: '设置' }).first().click();
  settings = page.getByRole('dialog', { name: '设置' });
  await settings.getByRole('button', { name: '今日与课务' }).click();
  await settings.locator('.optional-module-toggles label').filter({ hasText: '值日' }).click();
  await settings.getByRole('button', { name: '保存今日与课务设置' }).click();
  await settings.getByRole('button', { name: '关闭' }).click();
  await moduleStrip.getByRole('button', { name: /^作业/ }).click();
  await expect(moduleStrip.getByRole('button', { name: /^值日/ })).toHaveCount(0);

  await page.getByRole('button', { name: '设置' }).first().click();
  settings = page.getByRole('dialog', { name: '设置' });
  await settings.getByRole('button', { name: '今日与课务' }).click();
  await settings.locator('.optional-module-toggles label').filter({ hasText: '值日' }).click();
  await settings.getByRole('button', { name: '保存今日与课务设置' }).click();
  await settings.getByRole('button', { name: '关闭' }).click();
  await moduleStrip.getByRole('button', { name: /^值日/ }).click();
  await expect(page.getByText('周二卫生检查')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('第五次改造：排座可保存参与范围、锁定、独立特殊座位、过道和固定空位', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '一键生成样板班级' }).click();
  await openStudents(page);
  await page.getByRole('button', { name: '排座位' }).click();
  await page.getByRole('button', { name: '编辑布局与范围' }).click();
  const aisle = page.locator('.aisle-toggles label').filter({ hasText: '2/3 列' }).locator('input');
  await expect(aisle).toBeChecked();
  await aisle.uncheck();
  await aisle.check();
  await page.getByLabel('普通特殊座位标签').fill('临时观察位');
  await page.getByRole('button', { name: '标记普通特殊座位' }).click();
  const specialSeat = page.locator('.seat-board button:not(.occupied):not(.unavailable)').first();
  await specialSeat.click();
  await expect(specialSeat).toHaveClass(/special/);
  await expect(specialSeat.getByText('临时观察位')).toBeVisible();
  await page.getByRole('button', { name: '完成普通特殊座位标记' }).click();
  await page.getByRole('button', { name: '标记固定空位' }).click();
  const fixedEmpty = page.locator('.seat-board button:not(.occupied):not(.unavailable):not(.special)').first();
  await fixedEmpty.click();
  await expect(page.locator('.seat-board button.unavailable')).toHaveCount(1);
  await expect(page.locator('.seat-board button.unavailable').getByText('固定空位')).toBeVisible();
  await page.getByRole('button', { name: '完成固定空位标记' }).click();
  await page.getByRole('button', { name: '左侧新增' }).click();
  const independent = page.locator('.independent-seat-editor article').first();
  await independent.getByLabel('独立座位名称').fill('讲台观察位');
  await independent.getByLabel('独立座位学生').selectOption({ label: '林星澈' });
  await page.getByRole('button', { name: '收起布局编辑' }).click();
  const locked = page.locator('.unassigned-panel article').first();
  await locked.locator('input[type="checkbox"]').check();
  const lockedSeat = await locked.locator('small').textContent();
  await page.getByRole('button', { name: '智能排座并预览' }).click();
  await expect(locked.locator('small')).toHaveText(lockedSeat ?? '');
  await page.getByRole('button', { name: '保存方案' }).click();
  await expect(page.getByText('座位表已保存到本机')).toBeVisible();

  await page.reload();
  await openStudents(page);
  await page.getByRole('button', { name: '排座位' }).click();
  await expect(page.locator('.seat-board button.special').getByText('临时观察位')).toBeVisible();
  await expect(page.locator('.seat-board button.unavailable').getByText('固定空位')).toBeVisible();
  await expect(page.getByText('讲台观察位')).toBeVisible();
  await expect(page.getByText(/固定空位 1 个 · 普通特殊标签 1 个 · 独立特殊座位 1 个 · 锁定 1 人/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
