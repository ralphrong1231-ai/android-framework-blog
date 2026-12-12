import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq, like, or } from "drizzle-orm";
import * as schema from "./schema";
import { KNOWLEDGE } from "../../client/src/data/knowledge";
import { MODULES } from "../../client/src/data/modules";
import { SEED_ARTICLES } from "../../shared/seedArticles";
import { IMPORTED_ARTICLES } from "./importedArticles";

/* ---------- 密码与会话（PBKDF2-SHA256 + 服务端 session） ---------- */
const enc = new TextEncoder();
const toHex = (buf: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(buf as ArrayBuffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex: string) => new Uint8Array(hex.match(/../g)?.map((h) => parseInt(h, 16)) ?? []);

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as unknown as ArrayBuffer, iterations: 120000 }, key, 256);
  return `120000:${toHex(salt)}:${toHex(bits)}`;
}
async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [iterStr, saltHex, hashHex] = stored.split(":");
  if (!iterStr || !saltHex || !hashHex) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: fromHex(saltHex) as unknown as ArrayBuffer, iterations: Number(iterStr) }, key, 256);
  return toHex(bits) === hashHex;
}
async function tokenHash(token: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", enc.encode(token)));
}

type Db = ReturnType<Ctx["db"]>;
type UserRow = typeof schema.users.$inferSelect;

async function ensureAdmin(db: Db) {
  const [existing] = await db.select().from(schema.users).where(eq(schema.users.username, "ruiao"));
  if (!existing) {
    // 并发首访（多端同时打开）时另一个请求可能已插入，冲突直接忽略而非 500。
    await db.insert(schema.users).values({
      username: "ruiao",
      // 管理员初始密码：由环境变量 ADMIN_INITIAL_PASSWORD 注入（见 .env.example），
      // 未设置时用站长指定的默认值；首次登录后必须在账号页改掉。
      passwordHash: await hashPassword(process.env.ADMIN_INITIAL_PASSWORD || "ruiao1231"),
      role: "admin",
    }).onConflictDoNothing();
  }
}
async function ensureSeedArticles(db: Db) {
  const [flag] = await db.select().from(schema.meta).where(eq(schema.meta.key, "articles_seeded"));
  if (flag && flag.value !== "seeding") return;
  if (!flag) {
    // 先抢占标记再写文章：并发首访只有一个请求真正导入，其余等待它完成。
    const claimed = await db.insert(schema.meta)
      .values({ key: "articles_seeded", value: "seeding" })
      .onConflictDoNothing().returning();
    if (claimed.length > 0) {
      for (const a of SEED_ARTICLES) {
        const when = new Date(`${a.date}T12:00:00`);
        await db.insert(schema.articles).values({
          title: a.title, category: a.category, tags: JSON.stringify(a.tags), summary: a.summary,
          body: a.body, status: "published", sourceUrl: a.sourceUrl, author: "芮傲",
          createdAt: when, updatedAt: when,
        });
      }
      await db.update(schema.meta).set({ value: "1" })
        .where(eq(schema.meta.key, "articles_seeded"));
      return;
    }
  }
  // 另一个请求正在导入：等它写完再返回，避免读到空文章列表。
  for (let i = 0; i < 40; i++) {
    const [current] = await db.select().from(schema.meta)
      .where(eq(schema.meta.key, "articles_seeded"));
    if (current && current.value !== "seeding") return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
/* 旧笔记站 148 篇全量导入：按原文链接/标题与现有文章（含 6 篇种子）去重，
   已存在的保留原行（点赞/评论/收藏不受影响）；旧站密码文章导入为草稿。
   meta 标记保证只导入一次，管理员之后删掉的文章不会被重新导入。 */
async function ensureLegacyImport(db: Db): Promise<{ imported: number; skipped: number }> {
  const [flag] = await db.select().from(schema.meta)
    .where(eq(schema.meta.key, "legacy_imported_v1"));
  if (flag && flag.value !== "importing") return { imported: 0, skipped: IMPORTED_ARTICLES.length };
  if (!flag) {
    const claimed = await db.insert(schema.meta)
      .values({ key: "legacy_imported_v1", value: "importing" })
      .onConflictDoNothing().returning();
    if (claimed.length > 0) {
      const existing = await db.select({
        title: schema.articles.title, sourceUrl: schema.articles.sourceUrl,
      }).from(schema.articles);
      const seenUrls = new Set(existing.map((r) => r.sourceUrl).filter(Boolean));
      const seenTitles = new Set(existing.map((r) => r.title));
      let imported = 0;
      for (const a of IMPORTED_ARTICLES) {
        if (seenUrls.has(a.sourceUrl) || seenTitles.has(a.title)) continue;
        const created = new Date(`${a.date}T12:00:00`);
        const updated = new Date(a.updatedAt);
        await db.insert(schema.articles).values({
          title: a.title, category: a.category, tags: JSON.stringify(a.tags),
          summary: a.summary, body: a.body, status: a.status, sourceUrl: a.sourceUrl,
          author: "芮傲",
          createdAt: Number.isNaN(created.getTime()) ? new Date() : created,
          updatedAt: Number.isNaN(updated.getTime()) ? created : updated,
        });
        seenUrls.add(a.sourceUrl);
        seenTitles.add(a.title);
        imported++;
      }
      await db.update(schema.meta).set({ value: "1" })
        .where(eq(schema.meta.key, "legacy_imported_v1"));
      return { imported, skipped: IMPORTED_ARTICLES.length - imported };
    }
  }
  // 另一个请求正在导入：等它写完，避免读到不完整的文章列表。
  for (let i = 0; i < 100; i++) {
    const [current] = await db.select().from(schema.meta)
      .where(eq(schema.meta.key, "legacy_imported_v1"));
    if (current && current.value !== "importing") break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return { imported: 0, skipped: IMPORTED_ARTICLES.length };
}
async function currentUser(db: Db, token?: string): Promise<UserRow | null> {
  if (!token) return null;
  const [sess] = await db.select().from(schema.sessions)
    .where(eq(schema.sessions.tokenHash, await tokenHash(token)));
  if (!sess || sess.expiresAt.getTime() < Date.now()) return null;
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, sess.userId));
  if (!user || user.disabled === 1) return null;
  return user;
}
async function requireUser(db: Db, token?: string): Promise<UserRow> {
  const user = await currentUser(db, token);
  if (!user) throw new Error("请先登录");
  return user;
}
async function requireAdmin(db: Db, token?: string): Promise<UserRow> {
  const user = await requireUser(db, token);
  if (user.role !== "admin") throw new Error("只有管理员（ruiao）能修改内容");
  return user;
}
async function newSession(db: Db, userId: number): Promise<string> {
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  await db.insert(schema.sessions).values({
    tokenHash: await tokenHash(token), userId,
    expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000),
  });
  return token;
}
const publicUser = (u: UserRow) => ({
  id: u.id, username: u.username, role: u.role, nickname: u.nickname, avatar: u.avatar,
});

// 学习打卡：客户端传本地日期，只接受服务器时间 ±2 天内（跨时区容错），防补打卡刷天数。
const todayField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
async function touchCheckin(db: Db, userId: number, today?: string) {
  if (!today) return;
  const when = new Date(`${today}T12:00:00Z`).getTime();
  if (Number.isNaN(when) || Math.abs(when - Date.now()) > 2 * 24 * 3600 * 1000) return;
  await db.insert(schema.checkins).values({ userId, date: today }).onConflictDoNothing();
}

const tokenField = z.string().max(128).optional();
const articleShape = z.object({
  id: z.number(), title: z.string(), category: z.string(), tags: z.array(z.string()),
  summary: z.string(), body: z.string(), status: z.string(), sourceUrl: z.string(),
  author: z.string(), createdAt: z.string(), updatedAt: z.string(),
});
// 列表/搜索只回摘要不回正文：148 篇全文约 200 万字，不能每次打开博客全量下发。
const articleSummaryShape = articleShape.omit({ body: true });
const kpOverrideShape = z.object({
  key: z.string(), moduleId: z.number(), question: z.string(), answer: z.string(),
  detail: z.string(), keywords: z.string(), extra: z.string(),
  isReal: z.boolean(), deleted: z.boolean(), isCustom: z.boolean(),
});
const mockRecord = z.object({
  id: z.number(), date: z.string(), sessionType: z.string(),
  score: z.number().nullable(), notes: z.string(),
});
const userShape = z.object({
  id: z.number(), username: z.string(), role: z.string(),
  nickname: z.string(), avatar: z.string(),
});

function toArticle(r: typeof schema.articles.$inferSelect) {
  let tags: string[] = [];
  try { tags = JSON.parse(r.tags) as string[]; } catch { tags = []; }
  return {
    id: r.id, title: r.title, category: r.category, tags, summary: r.summary, body: r.body,
    status: r.status, sourceUrl: r.sourceUrl,
    author: r.author === "Suzuki" ? "芮傲" : r.author, // 旧署名统一显示为芮傲
    createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
  };
}
function toArticleSummary(r: typeof schema.articles.$inferSelect) {
  const { body: _body, ...rest } = toArticle(r);
  return rest;
}

const deepSchema = z.object({
  conclusion: z.string(),
  principle: z.string(),
  flow: z.string(),
  example: z.string(),
  pitfalls: z.string(),
  followUps: z.array(z.object({ q: z.string(), a: z.string() })).min(2).max(5),
  summary: z.string(),
});


function deepPrompt(moduleTitle: string, question: string, answer: string,
  detail: string, keywords: string, extra: string): string {
  return [
    `为 Android Framework 面试知识点写「详解版」。所属模块：${moduleTitle}`,
    `问题：${question}`,
    `全面版答案（不要复述原句，要讲得更深）：${answer}`,
    `全面版讲解（在此基础上补原理、流程、例子，不要重复）：${detail}`,
    keywords ? `背诵关键词：${keywords}` : "",
    extra ? `易错/真题补充：${extra}` : "",
    "",
    "硬性要求：",
    "1. 零废话：每句话必须有信息量。禁止套话、过渡句、总结式重复、凑字数；宁可短，不可水。",
    "2. 通俗易懂：先人话后术语，难概念用一个贴切的比方说清，再落回准确术语。",
    "3. conclusion：一句话核心结论（面试开口第一句）。",
    "4. principle：原理拆解——为什么这样设计、解决了什么矛盾、关键机制怎么运转。",
    "5. flow：完整流程/源码走读——按顺序写调用链，标注关键类与文件路径（只写确信存在的，不编造 API/类名/路径）；涉及版本差异时标注（如 8.1 与 13/16 的不同），不确定就明说以对应版本源码为准。",
    "6. example：一个真实例子或真实故障场景。优先贴合站长做过的方向：运行时权限/PMS、Sensor 接入、SELinux 节点权限、闹钟/保活、SystemUI 定制；不贴合就用通用真实场景，不要硬编站长经历。",
    "7. pitfalls：易混点与对比——和相近概念的区别、常见答错点，每条写清「错在哪、正确是什么」。",
    "8. followUps：面试追问链 3 条，追问要层层深入，答法给可直接口述的要点。",
    "9. summary：一句话收束，能当背诵锚点。",
    "10. 全文中文，技术名词保留英文。总长约 1200-2000 字，信息密度优先。",
  ].filter(Boolean).join("\n");
}

export const Actions = {
  /* ---------- 博客与学习状态（公开读） ---------- */
  getBlog: defineAction({
    description: "读取博客文章摘要列表（含点赞/评论数）、知识点覆盖层、当前登录用户与收藏。",
    request: z.object({ token: tokenField }),
    response: z.object({
      articles: z.array(articleSummaryShape),
      kpOverrides: z.array(kpOverrideShape),
      user: userShape.nullable(),
      favorites: z.array(z.string()),
      likeCounts: z.record(z.string(), z.number()),
      commentCounts: z.record(z.string(), z.number()),
      likedArticleIds: z.array(z.number()),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureAdmin(db);
      await ensureSeedArticles(db);
      await ensureLegacyImport(db);
      const user = await currentUser(db, args.token);
      const rows = await db.select().from(schema.articles)
        .orderBy(desc(schema.articles.createdAt), desc(schema.articles.id));
      const visible = user?.role === "admin" ? rows : rows.filter((r) => r.status === "published");
      const overrides = await db.select().from(schema.kpOverrides);
      const favs = user
        ? await db.select().from(schema.favorites).where(eq(schema.favorites.userId, user.id))
        : [];
      const likes = await db.select().from(schema.articleLikes);
      const likeCounts: Record<string, number> = {};
      for (const l of likes) likeCounts[String(l.articleId)] = (likeCounts[String(l.articleId)] ?? 0) + 1;
      const allComments = await db.select().from(schema.comments);
      const commentCounts: Record<string, number> = {};
      for (const c of allComments) {
        commentCounts[String(c.articleId)] = (commentCounts[String(c.articleId)] ?? 0) + 1;
      }
      return {
        articles: visible.map(toArticleSummary),
        kpOverrides: overrides.map((o) => ({
          key: o.key, moduleId: o.moduleId, question: o.question, answer: o.answer,
          detail: o.detail, keywords: o.keywords, extra: o.extra,
          isReal: o.isReal === 1, deleted: o.deleted === 1, isCustom: o.isCustom === 1,
        })),
        user: user ? publicUser(user) : null,
        favorites: favs.map((f) => f.itemKey),
        likeCounts,
        commentCounts,
        likedArticleIds: user
          ? likes.filter((l) => l.userId === user.id).map((l) => l.articleId)
          : [],
      };
    },
  }),

  getArticle: defineAction({
    description: "按 id 读取一篇文章全文（草稿仅管理员可见）。",
    request: z.object({ token: tokenField, id: z.number().int().positive() }),
    response: z.object({ article: articleShape.nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await currentUser(db, args.token);
      const [row] = await db.select().from(schema.articles)
        .where(eq(schema.articles.id, args.id));
      if (!row || (row.status !== "published" && user?.role !== "admin")) {
        return { article: null };
      }
      return { article: toArticle(row) };
    },
  }),

  searchArticles: defineAction({
    description: "服务端全文搜索博客文章（标题/摘要/分类/标签/正文），返回摘要列表。",
    request: z.object({
      token: tokenField,
      query: z.string().trim().min(1).max(80),
    }),
    response: z.object({ articles: z.array(articleSummaryShape) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await currentUser(db, args.token);
      // SQLite LIKE 无默认转义符：去掉 % 与反斜杠，_ 作通配符可接受（仍能命中原文）。
      const pattern = `%${args.query.replace(/[%\\]/g, "")}%`;
      const rows = await db.select().from(schema.articles)
        .where(or(
          like(schema.articles.title, pattern),
          like(schema.articles.summary, pattern),
          like(schema.articles.category, pattern),
          like(schema.articles.tags, pattern),
          like(schema.articles.body, pattern),
        ))
        .orderBy(desc(schema.articles.createdAt), desc(schema.articles.id))
        .limit(80);
      const visible = user?.role === "admin"
        ? rows : rows.filter((r) => r.status === "published");
      return { articles: visible.map(toArticleSummary) };
    },
  }),

  importLegacyArticles: defineAction({
    description: "把旧笔记站 Ra Android Notes 的 148 篇文章全量导入博客（与现有文章按原文链接/标题去重，只导入一次）。",
    request: z.object({}),
    response: z.object({
      total: z.number(), published: z.number(), drafts: z.number(),
      imported: z.number(), skipped: z.number(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      await ensureSeedArticles(db);
      const { imported, skipped } = await ensureLegacyImport(db);
      const rows = await db.select({ status: schema.articles.status }).from(schema.articles);
      ctx.invalidateQueries();
      return {
        total: rows.length,
        published: rows.filter((r) => r.status === "published").length,
        drafts: rows.filter((r) => r.status !== "published").length,
        imported, skipped,
      };
    },
  }),

  getState: defineAction({
    description: "读取学习进度、模拟面试记录，以及登录用户的笔记/错题本/阅读历史/打卡（跟账号云同步）。",
    request: z.object({ token: tokenField }),
    response: z.object({
      progress: z.record(z.string(), z.boolean()),
      mockRecords: z.array(mockRecord),
      notes: z.array(z.object({
        kpKey: z.string(), moduleId: z.number(), body: z.string(), updatedAt: z.string(),
      })),
      wrongBook: z.array(z.object({
        kpKey: z.string(), moduleId: z.number(), wrongCount: z.number(), lastWrongAt: z.string(),
      })),
      history: z.array(z.object({
        itemKey: z.string(), kind: z.string(), title: z.string(),
        moduleId: z.number().nullable(), kpIndex: z.number().nullable(),
        articleId: z.number().nullable(), updatedAt: z.string(),
      })),
      checkins: z.array(z.string()),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await currentUser(db, args.token);
      const progress: Record<string, boolean> = {};
      if (user) {
        const rows = await db.select().from(schema.userProgress)
          .where(eq(schema.userProgress.userId, user.id));
        for (const row of rows) progress[row.key] = row.done === 1;
      } else {
        const rows = await db.select().from(schema.progress);
        for (const row of rows) progress[row.key] = row.done === 1;
      }
      // 模拟记录归属：普通用户只看自己的；管理员看自己的+早期站长记录；未登录只看早期站长记录。
      const allRecords = await db.select().from(schema.mockRecords)
        .orderBy(desc(schema.mockRecords.date), desc(schema.mockRecords.id));
      const records = allRecords.filter((r) =>
        user
          ? r.userId === user.id || (user.role === "admin" && r.userId === null)
          : r.userId === null);
      const notes = user
        ? await db.select().from(schema.kpNotes)
            .where(eq(schema.kpNotes.userId, user.id))
            .orderBy(desc(schema.kpNotes.updatedAt))
        : [];
      const wrong = user
        ? await db.select().from(schema.wrongBook)
            .where(eq(schema.wrongBook.userId, user.id))
            .orderBy(desc(schema.wrongBook.lastWrongAt))
        : [];
      const history = user
        ? await db.select().from(schema.readingHistory)
            .where(eq(schema.readingHistory.userId, user.id))
            .orderBy(desc(schema.readingHistory.updatedAt))
        : [];
      const checkinRows = user
        ? await db.select().from(schema.checkins)
            .where(eq(schema.checkins.userId, user.id))
            .orderBy(asc(schema.checkins.date))
        : [];
      return {
        progress,
        mockRecords: records.map((r) => ({
          id: r.id, date: r.date, sessionType: r.sessionType, score: r.score, notes: r.notes,
        })),
        notes: notes.map((n) => ({
          kpKey: n.kpKey, moduleId: n.moduleId, body: n.body,
          updatedAt: n.updatedAt.toISOString(),
        })),
        wrongBook: wrong.map((w) => ({
          kpKey: w.kpKey, moduleId: w.moduleId, wrongCount: w.wrongCount,
          lastWrongAt: w.lastWrongAt.toISOString(),
        })),
        history: history.slice(0, 30).map((h) => ({
          itemKey: h.itemKey, kind: h.kind, title: h.title,
          moduleId: h.moduleId, kpIndex: h.kpIndex, articleId: h.articleId,
          updatedAt: h.updatedAt.toISOString(),
        })),
        checkins: checkinRows.map((c) => c.date),
      };
    },
  }),

  setProgress: defineAction({
    description: "设置某个知识点或清单项的完成状态（登录用户存自己的进度）。",
    request: z.object({
      key: z.string().min(1).max(80), done: z.boolean(), token: tokenField, today: todayField,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await currentUser(db, args.token);
      if (user && args.done) await touchCheckin(db, user.id, args.today);
      if (user) {
        await db.insert(schema.userProgress)
          .values({ userId: user.id, key: args.key, done: args.done ? 1 : 0, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: [schema.userProgress.userId, schema.userProgress.key],
            set: { done: args.done ? 1 : 0, updatedAt: new Date() },
          });
      } else {
        await db.insert(schema.progress)
          .values({ key: args.key, done: args.done ? 1 : 0, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: schema.progress.key,
            set: { done: args.done ? 1 : 0, updatedAt: new Date() },
          });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setProgressBulk: defineAction({
    description: "批量设置多个知识点的完成状态（整模块打勾/取消）。",
    request: z.object({
      keys: z.array(z.string().min(1).max(80)).min(1).max(80),
      done: z.boolean(), token: tokenField, today: todayField,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await currentUser(db, args.token);
      if (user && args.done) await touchCheckin(db, user.id, args.today);
      const now = new Date();
      for (const key of args.keys) {
        if (user) {
          await db.insert(schema.userProgress)
            .values({ userId: user.id, key, done: args.done ? 1 : 0, updatedAt: now })
            .onConflictDoUpdate({
              target: [schema.userProgress.userId, schema.userProgress.key],
              set: { done: args.done ? 1 : 0, updatedAt: now },
            });
        } else {
          await db.insert(schema.progress)
            .values({ key, done: args.done ? 1 : 0, updatedAt: now })
            .onConflictDoUpdate({
              target: schema.progress.key, set: { done: args.done ? 1 : 0, updatedAt: now },
            });
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  /* ---------- 注册 / 登录 / 账号 ---------- */
  register: defineAction({
    description: "注册普通用户账号并登录（用户名唯一，密码哈希存储）。",
    request: z.object({
      username: z.string().trim().min(2, "用户名至少 2 个字符").max(32)
        .regex(/^[\w\u4e00-\u9fa5-]+$/, "用户名只能含字母、数字、下划线、连字符和中文"),
      password: z.string().min(6, "密码至少 6 位").max(72),
    }),
    response: z.object({ token: z.string(), user: userShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureAdmin(db);
      const [existing] = await db.select().from(schema.users)
        .where(eq(schema.users.username, args.username));
      if (existing) throw new Error("这个用户名已被注册，换一个试试");
      const [created] = await db.insert(schema.users).values({
        username: args.username, passwordHash: await hashPassword(args.password), role: "user",
      }).returning();
      if (!created) throw new Error("注册失败，请重试");
      ctx.invalidateQueries();
      return { token: await newSession(db, created.id), user: publicUser(created) };
    },
  }),

  login: defineAction({
    description: "用用户名和密码登录，返回服务端会话 token。",
    request: z.object({
      username: z.string().trim().min(1, "请输入用户名").max(32),
      password: z.string().min(1, "请输入密码").max(72),
    }),
    response: z.object({ token: z.string(), user: userShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureAdmin(db);
      const [user] = await db.select().from(schema.users)
        .where(eq(schema.users.username, args.username));
      if (!user || !(await verifyPassword(args.password, user.passwordHash))) {
        throw new Error("用户名或密码不对");
      }
      if (user.disabled === 1) throw new Error("这个账号已被管理员禁用");
      // 管理员首次登录：把既有本地打勾进度迁入管理员个人进度，不丢失。
      if (user.role === "admin") {
        const mine = await db.select().from(schema.userProgress)
          .where(eq(schema.userProgress.userId, user.id));
        if (mine.length === 0) {
          const legacy = await db.select().from(schema.progress);
          for (const row of legacy) {
            await db.insert(schema.userProgress).values({
              userId: user.id, key: row.key, done: row.done, updatedAt: new Date(),
            }).onConflictDoNothing();
          }
        }
      }
      ctx.invalidateQueries();
      return { token: await newSession(db, user.id), user: publicUser(user) };
    },
  }),

  logout: defineAction({
    description: "退出登录，销毁服务端会话。",
    request: z.object({ token: tokenField }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.token) {
        await db.delete(schema.sessions)
          .where(eq(schema.sessions.tokenHash, await tokenHash(args.token)));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  changePassword: defineAction({
    description: "修改自己的密码（需验证旧密码，其他会话失效）。",
    request: z.object({
      token: tokenField,
      oldPassword: z.string().min(1, "请输入旧密码").max(72),
      newPassword: z.string().min(6, "新密码至少 6 位").max(72),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      if (!(await verifyPassword(args.oldPassword, user.passwordHash))) {
        throw new Error("旧密码不对");
      }
      await db.update(schema.users)
        .set({ passwordHash: await hashPassword(args.newPassword) })
        .where(eq(schema.users.id, user.id));
      const keep = args.token ? await tokenHash(args.token) : "";
      const all = await db.select().from(schema.sessions)
        .where(eq(schema.sessions.userId, user.id));
      for (const s of all) {
        if (s.tokenHash !== keep) {
          await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, s.tokenHash));
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listUsers: defineAction({
    description: "管理员查看全部注册用户。",
    request: z.object({ token: tokenField }),
    response: z.object({
      users: z.array(z.object({
        id: z.number(), username: z.string(), role: z.string(),
        nickname: z.string(), avatar: z.string(),
        disabled: z.boolean(), createdAt: z.string(),
      })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.token);
      const rows = await db.select().from(schema.users).orderBy(schema.users.id);
      return {
        users: rows.map((u) => ({
          id: u.id, username: u.username, role: u.role,
          nickname: u.nickname, avatar: u.avatar,
          disabled: u.disabled === 1, createdAt: u.createdAt.toISOString(),
        })),
      };
    },
  }),

  adminManageUser: defineAction({
    description: "管理员禁用/启用普通用户，或重置其密码。",
    request: z.object({
      token: tokenField,
      userId: z.number().int().positive(),
      action: z.enum(["disable", "enable", "resetPassword"]),
      newPassword: z.string().min(6, "新密码至少 6 位").max(72).optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.token);
      const [target] = await db.select().from(schema.users)
        .where(eq(schema.users.id, args.userId));
      if (!target) throw new Error("用户不存在");
      if (target.role === "admin") throw new Error("不能对管理员账号做这个操作");
      if (args.action === "resetPassword") {
        if (!args.newPassword) throw new Error("请填写要重置成的新密码");
        await db.update(schema.users)
          .set({ passwordHash: await hashPassword(args.newPassword) })
          .where(eq(schema.users.id, target.id));
        await db.delete(schema.sessions).where(eq(schema.sessions.userId, target.id));
      } else {
        await db.update(schema.users)
          .set({ disabled: args.action === "disable" ? 1 : 0 })
          .where(eq(schema.users.id, target.id));
        if (args.action === "disable") {
          await db.delete(schema.sessions).where(eq(schema.sessions.userId, target.id));
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  toggleFavorite: defineAction({
    description: "收藏或取消收藏一个知识点/文章（登录用户）。",
    request: z.object({ token: tokenField, itemKey: z.string().min(1).max(80) }),
    response: z.object({ favorited: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      const [existing] = await db.select().from(schema.favorites).where(and(
        eq(schema.favorites.userId, user.id), eq(schema.favorites.itemKey, args.itemKey)));
      if (existing) {
        await db.delete(schema.favorites).where(and(
          eq(schema.favorites.userId, user.id), eq(schema.favorites.itemKey, args.itemKey)));
        ctx.invalidateQueries();
        return { favorited: false };
      }
      await db.insert(schema.favorites).values({ userId: user.id, itemKey: args.itemKey });
      ctx.invalidateQueries();
      return { favorited: true };
    },
  }),

  /* ---------- 个人中心：资料 / 点赞评论 / 笔记 / 错题本 / 历史 / 打卡 ---------- */
  updateProfile: defineAction({
    description: "修改自己的昵称和头像（个人中心）。",
    request: z.object({
      token: tokenField,
      nickname: z.string().trim().max(24, "昵称最多 24 个字符"),
      avatar: z.string().trim().max(32),
    }),
    response: z.object({ user: userShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      await db.update(schema.users)
        .set({ nickname: args.nickname, avatar: args.avatar })
        .where(eq(schema.users.id, user.id));
      ctx.invalidateQueries();
      return { user: { ...publicUser(user), nickname: args.nickname, avatar: args.avatar } };
    },
  }),

  toggleLike: defineAction({
    description: "给文章点赞或取消点赞（登录用户）。",
    request: z.object({ token: tokenField, articleId: z.number().int().positive() }),
    response: z.object({ liked: z.boolean(), likeCount: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      const [article] = await db.select().from(schema.articles)
        .where(eq(schema.articles.id, args.articleId));
      if (!article || (article.status !== "published" && user.role !== "admin")) {
        throw new Error("文章不存在");
      }
      const [existing] = await db.select().from(schema.articleLikes).where(and(
        eq(schema.articleLikes.userId, user.id),
        eq(schema.articleLikes.articleId, args.articleId)));
      let liked: boolean;
      if (existing) {
        await db.delete(schema.articleLikes).where(and(
          eq(schema.articleLikes.userId, user.id),
          eq(schema.articleLikes.articleId, args.articleId)));
        liked = false;
      } else {
        await db.insert(schema.articleLikes)
          .values({ userId: user.id, articleId: args.articleId }).onConflictDoNothing();
        liked = true;
      }
      const rows = await db.select().from(schema.articleLikes)
        .where(eq(schema.articleLikes.articleId, args.articleId));
      ctx.invalidateQueries();
      return { liked, likeCount: rows.length };
    },
  }),

  getComments: defineAction({
    description: "读取一篇文章的评论列表（公开读）。",
    request: z.object({ token: tokenField, articleId: z.number().int().positive() }),
    response: z.object({
      comments: z.array(z.object({
        id: z.number(), body: z.string(), createdAt: z.string(), mine: z.boolean(),
        author: z.object({
          username: z.string(), nickname: z.string(), avatar: z.string(), role: z.string(),
        }),
      })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await currentUser(db, args.token);
      const rows = await db.select().from(schema.comments)
        .where(eq(schema.comments.articleId, args.articleId))
        .orderBy(asc(schema.comments.createdAt), asc(schema.comments.id));
      const authors = await db.select().from(schema.users);
      const byId = new Map(authors.map((u) => [u.id, u]));
      return {
        comments: rows.map((c) => {
          const a = byId.get(c.userId);
          return {
            id: c.id, body: c.body, createdAt: c.createdAt.toISOString(),
            mine: !!user && c.userId === user.id,
            author: {
              username: a?.username ?? "已注销用户",
              nickname: a?.nickname ?? "",
              avatar: a?.avatar ?? "",
              role: a?.role ?? "user",
            },
          };
        }),
      };
    },
  }),

  addComment: defineAction({
    description: "给文章发表评论（登录用户）。",
    request: z.object({
      token: tokenField,
      articleId: z.number().int().positive(),
      body: z.string().trim().min(1, "评论不能为空").max(1000, "评论最多 1000 字"),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      const [article] = await db.select().from(schema.articles)
        .where(eq(schema.articles.id, args.articleId));
      if (!article || (article.status !== "published" && user.role !== "admin")) {
        throw new Error("文章不存在");
      }
      const [created] = await db.insert(schema.comments).values({
        articleId: args.articleId, userId: user.id, body: args.body,
      }).returning();
      if (!created) throw new Error("评论失败，请重试");
      ctx.invalidateQueries();
      return { id: created.id };
    },
  }),

  deleteComment: defineAction({
    description: "删除评论（本人删自己的，管理员可删任意）。",
    request: z.object({ token: tokenField, id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      const [comment] = await db.select().from(schema.comments)
        .where(eq(schema.comments.id, args.id));
      if (!comment) throw new Error("评论不存在");
      if (comment.userId !== user.id && user.role !== "admin") {
        throw new Error("只能删除自己的评论");
      }
      await db.delete(schema.comments).where(eq(schema.comments.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveNote: defineAction({
    description: "保存知识点私人笔记（仅自己可见；内容清空则删除笔记）。",
    request: z.object({
      token: tokenField,
      kpKey: z.string().min(1).max(80),
      moduleId: z.number().int().min(1).max(28),
      body: z.string().max(5000, "笔记最多 5000 字"),
      today: todayField,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      if (!args.body.trim()) {
        await db.delete(schema.kpNotes).where(and(
          eq(schema.kpNotes.userId, user.id), eq(schema.kpNotes.kpKey, args.kpKey)));
      } else {
        await db.insert(schema.kpNotes).values({
          userId: user.id, kpKey: args.kpKey, moduleId: args.moduleId,
          body: args.body, updatedAt: new Date(),
        }).onConflictDoUpdate({
          target: [schema.kpNotes.userId, schema.kpNotes.kpKey],
          set: { body: args.body, moduleId: args.moduleId, updatedAt: new Date() },
        });
        await touchCheckin(db, user.id, args.today);
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  markWrong: defineAction({
    description: "把知识点/真题加入错题本（闪卡或抽题标记没记住时调用，重复标记累加次数）。",
    request: z.object({
      token: tokenField,
      kpKey: z.string().min(1).max(80),
      moduleId: z.number().int().min(1).max(28),
      today: todayField,
    }),
    response: z.object({ ok: z.boolean(), wrongCount: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      const [existing] = await db.select().from(schema.wrongBook).where(and(
        eq(schema.wrongBook.userId, user.id), eq(schema.wrongBook.kpKey, args.kpKey)));
      const wrongCount = (existing?.wrongCount ?? 0) + 1;
      await db.insert(schema.wrongBook).values({
        userId: user.id, kpKey: args.kpKey, moduleId: args.moduleId,
        wrongCount, lastWrongAt: new Date(),
      }).onConflictDoUpdate({
        target: [schema.wrongBook.userId, schema.wrongBook.kpKey],
        set: { wrongCount, moduleId: args.moduleId, lastWrongAt: new Date() },
      });
      await touchCheckin(db, user.id, args.today);
      ctx.invalidateQueries();
      return { ok: true, wrongCount };
    },
  }),

  markMastered: defineAction({
    description: "标记已掌握，把知识点/真题移出错题本。",
    request: z.object({ token: tokenField, kpKey: z.string().min(1).max(80) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      await db.delete(schema.wrongBook).where(and(
        eq(schema.wrongBook.userId, user.id), eq(schema.wrongBook.kpKey, args.kpKey)));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  recordReading: defineAction({
    description: "记录最近阅读的文章/知识点（支撑继续学习），并自动打卡。",
    request: z.object({
      token: tokenField,
      itemKey: z.string().min(1).max(80),
      kind: z.enum(["article", "kp"]),
      title: z.string().max(500).default(""),
      moduleId: z.number().int().min(1).max(28).optional(),
      kpIndex: z.number().int().min(0).max(200).optional(),
      articleId: z.number().int().positive().optional(),
      today: todayField,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      const values = {
        userId: user.id, itemKey: args.itemKey, kind: args.kind, title: args.title,
        moduleId: args.moduleId ?? null, kpIndex: args.kpIndex ?? null,
        articleId: args.articleId ?? null, updatedAt: new Date(),
      };
      await db.insert(schema.readingHistory).values(values).onConflictDoUpdate({
        target: [schema.readingHistory.userId, schema.readingHistory.itemKey],
        set: values,
      });
      await touchCheckin(db, user.id, args.today);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  checkIn: defineAction({
    description: "手动学习打卡（只能打今天，日期为用户本地日期）。",
    request: z.object({
      token: tokenField,
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式应为 YYYY-MM-DD"),
    }),
    response: z.object({ ok: z.boolean(), already: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      const when = new Date(`${args.date}T12:00:00Z`).getTime();
      if (Number.isNaN(when) || Math.abs(when - Date.now()) > 2 * 24 * 3600 * 1000) {
        throw new Error("只能打卡今天");
      }
      const [existing] = await db.select().from(schema.checkins).where(and(
        eq(schema.checkins.userId, user.id), eq(schema.checkins.date, args.date)));
      if (!existing) {
        await db.insert(schema.checkins)
          .values({ userId: user.id, date: args.date }).onConflictDoNothing();
      }
      ctx.invalidateQueries();
      return { ok: true, already: !!existing };
    },
  }),

  /* ---------- 文章 CRUD（管理员） ---------- */
  saveArticle: defineAction({
    description: "管理员新增或编辑博客文章（Markdown、分类、标签、草稿/发布）。",
    request: z.object({
      token: tokenField,
      id: z.number().int().positive().optional(),
      title: z.string().trim().min(1, "标题不能为空").max(200),
      category: z.string().trim().min(1).max(40).default("未分类"),
      tags: z.array(z.string().trim().min(1).max(30)).max(12).default([]),
      summary: z.string().max(600).default(""),
      body: z.string().max(300000).default(""), // 导入的长文最长约 13.6 万字，管理员也要能编辑
      status: z.enum(["draft", "published"]).default("draft"),
      sourceUrl: z.string().max(500).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.token);
      const values = {
        title: args.title, category: args.category, tags: JSON.stringify(args.tags),
        summary: args.summary, body: args.body, status: args.status,
        sourceUrl: args.sourceUrl, updatedAt: new Date(),
      };
      if (args.id) {
        const [existing] = await db.select().from(schema.articles)
          .where(eq(schema.articles.id, args.id));
        if (!existing) throw new Error("文章不存在");
        await db.update(schema.articles).set(values).where(eq(schema.articles.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const [created] = await db.insert(schema.articles)
        .values({ ...values, author: "芮傲" }).returning();
      if (!created) throw new Error("保存失败，请重试");
      ctx.invalidateQueries();
      return { id: created.id };
    },
  }),

  deleteArticle: defineAction({
    description: "管理员删除一篇博客文章。",
    request: z.object({ token: tokenField, id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.token);
      await db.delete(schema.articles).where(eq(schema.articles.id, args.id));
      await db.delete(schema.articleLikes).where(eq(schema.articleLikes.articleId, args.id));
      await db.delete(schema.comments).where(eq(schema.comments.articleId, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  /* ---------- 知识点 CRUD（管理员，覆盖层） ---------- */
  saveKp: defineAction({
    description: "管理员新增或编辑知识点（含详解版手写内容）。",
    request: z.object({
      token: tokenField,
      key: z.string().min(1).max(80), // 内置 kp-m-i 或 custom-…
      moduleId: z.number().int().min(1).max(28),
      question: z.string().trim().min(1, "问题不能为空").max(500),
      answer: z.string().trim().min(1, "答案不能为空").max(8000),
      detail: z.string().max(30000).default(""),
      keywords: z.string().max(2000).default(""),
      extra: z.string().max(8000).default(""),
      deep: z.string().max(60000).default(""),
      isReal: z.boolean().default(false),
      isCustom: z.boolean().default(false),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.token);
      const values = {
        key: args.key, moduleId: args.moduleId, question: args.question, answer: args.answer,
        detail: args.detail, keywords: args.keywords, extra: args.extra,
        isReal: args.isReal ? 1 : 0, deleted: 0, isCustom: args.isCustom ? 1 : 0,
        updatedAt: new Date(),
      };
      await db.insert(schema.kpOverrides).values(values).onConflictDoUpdate({
        target: schema.kpOverrides.key, set: values,
      });
      if (args.deep.trim()) {
        await db.insert(schema.deepCache)
          .values({ key: args.key, kind: "text", content: args.deep, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: schema.deepCache.key,
            set: { kind: "text", content: args.deep, updatedAt: new Date() },
          });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteKp: defineAction({
    description: "管理员删除知识点（内置知识点以覆盖层标记删除，可恢复）。",
    request: z.object({
      token: tokenField, key: z.string().min(1).max(80),
      moduleId: z.number().int().min(1).max(28), isCustom: z.boolean().default(false),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.token);
      if (args.isCustom) {
        await db.delete(schema.kpOverrides).where(eq(schema.kpOverrides.key, args.key));
      } else {
        const values = {
          key: args.key, moduleId: args.moduleId, deleted: 1, updatedAt: new Date(),
        };
        await db.insert(schema.kpOverrides).values(values).onConflictDoUpdate({
          target: schema.kpOverrides.key, set: { deleted: 1, updatedAt: new Date() },
        });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  /* ---------- 详解版 ---------- */
  getDeep: defineAction({
    description: "读取知识点详解版；未生成时按知识点内容生成并缓存（登录用户可触发，管理员可重新生成）。",
    request: z.object({
      token: tokenField,
      key: z.string().min(1).max(80),
      moduleId: z.number().int().min(1).max(28),
      index: z.number().int().min(0).max(200).optional(),
      force: z.boolean().default(false),
    }),
    response: z.object({
      kind: z.string(), // json | text | missing
      deep: deepSchema.nullable(),
      text: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await currentUser(db, args.token);
      const [cached] = await db.select().from(schema.deepCache)
        .where(eq(schema.deepCache.key, args.key));
      if (cached && !args.force) {
        if (cached.kind === "text") return { kind: "text", deep: null, text: cached.content };
        try {
          return { kind: "json", deep: deepSchema.parse(JSON.parse(cached.content)), text: "" };
        } catch { /* 缓存损坏则重新生成 */ }
      }
      if (args.force && user?.role !== "admin") throw new Error("只有管理员能重新生成详解");
      // 内置知识点内容由服务端按序号校验，未登录也可触发首次生成（生成后缓存）；
      // 自定义知识点需登录，避免任意内容写入缓存。
      if (!user && args.key.startsWith("custom-")) return { kind: "missing", deep: null, text: "" };

      // 内容来源：管理员覆盖层优先，其次内置知识点；自定义知识点用覆盖层内容。
      const [override] = await db.select().from(schema.kpOverrides)
        .where(eq(schema.kpOverrides.key, args.key));
      let question = "", answer = "", detail = "", keywords = "", extra = "";
      if (override && override.question) {
        ({ question, answer, detail, keywords, extra } = override);
      } else if (args.index !== undefined) {
        const kp = (KNOWLEDGE[args.moduleId] ?? [])[args.index];
        if (!kp) throw new Error("知识点不存在");
        [question, answer, detail, keywords] = kp;
        extra = kp[4] ?? "";
      } else {
        throw new Error("知识点不存在");
      }
      const moduleTitle = MODULES.find((m) => m.id === args.moduleId)?.title ?? "";
      const deep = await ctx.inference.complete(
        deepPrompt(moduleTitle, question, answer, detail, keywords, extra),
        { schema: deepSchema, timeout_secs: 240 },
      );
      await db.insert(schema.deepCache)
        .values({ key: args.key, kind: "json", content: JSON.stringify(deep), updatedAt: new Date() })
        .onConflictDoUpdate({
          target: schema.deepCache.key,
          set: { kind: "json", content: JSON.stringify(deep), updatedAt: new Date() },
        });
      ctx.invalidateQueries();
      return { kind: "json", deep, text: "" };
    },
  }),

  pregenerateDeep: defineAction({
    description: "批量预生成尚未缓存的知识点详解版（定时任务调用，幂等）。",
    request: z.object({ limit: z.number().int().min(1).max(24).default(16) }),
    response: z.object({ generated: z.number(), remaining: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const cachedRows = await db.select().from(schema.deepCache);
      const cached = new Set(cachedRows.map((r) => r.key));
      const missing: { key: string; moduleId: number; index: number }[] = [];
      for (const [mid, arr] of Object.entries(KNOWLEDGE)) {
        arr.forEach((_kp, index) => {
          const key = `kp-${mid}-${index}`;
          if (!cached.has(key)) missing.push({ key, moduleId: Number(mid), index });
        });
      }
      const batch = missing.slice(0, args.limit);
      let generated = 0;
      // 并发 4 路生成，单条失败不影响其他条，下轮定时再补。
      for (let i = 0; i < batch.length; i += 4) {
        const slice = batch.slice(i, i + 4);
        const results = await Promise.allSettled(slice.map(async (item) => {
          const kp = (KNOWLEDGE[item.moduleId] ?? [])[item.index];
          if (!kp) return;
          const moduleTitle = MODULES.find((m) => m.id === item.moduleId)?.title ?? "";
          const deep = await ctx.inference.complete(
            deepPrompt(moduleTitle, kp[0], kp[1], kp[2], kp[3], kp[4] ?? ""),
            { schema: deepSchema, timeout_secs: 240 },
          );
          await db.insert(schema.deepCache)
            .values({ key: item.key, kind: "json", content: JSON.stringify(deep), updatedAt: new Date() })
            .onConflictDoNothing();
        }));
        generated += results.filter((r) => r.status === "fulfilled").length;
      }
      ctx.invalidateQueries();
      return { generated, remaining: missing.length - generated };
    },
  }),

  /* ---------- 模拟记录（登录用户记自己的；未登录为早期站长记录） ---------- */
  addMockRecord: defineAction({
    description: "新增一条模拟面试记录（日期、场次类型、得分、复盘要点），登录后跟账号同步。",
    request: z.object({
      token: tokenField,
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式应为 YYYY-MM-DD"),
      sessionType: z.string().trim().min(1, "请选择场次类型").max(32),
      score: z.number().int().min(0).max(100).nullable(),
      notes: z.string().max(2000).default(""),
      today: todayField,
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await currentUser(db, args.token);
      const [inserted] = await db.insert(schema.mockRecords).values({
        userId: user?.id ?? null,
        date: args.date, sessionType: args.sessionType, score: args.score, notes: args.notes,
      }).returning();
      if (!inserted) throw new Error("保存失败，请重试");
      if (user) await touchCheckin(db, user.id, args.today);
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  deleteMockRecord: defineAction({
    description: "删除一条模拟面试记录（自己的，或管理员删早期站长记录）。",
    request: z.object({ token: tokenField, id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await currentUser(db, args.token);
      const [record] = await db.select().from(schema.mockRecords)
        .where(eq(schema.mockRecords.id, args.id));
      if (!record) throw new Error("记录不存在");
      const allowed = record.userId === null
        ? !user || user.role === "admin"
        : !!user && (record.userId === user.id || user.role === "admin");
      if (!allowed) throw new Error("只能删除自己的模拟记录");
      await db.delete(schema.mockRecords).where(eq(schema.mockRecords.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
