<div align="center">

<img src="./public/icons/icon-192.png" width="88" alt="班主任工作台图标" />

# 班主任工作台 · Class Workbench

### 打开网址就能用的本地优先班级工作台

[![Version](https://img.shields.io/badge/version-0.9.0--beta.1-1769e0?style=for-the-badge)](./CHANGELOG.md)
[![PWA](https://img.shields.io/badge/PWA-mobile%20%2B%20desktop-0f766e?style=for-the-badge)](./README.md#安装-pwa)
[![Local first](https://img.shields.io/badge/local--first-IndexedDB-334155?style=for-the-badge)](./PRIVACY.md)
[![CI](https://img.shields.io/github/actions/workflow/status/vbsnake/class-workbench/ci.yml?branch=main&style=for-the-badge&label=tests)](https://github.com/vbsnake/class-workbench/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-7c3aed?style=for-the-badge)](./LICENSE)

[在线体验](https://class-workbench-v4-banji-workbench-d3fxkx2of9900195.webapps.tcloudbase.com) · [隐私与数据](./PRIVACY.md) · [架构说明](./docs/ARCHITECTURE.md) · [提交建议](https://github.com/vbsnake/class-workbench/issues) · [给项目点 Star](https://github.com/vbsnake/class-workbench)

</div>

面向班主任个人使用的 React + TypeScript + Vite PWA。中国大陆用户在手机或电脑打开静态网址后会自动建立本机工作区，不需要注册、登录或配置数据库，也不依赖 Google、境外字体或境外登录组件。业务页面读取 IndexedDB：默认本机身份的数据保持 `local-only`，不会自动上传；只有用户主动启用高级云端账号时，写操作才进入 Outbox 并由后台同步。

当前版本：`0.9.0-beta.1`。这是公开测试版，适合试用和反馈；用于正式学生数据前，请先阅读 [隐私与数据说明](PRIVACY.md) 和 [中国大陆公开发布检查表](docs/RELEASE_CHECKLIST.md)。

> 在线体验只提供静态应用文件。班级、学生、成绩、照片、录音和附件默认保存在访问者自己的浏览器中，不会进入本项目仓库，也不会自动显示在其他人的设备上。

## 🚀 启动方式

当前公开版同时提供在线网页、可安装 PWA、单文件离线 HTML 和开发者源码。四种形式共用同一套业务数据结构，但浏览器数据默认只保存在当前设备和当前站点空间。

| 你要做什么 | 怎么启动 | 适合场景 |
| --- | --- | --- |
| 立即在线使用 | 打开 [中国大陆在线体验](https://class-workbench-v4-banji-workbench-d3fxkx2of9900195.webapps.tcloudbase.com) | 零安装、手机与电脑日常使用 |
| 使用单文件离线版 | 从 [GitHub 预发布版](https://github.com/vbsnake/class-workbench/releases/tag/v0.9.0-beta.1) 下载 `class-workbench-v0.9.0-beta.1-offline.html`，用 Chrome 或 Edge 双击打开 | 无网试用、U 盘携带、临时录入 |
| 安装成独立应用 | 先打开在线体验，再按 [安装 PWA](#-安装-pwa) 操作 | 推荐的长期使用方式，支持离线缓存与桌面图标 |
| 本机开发预览 | `pnpm install` 后运行 `pnpm dev`，打开终端显示的网址 | 修改源码、调试功能和界面 |
| 构建单文件 HTML | 运行 `pnpm build:single-html` | 生成完全内嵌 JS、CSS 与图标的离线 HTML |
| 构建腾讯云发布包 | 运行 `pnpm package:cloudbase` | 生成可上传 CloudBase 的静态网站 ZIP |

> 单文件 HTML 不注册 Service Worker，也不能安装为 PWA。浏览器对 `file://` 数据空间的处理可能与文件路径有关；移动、改名或换浏览器前必须先在“设置 → 备份与恢复”导出 `.cwbak`，不要把单文件 HTML 当作唯一备份。

## 🧭 仓库与文档地图

| 你要查什么 | 入口 | 说明 |
| --- | --- | --- |
| 第一次使用 | [启动方式](#-启动方式) | 在线网页、单文件 HTML、PWA 和源码启动 |
| 功能范围 | [当前实现](#-当前实现) | 学生、成绩、排座、请假、谈话、作业和班务 |
| 数据安全 | [隐私与数据](PRIVACY.md) | 本机存储、附件、PIN、备份和可选同步边界 |
| 数据结构 | [架构说明](docs/ARCHITECTURE.md) | IndexedDB、Outbox、冲突规则和同步状态机 |
| 发布上线 | [发布检查表](docs/RELEASE_CHECKLIST.md) | 中国大陆域名、备案、真机、回滚和脱敏检查 |
| 验收证据 | [验证报告](docs/VALIDATION.md) | 自动化测试、真机边界、发布包大小与哈希 |
| 参与项目 | [贡献指南](CONTRIBUTING.md) | 本地开发、提交规范与问题反馈 |
| 版本变化 | [更新记录](CHANGELOG.md) | 当前测试版的新增、调整和限制 |

<p align="center">
  <img src="./assets/screenshots/today-desktop.png" alt="班主任工作台今日页桌面端" width="100%" />
</p>

## 🖼️ 界面预览

以下画面均由内置虚构样板班级生成，不包含真实学生姓名、照片、录音、附件或学校信息。

<p align="center">
  <img src="./assets/screenshots/student-timeline.png" width="49%" alt="学生档案统一时间线" />
  <img src="./assets/screenshots/backup-security.png" width="49%" alt="包含照片录音和附件的完整备份" />
</p>

<p align="center">
  <img src="./assets/screenshots/seating.png" width="49%" alt="智能排座与冲突说明" />
  <img src="./assets/screenshots/today-mobile.png" width="32%" alt="班主任工作台今日页手机端" />
</p>

## ✅ 当前实现

- 四个固定主导航：今日、日常、留痕、学生。
- 今日页左上角可新建并切换多个班级，当前班级会在刷新后保留；学生、待办、课表、日常、留痕、班费、成绩、作业、班务和排座数据均按班级隔离，完整备份仍包含全部班级。
- Dexie IndexedDB 数据库、版本迁移、软删除墓碑、最近删除、Outbox 和冲突记录。
- 待办新增、编辑、完成、恢复和智能排序；中文自然语言/语音待办在本机识别日期、时间、优先级与学生姓名，保存前必须确认结果。
- 考试倒计时、班级课表/我的授课、单双周、Excel/CSV 课表预览导入，以及全天停课、按星期调课和自定义当天课表。
- 课后服务签到、时长与金额估算；网页通知能力显式授权并清楚提示 iPhone PWA 的后台限制。
- 请假、违纪、量化积分、自动关联待办、班级收支；请假支持时段预设、接送人、最多 3 张本机凭证照片、日期/学生/返校状态筛选、返校确认、月度汇总，以及三工作表 Excel 和 Word 兼容文档导出。课节已配置时会按真实课节带入起止时间，未配置时不猜测。
- 留痕新增、编辑、分享、导出，相机/相册/文件选择，本地 Blob、SHA-256、缩略图和按需附件下载。
- 学生完整档案、头像、中文/拼音/首字母/学号搜索、字母索引、Excel/XLS/CSV 名单预检、智能合并、冲突处理、模板与名单导出。
- 学生统一时间线聚合成绩、请假、违纪、积分、谈话、作业、班务、留痕和独立待办；关联待办不会与源谈话/源作业重复占一条时间线。
- 学生谈话支持浏览器录音、手工要点排序、照片/音频/文档附件、多学生关联和后续跟进；不做云端转写，也不把录音发送给第三方 AI。
- “日常 → 班务”内置作业逐人表现矩阵，支持搜索、批量状态、逐人备注，以及“已谈话 / 已辅导 / 已补交 / 继续观察”的追加式跟进历史；保存并完成时同步关闭关联待办。
- 值日、宿舍、晚自习和课后服务可按班级启停，关闭入口只隐藏模块，不删除历史数据。值日支持每日/每周轮换、星期、区域和值日组；宿舍只列住校学生，支持固定名单、检查和整间结果；晚自习支持固定名单与分时段记录；三类记录均提供近 30 天摘要与 CSV 导出。
- 考试成绩支持长表、宽表、常见双表头导入，区分缺考/缺失/0 分；各科班均可下钻到每名学生的成绩、竞赛排名、分数变化、排名变化、相对班均变化和个人单科趋势。
- 分组管理、培优辅差和智能排座工具；本次参与范围、普通座位锁定、固定空位、过道、网格内特殊标签与讲台旁独立特殊座位分别建模。智能重排会保留锁定学生，独立座位不占普通容量；身高、视力、固定座位、强互斥、讲话分散和学业互补冲突都有结构化原因与操作建议。
- 首次建班页可一键生成高一（7）班样板：54 名虚构学生、两场考试、九科成绩、7×8 完整座位、排座标签及日常演示数据，可一键清空；手机和电脑各自在本机生成相同样板。
- 4-8 位本地 PIN，PBKDF2-SHA-256 派生校验值，不保存 PIN 明文。
- 一键导出 `.cwbak` 完整备份，结构化数据与照片、录音、文档以二进制形式封装；默认无需密码，也可选择使用 AES-GCM 密码保护。导出与恢复前校验附件引用、大小和 SHA-256，缺少本机内容时中止。恢复前自动生成本机安全快照，支持合并、替换和撤销上次恢复；旧版加密备份仍可输入原密码恢复。
- Supabase Auth、Postgres RPC、Realtime 通知、私有 Storage、附件元数据、设备移除、RLS 与账号删除适配器。
- PWA manifest、应用外壳预缓存、独立窗口、安全区域、快捷拍照和深浅色主题。

架构、页面树、数据模型、同步状态机、冲突规则和需求边界见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 🛠️ 本地启动

需要 Node.js 20.19 或更高版本，并启用 Corepack/pnpm。

```bash
pnpm install
pnpm dev
```

打开开发服务器显示的地址，应用会自动建立本机工作区并进入建班页。默认本机版不需要 `.env.local`。普通 Vite 构建不能只双击其中的 `index.html`；需要 `file://` 运行时，请使用 Release 中经过独立构建和验收的单文件离线版。

Windows PowerShell 可使用：

```powershell
pnpm install
pnpm dev
```

## ☁️ 高级可选：Supabase 配置

默认本机版不会初始化 Supabase。只有明确需要跨设备账号与同步时才配置以下能力；它不是普通教师打开即用的前置条件，也不代表中国大陆公网可用性已经验证。

1. 新建 Supabase 项目，记录 Project URL 和 publishable key。
2. 使用 Supabase CLI 将 [supabase/migrations/202608040001_initial.sql](supabase/migrations/202608040001_initial.sql) 应用到项目。
3. 在 Authentication 中启用邮箱密码登录，并设置 Site URL、邮箱验证和密码重置回跳地址。
4. 迁移会创建私有 `workbench-attachments` bucket、RLS、增量游标、历史表、幂等操作表、Realtime publication 和 RPC。
5. 复制 `.env.example` 为 `.env.local`，只填写 URL 与 publishable key。

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
VITE_AUTH_REDIRECT_URL=https://your-domain.example/auth/reset
```

前端不得出现 `service_role`、数据库密码或管理密钥。应用通过 `apply_sync_operations` 原子执行幂等操作，通过 `pull_changes` 使用服务端单调递增 sequence 增量拉取。Realtime 只发出“有变化”通知，客户端收到后仍会执行 pull。

### RLS 自动化测试

迁移应用后，在 Supabase CLI 测试数据库中运行：

```bash
psql "$TEST_DATABASE_URL" -f supabase/tests/rls.sql
```

脚本验证用户 A 不能读取、修改或删除用户 B 的业务记录，不能伪造 userId，也不能读取或写入用户 B 的附件路径。不要对生产数据库执行测试脚本。

## 🧪 构建与测试

```bash
pnpm test
pnpm build
pnpm test:e2e
pnpm test:single-html
```

端到端测试默认使用本机 Edge。也可先设置 `PLAYWRIGHT_CHANNEL=chrome` 改用 Chrome；若两者都不可用，再按 Playwright 官方方式安装 Chromium 并调整配置。

测试覆盖中文待办解析、考试倒计时、单双周与整日停课、请假月度汇总、统一时间线去重、待办排序、学生名单解析/合并、成绩下钻、锁定座位与结构化冲突、Outbox、数据库迁移、PIN，以及照片/录音/普通附件的无密码和密码保护备份恢复。`tests/e2e` 在 390×844 手机视口和桌面视口覆盖免账号建班、多班级新建/切换/刷新记忆与学生/待办隔离、今日工作流、课表导入、请假凭证与返校、样板班级、成绩、谈话与附件、备份下载、作业逐人表现和过程跟进、模块启停保留数据、独立特殊座位、锁定重排、离线刷新、页面宽度和 PIN 锁定/解锁。

## 📲 安装 PWA

生产环境必须使用 HTTPS，localhost 开发环境除外。

- iPhone / iPad：用 Safari 打开网站，点“分享”，选择“添加到主屏幕”。
- Android：用 Chrome 打开网站，在菜单中选择“安装应用”或“添加到主屏幕”。
- Windows / Mac：用 Chrome 或 Edge 打开网站，点击地址栏的安装图标。

应用使用 `100dvh`/`100svh`、`env(safe-area-inset-bottom)` 和 standalone manifest。iOS 不保证显示浏览器安装提示，因此设置页提供了手动安装说明。

## 🇨🇳 中国大陆手机测试部署

默认入口完全在浏览器本机运行；只要静态站点本身可访问，首次使用无需连接 Supabase。为中国大陆手机测试，推荐继续使用腾讯云 CloudBase 静态托管：

```bash
pnpm package:cloudbase
```

上传生成的 `dist/banji-cloudbase.zip`。该脚本会确保 ZIP 内部使用 CloudBase/Linux 兼容的 `/` 路径分隔符，并确保 `index.html` 位于压缩包根部；不要改用 Windows PowerShell 的 `Compress-Archive` 重新打包。更新版本后刷新 PWA；旧版本若仍被缓存，可关闭已安装应用后再打开，或清除该站点缓存。

本机直达模式不会请求 Supabase；跨设备云同步属于可选能力。若以后需要中国大陆稳定的跨设备账号与同步，应另行接入境内部署并完成真实设备验证，不能把现有可选 Supabase 适配器当作大陆可用性保证。

CloudBase 默认域名只用于开发和测试。正式长期公开前应绑定自有域名、启用 HTTPS、完成适用的 ICP/公安联网备案，在页面展示运营主体、联系方式和备案信息，并使用 [发布检查表](docs/RELEASE_CHECKLIST.md) 完成真机与回滚验收。

## 🌐 其他静态 HTTPS 部署

```bash
pnpm build
```

将 `dist/` 部署到支持 SPA 回退和 HTTPS 的静态托管。需把所有未知路径回退到 `index.html`，并确保 `manifest.webmanifest`、`sw.js` 和图标不被错误重写。Supabase Auth 的 Site URL 与 Redirect URLs 必须同步更新。

也可使用其他支持 HTTPS 与 SPA 回退的静态托管或自有 Nginx。公网发布前应确认访问范围、域名与备案等实际部署要求。

## 💾 备份与恢复

设置页的“备份与恢复”会生成扩展名为 `.cwbak` 的单一文件。文件内部包含 `manifest.json`、结构化记录、设置和原始附件二进制，适合迁移到另一台手机或电脑浏览器。默认无需密码；包含照片、录音、健康情况或家庭信息时，建议启用可选密码保护。密码遗失后无法找回。无论是否加密，都请勿把备份发送到公共群或公共网盘。

恢复流程会先校验格式、数据库版本、附件引用、文件大小和 SHA-256，展示记录、照片、录音与其他文件数量，再允许合并或替换。恢复前会同时下载安全备份并在本机暂存可撤销快照。当前和以前导出的加密备份都会在识别后显示密码输入框。

## 🔎 离线 OCR 状态

离线 OCR 仍未进入正式应用。独立实验已证明 PaddleOCR.js 与 Tesseract.js 在本地托管全部模型、WASM 和中文语言包后，可以在浏览器严格断网冷启动并识别合成中文名单/请假图片；但当前资源约 148 MB，尚未用真实手机照片覆盖倾斜、反光、阴影、手写和低端 Android 内存压力。只有真实样本和真机门槛通过并再次确认后，才会把 OCR 接入名单或请假流程。

## 🔄 同步与冲突

同步顺序是：附件上传、Outbox 按创建时间推送、服务端幂等执行、读取 cursor、增量拉取、事务写回 IndexedDB、更新设备游标。触发场景包括启动、登录、恢复前台、online、手动刷新、Realtime 通知、周期检查和重要写入防抖。

服务端通过 baseVersion 和 record_history 判断字段级冲突。不同字段可合并；学生基本信息、长文本、成绩，以及删除与修改并发会进入冲突中心。本机和云端版本都会保留，用户选择后会生成新的 Outbox 操作。

## 🔐 隐私与安全边界

- IndexedDB 是日常数据库并保存当前设备标识；localStorage 只保存主题和非敏感界面偏好。
- Service Worker 不缓存 Supabase 接口响应。
- Storage bucket 为 private，访问必须满足用户路径 RLS。
- PIN 只锁定应用界面，不等于操作系统磁盘加密。
- 默认 `.cwbak` 备份不加密，依靠 SHA-256 检查损坏而非隐藏内容；可主动启用密码保护，并应始终存放在受控设备或可信介质。
- 应用不接入广告或不必要的统计 SDK，不把学生数据发送给第三方 AI。
- 浏览器清理站点数据可能删除本地副本，需定期导出备份。
- 移除设备不能远程保证立即清除永久离线设备中的浏览器数据。

## 📦 开源与贡献

本项目依据 [Apache License 2.0](LICENSE) 开源。参与前请阅读 [贡献指南](CONTRIBUTING.md)、[社区行为准则](CODE_OF_CONDUCT.md)、[安全政策](SECURITY.md) 和 [第三方组件说明](THIRD_PARTY_NOTICES.md)。用户可见变化记录在 [CHANGELOG.md](CHANGELOG.md)。

Excel 能力使用项目内固定的 SheetJS Community Edition `0.20.3` 官方包，以避开 npm `xlsx 0.18.5` 的已知高危漏洞并提高可重复构建能力。不要把 `vendor/xlsx-0.20.3.tgz` 替换回 npm 上的旧版本。

## 📋 已验证与需要真实配置后验证

最新实测结果记录在 [docs/VALIDATION.md](docs/VALIDATION.md)。没有真实 Supabase 项目时，账号邮箱链路、真实手机/电脑双向同步、RLS 和私有 Storage 只能交付代码与测试脚本，不能声明为已在线验证。
