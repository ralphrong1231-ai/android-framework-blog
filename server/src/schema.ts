import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// 学习进度打勾（未登录/站长本地进度）：key 形如 "kp-3-2" 或 "weekly-0"。
export const progress = sqliteTable("progress", {
  key: text("key").primaryKey(),
  done: integer("done").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// 面试模拟记录。
export const mockRecords = sqliteTable("mock_records", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(), // YYYY-MM-DD，用户填写的模拟日期
  sessionType: text("session_type").notNull(),
  score: integer("score"), // 0-100，可空
  notes: text("notes").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// 博客用户：role=admin 最高权限，user 只能收藏/记自己的进度。
export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(), // PBKDF2-SHA256，格式 iterations:saltHex:hashHex
  role: text("role", { enum: ["admin", "user"] }).notNull().default("user"),
  disabled: integer("disabled").notNull().default(0),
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
  author: text("author").notNull().default("Suzuki"),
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

export const meta = sqliteTable("meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull().default(""),
});
