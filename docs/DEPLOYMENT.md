# 部署指南

交付时未创建云资源、GitHub 仓库或线上网址。以下步骤需要你自己的服务账号；密钥由你在部署端自行填写。

## 1. 初始化 Supabase

1. 新建独立项目。打开 SQL Editor，执行 `supabase/migrations/001_initial.sql` 全文。该 migration 应在空项目执行一次；包含事务。
2. 在 Project Settings/API 获取项目 URL 和 **service role key**。key 只能进入服务器或 Actions secrets。普通 anon/public key 不具备写入权限。
3. 将 `.env.example` 复制为本机 `.env`，只填写 `SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY`。`.env` 已被忽略；不要使用 `VITE_`、`NEXT_PUBLIC_` 等前端变量前缀。
4. 运行 `npm run seed`。成功结果应为 `imported`；再次运行应为 `already_imported`。这一步只迁移已交付的历史档案，不调用 OpenAI。
5. SQL Editor 检查：

```sql
select count(*) from public.lessons;          -- 38
select count(*) from public.lesson_words;     -- 保存历史课词链接
select source_kind, count(*) from public.content_versions group by source_kind;
select public.generation_context()->>'next_day'; -- 39
```

规范词元按字面合并，数据库 lexemes 计数不应拿来替代前端保留词性/原始词条的 531 个显示记录。原始 package 始终完整保存在 content_versions。

所有表启用 RLS；撤销 PUBLIC、anon、authenticated 的访问和 RPC 执行权限，仅 service_role 具备明确授权。函数使用调用者权限，没有向前端开放 SECURITY DEFINER 写入通道。[Supabase 函数权限](https://supabase.com/docs/guides/database/functions)

## 2. 发布 PWA 与只读 API

1. 创建私有 GitHub 仓库，把 `french-learning-hub` **目录内的全部文件（包含 `.github`）** 放在仓库根目录。排除 `.env`、`node_modules`、测试下载和本机资料。
2. Vercel 导入该仓库；Framework 选 Other，Node 版本选 22。构建命令 `npm run build`、输出目录 `dist`，由 `vercel.json` 配置。API 在 `api/[route].mjs`；使用官方 Node Functions ESM 入口。[Vercel Node 文档](https://vercel.com/docs/functions/runtimes/node-js)
3. 在 Vercel Production 环境添加 `SUPABASE_URL` 和 `SUPABASE_SERVICE_ROLE_KEY`。不需要在前端填写任何 key。
4. 部署后检查 HTTPS 首页、`/api/health` 与 `/api/library`。后者必须返回 `mode: database`、38 课的初始档案及版本；不能只看 health 的 configured 模式就认为连通成功。
5. 应用“数据与设置 → 检查课库更新”应显示连接部署端课库。导出一次备份。
6. 如果需要仅自己访问，在托管端设置相应访问保护。项目默认教材公开只读，包含原课程来源 URL；源码仓库私有不等于网址私有。保护方案需实测手机安装与离线行为。

可用其他支持 Node 22+ 的 HTTPS 托管：`npm start`，服务提供商设置 `HOST=0.0.0.0` 与合适的 PORT，并在反向代理启用 HTTPS。不要对公网直接暴露开发用明文 HTTP 服务。

## 3. 配置每周二、四、六生成

GitHub Repository → Settings → Environments → 新建 `production`。

| 类型 | 名称 | 值从哪里取 |
|---|---|---|
| Secret | `SUPABASE_URL` | Supabase 项目 URL |
| Secret | `SUPABASE_SERVICE_ROLE_KEY` | Supabase 服务端 key |
| Secret | `OPENAI_API_KEY` | 你的 OpenAI API 项目 key |
| Variable | `OPENAI_MODEL` | 你账号可用、支持 Responses strict JSON Schema 的模型 ID |

模型留作显式配置，避免替你选择一个当前账号不可用或费用不合适的模型。代码不打印密钥或原始服务端错误，OpenAI 请求设为 `store:false`。模型会收到数据库已有词元/别名和语法标题，不会收到收藏、个人进度或完整聊天。

把 workflow 放到仓库默认分支；开启 Actions。`production` 若有人工审批保护，自动排程会等待审批；为无人值守使用，应只授权预期的默认分支并按你的安全偏好设置保护。

`0 0 * * 2,4,6` 使用 UTC，对应上海周二/四/六 08:00，上海无夏令时转换。GitHub 在高负荷下可能延迟或跳过；公开仓库长时间无活动也可能自动停用排程，需关注 GitHub 的最新行为与 Actions 页面。[排程限制](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

首次验收：在一个尚未有课程的周二/四/六日期运行 Actions → French lessons → Run workflow。可填不晚于今天的遗漏日期，空值使用当前上海日期；非排程日会拒绝，以防误生成。交付日 2026-11-09 是周一，下一次正常课日为 **2026-11-10**。

每次生成：领取 15 分钟租约 → 读取完整排除集合 → OpenAI 生成 → 校验 → 数据库锁定、去重、分配 Day 并原子写入 → 标记 complete。失败标记 failed；崩溃留下的 running 租约过期后可重试。

验收 SQL：

```sql
select lesson_date, status, attempts, version_id, updated_at
from public.generation_runs order by lesson_date desc;

select l.day, l.lesson_date, count(lw.word_id) as words
from public.lessons l join public.lesson_words lw on lw.lesson_id=l.id
where l.source_kind='openai-api'
group by l.id order by l.day desc;
```

每个新课应有 15 个词和 1 个 grammar_id。重复运行同一天应返回 `already_complete`；若该日期已存在恢复的历史课程，返回 `already_in_history`。重跑成功课不会再次调用 OpenAI。

## 4. 可选 HTTP 生成入口

推荐 Actions 直接运行脚本，无需这个入口。若要使用，在服务器设置：

- `OPENAI_API_KEY`、`OPENAI_MODEL`
- `GENERATION_SECRET`：通过你自己的密码管理器生成至少 32 随机字节
- `APP_ORIGIN`：真实站点 origin，例如 `https://your-site.example`，不带末尾 `/`

使用 `Authorization: Bearer <GENERATION_SECRET>` 与 `Content-Type: application/json` POST `/api/generate`。无密钥、短密钥或不匹配的请求被拒绝，带浏览器 Origin 的请求还需与 APP_ORIGIN 相符。body 上限 1 KiB；不使用 Cookie 鉴权。不要把这个 Bearer secret 配到浏览器或服务 worker。

HTTP 托管可能在长生成期间超时；本项目 Vercel 配置为最多 300 秒，实际可用值取决于账号/平台。发生超时后先查任务表，完整课可能已写入；日期幂等机制避免重复提交，15 分钟后才会允许接管未完成租约。GitHub 直接执行能避免这类 HTTP 时限。

## 5. 手机与 Mac 验收

- iPhone：用 Safari 打开正式 HTTPS URL，分享菜单“添加到主屏幕”。Mac Safari 14+ 系统支持“添加到程序坞”；也可用支持 PWA 的 Chrome 安装。
- 首次联网进入设置，确认离线课库完成，然后断网冷启动，打开课文、搜索、复习并导出备份。
- 检查系统法语声音。TTS 不使用 OpenAI 音频接口；未安装本地法语语音时不能保证离线发音。
- 用下面的步骤连接个人进度同步。从 localhost 迁移时，先导出 JSON 并在正式网址导入。
- 真实生成完成后刷新课库，检查新课数量、内容、来源/版本，再决定是否调整原 ChatGPT 定时推送。此项目不会替你修改它。

## 6. 开启手机与 Mac 的进度同步

1. 在 Supabase SQL Editor 执行 `supabase/migrations/002_progress_sync.sql`。已有数据库只需执行这一份新文件。
2. 在自己的终端运行 `openssl rand -hex 32` 生成私人同步码，将它保存到密码管理器，并填入 Vercel Production 环境变量 `PROGRESS_SYNC_CODE`。不要提交进仓库或发到聊天。
3. 配置 `APP_ORIGIN` 为实际使用的 HTTPS 站点，例如 `https://your-hub.example`，不加尾部斜杠。保留 Vercel 端的 Supabase 项目地址和服务端 key，再部署。两台设备都使用这个正式网址。
4. 若已有 localhost 学习记录，在旧页面导出 JSON，打开正式网址并导入。iPhone 可先添加到主屏幕，再从主屏幕打开应用。两台设备进入“数据与设置 → 手机与 Mac 同步”，分别输入同一个私人同步码。
5. 在 Mac 收藏一张卡，点“立即同步”，然后在手机点“立即同步”并检查收藏。再在手机取消收藏，检查 Mac 能否收到更新。

这是单人部署。知道同步码的人可以读写同一份私人进度；需要更换时，更新部署变量并在设备上断开后重新连接。更换同步码保留数据库中的进度。启用后，仅上传卡片 ID 和进度字段。同一张卡以较新的记录为准，因此建议两台设备开启自动日期与时间。断开同步只移除本机凭据，不删除本机和云端进度。

## 回滚与维护

- 前端：使用托管版本回滚，并递增离线 cache 标识发布修正版，避免设备持续读取旧缓存。
- 课程：先导出数据库备份。原始版本以内容哈希留存；不要直接覆盖已生成 package。需要更正时编写独立审核 migration，保留旧版本与更正依据。
- 进度：定期从应用导出 JSON；导入按 updatedAt 合并较新记录。它不是“整体替换恢复”，不会因为导入旧备份而撤销新进度。
- 发现 key 泄露：在对应服务控制台撤销并更新 secret；任何 key 都不应出现在课程 JSON、截图或仓库里。
