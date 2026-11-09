# French Learning Hub PWA

可立即本地运行的法语学习应用。当前交付版本 **2.1.0**。界面与教学说明以中文为主，保留法语原文。

**当前状态：项目已实现并完成本地验证；未部署到公网，未连接真实 Supabase/OpenAI，未启用 GitHub 定时任务，也未修改或同步 ChatGPT 原任务。**

## 立即使用

**Mac 最方便的打开方式：在 Finder 中双击项目里的 `启动法语学习.command`。** 它会启动本地应用并自动打开浏览器；使用期间保留启动窗口。不要双击 `public/index.html` 作为正常入口；误开时现在会显示启动指引。

需要 Node.js 22.9+（推荐 Node 22 LTS 或更新的受支持版本）。普通使用不需要安装任何 npm 依赖，也不需要密钥。

```sh
cd french-learning-hub
npm start
```

在浏览器打开 <http://localhost:4173>。不要双击 `index.html` 用 `file://` 打开：PWA 的离线和安装功能需要 localhost 或 HTTPS。用完后在终端按 Ctrl+C 停止服务器。

首次打开后进入“数据与设置”，看到“离线课库已准备完成”即可离线阅读。可以关闭本地服务器再刷新页面，已缓存的课库仍能使用。首次打开必须成功加载缓存。

## 已实现

- 响应式桌面/手机界面，manifest、192/512 PNG 图标、maskable 图标、Apple touch icon、service worker、离线读取和应用更新提示。
- 历史课库：**38 份课程、531 个去重词条、36 个语法主题、570 条课程目标词出现记录**。
- 法语/中文/例句搜索，课程主题、CEFR 等级、掌握状态筛选。
- 系统法语 TTS、语音选择和语速设置；词汇和例句独立朗读。
- 词汇与语法收藏、浏览器内进度持久化、主动回忆卡片、间隔重复复习。
- 完整 JSON 备份、导入预览、确认后合并，兼容旧单文件 App 的 version 1 JSON。
- Supabase SQL migration：规范词元/别名唯一约束、课程关系、来源、不可混淆的内容版本、生成任务记录、RLS 与显式权限。
- 服务端 API：课库读取、健康状态、可选的鉴权生成接口。
- GitHub Actions 周二/四/六 **08:00 Asia/Shanghai** 生成 **1 个语法点 + 15 个新词**；可手动补跑、按日期幂等、数据库原子写入。
- OpenAI Responses API + strict JSON Schema，重复候选最多尝试 3 次；失败不发布半节课。

## 历史资料的真实范围

恢复了 Day 1–7、Day 10–38，以及两份无编号的早期课程。**Day 8、Day 9 缺失**；未把早期无编号课程擅自归入缺失课次，也未生成假历史。

`public/data/history.json` 原样来自先前交付的《课程资料.json》。Day 38 原文与本次读取的“每日法语学习”聊天相符。每课含 `source`、`sourceText`、`dateBasis`，推算日期与原文日期有明确区分。旧记录中存在重复目标词；保存其所有出现记录，界面只计去重词条。详见 [历史来源与覆盖](docs/HISTORY.md)。

## 数据怎么保存

| 数据 | 位置 | 说明 |
|---|---|---|
| 内置历史课程 | `public/data/history.json` | 首次缓存后离线可读 |
| 部署后的新课程 | Supabase | 打开应用及点击“检查课库更新”时读取并合并到本机 |
| 收藏、评分、下次复习时间 | 当前浏览器；连接同步后也保存在 Supabase | 不发送给 OpenAI 或 GitHub |
| JSON 备份 | 你下载的文件 | 包含课库、收藏、复习进度与设置 |
| 生成版本、课次与任务状态 | Supabase | 可追溯模型、响应 ID、提示版本、内容哈希 |

**个人进度同步**使用一个私人的同步码。执行 `002_progress_sync.sql` 并配置部署环境后，在 Mac 和 iPhone 打开同一 HTTPS 网址，从“数据与设置”连接同一个同步码。会同步词汇与语法的收藏、评分、掌握进度和下次复习时间。离线可继续学习；恢复联网后，同一张卡保留较新的记录。语音、设备设置和手动导入的课程内容仍在本机。

从当前 localhost 迁移时，先从“数据与设置”导出 JSON，在正式 HTTPS 站点导入，再连接同步码。同步码单独保存在浏览器中，不随 JSON 导出。配置步骤见 [部署指南](docs/DEPLOYMENT.md)。

JSON 导入是本机合并，不会越权写入服务器课库。自动生成的历史排除集合来自数据库；新增的手工历史资料要进入服务端排除集合，需要管理员审核并编写后续资料 migration，不能只在浏览器导入后就认为后台已知晓。

## 复习规则

到期卡优先，再加入新卡；默认每轮 10 张。忘记：10 分钟后；第一次“记得”：1 天后；第二次：3 天后；之后按记忆系数延长。“有些难”“很熟悉”会分别降低/提高间隔。连续通过至少 3 次且间隔达到 21 天才显示“已掌握”，掌握后仍会复习。这是透明的简化 SRS，未声称是经过个人记忆数据训练的算法。

## Supabase + Vercel + GitHub Actions 部署

完整操作在 [部署指南](docs/DEPLOYMENT.md)。密钥仅由你自行填写到服务商控制台的 Secret/Environment Variables；**不要把明文密钥发到聊天、提交到仓库或放入前端文件**。

1. 创建 Supabase 项目，执行 `supabase/migrations/001_initial.sql`。
2. 按 `.env.example` 在本机安全配置 Supabase 项目地址和服务端 key，运行 `npm run seed`。重复运行不会重复导入。
3. 把整个项目放在一个 GitHub 仓库的根目录，并在 Vercel 导入该仓库。`vercel.json` 已配置构建和 API。
4. Vercel 只需配置 Supabase 地址与服务端 key。推荐生成任务直接在 GitHub Actions 跑，无须把 OpenAI key 放到 Vercel。
5. GitHub 的 `production` Environment 添加 Supabase/OpenAI secrets 和 `OPENAI_MODEL` variable，开启 Actions 并手动验证一次，再启用排程。
6. iPhone 用 Safari 打开 HTTPS 网址 → 分享 → 添加到主屏幕。Mac Safari（macOS Sonoma 14+）可用“添加到程序坞”；Chrome 也支持 PWA 安装。[Apple 官方说明](https://support.apple.com/en-ca/104996)

GitHub 定时任务可能延迟或被跳过，并只在默认分支执行；不能把它当成保证准点的闹钟。失败时检查 Actions 记录，并用 `workflow_dispatch` 指定遗漏的上海日期补跑。[GitHub 官方排程说明](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

## API

| 路径 | 权限 | 用途 |
|---|---|---|
| `GET /api/health` | 公开 | 进程健康和配置模式；不代表数据库已成功连通 |
| `GET /api/library` | 公开只读 | 已发布课库与版本；数据库失败返回 503 |
| `POST /api/generate` | Bearer `GENERATION_SECRET` | 可选的生成入口；默认未配置即拒绝调用 |

生成接口仅接收 `{}` 或 `{"date":"YYYY-MM-DD"}`，只允许不晚于今天的周二/四/六，不接受任意模型提示。日期已出现在已恢复历史中时跳过；同一天成功后重跑也跳过。推荐 GitHub 直接调用生成脚本，避免 HTTP 托管超时。

课程内容是可公开读取的设计，`public/data/history.json` 也含课程来源链接。Supabase 的匿名访问被禁用，并不使公开网站的教材自动变成私密资料。若只供自己使用，请在托管端配置访问保护；在分享网站前审查课文与来源链接。

## 去重与版本边界

数据库会统一 Unicode NFC、大小写、常见撇号/连接号、空白、首部冠词，并以规范词元和所有已知别名施加唯一约束，保留法语重音区别。阴阳性变体已在历史 aliases 中登记；生成词也要求登记已知变体。历史重复课次保留链接和原始内容。

这能强制阻止同词元/已知别名重复，即使任务同时写入也不会通过。**未声称可自动识别所有未知变形、同义表达或换标题后的同一语法概念**；模型拿到完整排除表，语法规范标题也有唯一约束，但语义层面仍应抽查。旧课本身可能存在教学错误，恢复历史不等于逐句重新审校。

`content_versions` 留存原始课程包、schema version、来源种类、哈希和生成元数据；`lessons.day` 由数据库在事务中分配；`generation_runs` 记录日期、租约、尝试次数、完成/失败及最终版本。任何验证或去重失败都会回滚整课。

## 开发和验证

```sh
npm ci --ignore-scripts
npm test
npm run test:db
npm run build
```

运行应用无第三方生产依赖。唯一开发依赖 PGlite 是 PostgreSQL WASM 测试引擎，用于实际执行 SQL；不等于已连接托管 Supabase。测试只使用标明 TEST FIXTURE 的内存课程，不会发布或扣 OpenAI 费用。

验证结果与边界见 [验证报告](docs/VERIFICATION.md)。应用壳更新后要递增 `sw.js` 的缓存版本，并同步 `app.js` 的离线检查名称；等待新 service worker 后，在设置页点击更新。课程更新不需要重新部署应用壳。

## 项目结构

```text
public/                 PWA 界面、离线缓存、历史档案、图标
lib/                    数据库客户端、内容验证、生成器、HTTP API
api/[route].mjs         Vercel 服务端入口
server.mjs              本地 Node HTTP 服务器
scripts/                构建、历史初始化、定时生成
supabase/migrations/    数据库建表、RLS、事务函数与唯一约束
.github/workflows/      CI 和每周三次课程生成
tests/                  应用/API 测试和真实 PostgreSQL 引擎测试
docs/                   部署、历史范围、验证记录及界面截图
```

OpenAI 集成采用官方 [Responses Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses)，不依赖 ChatGPT 聊天定时任务或聊天会话写入接口。只有完成真实部署与生成验证后，才适合另行决定是否暂停原有 ChatGPT 推送。
