import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// 学习进度打勾（未登录/站长本地进度）：key 形如 "kp-3-2" 或 "weekly-0"。
export const progress = sqliteTable("progress", {
  key: text("key").primaryKey(),
  done: integer("done").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// 面试模拟记录。userId 为空的是早期站长记录（管理员可见/可管），
// 登录用户新增的记录带 userId，只在自己的个人中心与模拟页出现。
export const mockRecords = sqliteTable("mock_records", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id"),
  date: text("date").notNull(), // YYYY-MM-DD，用户填写的模拟日期
  sessionType: text("session_type").notNull(),
  score: integer("score"), // 0-100，可空
  notes: text("notes").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// 博客用户：role=admin 最高权限，user 只能收藏/记自己的进度。
// 新注册以邮箱为登录标识（唯一、小写存储）；旧账号可无邮箱，仍可用用户名登录。
export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull().unique(),
  email: text("email").unique(),
  emailVerifiedAt: integer("email_verified_at", { mode: "timestamp_ms" }),
  passwordHash: text("password_hash").notNull(), // PBKDF2-SHA256，格式 iterations:saltHex:hashHex
  nickname: text("nickname").notNull().default(""), // 个人中心可编辑，空则显示用户名
  avatar: text("avatar").notNull().default(""), // 头像预设 id，空则显示昵称首字
  role: text("role", { enum: ["admin", "user"] }).notNull().default("user"),
  disabled: integer("disabled").notNull().default(0),
  failedLoginCount: integer("failed_login_count").notNull().default(0),
  lockedUntil: integer("locked_until", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 邮箱验证码：只存 PBKDF2 哈希，10 分钟过期，最多尝试 5 次，成功后立即消费。
export const emailVerificationCodes = sqliteTable("email_verification_codes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull(),
  purpose: text("purpose", { enum: ["register", "reset"] }).notNull(),
  codeHash: text("code_hash").notNull(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  consumedAt: integer("consumed_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 无感知工作量证明挑战：服务端发随机 nonce，客户端算 SHA-256 前导零，单次使用。
export const powChallenges = sqliteTable("pow_challenges", {
  id: text("id").primaryKey(),
  purpose: text("purpose", {
    enum: ["register", "login", "send_code", "reset"],
  }).notNull(),
  nonce: text("nonce").notNull(),
  difficulty: integer("difficulty").notNull(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  usedAt: integer("used_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 限流事件：bucket_key 只存哈希（邮箱/IP/设备/用户维度），不保存原始 IP。
export const authRateEvents = sqliteTable("auth_rate_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  bucketKey: text("bucket_key").notNull(),
  action: text("action").notNull(),
  success: integer("success").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 服务端会话：只存 token 的 SHA-256 哈希。
export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: integer("user_id").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 博客文章（Markdown 正文）。
export const articles = sqliteTable("articles", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  category: text("category").notNull().default("未分类"),
  tags: text("tags").notNull().default("[]"),
  summary: text("summary").notNull().default(""),
  body: text("body").notNull().default(""),
  status: text("status", { enum: ["draft", "published"] }).notNull().default("draft"),
  sourceUrl: text("source_url").notNull().default(""),
  author: text("author").notNull().default("芮傲"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 知识点覆盖层：内置 254 个的编辑/删除、管理员新增的自定义知识点。
// key：内置 kp-<模块>-<序号>，自定义 custom-<时间戳>。
export const kpOverrides = sqliteTable("kp_overrides", {
  key: text("key").primaryKey(),
  moduleId: integer("module_id").notNull(),
  question: text("question").notNull().default(""),
  answer: text("answer").notNull().default(""),
  detail: text("detail").notNull().default(""),
  keywords: text("keywords").notNull().default(""),
  extra: text("extra").notNull().default(""),
  isReal: integer("is_real").notNull().default(0),
  deleted: integer("deleted").notNull().default(0),
  isCustom: integer("is_custom").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 详解版缓存：kind=json 为结构化生成内容，text 为管理员手写。
export const deepCache = sqliteTable("deep_cache", {
  key: text("key").primaryKey(),
  kind: text("kind", { enum: ["json", "text"] }).notNull().default("json"),
  content: text("content").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const favorites = sqliteTable("favorites", {
  userId: integer("user_id").notNull(),
  itemKey: text("item_key").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const userProgress = sqliteTable("user_progress", {
  userId: integer("user_id").notNull(),
  key: text("key").notNull(),
  done: integer("done").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 文章点赞（登录用户）。
export const articleLikes = sqliteTable("article_likes", {
  userId: integer("user_id").notNull(),
  articleId: integer("article_id").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 文章评论：本人可删自己的，管理员可删任意。
export const comments = sqliteTable("comments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  articleId: integer("article_id").notNull(),
  userId: integer("user_id").notNull(),
  body: text("body").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 知识点私人笔记：仅本人可见，跟账号走。
export const kpNotes = sqliteTable("kp_notes", {
  userId: integer("user_id").notNull(),
  kpKey: text("kp_key").notNull(), // 知识点 id（kp-<模块>-<序号> 或 custom-…）
  moduleId: integer("module_id").notNull(),
  body: text("body").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 错题本：闪卡/抽题标记「没记住」自动入册，标记已掌握后删除。
// kpKey 也可以是真题 id（抽题答错的真题同样入册）。
export const wrongBook = sqliteTable("wrong_book", {
  userId: integer("user_id").notNull(),
  kpKey: text("kp_key").notNull(),
  moduleId: integer("module_id").notNull(),
  wrongCount: integer("wrong_count").notNull().default(1),
  lastWrongAt: integer("last_wrong_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 最近阅读：打开文章/知识点时记录，支撑首页「继续学习」与个人中心历史。
export const readingHistory = sqliteTable("reading_history", {
  userId: integer("user_id").notNull(),
  itemKey: text("item_key").notNull(), // article-<id> 或知识点 id
  kind: text("kind", { enum: ["article", "kp"] }).notNull(),
  title: text("title").notNull().default(""),
  moduleId: integer("module_id"),
  kpIndex: integer("kp_index"),
  articleId: integer("article_id"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 学习打卡：date 为用户本地日期 YYYY-MM-DD，学习行为自动打卡，也可手动打卡。
export const checkins = sqliteTable("checkins", {
  userId: integer("user_id").notNull(),
  date: text("date").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const meta = sqliteTable("meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull().default(""),
});
