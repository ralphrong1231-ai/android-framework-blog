# RA · RalpRong（芮傲）的博客（完整源码）

芮傲（RalpRong，简写 RA）的个人博客，Android Framework 面试学习为其中一个专栏（G2 赛博霓虹版：深色底
#050510、霓虹青 #22d3ee + 霓虹紫 #d946ef 双色辉光、透视网格地面、
故障大标题、命令行文案，含白昼霓虹浅色版）。主站运行在 Muse，
本目录是**完整可独立运行的源码备份**：前端、后端、数据库 schema/迁移、
种子数据（254 个知识点、77 道真题、14 张项目卡、旧笔记站 148 篇文章全文）一个不少，
可版本控制、可迁移到自己的服务器。

## 功能

- 博客：首页（博主介绍/最新文章/专栏入口）、文章列表（真分页：每页 15 篇、
  上一页/下一页+页码按钮+输入页码跳转，带有效范围校验；分类/标签筛选自动回第 1 页）、
  分类/标签、全文搜索（标题/摘要/分类/标签/正文）；
  关于页为简历版个人简介（个人优势/技能/经历/代表项目，工作经验按 2024.09 入职自动计算、向上取整）
- 专栏：28 模块 / 254 知识点（精简闪卡 / 全面讲解 / 详解版三档）、77 道真题、
  项目经验库、面试模拟、附录速查、进度打勾
- 账号：注册/登录/退出、改密码；管理员 `ruiao` 最高权限（页面内增删改
  文章与知识点、管理用户），未登录可浏览
- 普通用户体系：个人中心（昵称/头像、数据概览、最近阅读/继续学习）、
  文章点赞/评论/收藏、知识点私人笔记、错题本（闪卡/抽题答错自动入册）、
  学习打卡（连续天数）、模拟面试记录；进度/收藏/笔记/错题/打卡/历史
  全部跟账号云同步，换设备登录还在
- Android APP 下载入口：首页 Hero、关于页、页脚三处「下载 Android APP」按钮
  （Android 7.0+ · 约 825 KB），一键下载
  https://ralphrong1231-ai.github.io/android-framework-study/RA-blog.apk
- 密码 PBKDF2-SHA256 哈希存储，会话为服务端 session（只存 token 哈希）

## 本地开发

需要 [Bun](https://bun.sh) ≥ 1.3。

```bash
cp .env.example .env   # 按需改端口/初始密码/AI 接口
bun install
bun run build          # 构建前端到 dist/index.html
bun run start          # 启动 http://localhost:3000
# 开发时一条命令（构建 + watch 重启）：
bun run dev
```

首次启动会自动：应用 `drizzle/` 全部迁移建表、导入 6 篇种子文章并全量导入
旧笔记站 Ra Android Notes 的 148 篇文章（去重后 146 篇已发布 + 2 篇旧站密码文章
为草稿，仅管理员可见，可在页面内改发布；只导入一次，删掉的不会重新导入）、
创建管理员账号 `ruiao`（初始密码见 `.env` 的 `ADMIN_INITIAL_PASSWORD`）。

## Docker 部署（一条命令）

```bash
cp .env.example .env   # 改 ADMIN_INITIAL_PASSWORD 等
docker compose up -d --build
# 打开 http://localhost:3000（端口由 .env 的 PORT 决定）
```

数据库在 `./data/blog.db`（compose volume 挂载），删容器不丢数据。

## 环境变量

见 `.env.example`，每项都有注释。要点：

| 变量 | 用途 |
|---|---|
| `PORT` | 监听/映射端口，默认 3000 |
| `DATABASE_PATH` | SQLite 文件路径 |
| `ADMIN_INITIAL_PASSWORD` | 管理员 ruiao 首次创建的初始密码 |
| `AI_API_KEY` / `AI_BASE_URL` / `AI_MODEL` | 详解版生成（OpenAI 兼容接口），可不填 |

## 管理员账号

- 用户名固定 `ruiao`，首次启动时按 `ADMIN_INITIAL_PASSWORD` 创建
- ⚠️ **首次登录后立刻在「账号 → 修改密码」改掉默认密码**，
  尤其博客对公网开放时；改完旧密码立即失效、其他会话被踢下线
- 忘记管理员密码的恢复：停服务后删掉数据库 `users` 表里 ruiao 一行再启动，
  会按当前 `ADMIN_INITIAL_PASSWORD` 重新创建（文章/进度不受影响）：
  `sqlite3 data/blog.db "DELETE FROM users WHERE username='ruiao';"`

## 数据备份与迁移到自有服务器

全部状态就在一个 SQLite 文件里，备份 = 拷文件：

```bash
# 备份（服务运行中也可，用 sqlite3 在线备份更稳妥）
sqlite3 data/blog.db ".backup backup-$(date +%F).db"
# 或简单粗暴：停服务后 cp data/blog.db 任意位置
```

迁移步骤：新服务器装 Docker → 拉取本仓库 → 把备份的 `blog.db` 放到
`./data/blog.db` → `docker compose up -d --build`。文章、用户、收藏、
进度、详解缓存、模拟记录全部随数据库走；知识点/真题等种子内容在代码里，
随仓库走。

## 注意事项

- **HTTPS**：公网部署请在前面加反向代理（Caddy/Nginx）做 HTTPS，
  应用本身只监听 HTTP 3000；Caddy 示例：`blog.example.com { reverse_proxy localhost:3000 }`
- **持久化**：`./data` 目录必须挂 volume 并纳入备份，别只备份代码
- **详解版**：首次打开某知识点详解时生成并缓存进数据库；未配 `AI_API_KEY`
  时只能读已缓存/管理员手写的详解，其余功能不受影响。主站已生成的 254 条
  详解缓存在主站数据库里（随数据库备份走），GitHub 只读镜像已把 254 条
  内嵌进单文件；全新独立部署若不拷主站数据库，需配 AI 接口重新生成
- **端口冲突**：改 `.env` 的 `PORT` 即可
- 与 Muse 主站的关系：同一份 `server/src/actions.ts` 两边共用，
  主站用官方 SDK、自有服务器用 `standalone/` 兼容层，改功能只改一处再同步

## 目录结构

```
client/src/     前端（App.tsx 博客+专栏，blog.tsx 文章/账号/编辑器/详解，personal.tsx 个人中心，data/ 种子内容）
server/src/     后端 actions（认证/文章/知识点/详解/进度）、schema、
                importedArticles.ts（旧笔记站 148 篇全文，首次启动导入）
shared/         初始文章种子数据
drizzle/        数据库迁移 SQL（启动时自动应用）
standalone/     独立部署层：server.ts 服务器、build.mjs 前端构建、sdk-package/ SDK 兼容层
Dockerfile / docker-compose.yml / .env.example
```
