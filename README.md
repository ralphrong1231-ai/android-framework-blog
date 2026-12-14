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
- 账号：邮箱验证码注册、邮箱/用户名登录、邮箱验证码找回密码、改密码；
  管理员 `ruiao` 最高权限（页面内增删改文章与知识点、管理用户、注册安全与 SMTP 配置），
  未登录可浏览。无感知防批量注册：蜜罐 + 表单时长/行为信号 + PoW 工作量证明
  （难度可调）+ 邮箱/设备/IP/全局限流 + 登录失败锁定/指数退避，不用图片/滑块验证码
- 普通用户体系：个人中心（昵称/头像、数据概览、最近阅读/继续学习）、
  文章点赞/评论/收藏、知识点私人笔记、错题本（闪卡/抽题答错自动入册）、
  学习打卡（连续天数）、模拟面试记录；进度/收藏/笔记/错题/打卡/历史
  全部跟账号云同步，换设备登录还在
- Android APP 下载入口：首页 Hero、关于页、页脚三处「下载 Android APP」按钮
  （Android 7.0+ · 约 1.8 MB），一键下载
  https://ralphrong1231-ai.github.io/android-framework-study/RA-blog.apk
- 安全：密码 PBKDF2-SHA256 600000 轮加盐哈希；验证码只存哈希，10 分钟过期、
  60 秒重发冷却、最多尝试 5 次；全部 Drizzle 参数化查询；评论/笔记/昵称做长度与
  控制字符校验并由 React 文本节点转义；头像只允许预设白名单；原文链接只允许 http/https；
  管理员接口服务端校验；敏感接口限流；错误信息打码。独立部署同源会话为 HttpOnly Cookie
  （SameSite=Lax，HTTPS 时 Secure）；GitHub 镜像/APP 跨域调用走 CORS 白名单 +
  Authorization: Bearer token，与 NAS 站统一账号；并做 Origin 检查与安全响应头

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
创建管理员账号 `ruiao`。初始密码优先读 `.env` 的 `ADMIN_INITIAL_PASSWORD`；
留空时随机生成，打印到服务器日志并写入 `.private/initial-admin-password.txt`，
公开源码不含默认密码。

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
| `ADMIN_INITIAL_PASSWORD` | 管理员 ruiao 首次创建的初始密码；留空随机生成到日志和 `.private/` |
| `REGISTRATION_MODE` | 注册模式默认值：`email`（邮箱验证码）/ `closed`，没有免验证码模式 |
| `POW_DIFFICULTY` | 无感知 PoW 难度默认值，10–22 |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | SMTP 服务器；465 直连 TLS 填 `SMTP_SECURE=true`，587 自动 STARTTLS |
| `SMTP_USER` / `SMTP_PASS` | SMTP 用户名与授权码/应用专用密码 |
| `SMTP_FROM` / `SMTP_FROM_NAME` | 发件邮箱与发件人名称 |
| `TRUST_PROXY` | 只有可信反向代理后才填 `true`，用于真实 IP 限流与 HTTPS 判断 |
| `COOKIE_SECURE` | HTTPS 部署填 `true`，会话 Cookie 加 Secure |
| `CORS_ALLOWED_ORIGINS` | 跨域白名单追加（逗号分隔）；默认已放行 GitHub 镜像与 APP WebView 来源 |
| `AI_API_KEY` / `AI_BASE_URL` / `AI_MODEL` | 详解版生成（OpenAI 兼容接口），可不填 |

## 管理员账号与发信配置

- 用户名固定 `ruiao`。首次启动时优先按 `ADMIN_INITIAL_PASSWORD` 创建；
  留空则随机生成，日志会打印一次，并写入 `.private/initial-admin-password.txt`
- ⚠️ **首次登录后立刻在个人中心修改密码**，尤其博客对公网开放时；
  改完旧密码立即失效、其他会话被踢下线。改完后可删除初始密码私有文件
- SMTP 可用环境变量配置，也可由管理员登录后在「个人中心 → 注册安全与发信」
  保存并发送测试邮件：页面保存的配置存站点数据库（密码 AES-GCM 加密存储、
  不回显、不进公开源码），旧版 `.private/mail-config.json` 仍作兜底读取。
  环境变量优先于页面配置，页面不可覆盖环境变量配置。
  Gmail 填主机 `smtp.gmail.com`、端口 587 不勾 SSL 直连（465 才勾），
  密码用应用专用密码（空格会自动去掉）；保存/发送失败会给出具体原因
  注册必须邮箱验证码，没有免验证码模式；未配置 SMTP 时注册与找回密码会
  明确提示不可用，不会假装发送，管理员也可以关闭新用户注册
- 忘记管理员密码的恢复：停服务后删掉数据库 `users` 表里 ruiao 一行再启动，
  会按当前 `ADMIN_INITIAL_PASSWORD` 或新随机密码重新创建（文章/进度不受影响）：
  `sqlite3 data/blog.db "DELETE FROM users WHERE username='ruiao';"`

## 数据备份与迁移到自有服务器

全部状态就在一个 SQLite 文件里，备份 = 拷文件：

```bash
# 备份（服务运行中也可，用 sqlite3 在线备份更稳妥）
sqlite3 data/blog.db ".backup backup-$(date +%F).db"
# 或简单粗暴：停服务后 cp data/blog.db 任意位置
```

迁移步骤：新服务器装 Docker → 拉取本仓库 → 把备份的 `blog.db` 放到
`./data/blog.db`（页面保存的 SMTP 配置随数据库走）→ 如需保留初始密码等
私有配置，把私有备份里的 `.private/`
放回项目根目录（不要提交公开仓库）→ `docker compose up -d --build`。
文章、用户、收藏、进度、详解缓存、模拟记录全部随数据库走；
知识点/真题等种子内容在代码里，随仓库走。

## 注意事项

- **HTTPS**：公网部署请在前面加反向代理（Caddy/Nginx）做 HTTPS，
  应用本身只监听 HTTP 3000；Caddy 示例：`blog.example.com { reverse_proxy localhost:3000 }`。
  代理后设置 `TRUST_PROXY=true`、`COOKIE_SECURE=true`，才能正确做 IP 限流并给 Cookie 加 Secure
- **持久化**：`./data` 与 `./.private` 必须挂 volume 并纳入私有备份，别只备份代码；
  数据库含加密存储的 SMTP 密码，`.private` 可能含初始管理员密码，
  两者都绝不能提交公开仓库
- **镜像/APP 统一账号（NAS 后端）**：GitHub 镜像与 Android APP 直接调用本后端
  API（生产地址 https://crossdesk-nas.tail17f146.ts.net），邮箱验证码注册、
  登录、找回密码、个人中心、收藏/进度/笔记/错题本全部与 NAS 站同一账号云同步；
  注册必须验证码，没有免验证码路径。跨域由 `standalone/server.ts` 的 CORS
  白名单放行（镜像域名 + APP WebView 来源，可用 `CORS_ALLOWED_ORIGINS` 追加），
  跨域会话用 Bearer token，同源仍走 HttpOnly Cookie。NAS 不可达时镜像降级为
  内嵌文章/知识点/详解离线阅读，登录区提示后端暂时不可达并可重试；
  未登录进度与旧版本地账号数据在首次登录同名/同邮箱账号时自动合并到云端
- **详解版**：首次打开某知识点详解时生成并缓存进数据库；未配 `AI_API_KEY`
  时只能读已缓存/管理员手写的详解，其余功能不受影响。主站已生成的 254 条
  详解缓存在主站数据库里（随数据库备份走），GitHub 镜像已把 254 条
  内嵌进单文件；全新独立部署若不拷主站数据库，需配 AI 接口重新生成
- **端口冲突**：改 `.env` 的 `PORT` 即可
- 与 Muse 主站的关系：同一份 `server/src/actions.ts` 两边共用，
  主站用官方 SDK、自有服务器用 `standalone/` 兼容层，改功能只改一处再同步

## 目录结构

```
client/src/     前端（App.tsx 博客+专栏，blog.tsx 文章/账号/编辑器/详解，personal.tsx 个人中心，
                authSecurity.ts 无感知 PoW，data/ 种子内容）
server/src/     后端 actions（认证/文章/知识点/详解/进度）、privileged.ts（SMTP/私有配置）、schema、
                importedArticles.ts（旧笔记站 148 篇全文，首次启动导入）
shared/         初始文章种子数据
drizzle/        数据库迁移 SQL（启动时自动应用）
standalone/     独立部署层：server.ts 服务器、build.mjs 前端构建、sdk-package/ SDK 兼容层
Dockerfile / docker-compose.yml / .env.example
```
