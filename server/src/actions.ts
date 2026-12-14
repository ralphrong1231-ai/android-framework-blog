import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq, gte, lt, or, sql } from "drizzle-orm";
import * as schema from "./schema";
import { KNOWLEDGE } from "../../client/src/data/knowledge";
import { MODULES } from "../../client/src/data/modules";
import { SEED_ARTICLES } from "../../shared/seedArticles";
import { IMPORTED_ARTICLES } from "./importedArticles";
import { privileged } from "@space/privileged";

/* ---------- 密码与会话（PBKDF2-SHA256 + 服务端 session） ---------- */
// 只把这类错误文案返回给访客；数据库/发信等内部错误在独立部署层统一打码。
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserFacingError";
  }
}
function fail(message: string): never {
  throw new UserFacingError(message);
}

const enc = new TextEncoder();
const toHex = (buf: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(buf as ArrayBuffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex: string) => new Uint8Array(hex.match(/../g)?.map((h) => parseInt(h, 16)) ?? []);
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const PASSWORD_ITERATIONS = 600000;
async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as unknown as ArrayBuffer, iterations: PASSWORD_ITERATIONS }, key, 256);
  return `${PASSWORD_ITERATIONS}:${toHex(salt)}:${toHex(bits)}`;
}
async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [iterStr, saltHex, hashHex] = stored.split(":");
  if (!iterStr || !saltHex || !hashHex) return false;
  const iterations = Number(iterStr);
  if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 2000000) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: fromHex(saltHex) as unknown as ArrayBuffer, iterations }, key, 256);
  return timingSafeEqual(toHex(bits), hashHex);
}
// 用户不存在时也跑一次同成本校验，减少用响应时间枚举账号的空间。
const DUMMY_PASSWORD_HASH =
  `${PASSWORD_ITERATIONS}:00112233445566778899aabbccddeeff:${"0".repeat(64)}`;
async function tokenHash(token: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", enc.encode(token)));
}

type Db = ReturnType<Ctx["db"]>;
type UserRow = typeof schema.users.$inferSelect;

async function ensureAdmin(ctx: Ctx, db: Db) {
  const [existing] = await db.select().from(schema.users).where(eq(schema.users.username, "ruiao"));
  if (!existing) {
    // 初始密码只来自环境变量或私有文件随机生成，公开源码不含默认密码。
    const initial = await ctx.executePrivileged(
      privileged.getInitialAdminPassword,
      { spaceDir: ctx.spaceDir },
    );
    // 并发首访（多端同时打开）时另一个请求可能已插入，冲突直接忽略而非 500。
    await db.insert(schema.users).values({
      username: "ruiao",
      passwordHash: await hashPassword(initial.password),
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
  if (!user) fail("请先登录");
  return user;
}
async function requireAdmin(db: Db, token?: string): Promise<UserRow> {
  const user = await requireUser(db, token);
  if (user.role !== "admin") fail("只有管理员（ruiao）能修改内容");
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
  id: u.id, username: u.username, email: u.email ?? "",
  emailVerified: !!u.emailVerifiedAt,
  role: u.role, nickname: u.nickname, avatar: u.avatar,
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

/* ---------- 注册安全：邮箱验证码 / PoW / 蜜罐 / 限流 ----------
 * Muse 主站 action 上下文不提供客户端 IP，因此主站使用邮箱+设备+全局限流；
 * SMTP 通过 privileged 通道真发；主站配置存数据库（密码加密，见下），
 * 独立部署版由 standalone/server.ts 注入真实 IP，SMTP 可用环境变量或 .private 文件。
 */
type RegistrationMode = "email" | "closed"; // 注册必须邮箱验证码，无免验证码模式
type PowPurpose = "register" | "login" | "send_code" | "reset";
interface MailMessage { to: string; subject: string; text: string }
type SecurityCtx = Ctx & {
  clientIp?: string;
  emailDeliveryConfigured?: boolean;
  defaultRegistrationMode?: RegistrationMode;
  defaultPowDifficulty?: number;
  sendEmail?: (message: MailMessage) => Promise<void>;
};
const CODE_TTL_SECONDS = 600;
const CODE_RESEND_COOLDOWN_SECONDS = 60;
const CODE_MAX_ATTEMPTS = 5;
const POW_TTL_SECONDS = 600;
const POW_MIN_AGE_MS = 1200;

async function getMeta(db: Db, key: string): Promise<string | null> {
  const [row] = await db.select().from(schema.meta).where(eq(schema.meta.key, key));
  return row?.value ?? null;
}
async function setMeta(db: Db, key: string, value: string) {
  await db.insert(schema.meta).values({ key, value }).onConflictDoUpdate({
    target: schema.meta.key, set: { value },
  });
}
async function securitySettings(ctx: Ctx, db: Db): Promise<{
  mode: RegistrationMode; powDifficulty: number;
}> {
  const securityCtx = ctx as SecurityCtx;
  const modeRaw = (await getMeta(db, "registration_mode")) ||
    securityCtx.defaultRegistrationMode || "email";
  const mode: RegistrationMode =
    modeRaw === "closed" ? "closed" : "email"; // 历史 "open" 一律按邮箱验证码处理
  const difficultyRaw = Number(
    (await getMeta(db, "pow_difficulty")) ||
    securityCtx.defaultPowDifficulty || 16,
  );
  const powDifficulty = Number.isFinite(difficultyRaw)
    ? Math.min(22, Math.max(10, Math.round(difficultyRaw)))
    : 16;
  return { mode, powDifficulty };
}
/* SMTP 配置存储：Muse 主站运行时站点目录不可写（.private/ 写不进去，
 * 这正是此前保存失败、页面一直显示「当前未配置」的原因），所以页面
 * 保存的配置存站点数据库 meta 表，密码用 AES-GCM 加密后存，状态接口
 * 永不回密码，公开源码/镜像不含配置。独立部署仍可用 SMTP_* 环境变量
 * 或 .private 文件（privileged 兜底），环境变量优先且页面不可覆盖。 */
interface StoredMailConfig {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string; // 仅内存中解密后的明文，永不返回客户端/写日志
  from: string;
  fromName: string;
}
const MAIL_CONFIG_META_KEY = "mail_config_v1";
const MAIL_KEY_META_KEY = "mail_config_key_v1";
async function mailEncryptionKey(db: Db, create: boolean): Promise<CryptoKey | null> {
  let material = await getMeta(db, MAIL_KEY_META_KEY);
  if (!material) {
    if (!create) return null;
    material = toHex(crypto.getRandomValues(new Uint8Array(32)));
    await setMeta(db, MAIL_KEY_META_KEY, material);
  }
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(material));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function encryptMailPassword(db: Db, password: string): Promise<string> {
  const key = await mailEncryptionKey(db, true);
  if (!key) fail("发信配置加密失败，请重试");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as unknown as ArrayBuffer }, key, enc.encode(password),
  );
  return `v1:${toHex(iv)}:${toHex(cipher)}`;
}
async function decryptMailPassword(db: Db, stored: string): Promise<string> {
  const [version, ivHex, cipherHex] = stored.split(":");
  if (version !== "v1" || !ivHex || !cipherHex) return "";
  const key = await mailEncryptionKey(db, false);
  if (!key) return "";
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromHex(ivHex) as unknown as ArrayBuffer },
      key, fromHex(cipherHex) as unknown as ArrayBuffer,
    );
    return new TextDecoder().decode(plain);
  } catch {
    return "";
  }
}
async function readDbMailConfig(db: Db): Promise<StoredMailConfig | null> {
  const raw = await getMeta(db, MAIL_CONFIG_META_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const host = String(parsed.host ?? "");
    const from = String(parsed.from ?? "");
    if (!host || !from) return null;
    return {
      host,
      port: Number(parsed.port || 587),
      secure: !!parsed.secure,
      username: String(parsed.username ?? ""),
      password: await decryptMailPassword(db, String(parsed.passwordEnc ?? "")),
      from,
      fromName: String(parsed.fromName || "RA · RalpRong（芮傲）的博客"),
    };
  } catch {
    return null;
  }
}
function dbMailStatus(config: StoredMailConfig) {
  return {
    configured: !!config.host && (!config.username || !!config.password),
    source: "db",
    host: config.host,
    port: config.port,
    secure: config.secure,
    username: config.username,
    hasPassword: !!config.password,
    from: config.from,
    fromName: config.fromName,
  };
}
async function legacyMailStatus(ctx: Ctx) {
  try {
    return await ctx.executePrivileged(privileged.getMailConfigStatus, {
      spaceDir: ctx.spaceDir,
    });
  } catch {
    // privileged 通道异常不能拖垮注册页/个人中心，按未配置处理并可页面保存。
    return {
      configured: false, source: "none", host: "", port: 587, secure: false,
      username: "", hasPassword: false, from: "",
      fromName: "RA · RalpRong（芮傲）的博客",
    };
  }
}
async function mailConfigStatus(ctx: Ctx, db: Db) {
  const securityCtx = ctx as SecurityCtx;
  if (typeof securityCtx.emailDeliveryConfigured === "boolean" && securityCtx.sendEmail) {
    return {
      configured: securityCtx.emailDeliveryConfigured,
      source: "standalone", host: "", port: 587, secure: false,
      username: "", hasPassword: false, from: "", fromName: "",
    };
  }
  const legacy = await legacyMailStatus(ctx);
  if (legacy.source === "env") return legacy; // 环境变量优先，页面不可覆盖
  const stored = await readDbMailConfig(db);
  if (stored) return dbMailStatus(stored);
  return legacy;
}
async function deliverEmail(ctx: Ctx, db: Db, message: MailMessage) {
  const securityCtx = ctx as SecurityCtx;
  if (securityCtx.sendEmail) {
    await securityCtx.sendEmail(message);
    return;
  }
  const legacy = await legacyMailStatus(ctx);
  if (legacy.source !== "env") {
    const stored = await readDbMailConfig(db);
    if (stored) {
      if (!dbMailStatus(stored).configured) {
        throw new Error("SMTP 配置不完整：已保存主机/发件邮箱但缺密码，请管理员在个人中心重新填写授权码并保存。");
      }
      const result = await ctx.executePrivileged(privileged.sendMailWithConfig, {
        host: stored.host, port: stored.port, secure: stored.secure,
        username: stored.username, password: stored.password,
        from: stored.from, fromName: stored.fromName,
        to: message.to, subject: message.subject, text: message.text,
      });
      if (!result.ok) throw new Error(result.message);
      return;
    }
  }
  await ctx.executePrivileged(privileged.sendMail, {
    spaceDir: ctx.spaceDir,
    to: message.to,
    subject: message.subject,
    text: message.text,
  });
}
async function authConfig(ctx: Ctx, db: Db) {
  const settings = await securitySettings(ctx, db);
  return {
    mode: settings.mode,
    registrationOpen: settings.mode !== "closed",
    emailDeliveryConfigured: (await mailConfigStatus(ctx, db)).configured,
    powDifficulty: settings.powDifficulty,
    codeTtlSeconds: CODE_TTL_SECONDS,
    resendCooldownSeconds: CODE_RESEND_COOLDOWN_SECONDS,
    // 镜像/APP 据此判断 NAS 后端是否可达（不可达时静态层回 online=false 并降级阅读）。
    backend: { online: true, label: "服务端" },
  };
}

const emailField = z.string().trim().toLowerCase().min(3, "请输入邮箱").max(254, "邮箱太长")
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "邮箱格式不对");
const passwordField = z.string().min(8, "密码至少 8 位").max(72, "密码最多 72 位");
const deviceIdField = z.string().trim().min(8).max(128)
  .regex(/^[A-Za-z0-9_-]+$/).optional();
const powProofField = z.object({
  challengeId: z.string().min(16).max(64),
  counter: z.number().int().min(0).max(100000000),
}).optional();
const antiBotFields = {
  // 蜜罐：正常访客看不见也填不到，批量脚本常会把所有字段填满。
  website: z.string().max(200).optional().default(""),
  deviceId: deviceIdField,
  formStartedAt: z.number().int().positive().optional(),
  interactionCount: z.number().int().min(0).max(10000).optional(),
};
interface AntiBotArgs {
  website?: string;
  deviceId?: string;
  formStartedAt?: number;
  interactionCount?: number;
  pow?: { challengeId: string; counter: number };
}

function validatePasswordPolicy(password: string, identifiers: string[] = []) {
  if (password.length < 8 || password.length > 72) fail("密码至少 8 位、最多 72 位");
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    fail("密码需同时包含字母和数字");
  }
  if (/^(.)\1+$/.test(password)) fail("密码不能是同一个字符重复");
  const lower = password.toLowerCase();
  for (const identifier of identifiers) {
    const part = identifier.toLowerCase().split("@")[0] ?? "";
    if (part.length >= 4 && lower.includes(part)) {
      fail("密码不能包含邮箱前缀或用户名");
    }
  }
}
function cleanNickname(value: string): string {
  const nickname = value.trim();
  if (nickname.length > 24) fail("昵称最多 24 个字符");
  if (/[<>\u0000-\u001f\u007f]/.test(nickname)) fail("昵称包含不允许的字符");
  return nickname;
}
const AVATAR_IDS = new Set([
  "", "fox", "panda", "rocket", "robot", "alien", "owl",
  "octopus", "fire", "bolt", "wave", "headphones", "book",
]);
function cleanUserText(value: string, max: number, label: string): string {
  if (value.length > max) fail(`${label}最多 ${max} 字`);
  // 去掉控制字符（保留换行/制表），渲染层再由 React 转义，双层防注入。
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
}

type RateDimension = [string, string];
function authDimensions(
  ctx: Ctx, identifier: string, deviceId?: string,
): RateDimension[] {
  const dimensions: RateDimension[] = [
    ["identifier", identifier.toLowerCase()],
    ["device", deviceId || "no-device"],
    ["global", "all"],
  ];
  const ip = (ctx as SecurityCtx).clientIp;
  if (ip) dimensions.push(["ip", ip]);
  return dimensions;
}
async function rateBucket(action: string, dimension: string, value: string) {
  return tokenHash(`${action}:${dimension}:${value.toLowerCase()}`);
}
async function recordRate(
  db: Db, action: string, dimensions: RateDimension[], success = true,
) {
  const now = new Date();
  for (const [dimension, value] of dimensions) {
    await db.insert(schema.authRateEvents).values({
      bucketKey: await rateBucket(action, dimension, value),
      action,
      success: success ? 1 : 0,
      createdAt: now,
    });
  }
}
async function countRate(
  db: Db, action: string, dimension: string, value: string,
  windowMs: number, success?: boolean,
): Promise<number> {
  const rows = await db.select().from(schema.authRateEvents).where(and(
    eq(schema.authRateEvents.bucketKey, await rateBucket(action, dimension, value)),
    eq(schema.authRateEvents.action, action),
    gte(schema.authRateEvents.createdAt, new Date(Date.now() - windowMs)),
  ));
  return rows.filter((r) => success === undefined || (r.success === 1) === success).length;
}
async function enforceRate(
  db: Db, action: string, dimensions: RateDimension[],
  limits: { dimension: string; windowMs: number; max: number; success?: boolean }[],
  message = "操作太频繁，请稍后再试",
) {
  const byDimension = new Map(dimensions);
  for (const limit of limits) {
    const value = byDimension.get(limit.dimension);
    if (!value) continue;
    const count = await countRate(
      db, action, limit.dimension, value, limit.windowMs, limit.success,
    );
    if (count >= limit.max) fail(message);
  }
}
async function cleanupSecurityRows(db: Db) {
  const now = Date.now();
  await db.delete(schema.authRateEvents)
    .where(lt(schema.authRateEvents.createdAt, new Date(now - 7 * 24 * 3600 * 1000)));
  await db.delete(schema.powChallenges)
    .where(lt(schema.powChallenges.expiresAt, new Date(now - 3600 * 1000)));
  await db.delete(schema.emailVerificationCodes)
    .where(lt(schema.emailVerificationCodes.expiresAt, new Date(now - 24 * 3600 * 1000)));
}

function leadingZeroBits(bytes: Uint8Array): number {
  let bits = 0;
  for (const byte of bytes) {
    if (byte === 0) {
      bits += 8;
      continue;
    }
    bits += Math.clz32(byte) - 24;
    break;
  }
  return bits;
}
async function issuePowChallenge(
  ctx: Ctx, db: Db, purpose: PowPurpose, deviceId?: string,
) {
  await cleanupSecurityRows(db);
  const dimensions = authDimensions(ctx, purpose, deviceId);
  await enforceRate(db, "pow_issue", dimensions, [
    { dimension: "device", windowMs: 3600 * 1000, max: 60 },
    { dimension: "ip", windowMs: 3600 * 1000, max: 60 },
    { dimension: "global", windowMs: 3600 * 1000, max: 1000 },
  ]);
  await recordRate(db, "pow_issue", dimensions);
  const settings = await securitySettings(ctx, db);
  const difficulty = purpose === "login"
    ? Math.max(12, settings.powDifficulty - 2)
    : settings.powDifficulty;
  const id = toHex(crypto.getRandomValues(new Uint8Array(16)));
  const nonce = toHex(crypto.getRandomValues(new Uint8Array(16)));
  const expiresAt = new Date(Date.now() + POW_TTL_SECONDS * 1000);
  await db.insert(schema.powChallenges).values({
    id, purpose, nonce, difficulty, expiresAt, createdAt: new Date(),
  });
  return {
    challengeId: id,
    nonce,
    difficulty,
    expiresAt: expiresAt.toISOString(),
    minAgeMs: POW_MIN_AGE_MS,
  };
}
async function verifyPow(
  db: Db, purpose: PowPurpose, args: AntiBotArgs,
) {
  if (args.website?.trim()) fail("安全校验未通过，请稍后再试");
  if (!args.pow) fail("安全校验尚未完成，请稍候再提交");
  const [challenge] = await db.select().from(schema.powChallenges)
    .where(eq(schema.powChallenges.id, args.pow.challengeId));
  if (
    !challenge || challenge.purpose !== purpose || challenge.usedAt ||
    challenge.expiresAt.getTime() < Date.now()
  ) {
    fail("安全校验已过期，请刷新后重试");
  }
  if (Date.now() - challenge.createdAt.getTime() < POW_MIN_AGE_MS) {
    fail("安全校验尚未完成，请稍候再提交");
  }
  if (
    args.formStartedAt &&
    Date.now() - args.formStartedAt < 800 &&
    (args.interactionCount ?? 0) === 0
  ) {
    fail("安全校验尚未完成，请稍候再提交");
  }
  const digest = new Uint8Array(await crypto.subtle.digest(
    "SHA-256",
    enc.encode(`${challenge.id}:${challenge.nonce}:${args.pow.counter}`),
  ));
  if (leadingZeroBits(digest) < challenge.difficulty) {
    const attempts = challenge.attempts + 1;
    await db.update(schema.powChallenges).set({
      attempts,
      usedAt: attempts >= 5 ? new Date() : null,
    }).where(eq(schema.powChallenges.id, challenge.id));
    fail("安全校验未通过，请刷新后重试");
  }
  await db.update(schema.powChallenges)
    .set({ usedAt: new Date() })
    .where(eq(schema.powChallenges.id, challenge.id));
}

async function findUserByEmail(db: Db, email: string): Promise<UserRow | null> {
  const [user] = await db.select().from(schema.users)
    .where(eq(schema.users.email, email.toLowerCase()));
  return user ?? null;
}
async function findUserByIdentifier(db: Db, identifier: string): Promise<UserRow | null> {
  const value = identifier.trim();
  const [direct] = await db.select().from(schema.users).where(or(
    eq(schema.users.email, value.toLowerCase()),
    eq(schema.users.username, value),
  ));
  if (direct) return direct;
  const rows = await db.select().from(schema.users);
  return rows.find((u) => u.username.toLowerCase() === value.toLowerCase()) ?? null;
}
async function verifyEmailCode(
  db: Db, email: string, purpose: "register" | "reset", code: string,
) {
  if (!/^\d{6}$/.test(code.trim())) fail("验证码不对或已过期");
  const rows = await db.select().from(schema.emailVerificationCodes).where(and(
    eq(schema.emailVerificationCodes.email, email),
    eq(schema.emailVerificationCodes.purpose, purpose),
  )).orderBy(desc(schema.emailVerificationCodes.createdAt));
  const row = rows.find((r) => !r.consumedAt && r.expiresAt.getTime() >= Date.now());
  if (!row || row.attempts >= CODE_MAX_ATTEMPTS) fail("验证码不对或已过期");
  const attempts = row.attempts + 1;
  await db.update(schema.emailVerificationCodes).set({
    attempts,
    consumedAt: attempts >= CODE_MAX_ATTEMPTS ? new Date() : null,
  }).where(eq(schema.emailVerificationCodes.id, row.id));
  const ok = await verifyPassword(`${email}:${purpose}:${code.trim()}`, row.codeHash);
  if (!ok) fail("验证码不对或已过期");
  await db.update(schema.emailVerificationCodes)
    .set({ consumedAt: new Date() })
    .where(eq(schema.emailVerificationCodes.id, row.id));
}
async function sendVerificationCode(
  ctx: Ctx, db: Db,
  args: AntiBotArgs & { email: string; purpose: "register" | "reset" },
) {
  const settings = await securitySettings(ctx, db);
  const config = await authConfig(ctx, db);
  if (args.purpose === "register" && settings.mode === "closed") {
    fail("站长已关闭新用户注册");
  }
  await verifyPow(db, "send_code", args);
  const dimensions = authDimensions(ctx, args.email, args.deviceId);
  await enforceRate(db, `send_code_${args.purpose}`, dimensions, [
    { dimension: "identifier", windowMs: CODE_RESEND_COOLDOWN_SECONDS * 1000, max: 1 },
    { dimension: "identifier", windowMs: 3600 * 1000, max: 5 },
    { dimension: "identifier", windowMs: 24 * 3600 * 1000, max: 10 },
    { dimension: "device", windowMs: 3600 * 1000, max: 10 },
    { dimension: "ip", windowMs: 3600 * 1000, max: 10 },
    { dimension: "global", windowMs: 3600 * 1000, max: 100 },
  ], "验证码发送太频繁，请稍后再试");
  await recordRate(db, `send_code_${args.purpose}`, dimensions);
  if (!config.emailDeliveryConfigured) {
    return {
      ok: false, ...config,
      message: "站长尚未配置发信通道，暂时无法发送邮箱验证码。请联系站长在个人中心配置 SMTP。",
    };
  }
  const existing = await findUserByEmail(db, args.email);
  const shouldSend = args.purpose === "register"
    ? !existing
    : !!existing && existing.disabled !== 1;
  const genericMessage = args.purpose === "register"
    ? "如果这个邮箱可用，验证码已发送，10 分钟内有效。"
    : "如果这个邮箱已注册，验证码已发送，10 分钟内有效。";
  if (!shouldSend) {
    return { ok: true, ...config, message: genericMessage };
  }
  await db.update(schema.emailVerificationCodes)
    .set({ consumedAt: new Date() })
    .where(and(
      eq(schema.emailVerificationCodes.email, args.email),
      eq(schema.emailVerificationCodes.purpose, args.purpose),
      sql`${schema.emailVerificationCodes.consumedAt} IS NULL`,
    ));
  const randomWord = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
  const code = String(randomWord % 1000000).padStart(6, "0");
  const [created] = await db.insert(schema.emailVerificationCodes).values({
    email: args.email,
    purpose: args.purpose,
    codeHash: await hashPassword(`${args.email}:${args.purpose}:${code}`),
    expiresAt: new Date(Date.now() + CODE_TTL_SECONDS * 1000),
    createdAt: new Date(),
  }).returning();
  try {
    await deliverEmail(ctx, db, {
      to: args.email,
      subject: args.purpose === "register"
        ? "RA 博客注册验证码"
        : "RA 博客重置密码验证码",
      text: [
        `你的验证码是：${code}`,
        "",
        "验证码 10 分钟内有效，最多尝试 5 次。",
        "如果不是你本人操作，请忽略这封邮件，不要把验证码告诉任何人。",
        "",
        "RA · RalpRong（芮傲）的博客",
      ].join("\n"),
    });
  } catch (error) {
    if (created) {
      await db.update(schema.emailVerificationCodes)
        .set({ consumedAt: new Date() })
        .where(eq(schema.emailVerificationCodes.id, created.id));
    }
    console.error("email delivery failed", error instanceof Error ? error.name : "unknown");
    if (args.purpose === "reset") {
      return { ok: true, ...config, message: genericMessage };
    }
    const detail = error instanceof Error ? error.message : "未知错误";
    return {
      ok: false, ...config,
      message: `验证码发送失败：${detail.replace(/[\r\n]+/g, " ").slice(0, 300)}`,
    };
  }
  return { ok: true, ...config, message: genericMessage };
}
async function requireMaintenanceAccess(ctx: Ctx, db: Db, token?: string) {
  const viewer = ctx.viewer;
  if (viewer?.source === "local" && viewer.delegate) return;
  await requireAdmin(db, token);
}
async function sensitiveRateLimit(
  db: Db, action: string, userId: number, max: number, windowMs: number,
) {
  const dimensions: RateDimension[] = [["user", String(userId)], ["global", "all"]];
  await enforceRate(db, action, dimensions, [
    { dimension: "user", windowMs, max },
  ]);
  await recordRate(db, action, dimensions);
}
async function publicRateLimit(ctx: Ctx, db: Db, action: string) {
  const dimensions = authDimensions(ctx, action);
  await enforceRate(db, action, dimensions, [
    { dimension: "ip", windowMs: 3600 * 1000, max: 120 },
    { dimension: "global", windowMs: 3600 * 1000, max: 600 },
  ], "请求太频繁，请稍后再试");
  await recordRate(db, action, dimensions);
}
function cleanSourceUrl(value: string): string {
  const url = value.trim();
  if (!url) return "";
  let parsed: URL;
  try { parsed = new URL(url); } catch { fail("原文链接格式不对"); }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    fail("原文链接只允许 http/https");
  }
  return parsed.toString();
}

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
  id: z.number(), username: z.string(), email: z.string(),
  emailVerified: z.boolean(), role: z.string(),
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
    privileged: [privileged.getInitialAdminPassword],
    request: z.object({ token: tokenField }),
    response: z.object({
      articles: z.array(articleSummaryShape),
      kpOverrides: z.array(kpOverrideShape),
      user: userShape.nullable(),
      favorites: z.array(z.string()),
      likeCounts: z.record(z.string(), z.number()),
      commentCounts: z.record(z.string(), z.number()),
      likedArticleIds: z.array(z.number()),
      backend: z.object({ online: z.boolean(), label: z.string() }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureAdmin(ctx, db);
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
        backend: { online: true, label: "服务端" },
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
      await publicRateLimit(ctx, db, "search_articles");
      const user = await currentUser(db, args.token);
      // 参数化子串匹配：用户输入只作绑定参数，%/_ 也不会变成通配符。
      const rows = await db.select().from(schema.articles)
        .where(or(
          sql`instr(lower(${schema.articles.title}), lower(${args.query})) > 0`,
          sql`instr(lower(${schema.articles.summary}), lower(${args.query})) > 0`,
          sql`instr(lower(${schema.articles.category}), lower(${args.query})) > 0`,
          sql`instr(lower(${schema.articles.tags}), lower(${args.query})) > 0`,
          sql`instr(lower(${schema.articles.body}), lower(${args.query})) > 0`,
        ))
        .orderBy(desc(schema.articles.createdAt), desc(schema.articles.id))
        .limit(80);
      const visible = user?.role === "admin"
        ? rows : rows.filter((r) => r.status === "published");
      return { articles: visible.map(toArticleSummary) };
    },
  }),

  importLegacyArticles: defineAction({
    description: "管理员或站长自己的定时任务把旧笔记站 148 篇文章全量导入博客（去重，只导入一次）。",
    request: z.object({ token: tokenField }),
    response: z.object({
      total: z.number(), published: z.number(), drafts: z.number(),
      imported: z.number(), skipped: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireMaintenanceAccess(ctx, db, args.token);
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
      }
      // 模拟记录归属：普通用户只看自己的；管理员看自己的+早期站长记录；未登录不公开。
      const allRecords = await db.select().from(schema.mockRecords)
        .orderBy(desc(schema.mockRecords.date), desc(schema.mockRecords.id));
      const records = allRecords.filter((r) =>
        !!user &&
          (r.userId === user.id || (user.role === "admin" && r.userId === null)));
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
    description: "设置某个知识点或清单项的完成状态（登录用户存自己的进度，未登录不能改站长进度）。",
    request: z.object({
      key: z.string().min(1).max(80), done: z.boolean(), token: tokenField, today: todayField,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      await sensitiveRateLimit(db, "set_progress", user.id, 300, 3600 * 1000);
      if (args.done) await touchCheckin(db, user.id, args.today);
      await db.insert(schema.userProgress)
        .values({ userId: user.id, key: args.key, done: args.done ? 1 : 0, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [schema.userProgress.userId, schema.userProgress.key],
          set: { done: args.done ? 1 : 0, updatedAt: new Date() },
        });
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
      const user = await requireUser(db, args.token);
      await sensitiveRateLimit(db, "set_progress_bulk", user.id, 60, 3600 * 1000);
      if (args.done) await touchCheckin(db, user.id, args.today);
      const now = new Date();
      for (const key of args.keys) {
        await db.insert(schema.userProgress)
          .values({ userId: user.id, key, done: args.done ? 1 : 0, updatedAt: now })
          .onConflictDoUpdate({
            target: [schema.userProgress.userId, schema.userProgress.key],
            set: { done: args.done ? 1 : 0, updatedAt: now },
          });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  /* ---------- 注册 / 登录 / 账号安全 ---------- */
  getAuthConfig: defineAction({
    description: "读取注册模式、发信通道是否已配置与无感知校验难度。",
    privileged: [privileged.getMailConfigStatus],
    request: z.object({}),
    response: z.object({
      mode: z.string(), registrationOpen: z.boolean(),
      emailDeliveryConfigured: z.boolean(), powDifficulty: z.number(),
      codeTtlSeconds: z.number(), resendCooldownSeconds: z.number(),
      backend: z.object({ online: z.boolean(), label: z.string() }),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      return authConfig(ctx, db);
    },
  }),

  getPowChallenge: defineAction({
    description: "签发一次性无感知工作量证明挑战（客户端后台计算，无图片/滑块）。",
    request: z.object({
      purpose: z.enum(["register", "login", "send_code", "reset"]),
      deviceId: deviceIdField,
    }),
    response: z.object({
      challengeId: z.string(), nonce: z.string(), difficulty: z.number(),
      expiresAt: z.string(), minAgeMs: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      return issuePowChallenge(ctx, db, args.purpose, args.deviceId);
    },
  }),

  sendEmailCode: defineAction({
    description: "发送邮箱验证码（注册或找回密码；限流、过期与尝试次数由服务端控制）。",
    privileged: [
      privileged.getMailConfigStatus, privileged.sendMail,
      privileged.sendMailWithConfig, privileged.getInitialAdminPassword,
    ],
    request: z.object({
      email: emailField,
      purpose: z.enum(["register", "reset"]),
      pow: powProofField,
      ...antiBotFields,
    }),
    response: z.object({
      ok: z.boolean(), mode: z.string(), registrationOpen: z.boolean(),
      emailDeliveryConfigured: z.boolean(), powDifficulty: z.number(),
      codeTtlSeconds: z.number(), resendCooldownSeconds: z.number(),
      backend: z.object({ online: z.boolean(), label: z.string() }),
      message: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureAdmin(ctx, db);
      return sendVerificationCode(ctx, db, args);
    },
  }),

  register: defineAction({
    description: "用邮箱和验证码注册普通用户并登录（用户名/昵称可选，密码强哈希存储）。",
    privileged: [privileged.getInitialAdminPassword],
    request: z.object({
      email: emailField,
      username: z.string().trim().max(32).optional(),
      nickname: z.string().trim().max(24).optional(),
      password: passwordField,
      verificationCode: z.string().trim().max(12).optional(),
      pow: powProofField,
      ...antiBotFields,
    }),
    response: z.object({
      token: z.string(), user: userShape,
      recoveryCode: z.string(), message: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureAdmin(ctx, db);
      const settings = await securitySettings(ctx, db);
      if (settings.mode === "closed") fail("站长已关闭新用户注册");
      await verifyPow(db, "register", args);
      const dimensions = authDimensions(ctx, args.email, args.deviceId);
      await enforceRate(db, "register_attempt", dimensions, [
        { dimension: "identifier", windowMs: 3600 * 1000, max: 5 },
        { dimension: "device", windowMs: 3600 * 1000, max: 10 },
        { dimension: "ip", windowMs: 3600 * 1000, max: 10 },
        { dimension: "global", windowMs: 3600 * 1000, max: 100 },
      ], "注册尝试太频繁，请稍后再试");
      await recordRate(db, "register_attempt", dimensions, false);
      await enforceRate(db, "register_success", dimensions, [
        { dimension: "device", windowMs: 10 * 60 * 1000, max: 1 },
        { dimension: "ip", windowMs: 10 * 60 * 1000, max: 3 },
        { dimension: "global", windowMs: 24 * 3600 * 1000, max: 100 },
      ], "注册太频繁，请稍后再试");
      if (await findUserByEmail(db, args.email)) {
        fail("这个邮箱已注册，请直接登录或找回密码");
      }
      const allUsers = await db.select().from(schema.users);
      const taken = new Set(allUsers.map((u) => u.username.toLowerCase()));
      let username = args.username?.trim() ?? "";
      if (username) {
        if (username.length < 2) fail("用户名至少 2 个字符");
        if (!/^[\w\u4e00-\u9fa5-]+$/.test(username)) {
          fail("用户名只能含字母、数字、下划线、连字符和中文");
        }
        if (username.toLowerCase() === "ruiao") fail("这个用户名已被保留");
        if (taken.has(username.toLowerCase())) fail("这个用户名已被注册，换一个试试");
      } else {
        const base = (args.email.split("@")[0] ?? "user")
          .toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "")
          .slice(0, 24) || "user";
        username = base.length >= 2 && base !== "ruiao" ? base : `${base}-user`;
        let suffix = 1;
        while (taken.has(username.toLowerCase())) {
          suffix += 1;
          username = `${base.slice(0, 24)}-${suffix}`;
        }
      }
      const nickname = cleanNickname(args.nickname ?? "");
      validatePasswordPolicy(args.password, [args.email, username]);
      // 注册必须邮箱验证码：没有免验证码路径，SMTP 未配置时发不出码、注册自然不可用。
      if (!args.verificationCode) fail("请输入邮箱验证码");
      await verifyEmailCode(db, args.email, "register", args.verificationCode);
      const emailVerifiedAt = new Date();
      const [created] = await db.insert(schema.users).values({
        username,
        email: args.email,
        emailVerifiedAt,
        nickname,
        passwordHash: await hashPassword(args.password),
        role: "user",
      }).returning();
      if (!created) fail("注册失败，请重试");
      await recordRate(db, "register_success", dimensions, true);
      ctx.invalidateQueries();
      return {
        token: await newSession(db, created.id),
        user: publicUser(created),
        recoveryCode: "",
        message: "注册成功，邮箱已验证。",
      };
    },
  }),

  login: defineAction({
    description: "用邮箱或用户名和密码登录（无感知校验、失败锁定与限流）。",
    privileged: [privileged.getInitialAdminPassword],
    request: z.object({
      identifier: z.string().trim().min(1, "请输入邮箱或用户名").max(254).optional(),
      username: z.string().trim().min(1).max(254).optional(),
      password: z.string().min(1, "请输入密码").max(72),
      pow: powProofField,
      ...antiBotFields,
    }),
    response: z.object({ token: z.string(), user: userShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureAdmin(ctx, db);
      const identifier = (args.identifier || args.username || "").trim();
      if (!identifier) fail("请输入邮箱或用户名");
      await verifyPow(db, "login", args);
      const dimensions = authDimensions(ctx, identifier, args.deviceId);
      await enforceRate(db, "login_failure", dimensions, [
        { dimension: "identifier", windowMs: 15 * 60 * 1000, max: 10 },
        { dimension: "device", windowMs: 15 * 60 * 1000, max: 30 },
        { dimension: "ip", windowMs: 15 * 60 * 1000, max: 30 },
      ], "登录尝试太频繁，请稍后再试");
      const user = await findUserByIdentifier(db, identifier);
      if (user?.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
        fail("登录失败次数过多，账号已临时锁定，请稍后再试");
      }
      const passwordOk = await verifyPassword(
        args.password, user?.passwordHash ?? DUMMY_PASSWORD_HASH,
      );
      if (!user || !passwordOk) {
        await recordRate(db, "login_failure", dimensions, false);
        if (user) {
          const failedLoginCount = user.failedLoginCount + 1;
          const lockedUntil = failedLoginCount >= 5
            ? new Date(Date.now() +
                Math.min(60, 5 * 2 ** (failedLoginCount - 5)) * 60 * 1000)
            : null;
          await db.update(schema.users)
            .set({ failedLoginCount, lockedUntil })
            .where(eq(schema.users.id, user.id));
        }
        fail("邮箱/用户名或密码不对");
      }
      if (user.disabled === 1) fail("这个账号已被管理员禁用");
      await db.update(schema.users)
        .set({ failedLoginCount: 0, lockedUntil: null })
        .where(eq(schema.users.id, user.id));
      await recordRate(db, "login_success", dimensions, true);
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

  resetPassword: defineAction({
    description: "用邮箱验证码重置密码；成功后全部旧会话失效。",
    request: z.object({
      email: emailField,
      verificationCode: z.string().trim().min(1, "请输入验证码").max(12),
      newPassword: passwordField,
      pow: powProofField,
      ...antiBotFields,
    }),
    response: z.object({
      ok: z.boolean(), recoveryCode: z.string(), message: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await verifyPow(db, "reset", args);
      const dimensions = authDimensions(ctx, args.email, args.deviceId);
      await enforceRate(db, "reset_attempt", dimensions, [
        { dimension: "identifier", windowMs: 3600 * 1000, max: 5 },
        { dimension: "device", windowMs: 3600 * 1000, max: 10 },
        { dimension: "ip", windowMs: 3600 * 1000, max: 10 },
        { dimension: "global", windowMs: 3600 * 1000, max: 100 },
      ], "重置尝试太频繁，请稍后再试");
      await recordRate(db, "reset_attempt", dimensions, false);
      validatePasswordPolicy(args.newPassword, [args.email]);
      const user = await findUserByEmail(db, args.email);
      await verifyEmailCode(db, args.email, "reset", args.verificationCode);
      if (!user || user.disabled === 1) fail("验证码不对或已过期");
      await db.update(schema.users).set({
        passwordHash: await hashPassword(args.newPassword),
        emailVerifiedAt: new Date(),
        failedLoginCount: 0,
        lockedUntil: null,
      }).where(eq(schema.users.id, user.id));
      await db.delete(schema.sessions).where(eq(schema.sessions.userId, user.id));
      ctx.invalidateQueries();
      return {
        ok: true, recoveryCode: "",
        message: "密码已重置，旧登录已全部失效，请用新密码登录。",
      };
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
      newPassword: passwordField,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      await sensitiveRateLimit(db, "change_password", user.id, 5, 3600 * 1000);
      if (!(await verifyPassword(args.oldPassword, user.passwordHash))) {
        fail("旧密码不对");
      }
      validatePasswordPolicy(args.newPassword, [user.email ?? "", user.username]);
      await db.update(schema.users).set({
        passwordHash: await hashPassword(args.newPassword),
        failedLoginCount: 0,
        lockedUntil: null,
      }).where(eq(schema.users.id, user.id));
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

  regenerateRecoveryCode: defineAction({
    description: "主站使用邮箱找回密码，不生成本机恢复码。",
    request: z.object({
      token: tokenField,
      password: z.string().min(1).max(72),
    }),
    response: z.object({
      ok: z.boolean(), recoveryCode: z.string(), message: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      if (!(await verifyPassword(args.password, user.passwordHash))) {
        fail("密码不对");
      }
      return {
        ok: false, recoveryCode: "",
        message: "主站请用邮箱验证码找回密码，不需要恢复码。",
      };
    },
  }),

  listUsers: defineAction({
    description: "管理员查看全部注册用户。",
    request: z.object({ token: tokenField }),
    response: z.object({
      users: z.array(z.object({
        id: z.number(), username: z.string(), email: z.string(),
        emailVerified: z.boolean(), role: z.string(),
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
          id: u.id, username: u.username, email: u.email ?? "",
          emailVerified: !!u.emailVerifiedAt, role: u.role,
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
      newPassword: passwordField.optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(db, args.token);
      await sensitiveRateLimit(db, "admin_manage_user", admin.id, 30, 3600 * 1000);
      const [target] = await db.select().from(schema.users)
        .where(eq(schema.users.id, args.userId));
      if (!target) fail("用户不存在");
      if (target.role === "admin") fail("不能对管理员账号做这个操作");
      if (args.action === "resetPassword") {
        if (!args.newPassword) fail("请填写要重置成的新密码");
        validatePasswordPolicy(args.newPassword, [target.email ?? "", target.username]);
        await db.update(schema.users).set({
          passwordHash: await hashPassword(args.newPassword),
          failedLoginCount: 0,
          lockedUntil: null,
        }).where(eq(schema.users.id, target.id));
        await db.delete(schema.sessions).where(eq(schema.sessions.userId, target.id));
      } else {
        await db.update(schema.users).set({
          disabled: args.action === "disable" ? 1 : 0,
          failedLoginCount: args.action === "enable" ? 0 : target.failedLoginCount,
          lockedUntil: args.action === "enable" ? null : target.lockedUntil,
        }).where(eq(schema.users.id, target.id));
        if (args.action === "disable") {
          await db.delete(schema.sessions).where(eq(schema.sessions.userId, target.id));
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  adminUpdateSecuritySettings: defineAction({
    description: "管理员设置注册模式与无感知校验难度。",
    privileged: [privileged.getMailConfigStatus],
    request: z.object({
      token: tokenField,
      mode: z.enum(["email", "closed"]),
      powDifficulty: z.number().int().min(10).max(22),
    }),
    response: z.object({
      mode: z.string(), registrationOpen: z.boolean(),
      emailDeliveryConfigured: z.boolean(), powDifficulty: z.number(),
      codeTtlSeconds: z.number(), resendCooldownSeconds: z.number(),
      backend: z.object({ online: z.boolean(), label: z.string() }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(db, args.token);
      await sensitiveRateLimit(db, "admin_security_settings", admin.id, 20, 3600 * 1000);
      await setMeta(db, "registration_mode", args.mode);
      await setMeta(db, "pow_difficulty", String(args.powDifficulty));
      ctx.invalidateQueries();
      return authConfig(ctx, db);
    },
  }),

  adminGetMailConfig: defineAction({
    description: "管理员查看 SMTP 发信配置状态（不返回密码）。",
    privileged: [privileged.getMailConfigStatus],
    request: z.object({ token: tokenField }),
    response: z.object({
      configured: z.boolean(), source: z.string(), host: z.string(),
      port: z.number(), secure: z.boolean(), username: z.string(),
      hasPassword: z.boolean(), from: z.string(), fromName: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.token);
      return mailConfigStatus(ctx, db);
    },
  }),

  adminSaveMailConfig: defineAction({
    description: "管理员保存 SMTP 发信配置到站点数据库（密码加密存储、不回显）。",
    privileged: [privileged.getMailConfigStatus],
    request: z.object({
      token: tokenField,
      host: z.string().trim().min(1).max(255),
      port: z.number().int().min(1).max(65535),
      secure: z.boolean(),
      username: z.string().trim().max(320),
      password: z.string().max(500),
      from: emailField,
      fromName: z.string().trim().max(80),
    }),
    response: z.object({
      configured: z.boolean(), source: z.string(), host: z.string(),
      port: z.number(), secure: z.boolean(), username: z.string(),
      hasPassword: z.boolean(), from: z.string(), fromName: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(db, args.token);
      await sensitiveRateLimit(db, "admin_mail_config", admin.id, 30, 3600 * 1000);
      const legacy = await legacyMailStatus(ctx);
      if (legacy.source === "env") {
        fail("SMTP 已由服务器环境变量（SMTP_*）配置，不能在页面覆盖；请改服务器环境变量。");
      }
      const host = args.host.trim().toLowerCase()
        .replace(/^https?:\/\//, "").replace(/\/.*$/, "");
      if (!/^[A-Za-z0-9.-]+$/.test(host) || !host.includes(".")) {
        fail(`SMTP 主机名不对：「${args.host.trim()}」不是合法主机名（Gmail 填 smtp.gmail.com，不要带 https:// 或端口）。`);
      }
      // 端口与加密方式自动对齐，避免 587 勾 SSL 直连这类必失败组合。
      const secure = args.port === 465 ? true : args.port === 587 ? false : args.secure;
      const username = args.username.trim();
      // Gmail 应用专用密码的空格不是密码的一部分，自动去掉。
      const typedPassword = args.password.replace(/\s+/g, "");
      const existing = await readDbMailConfig(db);
      const password = typedPassword || existing?.password || "";
      if (username && !password) {
        fail("请填写 SMTP 密码/授权码（Gmail 用应用专用密码 16 位，不是登录密码）。");
      }
      if (/[\r\n]/.test(username + args.from + args.fromName)) {
        fail("发信配置包含不允许的字符（换行），请检查用户名、发件邮箱与发件人名称。");
      }
      const config: StoredMailConfig = {
        host, port: args.port, secure, username, password,
        from: args.from.trim().toLowerCase(),
        fromName: args.fromName.trim() || "RA · RalpRong（芮傲）的博客",
      };
      await setMeta(db, MAIL_CONFIG_META_KEY, JSON.stringify({
        host: config.host, port: config.port, secure: config.secure,
        username: config.username,
        passwordEnc: password ? await encryptMailPassword(db, password) : "",
        from: config.from, fromName: config.fromName,
      }));
      ctx.invalidateQueries();
      return dbMailStatus(config);
    },
  }),

  adminTestMailConfig: defineAction({
    description: "管理员发送一封测试邮件，验证 SMTP 配置。",
    privileged: [
      privileged.getMailConfigStatus, privileged.sendMail,
      privileged.sendMailWithConfig,
    ],
    request: z.object({ token: tokenField, to: emailField }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(db, args.token);
      await sensitiveRateLimit(db, "admin_test_mail", admin.id, 10, 3600 * 1000);
      const status = await mailConfigStatus(ctx, db);
      if (!status.configured) {
        fail("尚未保存 SMTP 配置：先在上方填好主机、端口、用户名、授权码和发件邮箱，点「保存 SMTP 配置」，再发送测试邮件。");
      }
      try {
        await deliverEmail(ctx, db, {
          to: args.to,
          subject: "RA 博客发信测试",
          text: "这是一封测试邮件。收到说明博客的邮箱验证码发信通道已配置成功。",
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : "未知错误";
        console.error("test email failed", error instanceof Error ? error.name : "unknown");
        fail(`测试邮件发送失败：${detail.replace(/[\r\n]+/g, " ").slice(0, 420)}`);
      }
      return { ok: true, message: `测试邮件已发送到 ${args.to}，请查收（也看一下垃圾箱）。` };
    },
  }),

  toggleFavorite: defineAction({
    description: "收藏或取消收藏一个知识点/文章（登录用户）。",
    request: z.object({ token: tokenField, itemKey: z.string().min(1).max(80) }),
    response: z.object({ favorited: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      await sensitiveRateLimit(db, "toggle_favorite", user.id, 120, 3600 * 1000);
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
      await sensitiveRateLimit(db, "update_profile", user.id, 30, 3600 * 1000);
      const nickname = cleanNickname(args.nickname);
      if (!AVATAR_IDS.has(args.avatar)) fail("头像选项不对");
      await db.update(schema.users)
        .set({ nickname, avatar: args.avatar })
        .where(eq(schema.users.id, user.id));
      ctx.invalidateQueries();
      return { user: { ...publicUser(user), nickname, avatar: args.avatar } };
    },
  }),

  toggleLike: defineAction({
    description: "给文章点赞或取消点赞（登录用户）。",
    request: z.object({ token: tokenField, articleId: z.number().int().positive() }),
    response: z.object({ liked: z.boolean(), likeCount: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.token);
      await sensitiveRateLimit(db, "toggle_like", user.id, 120, 3600 * 1000);
      const [article] = await db.select().from(schema.articles)
        .where(eq(schema.articles.id, args.articleId));
      if (!article || (article.status !== "published" && user.role !== "admin")) {
        fail("文章不存在");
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
      const [article] = await db.select().from(schema.articles)
        .where(eq(schema.articles.id, args.articleId));
      if (!article || (article.status !== "published" && user?.role !== "admin")) {
        return { comments: [] };
      }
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
      await sensitiveRateLimit(db, "add_comment", user.id, 20, 3600 * 1000);
      const [article] = await db.select().from(schema.articles)
        .where(eq(schema.articles.id, args.articleId));
      if (!article || (article.status !== "published" && user.role !== "admin")) {
        fail("文章不存在");
      }
      const body = cleanUserText(args.body.trim(), 1000, "评论");
      if (!body) fail("评论不能为空");
      const [created] = await db.insert(schema.comments).values({
        articleId: args.articleId, userId: user.id, body,
      }).returning();
      if (!created) fail("评论失败，请重试");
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
      await sensitiveRateLimit(db, "delete_comment", user.id, 60, 3600 * 1000);
      const [comment] = await db.select().from(schema.comments)
        .where(eq(schema.comments.id, args.id));
      if (!comment) fail("评论不存在");
      if (comment.userId !== user.id && user.role !== "admin") {
        fail("只能删除自己的评论");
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
      await sensitiveRateLimit(db, "save_note", user.id, 60, 3600 * 1000);
      const body = cleanUserText(args.body, 5000, "笔记");
      if (!body.trim()) {
        await db.delete(schema.kpNotes).where(and(
          eq(schema.kpNotes.userId, user.id), eq(schema.kpNotes.kpKey, args.kpKey)));
      } else {
        await db.insert(schema.kpNotes).values({
          userId: user.id, kpKey: args.kpKey, moduleId: args.moduleId,
          body, updatedAt: new Date(),
        }).onConflictDoUpdate({
          target: [schema.kpNotes.userId, schema.kpNotes.kpKey],
          set: { body, moduleId: args.moduleId, updatedAt: new Date() },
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
      await sensitiveRateLimit(db, "mark_wrong", user.id, 180, 3600 * 1000);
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
      await sensitiveRateLimit(db, "mark_mastered", user.id, 180, 3600 * 1000);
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
      await sensitiveRateLimit(db, "record_reading", user.id, 300, 3600 * 1000);
      const values = {
        userId: user.id, itemKey: args.itemKey, kind: args.kind,
        title: cleanUserText(args.title, 500, "标题"),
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
      await sensitiveRateLimit(db, "check_in", user.id, 30, 3600 * 1000);
      const when = new Date(`${args.date}T12:00:00Z`).getTime();
      if (Number.isNaN(when) || Math.abs(when - Date.now()) > 2 * 24 * 3600 * 1000) {
        fail("只能打卡今天");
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
      const admin = await requireAdmin(db, args.token);
      await sensitiveRateLimit(db, "save_article", admin.id, 60, 3600 * 1000);
      const values = {
        title: cleanUserText(args.title, 200, "标题"),
        category: cleanUserText(args.category, 40, "分类"),
        tags: JSON.stringify(args.tags.map((tag) => cleanUserText(tag, 30, "标签"))),
        summary: cleanUserText(args.summary, 600, "摘要"),
        body: cleanUserText(args.body, 300000, "正文"),
        status: args.status,
        sourceUrl: cleanSourceUrl(args.sourceUrl), updatedAt: new Date(),
      };
      if (args.id) {
        const [existing] = await db.select().from(schema.articles)
          .where(eq(schema.articles.id, args.id));
        if (!existing) fail("文章不存在");
        await db.update(schema.articles).set(values).where(eq(schema.articles.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const [created] = await db.insert(schema.articles)
        .values({ ...values, author: "芮傲" }).returning();
      if (!created) fail("保存失败，请重试");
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
      const admin = await requireAdmin(db, args.token);
      await sensitiveRateLimit(db, "delete_article", admin.id, 30, 3600 * 1000);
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
      const admin = await requireAdmin(db, args.token);
      await sensitiveRateLimit(db, "save_kp", admin.id, 60, 3600 * 1000);
      const values = {
        key: args.key, moduleId: args.moduleId,
        question: cleanUserText(args.question, 500, "问题"),
        answer: cleanUserText(args.answer, 8000, "答案"),
        detail: cleanUserText(args.detail, 30000, "讲解"),
        keywords: cleanUserText(args.keywords, 2000, "关键词"),
        extra: cleanUserText(args.extra, 8000, "补充"),
        isReal: args.isReal ? 1 : 0, deleted: 0, isCustom: args.isCustom ? 1 : 0,
        updatedAt: new Date(),
      };
      await db.insert(schema.kpOverrides).values(values).onConflictDoUpdate({
        target: schema.kpOverrides.key, set: values,
      });
      if (args.deep.trim()) {
        await db.insert(schema.deepCache)
          .values({ key: args.key, kind: "text", content: cleanUserText(args.deep, 60000, "详解"), updatedAt: new Date() })
          .onConflictDoUpdate({
            target: schema.deepCache.key,
            set: { kind: "text", content: cleanUserText(args.deep, 60000, "详解"), updatedAt: new Date() },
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
      const admin = await requireAdmin(db, args.token);
      await sensitiveRateLimit(db, "delete_kp", admin.id, 30, 3600 * 1000);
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
      if (args.force && user?.role !== "admin") fail("只有管理员能重新生成详解");
      // 已缓存详解公开读；未缓存时只有登录用户能触发生成，避免匿名刷模型额度。
      if (!user) return { kind: "missing", deep: null, text: "" };
      await sensitiveRateLimit(db, "generate_deep", user.id, 10, 3600 * 1000);

      // 内容来源：管理员覆盖层优先，其次内置知识点；自定义知识点用覆盖层内容。
      const [override] = await db.select().from(schema.kpOverrides)
        .where(eq(schema.kpOverrides.key, args.key));
      let question = "", answer = "", detail = "", keywords = "", extra = "";
      if (override && override.question) {
        ({ question, answer, detail, keywords, extra } = override);
      } else if (args.index !== undefined) {
        const kp = (KNOWLEDGE[args.moduleId] ?? [])[args.index];
        if (!kp) fail("知识点不存在");
        [question, answer, detail, keywords] = kp;
        extra = kp[4] ?? "";
      } else {
        fail("知识点不存在");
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
    description: "管理员或站长自己的定时任务批量预生成尚未缓存的知识点详解版（幂等）。",
    request: z.object({
      token: tokenField,
      limit: z.number().int().min(1).max(24).default(16),
    }),
    response: z.object({ generated: z.number(), remaining: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireMaintenanceAccess(ctx, db, args.token);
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
    description: "新增一条自己的模拟面试记录（日期、场次类型、得分、复盘要点），登录后跟账号同步。",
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
      const user = await requireUser(db, args.token);
      await sensitiveRateLimit(db, "add_mock_record", user.id, 30, 3600 * 1000);
      const [inserted] = await db.insert(schema.mockRecords).values({
        userId: user.id,
        date: args.date,
        sessionType: cleanUserText(args.sessionType, 32, "场次类型"),
        score: args.score,
        notes: cleanUserText(args.notes, 2000, "复盘要点"),
      }).returning();
      if (!inserted) fail("保存失败，请重试");
      await touchCheckin(db, user.id, args.today);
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
      const user = await requireUser(db, args.token);
      await sensitiveRateLimit(db, "delete_mock_record", user.id, 30, 3600 * 1000);
      const [record] = await db.select().from(schema.mockRecords)
        .where(eq(schema.mockRecords.id, args.id));
      if (!record) fail("记录不存在");
      const allowed = record.userId === user.id ||
        (user.role === "admin" && record.userId === null);
      if (!allowed) fail("只能删除自己的模拟记录");
      await db.delete(schema.mockRecords).where(eq(schema.mockRecords.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
