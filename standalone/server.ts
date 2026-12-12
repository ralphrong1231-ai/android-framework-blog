// 独立服务器：Bun + SQLite（drizzle），一个进程同时 serve 前端与 /actions 接口。
// 启动：bun standalone/server.ts（环境变量见 .env.example）
// 安全：HttpOnly Cookie 会话、Origin 检查、真实 IP 限流注入、安全响应头、
// 错误打码、请求体大小限制。SMTP 由 server/src/privileged.ts 读取
// SMTP_* 环境变量或 .private/mail-config.json。
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Actions, UserFacingError } from "../server/src/actions";
import { privilegedHandlers } from "../server/src/privileged";
import * as schema from "../server/src/schema";

const root = join(import.meta.dir, "..");
const port = Number(process.env.PORT || 3000);
const dbPath = process.env.DATABASE_PATH || join(root, "data", "blog.db");
mkdirSync(dirname(dbPath), { recursive: true });

const sqlite = new Database(dbPath);
sqlite.exec("PRAGMA journal_mode=WAL;");
sqlite.exec("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER)");
const applied = new Set(
  (sqlite.query("SELECT name FROM _migrations").all() as { name: string }[])
    .map((r) => r.name),
);
for (const name of readdirSync(join(root, "drizzle"))
  .filter((f) => f.endsWith(".sql")).sort()) {
  if (applied.has(name)) continue;
  const sql = readFileSync(join(root, "drizzle", name), "utf8");
  for (const stmt of sql.split("--> statement-breakpoint")) {
    if (stmt.trim()) sqlite.exec(stmt);
  }
  sqlite.query("INSERT INTO _migrations (name, applied_at) VALUES (?, ?)")
    .run(name, Date.now());
  console.log(`migration applied: ${name}`);
}
const db = drizzle(sqlite, { schema });

async function inferenceComplete(
  prompt: string,
  opts: { schema: any; timeout_secs?: number },
) {
  const key = process.env.AI_API_KEY;
  if (!key) {
    throw new UserFacingError(
      "服务器未配置 AI_API_KEY，无法生成详解版（已缓存的详解可正常阅读）",
    );
  }
  const base = (process.env.AI_BASE_URL || "https://api.openai.com/v1")
    .replace(/\/$/, "");
  const model = process.env.AI_MODEL || "gpt-4o-mini";
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content: "只输出一个 JSON 对象，不要代码围栏，不要解释。字段：conclusion, principle, flow, example, pitfalls, followUps（数组，元素 {q,a}）, summary。",
        },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_object" },
    }),
    signal: AbortSignal.timeout((opts.timeout_secs ?? 240) * 1000),
  });
  if (!res.ok) throw new Error(`AI 接口返回 ${res.status}`);
  const data: any = await res.json();
  const text = data?.choices?.[0]?.message?.content ?? "";
  return opts.schema.parse(JSON.parse(text));
}

const truthy = (value: string | undefined) =>
  /^(1|true|yes)$/i.test(value ?? "");
const trustProxy = truthy(process.env.TRUST_PROXY);

function clientIp(req: Request): string | undefined {
  if (trustProxy) {
    const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
    const realIp = req.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp;
  }
  return server.requestIP(req)?.address;
}
function cookieValue(req: Request, name: string): string {
  const header = req.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}
function isSecureRequest(req: Request): boolean {
  if (truthy(process.env.COOKIE_SECURE)) return true;
  if (new URL(req.url).protocol === "https:") return true;
  return trustProxy &&
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
}
function sessionCookie(req: Request, token: string, maxAge: number): string {
  return [
    `fw_session=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${maxAge}`,
    ...(isSecureRequest(req) ? ["Secure"] : []),
  ].join("; ");
}
function securityHeaders(): Record<string, string> {
  return {
    "content-security-policy": [
      "default-src 'self'",
      // 前端是单文件内嵌脚本/样式，独立部署需要 unsafe-inline；
      // 用户内容仍由 React 文本节点渲染，不注入原始 HTML。
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'",
    ].join("; "),
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-frame-options": "DENY",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
  };
}
function jsonResponse(
  body: unknown, status = 200, extraHeaders: Record<string, string> = {},
) {
  return Response.json(body, {
    status,
    headers: { ...securityHeaders(), ...extraHeaders },
  });
}
function originAllowed(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}

const distIndex = join(root, "dist", "index.html");
const server = Bun.serve({
  port,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/actions") {
      if (req.method !== "POST") {
        return jsonResponse({ message: "方法不允许" }, 405);
      }
      if (!originAllowed(req)) {
        return jsonResponse({ message: "请求来源不允许" }, 403);
      }
      const contentLength = Number(req.headers.get("content-length") || 0);
      if (contentLength > 3 * 1024 * 1024) {
        return jsonResponse({ message: "请求内容太大" }, 413);
      }
      try {
        const text = await req.text();
        if (text.length > 3 * 1024 * 1024) {
          return jsonResponse({ message: "请求内容太大" }, 413);
        }
        const { action, args } = JSON.parse(text || "{}");
        const def = (Actions as Record<string, any>)[action];
        if (!def) return jsonResponse({ message: "未知操作" }, 404);
        const parsed = def.request.parse(args ?? {});
        // 独立部署只认 HttpOnly Cookie，忽略前端传来的 token，防会话固定。
        parsed.token = cookieValue(req, "fw_session") || undefined;
        const ctx = {
          db: () => db,
          inference: { complete: inferenceComplete },
          invalidateQueries: () => {},
          spaceDir: root,
          viewer: undefined,
          clientIp: clientIp(req),
          defaultRegistrationMode: process.env.REGISTRATION_MODE,
          defaultPowDifficulty: process.env.POW_DIFFICULTY
            ? Number(process.env.POW_DIFFICULTY)
            : undefined,
          executePrivileged: async (
            contract: { name: string }, privilegedArgs: unknown,
          ) => {
            const handler = (privilegedHandlers as Record<string, any>)[
              contract.name
            ];
            if (!handler) throw new Error("privileged handler missing");
            return handler(privilegedArgs);
          },
        };
        const result = def.response.parse(await def.handler(ctx, parsed));
        const headers: Record<string, string> = {};
        if (result && typeof result === "object" && "token" in result) {
          const token = String(result.token ?? "");
          if (token) {
            headers["set-cookie"] = sessionCookie(req, token, 30 * 24 * 3600);
          }
          // token 只进 HttpOnly Cookie，不暴露给前端脚本。
          result.token = "";
        }
        if (action === "logout" || action === "resetPassword") {
          headers["set-cookie"] = sessionCookie(req, "", 0);
        }
        return jsonResponse(result, 200, headers);
      } catch (e: any) {
        if (Array.isArray(e?.issues) && e.issues[0]?.message) {
          return jsonResponse({ message: e.issues[0].message }, 400);
        }
        if (e instanceof UserFacingError) {
          return jsonResponse({ message: e.message }, 400);
        }
        console.error(
          "action failed",
          e instanceof Error ? `${e.name}: ${e.message}` : "unknown",
        );
        return jsonResponse({ message: "服务器错误，请稍后再试" }, 500);
      }
    }
    if (url.pathname === "/healthz") {
      return new Response("ok", { headers: securityHeaders() });
    }
    if (existsSync(distIndex)) {
      return new Response(readFileSync(distIndex), {
        headers: {
          ...securityHeaders(),
          "content-type": "text/html; charset=utf-8",
        },
      });
    }
    return new Response("前端未构建：先运行 bun run build", {
      status: 503,
      headers: securityHeaders(),
    });
  },
});
console.log(
  `RA · RalpRong blog listening on http://localhost:${server.port}  db=${dbPath}`,
);
