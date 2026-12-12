// 独立服务器：Bun + SQLite（drizzle），一个进程同时 serve 前端与 /actions 接口。
// 启动：bun standalone/server.ts（环境变量见 .env.example）
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";

const root = join(import.meta.dir, "..");
const port = Number(process.env.PORT || 3000);
const dbPath = process.env.DATABASE_PATH || join(root, "data", "blog.db");
mkdirSync(dirname(dbPath), { recursive: true });

const sqlite = new Database(dbPath);
sqlite.exec("PRAGMA journal_mode=WAL;");
// 应用 drizzle/ 下的迁移（按文件名顺序，已应用的跳过）
sqlite.exec("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER)");
const applied = new Set(
  (sqlite.query("SELECT name FROM _migrations").all() as { name: string }[]).map((r) => r.name));
for (const name of readdirSync(join(root, "drizzle")).filter((f) => f.endsWith(".sql")).sort()) {
  if (applied.has(name)) continue;
  const sql = readFileSync(join(root, "drizzle", name), "utf8");
  for (const stmt of sql.split("--> statement-breakpoint")) {
    if (stmt.trim()) sqlite.exec(stmt);
  }
  sqlite.query("INSERT INTO _migrations (name, applied_at) VALUES (?, ?)").run(name, Date.now());
  console.log(`migration applied: ${name}`);
}
const db = drizzle(sqlite, { schema });

// 详解版生成：走 OpenAI 兼容接口（AI_API_KEY / AI_BASE_URL / AI_MODEL）。
// 未配置时详解版只能读已缓存/手写内容，生成会报清楚的错误。
async function inferenceComplete(prompt: string, opts: { schema: any }) {
  const key = process.env.AI_API_KEY;
  if (!key) throw new Error("服务器未配置 AI_API_KEY，无法生成详解版（已缓存的详解可正常阅读）");
  const base = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.AI_MODEL || "gpt-4o-mini";
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: "只输出一个 JSON 对象，不要代码围栏，不要解释。字段：conclusion, principle, flow, example, pitfalls, followUps（数组，元素 {q,a}）, summary。" },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_object" },
    }),
  });
  if (!res.ok) throw new Error(`AI 接口返回 ${res.status}`);
  const data: any = await res.json();
  const text = data?.choices?.[0]?.message?.content ?? "";
  return opts.schema.parse(JSON.parse(text));
}

const ctx = {
  db: () => db,
  inference: { complete: inferenceComplete },
  invalidateQueries: () => {},
};

const distIndex = join(root, "dist", "index.html");
const server = Bun.serve({
  port,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/actions" && req.method === "POST") {
      try {
        const { action, args } = await req.json();
        const def = (Actions as Record<string, any>)[action];
        if (!def) return Response.json({ message: `未知 action：${action}` }, { status: 404 });
        const parsed = def.request.parse(args ?? {});
        const result = await def.handler(ctx, parsed);
        return Response.json(def.response.parse(result));
      } catch (e: any) {
        const message = e?.issues?.[0]?.message || e?.message || "服务器错误";
        return Response.json({ message }, { status: 400 });
      }
    }
    if (url.pathname === "/healthz") return new Response("ok");
    if (existsSync(distIndex)) {
      return new Response(readFileSync(distIndex), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    return new Response("前端未构建：先运行 bun run build", { status: 503 });
  },
});
console.log(`RA · RalpRong blog listening on http://localhost:${server.port}  db=${dbPath}`);
