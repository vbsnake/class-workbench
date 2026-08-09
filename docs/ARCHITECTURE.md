# 架构与需求校验

## 完成边界

应用以 IndexedDB 为日常唯一读取源。首次打开会自动建立本机身份并进入建班页，无需注册、登录、境外账号服务或数据库配置；该身份的写操作标记为 `local-only`，不生成无意义的 Outbox，也不显示同步操作。只有用户主动启用高级云端账号后，写操作才会先落本地、刷新界面、写入 Outbox，再由后台同步。

真实 Supabase 项目是账号注册、邮箱验证、密码找回、跨设备同步、RLS 和私有 Storage 集成验收的必要条件。仓库包含适配器、迁移和测试脚本，但在填入项目配置前只能完成本地与模拟适配器验证。

## 页面树

```text
访问入口
├─ 自动建立本机工作区（默认）
├─ 已设置 PIN 的本机离线解锁
└─ 可选云端账号登录 / 注册 / 找回密码

应用外壳
├─ 左上角班级切换 / 新建班级 / 记住当前班级
├─ 今日
│  ├─ 考试倒计时
│  ├─ 中文自然语言 / 语音待办确认
│  ├─ 今日课程 / 我的授课 / 单双周 / 当天调整
│  ├─ 课后服务签到与估算
│  └─ 请假与返校动态下钻
├─ 日常
│  ├─ 请假时段 / 接送人 / 本机照片 / 返校确认 / 月度汇总 / 三表导出
│  ├─ 违纪
│  ├─ 量化积分
│  ├─ 班级收支
│  └─ 班务
│     ├─ 作业任务 / 逐人表现矩阵 / 过程跟进 / 关联待办
│     ├─ 可选值日轮换 / 宿舍名单与检查 / 晚自习名单与记录
│     └─ 复用课后服务签到
├─ 留痕
│  ├─ 留痕列表
│  ├─ 新增 / 拍照
│  └─ 照片库
├─ 学生
│  ├─ 学生目录 / 拼音搜索 / 名单导入与导出
│  ├─ 完整档案 / 头像 / 统一时间线
│  ├─ 学生谈话 / 录音 / 要点 / 附件 / 跟进
│  ├─ 考试与成绩 / 单科下钻 / 个人趋势 / 小题 / Excel / 打印
│  ├─ 分组管理
│  ├─ 培优辅差
│  └─ 智能排座 / 参与范围 / 学生锁定 / 过道 / 固定空位 / 独立特殊座位 / 冲突说明
└─ 设置
   ├─ 账号 / PIN / 设备
   ├─ 今日模块 / 可选班务 / 学期首周 / 任课信息 / 课后服务 / 提醒权限
   ├─ 同步中心 / 冲突中心
   ├─ 完整备份（默认无密码，可选 AES-GCM 保护）/ 恢复 / 撤销恢复 / 最近删除
   ├─ 存储 / 主题 / 安装说明
   └─ 退出 / 清除本机数据
```

## 分层

```text
React 页面与领域服务
        |
LocalRepository ---- AttachmentService
        |                     |
      Dexie               IndexedDB Blob
        |
     Outbox
        |
    SyncEngine
        |
   SyncAdapter 接口
        |
SupabaseCloudRepository
        |
Auth / Postgres RPC / Storage / Realtime
```

页面禁止直接调用 Supabase。Realtime 只触发增量拉取，可靠同步还由启动、前台恢复、online、手动刷新、定时器和重要写入防抖触发。

## 数据模型

所有业务实体使用同一同步信封：

```ts
type SyncEnvelope = {
  id: string;
  userId: string;
  deviceId: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  version: number;
  syncStatus: 'local-only' | 'pending' | 'syncing' | 'synced' | 'conflict' | 'failed';
  lastSyncedAt: string | null;
};
```

业务类型包括 class、student、todo、schedule、daily、trace、finance、exam、score、questionScore、groupPlan、interventionPlan、seatPlan、seatRelation、examCountdown、scheduleProfile、scheduleOverride、serviceCheckIn、studentConversation、homeworkTask、homeworkPerformance、classModuleRecord 和 attachment。除通过考试或学生间接归属的明细外，班级范围实体带 `classId`；页面统一通过当前班级过滤，自动生成的跟进待办也继承源记录班级。数据库版本 5 为旧请假补齐附件数组，为作业表现补齐跟进历史，并为旧座位方案补齐独立特殊座位与锁定学生字段；版本 6 为旧版学生、待办、日常、留痕、班费等班级范围记录补齐 `classId`，优先按关联学生推断，否则归入该用户原有首班级。当前班级 ID 作为本机界面设置持久化，刷新后继续使用；完整备份仍导出该用户的全部班级和全部记录。`scheduleOverride` 表示全天停课、按某星期调课或自定义当天课表，不修改基础课表；`scheduleProfile` 保存学期首周、任课、服务时段、首页模块、可选班务和提醒偏好。学生谈话、作业表现和班务记录通过学生 ID 汇入统一时间线，自动生成的关联 Todo 在时间线中与源记录去重，但仍保留在今日待办。学生的个人排座属性存放于 `StudentData.seatingProfile`，成对或成组关系使用独立 `seatRelation` 记录；`seatPlan` 分别保存参与范围、普通座位锁定、过道、固定空位、网格内特殊标签、讲台旁独立特殊座位和讲台方向。座位、单双周、中文待办解析、请假月报和模块摘要均为纯本地逻辑。云端使用通用 `records` 表保存版本化 JSONB；学生、成绩等高频查询字段保留在 payload 中，后续可无损拆分为物理表。IndexedDB 保存附件 Blob 与元数据；默认 `.cwbak` 把二进制作为独立文件封装，并验证引用、大小和 SHA-256。云端模式启用后，附件才会进入私有 Storage。

Outbox 包含 operationId、entityType、entityId、operationType、baseVersion、payload、createdAt、retryCount、lastError。operationId 在服务端设唯一约束，RPC 在同一事务中完成幂等检查、版本检测、记录更新和 change sequence 写入。

## 同步状态机

```text
local-only
   | 首次可同步写入
   v
pending -> syncing -> synced
   ^          |          |
   |          |失败      |新的本地修改
   |          v          v
   +------- failed     pending
              |
              |版本不匹配 / 删除修改并发
              v
           conflict
              |
              |用户选择或手动合并
              v
            pending
```

SyncEngine 顺序：上传附件、按时间推送 Outbox、读取服务端 cursor、增量拉取、事务应用远端变更、更新 cursor、重新计算统计。网络失败只记录状态并指数退避，不撤销本地数据。

## 冲突规则

- 不同记录直接合并。
- 同一记录若字段集合不重叠，自动字段级合并并保留历史。
- 布尔值和简单状态可按服务端接收顺序覆盖。
- 长文本、学生基本信息、成绩和删除与修改并发必须进入冲突中心。
- 冲突保存 base、本机、云端三份快照，用户可选本机、云端或手动合并。
- 同名附件不冲突，使用 attachmentId 隔离；哈希仅用于提示重复文件。

## 需求矛盾与解释

1. 默认本机模式不需要注册或业务联网；首次打开静态站点仍需要取得程序文件，安装/缓存完成后可离线使用。可选云端账号的新设备首次登录、注册和找回密码仍需要相应云服务在线可用。
2. “返回进入页面并保留本机数据”会留下敏感学生数据。已设置 PIN 时使用立即锁定；清除模式二次确认并显示未同步数量。
3. PWA 不能保证远程擦除永久离线设备，界面必须说明这一浏览器平台限制。
4. 浏览器不能在所有平台直接保存照片到系统相册，也不能保证后台持续同步。实现为显式下载、前台恢复和定时重试，不承诺操作系统级后台任务。
5. Web Crypto 的 PIN 只负责界面解锁，IndexedDB 是否受磁盘加密取决于操作系统和浏览器，不宣称端到端加密。
6. iPhone PWA 的安装和权限能力受 Safari 版本限制，安装页提供平台差异说明。
7. 默认完整备份不设置密码，降低普通用户迁移门槛；界面必须持续提示不得发到公共群或公共网盘。涉及照片、录音或健康信息时，可选择使用 PBKDF2 派生密钥和 AES-GCM 保护整个 v3 ZIP；当前加密备份和旧版加密备份均兼容恢复。SHA-256 只验证附件完整性，不替代备份加密。
8. OCR 技术验证与正式应用隔离。模型、WASM 和语言包全部本地托管时可断网运行，但当前体积和真实照片准确率尚未达到正式接入结论。

## 安全边界

- 前端只接受 Supabase URL 与 publishable key。
- RLS 对 records、operations、changes、attachments、devices 全部约束 `auth.uid() = user_id`。
- Storage bucket 为 private，路径必须以当前 userId 开头。
- 日志只保留错误类别与 operationId，不打印令牌、学生资料、成绩或签名地址。
- HTTP 缓存不缓存 Supabase 响应，业务数据只进入 IndexedDB。
