import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();
import { MODULES } from "./data/modules";
import { usePowChallenge } from "./authSecurity";

// 列表只带摘要；正文打开文章时按需拉（静态镜像的文章自带 body，故为可选）。
export type Article = ApiResponse<typeof api, "getBlog">["articles"][number] & { body?: string };
export type BlogUser = {
  id: number; username: string; email: string; emailVerified: boolean;
  role: string; nickname: string; avatar: string;
};

export const displayName = (u: { username: string; nickname: string }) =>
  u.nickname.trim() || u.username;

/* 头像预设：个人中心可换；未选时显示昵称首字 */
export const AVATAR_PRESETS: { id: string; emoji: string; from: string; to: string }[] = [
  { id: "fox", emoji: "🦊", from: "#f59e0b", to: "#ef4444" },
  { id: "panda", emoji: "🐼", from: "#22d3ee", to: "#6366f1" },
  { id: "rocket", emoji: "🚀", from: "#6366f1", to: "#d946ef" },
  { id: "robot", emoji: "🤖", from: "#14b8a6", to: "#22d3ee" },
  { id: "alien", emoji: "👾", from: "#a855f7", to: "#ec4899" },
  { id: "owl", emoji: "🦉", from: "#f97316", to: "#a855f7" },
  { id: "octopus", emoji: "🐙", from: "#ec4899", to: "#f43f5e" },
  { id: "fire", emoji: "🔥", from: "#ef4444", to: "#f59e0b" },
  { id: "bolt", emoji: "⚡", from: "#eab308", to: "#f97316" },
  { id: "wave", emoji: "🌊", from: "#0ea5e9", to: "#22d3ee" },
  { id: "headphones", emoji: "🎧", from: "#8b5cf6", to: "#22d3ee" },
  { id: "book", emoji: "📚", from: "#10b981", to: "#84cc16" },
];

export function AvatarBadge({ avatar, nickname, username, size = 36 }: {
  avatar: string; nickname: string; username: string; size?: number;
}) {
  const preset = AVATAR_PRESETS.find((p) => p.id === avatar);
  const initial = (nickname.trim() || username).slice(0, 1).toUpperCase();
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center justify-center rounded-full font-bold"
      style={{
        width: size, height: size, fontSize: preset ? size * 0.52 : size * 0.42,
        background: preset
          ? `linear-gradient(135deg, ${preset.from}, ${preset.to})`
          : "linear-gradient(135deg, var(--accent), var(--accent2))",
        color: "#fff",
        boxShadow: "0 0 14px -4px var(--glow-cyan)",
      }}>
      {preset ? preset.emoji : initial}
    </span>
  );
}

export function fmtDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10)
    : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function BlogTitle({ eyebrow, title, desc }: { eyebrow?: string; title: string; desc?: string }) {
  return (
    <div className="mb-6">
      {eyebrow && (
        <p className="eyebrow mb-1.5">
          <span style={{ color: "var(--accent)" }}>&gt; </span>{eyebrow}
        </p>
      )}
      <h1 className="display-tight text-[28px] leading-[1.25]">{title}</h1>
      <div className="title-bar mt-3" aria-hidden="true" />
      {desc && <p className="mt-3 max-w-[640px] text-sm leading-relaxed text-[var(--ink-subtle)]">{desc}</p>}
    </div>
  );
}

/* Android APP 下载（APK 托管在 GitHub Pages，点击一键下载） */
export const ANDROID_APP_DOWNLOAD_URL =
  "https://ralphrong1231-ai.github.io/android-framework-study/RA-blog.apk";
export const ANDROID_APP_META = "Android 7.0+ · 约 1.8 MB";

export function AndroidAppDownloadButton({ variant = "secondary", compact = false }: {
  variant?: "primary" | "secondary";
  compact?: boolean;
}) {
  return (
    <a href={ANDROID_APP_DOWNLOAD_URL} download="RA-blog.apk" target="_blank" rel="noreferrer"
      aria-label={`下载 Android APP（${ANDROID_APP_META}）`}
      className={`${variant === "primary" ? "btn-primary" : "btn-secondary"} inline-flex items-center gap-2 no-underline ${compact ? "px-4 py-2.5" : "px-5 py-3"}`}
      style={variant === "secondary"
        ? { borderColor: "var(--accent2)", color: "var(--accent2-soft)", boxShadow: "0 0 18px -8px var(--glow-magenta)" }
        : undefined}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3v11" /><path d="m7 10 5 5 5-5" /><path d="M4 21h16" />
      </svg>
      下载 Android APP
    </a>
  );
}

/* 主站（Muse 部署，完整功能版；打开需登录 Muse 账号）。
   镜像/APP 没有服务器：新账号邮箱验证码注册、云同步都在主站，
   非主站各处用这个地址一键跳转（新窗口/外部浏览器打开）。 */
export const MAIN_SITE_URL =
  "https://muse.ai/library/artifacts/android-framework-mian-shi-xue-xi-ji-hua";

export function MainSiteButton({ label = "一键跳转主站", variant = "primary", full = false }: {
  label?: string;
  variant?: "primary" | "secondary";
  full?: boolean;
}) {
  return (
    <a href={MAIN_SITE_URL} target="_blank" rel="noreferrer"
      aria-label={`${label}（需登录 Muse 账号打开）`}
      className={`${variant === "primary" ? "btn-primary" : "btn-secondary"} inline-flex items-center justify-center gap-2 no-underline ${full ? "w-full py-3" : "px-5 py-3"}`}>
      {label}
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M7 17 17 7" /><path d="M8 7h9v9" />
      </svg>
    </a>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">{label}</span>
      {children}
    </label>
  );
}
function ErrorText({ text }: { text: string }) {
  if (!text) return null;
  return <p role="alert" className="text-sm font-medium" style={{ color: "var(--danger)" }}>{text}</p>;
}

/* ---------- Markdown 安全渲染（不注入原始 HTML） ---------- */
function inline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\)|\*[^*]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyPrefix}-${i++}`;
    if (tok.startsWith("`")) {
      nodes.push(<code key={key} className="mono rounded px-1 py-px"
        style={{ background: "var(--surface2)", color: "var(--ink)", overflowWrap: "anywhere" }}>
        {tok.slice(1, -1)}</code>);
    } else if (tok.startsWith("**")) {
      nodes.push(<strong key={key} style={{ color: "var(--ink)" }}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith("[")) {
      const close = tok.indexOf("](");
      const label = tok.slice(1, close);
      const url = tok.slice(close + 2, -1);
      if (/^https?:\/\//.test(url)) {
        nodes.push(<a key={key} href={url} target="_blank" rel="noreferrer"
          style={{ color: "var(--accent-hover)", textDecoration: "underline" }}>{label}</a>);
      } else nodes.push(label);
    } else {
      nodes.push(<em key={key}>{tok.slice(1, -1)}</em>);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => {
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    const out: ReactNode[] = [];
    let i = 0;
    let k = 0;
    while (i < lines.length) {
      const line = lines[i] ?? "";
      const trimmed = line.trim();
      if (!trimmed) { i++; continue; }
      if (trimmed.startsWith("```")) {
        const buf: string[] = [];
        i++;
        while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) buf.push(lines[i++] ?? "");
        i++;
        out.push(<pre key={k++} className="mono overflow-x-auto rounded-lg p-4 text-[13px] leading-relaxed"
          style={{ background: "var(--surface1)", border: "1px solid var(--hairline-strong)", boxShadow: "inset 3px 0 0 var(--accent)", color: "var(--ink-muted)" }}>
          {buf.join("\n")}</pre>);
        continue;
      }
      const heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        const level = (heading[1] ?? "#").length;
        const cls = level <= 2 ? "display-tight mt-8 text-[21px]" : "display-tight mt-6 text-[17px]";
        out.push(<h2 key={k++} className={cls}>{inline(heading[2] ?? "", `h${k}`)}</h2>);
        i++;
        continue;
      }
      if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
        out.push(<hr key={k++} style={{ borderColor: "var(--hairline)" }} />);
        i++;
        continue;
      }
      if (trimmed.startsWith("|") && (lines[i + 1] ?? "").includes("---")) {
        const splitRow = (r: string) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        const head = splitRow(line);
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) rows.push(splitRow(lines[i++] ?? ""));
        out.push(
          <div key={k++} className="overflow-x-auto rounded-lg" style={{ border: "1px solid var(--hairline)" }}>
            <table className="w-full text-sm">
              <thead><tr style={{ background: "var(--surface2)" }}>
                {head.map((h, ci) => <th key={ci} className="px-3 py-2 text-left font-medium">{inline(h, `th${k}-${ci}`)}</th>)}
              </tr></thead>
              <tbody>{rows.map((row, ri) => (
                <tr key={ri} style={{ borderTop: "1px solid var(--hairline)" }}>
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-3 py-2 align-top leading-relaxed text-[var(--ink-muted)]">
                      {inline(cell, `td${k}-${ri}-${ci}`)}</td>
                  ))}
                </tr>))}
              </tbody>
            </table>
          </div>);
        continue;
      }
      if (/^[-*]\s+/.test(trimmed) || /^\d+[.)]\s+/.test(trimmed)) {
        const ordered = /^\d+[.)]\s+/.test(trimmed);
        const items: string[] = [];
        while (i < lines.length && (/^[-*]\s+/.test((lines[i] ?? "").trim()) || /^\d+[.)]\s+/.test((lines[i] ?? "").trim()))) {
          items.push((lines[i] ?? "").trim().replace(/^([-*]|\d+[.)])\s+/, ""));
          i++;
        }
        const ListTag = ordered ? "ol" : "ul";
        out.push(<ListTag key={k++} className="space-y-1.5 pl-5" style={{ listStyle: ordered ? "decimal" : "disc" }}>
          {items.map((item, ii) => (
            <li key={ii} className="reading">{inline(item, `li${k}-${ii}`)}</li>
          ))}
        </ListTag>);
        continue;
      }
      if (trimmed.startsWith(">")) {
        const buf: string[] = [];
        while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
          buf.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
          i++;
        }
        out.push(<blockquote key={k++} className="rounded-r-lg py-1 pl-4"
          style={{ borderLeft: "3px solid var(--accent2)", background: "var(--accent2-tint)" }}>
          <p className="reading">{inline(buf.join(" "), `bq${k}`)}</p>
        </blockquote>);
        continue;
      }
      const buf = [trimmed];
      i++;
      while (i < lines.length) {
        const next = (lines[i] ?? "").trim();
        if (!next || /^(#{1,4}\s|```|[-*]\s|\d+[.)]\s|>|\|)/.test(next)) break;
        buf.push(next);
        i++;
      }
      out.push(<p key={k++} className="reading">{inline(buf.join(" "), `p${k}`)}</p>);
    }
    return out;
  }, [text]);
  return <div className="space-y-4">{blocks}</div>;
}

/* ---------- 文章列表 / 详情 ---------- */
export function ArticleRow({ article, likeCount = 0, commentCount = 0, onOpen }: {
  article: Article; likeCount?: number; commentCount?: number; onOpen: () => void;
}) {
  return (
    <button type="button" onClick={onOpen}
      className="row-hover reveal block w-full rounded-lg px-2 py-4 text-left"
      style={{ borderBottom: "1px solid var(--hairline)" }}>
      <span className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-subtle)]">
        <span className="mono">{fmtDate(article.createdAt)}</span>
        <span className="badge">{article.category}</span>
        {article.status === "draft" && <span className="badge" style={{ color: "var(--danger)" }}>草稿</span>}
        <span>芮傲</span>
        {article.tags.slice(0, 3).map((t) => <span key={t}>#{t}</span>)}
        {(likeCount > 0 || commentCount > 0) && (
          <span className="mono ml-auto">
            {likeCount > 0 ? `♥ ${likeCount}` : ""}{likeCount > 0 && commentCount > 0 ? " · " : ""}
            {commentCount > 0 ? `评论 ${commentCount}` : ""}
          </span>
        )}
      </span>
      <span className="mt-1.5 block text-[17px] font-medium leading-relaxed [overflow-wrap:anywhere]">{article.title}</span>
      {article.summary && (
        <span className="mt-1 line-clamp-2 block text-sm leading-relaxed text-[var(--ink-subtle)] [overflow-wrap:anywhere]">
          {article.summary}
        </span>
      )}
    </button>
  );
}

export function ArticlesPage({ articles, isAdmin, initialFilter, likeCounts, commentCounts, onOpen, onNew }: {
  articles: Article[];
  isAdmin: boolean;
  initialFilter: string;
  likeCounts?: Record<string, number>;
  commentCounts?: Record<string, number>;
  onOpen: (id: number) => void;
  onNew: () => void;
}) {
  const [filter, setFilter] = useState(initialFilter || "全部");
  const PAGE_SIZE = 15;
  const [page, setPage] = useState(1);
  const [jump, setJump] = useState("");
  const [jumpError, setJumpError] = useState("");
  const listTopRef = useRef<HTMLDivElement>(null);
  const categories = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of articles) map.set(a.category, (map.get(a.category) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [articles]);
  const list = articles.filter((a) =>
    filter === "全部" || a.category === filter || a.tags.includes(filter.replace(/^#/, "")));
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const shown = list.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const pickFilter = (c: string) => { setFilter(c); setPage(1); setJump(""); setJumpError(""); };
  const goPage = (n: number) => {
    const target = Math.min(Math.max(1, n), totalPages);
    setPage(target);
    setJumpError("");
    requestAnimationFrame(() => {
      listTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };
  const submitJump = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(jump.trim());
    if (!jump.trim() || !Number.isInteger(n) || n < 1 || n > totalPages) {
      setJumpError(`请输入 1 到 ${totalPages} 之间的页码`);
      return;
    }
    setJump("");
    goPage(n);
  };
  // 页码序列：总数多时折叠为 1 … 当前±1 … 末页
  const pageItems: (number | "…")[] = (() => {
    if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
    const nums = [...new Set([1, totalPages, safePage - 1, safePage, safePage + 1])]
      .filter((n) => n >= 1 && n <= totalPages)
      .sort((a, b) => a - b);
    const out: (number | "…")[] = [];
    let prev = 0;
    for (const n of nums) {
      if (prev && n - prev > 1) out.push("…");
      out.push(n);
      prev = n;
    }
    return out;
  })();
  return (
    <div className="fade-in">
      <BlogTitle eyebrow="RalpRong · 芮傲的博客" title="文章"
        desc={`共 ${articles.length} 篇：芮傲的项目实战与故障复盘，先写现象，再写根因，最后写修复与验证。点开读全文；管理员登录后可直接在这里新增、编辑、删除。`} />
      <div className="mb-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="按分类筛选文章">
        {[["全部", articles.length] as const, ...categories].map(([c, count]) => (
          <button key={c} type="button" aria-pressed={filter === c} onClick={() => pickFilter(c)}
            className="min-h-0 rounded-full px-3 py-1.5 text-sm font-medium"
            style={filter === c
              ? { background: "linear-gradient(92deg, var(--accent), var(--accent2))", color: "var(--on-accent)", border: "1px solid transparent", fontWeight: 650 }
              : { background: "var(--surface1)", color: "var(--ink-subtle)", border: "1px solid var(--hairline)" }}>
            {c} <span className="mono text-xs opacity-70">{count}</span>
          </button>
        ))}
        {isAdmin && (
          <button type="button" onClick={onNew} className="btn-primary ml-auto">＋ 写新文章</button>
        )}
      </div>
      {filter !== "全部" && !categories.some(([name]) => name === filter) && (
        <p className="mb-2 text-sm text-[var(--ink-subtle)]">
          标签筛选：{filter}（{list.length} 篇）
          <button type="button" onClick={() => pickFilter("全部")} className="ml-2 font-medium"
            style={{ color: "var(--accent-hover)" }}>清除</button>
        </p>
      )}
      <div ref={listTopRef} style={{ scrollMarginTop: 84 }}>
        {shown.map((a) => (
          <ArticleRow key={a.id} article={a}
            likeCount={likeCounts?.[String(a.id)] ?? 0}
            commentCount={commentCounts?.[String(a.id)] ?? 0}
            onOpen={() => onOpen(a.id)} />
        ))}
        {list.length === 0 && (
          <p className="py-16 text-center text-sm text-[var(--ink-subtle)]">
            这个分类下还没有文章{isAdmin ? "，点「写新文章」发第一篇" : ""}。
          </p>
        )}
      </div>
      {list.length > 0 && (
        <nav aria-label="文章列表分页" className="mt-8">
          <p className="mono mb-3 text-center text-xs text-[var(--ink-tertiary)]">
            共 {list.length} 篇 · 第 {safePage} / {totalPages} 页
          </p>
          {totalPages > 1 && (
            <>
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <button type="button" disabled={safePage <= 1} onClick={() => goPage(safePage - 1)}
                  aria-label="上一页"
                  className="btn-secondary min-h-0 px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40">
                  ‹ 上一页
                </button>
                {pageItems.map((item, i) =>
                  item === "…" ? (
                    <span key={`gap-${i}`} aria-hidden="true"
                      className="mono px-1 text-sm text-[var(--ink-tertiary)]">…</span>
                  ) : (
                    <button key={item} type="button" onClick={() => goPage(item)}
                      aria-label={`第 ${item} 页`} aria-current={item === safePage ? "page" : undefined}
                      className="min-h-0 min-w-10 rounded-[10px] px-2 py-2 text-sm"
                      style={item === safePage
                        ? { background: "linear-gradient(92deg, var(--accent), var(--accent2))", color: "var(--on-accent)", border: "1px solid transparent", fontWeight: 700, boxShadow: "0 0 16px -6px var(--glow-cyan)" }
                        : { background: "var(--surface1)", color: "var(--ink-muted)", border: "1px solid var(--hairline)", fontWeight: 550 }}>
                      {item}
                    </button>
                  ),
                )}
                <button type="button" disabled={safePage >= totalPages} onClick={() => goPage(safePage + 1)}
                  aria-label="下一页"
                  className="btn-secondary min-h-0 px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40">
                  下一页 ›
                </button>
              </div>
              <form onSubmit={submitJump}
                className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <label htmlFor="article-page-jump" className="text-sm text-[var(--ink-subtle)]">
                  跳转到第
                </label>
                <input id="article-page-jump" value={jump} inputMode="numeric"
                  onChange={(e) => { setJump(e.target.value); setJumpError(""); }}
                  className="input mono min-h-0 w-20 px-3 py-2 text-center text-sm"
                  placeholder={`1-${totalPages}`} aria-invalid={jumpError ? true : undefined}
                  aria-describedby={jumpError ? "article-page-jump-error" : undefined} />
                <span className="text-sm text-[var(--ink-subtle)]">页</span>
                <button type="submit" className="btn-primary min-h-0 px-4 py-2 text-sm">跳转</button>
              </form>
              {jumpError && (
                <p id="article-page-jump-error" role="alert"
                  className="mt-2 text-center text-sm" style={{ color: "var(--danger)" }}>
                  {jumpError}
                </p>
              )}
            </>
          )}
        </nav>
      )}
    </div>
  );
}

export function ArticlePage({ article, isAdmin, favorited, onToggleFav, likeCount, liked,
  onToggleLike, token, user, onLogin, onEdit, onDelete, onBack, mirror }: {
  article: Article;
  isAdmin: boolean;
  favorited: boolean;
  onToggleFav: () => void;
  likeCount: number;
  liked: boolean;
  onToggleLike: () => void;
  token: string;
  user: BlogUser | null;
  onLogin: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onBack: () => void;
  mirror?: boolean;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  // 正文按需拉取（列表只带摘要）；静态镜像文章自带 body 时直接用。
  const full = useQuery({
    queryKey: ["article", article.id, token],
    queryFn: () => api.getArticle({ token: token || undefined, id: article.id }),
    enabled: article.body === undefined,
  });
  const body = article.body ?? full.data?.article?.body;
  return (
    <article className="fade-in mx-auto max-w-[760px]">
      <button type="button" onClick={onBack}
        className="mb-5 flex min-h-0 items-center gap-1.5 text-sm text-[var(--ink-subtle)]">
        ← 文章列表
      </button>
      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-subtle)]">
        <span className="badge">{article.category}</span>
        {article.status === "draft" && <span className="badge" style={{ color: "var(--danger)" }}>草稿（仅管理员可见）</span>}
        <span>{article.author} · {fmtDate(article.createdAt)}</span>
        {article.tags.map((t) => <span key={t}>#{t}</span>)}
      </div>
      <h1 className="display-tight mt-3 text-[27px] leading-[1.35] sm:text-[31px]">{article.title}</h1>
      {article.summary && (
        <p className="mt-3 text-[15px] leading-[1.8] text-[var(--ink-subtle)]">{article.summary}</p>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" aria-pressed={liked} aria-label={liked ? "取消点赞" : "点赞"}
          onClick={onToggleLike} className="btn-secondary"
          style={liked ? { color: "var(--accent2)", borderColor: "var(--accent2)" } : undefined}>
          {liked ? "♥" : "♡"} 点赞{likeCount > 0 ? ` ${likeCount}` : ""}
        </button>
        <button type="button" aria-pressed={favorited} onClick={onToggleFav} className="btn-secondary">
          {favorited ? "★ 已收藏" : "☆ 收藏"}
        </button>
        {article.sourceUrl && (
          <a href={article.sourceUrl} target="_blank" rel="noreferrer"
            className="btn-secondary inline-flex items-center">原文（Ra Android Notes）↗</a>
        )}
        {isAdmin && <button type="button" onClick={onEdit} className="btn-secondary">编辑</button>}
        {isAdmin && !confirmDelete && (
          <button type="button" onClick={() => setConfirmDelete(true)} className="btn-secondary"
            style={{ color: "var(--danger)" }}>删除</button>
        )}
        {isAdmin && confirmDelete && (
          <>
            <button type="button" onClick={onDelete} className="btn-primary"
              style={{ background: "var(--danger)" }}>确认删除这篇文章</button>
            <button type="button" onClick={() => setConfirmDelete(false)} className="btn-secondary">取消</button>
          </>
        )}
      </div>
      <div className="mt-8">
        {body !== undefined ? (
          <Markdown text={body} />
        ) : full.isError ? (
          <p className="py-10 text-center text-sm text-[var(--ink-subtle)]">
            正文加载失败。
            <button type="button" onClick={() => full.refetch()} className="ml-2 font-medium"
              style={{ color: "var(--accent-hover)" }}>重试</button>
          </p>
        ) : (
          <p className="mono py-10 text-center text-sm text-[var(--ink-subtle)]">&gt; 加载正文…</p>
        )}
      </div>
      <CommentsSection articleId={article.id} token={token} user={user} onLogin={onLogin} mirror={mirror} />
    </article>
  );
}

/* ---------- 文章评论 ---------- */
function CommentsSection({ articleId, token, user, onLogin, mirror }: {
  articleId: number;
  token: string;
  user: BlogUser | null;
  onLogin: () => void;
  mirror?: boolean;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const comments = useQuery({
    queryKey: ["comments", articleId, token],
    queryFn: () => api.getComments({ token: token || undefined, articleId }),
  });
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["comments", articleId] });
    queryClient.invalidateQueries({ queryKey: ["blog"] });
  };
  const add = useMutation({
    mutationFn: () => api.addComment({ token, articleId, body: draft.trim() }),
    onSuccess: () => { setDraft(""); setError(""); invalidate(); },
    onError: (e) => setError(e instanceof Error ? e.message : "评论失败，请重试"),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteComment({ token, id }),
    onSuccess: invalidate,
    onError: (e) => setError(e instanceof Error ? e.message : "删除失败"),
  });
  const list = comments.data?.comments ?? [];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) { setError("评论不能为空"); return; }
    add.mutate();
  };
  return (
    <section aria-label="文章评论" className="mt-12 pt-6" style={{ borderTop: "1px solid var(--hairline)" }}>
      <h2 className="display-tight text-lg">
        <span className="mono mr-2 text-sm" style={{ color: "var(--accent)" }}>&gt;</span>
        评论{list.length > 0 ? `（${list.length}）` : ""}
      </h2>
      {user ? (
        <form onSubmit={submit} className="panel mt-4 p-4">
          <div className="flex items-start gap-3">
            <AvatarBadge avatar={user.avatar} nickname={user.nickname} username={user.username} size={36} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{displayName(user)}</p>
              <textarea {...FIELDS.addComment.body} aria-label="写评论" value={draft}
                onChange={(e) => setDraft(e.target.value)} rows={3}
                placeholder="聊聊你的看法、补充或踩过的坑…" className="input mt-2 w-full" />
              <ErrorText text={error} />
              <button type="submit" disabled={add.isPending} className="btn-primary mt-2 px-5">
                {add.isPending ? "发表中…" : "发表评论"}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="panel mt-4 flex flex-wrap items-center gap-3 p-4">
          <p className="min-w-[200px] flex-1 text-sm text-[var(--ink-subtle)]">
            {mirror
              ? "登录本机账号后可以点赞、收藏、评论，还能记私人笔记、用错题本和打卡，数据保存在这台设备。"
              : "登录后可以点赞、收藏、评论，还能记私人笔记、用错题本和打卡，进度跟账号同步。"}
          </p>
          <button type="button" onClick={onLogin} className="btn-primary shrink-0 px-5">登录 / 注册</button>
        </div>
      )}
      <div className="mt-2">
        {comments.isPending && <p className="py-6 text-sm text-[var(--ink-subtle)]">评论加载中…</p>}
        {comments.isError && (
          <p className="py-6 text-sm text-[var(--ink-subtle)]">
            评论加载失败。
            <button type="button" onClick={() => comments.refetch()} className="ml-2 font-medium"
              style={{ color: "var(--accent-hover)" }}>重试</button>
          </p>
        )}
        {!comments.isPending && list.length === 0 && (
          <p className="py-8 text-center text-sm text-[var(--ink-subtle)]">还没有评论，来抢沙发。</p>
        )}
        {list.map((c) => (
          <div key={c.id} className="flex gap-3 px-1 py-4" style={{ borderBottom: "1px solid var(--hairline)" }}>
            <AvatarBadge avatar={c.author.avatar} nickname={c.author.nickname}
              username={c.author.username} size={36} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{displayName(c.author)}</span>
                {c.author.role === "admin" && <span className="badge badge-accent">站长</span>}
                <span className="mono text-xs text-[var(--ink-tertiary)]">{fmtDate(c.createdAt)}</span>
                {(c.mine || user?.role === "admin") && (
                  <button type="button" aria-label={`删除 ${displayName(c.author)} 的评论`}
                    onClick={() => remove.mutate(c.id)}
                    className="ml-auto min-h-0 rounded-md px-2 py-1 text-xs text-[var(--ink-tertiary)]">
                    删除
                  </button>
                )}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-[15px] leading-[1.8] text-[var(--ink-muted)]">{c.body}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export interface ArticleFormValues {
  title: string; category: string; tags: string[]; summary: string;
  body: string; status: "draft" | "published"; sourceUrl: string;
}

export function ArticleEditor({ article, token, saving, error, onSave, onCancel, mirror }: {
  article: Article | null;
  token?: string;
  mirror?: boolean;
  saving: boolean;
  error: string;
  onSave: (values: ArticleFormValues) => void;
  onCancel: () => void;
}) {
  // 编辑已有文章时先拉全文（列表只带摘要），拉到再进表单，避免空正文覆盖原文。
  const full = useQuery({
    queryKey: ["article", article?.id, token],
    queryFn: () => api.getArticle({ token: token || undefined, id: article?.id ?? 0 }),
    enabled: !!article && article.body === undefined,
  });
  if (article && article.body === undefined) {
    if (full.isError || (full.data && !full.data.article)) {
      return (
        <div className="fade-in mx-auto max-w-[820px] py-16 text-center">
          <p className="text-sm text-[var(--ink-subtle)]">正文加载失败，无法编辑。</p>
          <button type="button" onClick={() => full.refetch()} className="btn-secondary mt-4 px-5">重试</button>
          <button type="button" onClick={onCancel} className="btn-secondary ml-2 px-5">返回</button>
        </div>
      );
    }
    if (!full.data?.article) {
      return <p className="mono py-20 text-center text-sm text-[var(--ink-subtle)]">&gt; 加载正文…</p>;
    }
    return (
      <ArticleEditorForm key={article.id}
        article={{ ...article, body: full.data.article.body }}
        saving={saving} error={error} onSave={onSave} onCancel={onCancel} mirror={mirror} />
    );
  }
  return (
    <ArticleEditorForm key={article?.id ?? "new"} article={article}
      saving={saving} error={error} onSave={onSave} onCancel={onCancel} mirror={mirror} />
  );
}

function ArticleEditorForm({ article, saving, error, onSave, onCancel, mirror }: {
  article: Article | null;
  mirror?: boolean;
  saving: boolean;
  error: string;
  onSave: (values: ArticleFormValues) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(article?.title ?? "");
  const [category, setCategory] = useState(article?.category ?? "项目实战");
  const [tags, setTags] = useState((article?.tags ?? []).join("，"));
  const [summary, setSummary] = useState(article?.summary ?? "");
  const [body, setBody] = useState(article?.body ?? "");
  const [status, setStatus] = useState<"draft" | "published">(
    article?.status === "published" ? "published" : "draft");
  const [sourceUrl, setSourceUrl] = useState(article?.sourceUrl ?? "");
  const [preview, setPreview] = useState(false);
  const [localError, setLocalError] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setLocalError("标题不能为空"); return; }
    if (status === "published" && !body.trim()) { setLocalError("发布前请先写正文"); return; }
    setLocalError("");
    onSave({
      title: title.trim(), category: category.trim() || "未分类",
      tags: tags.split(/[,，]/).map((t) => t.trim()).filter(Boolean),
      summary: summary.trim(), body, status, sourceUrl: sourceUrl.trim(),
    });
  };

  return (
    <form onSubmit={submit} className="fade-in mx-auto max-w-[820px] space-y-4">
      <BlogTitle eyebrow="管理员" title={article ? "编辑文章" : "写新文章"}
        desc={mirror
          ? "Markdown 写作，可切换预览。这里保存的是这台设备上的本机副本，不会自动发布到线上；要上线请到主站修改。"
          : "Markdown 写作，可切换预览。草稿只有管理员看得见，发布后所有访客可见。"} />
      <Field label="标题">
        <input {...FIELDS.saveArticle.title} aria-label="文章标题" value={title} onChange={(e) => setTitle(e.target.value)}
          placeholder="例如：Binder 死锁排查复盘" className="input w-full" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="分类">
          <input {...FIELDS.saveArticle.category} aria-label="文章分类" value={category} onChange={(e) => setCategory(e.target.value)}
            placeholder="项目实战 / 故障复盘 / Framework 原理" className="input w-full" />
        </Field>
        <Field label="标签（逗号分隔）">
          <input aria-label="文章标签" value={tags} onChange={(e) => setTags(e.target.value)}
            placeholder="AOSP，SELinux" className="input w-full" />
        </Field>
      </div>
      <Field label="摘要（列表页显示）">
        <textarea {...FIELDS.saveArticle.summary} aria-label="文章摘要" value={summary} onChange={(e) => setSummary(e.target.value)}
          rows={2} className="input w-full" />
      </Field>
      <div>
        <div className="mb-1 flex items-center gap-2">
          <span className="text-xs font-medium text-[var(--ink-subtle)]">正文（Markdown）</span>
          <button type="button" aria-pressed={preview} onClick={() => setPreview(!preview)}
            className="ml-auto min-h-0 rounded-full px-3 py-1 text-[13px] font-medium"
            style={{ background: "var(--surface2)", border: "1px solid var(--hairline)", color: "var(--ink)" }}>
            {preview ? "回到编辑" : "预览"}
          </button>
        </div>
        {preview ? (
          <div className="panel min-h-[320px] p-5">
            {body.trim() ? <Markdown text={body} />
              : <p className="text-sm text-[var(--ink-subtle)]">正文还是空的。</p>}
          </div>
        ) : (
          <textarea {...FIELDS.saveArticle.body} aria-label="文章正文" value={body} onChange={(e) => setBody(e.target.value)}
            rows={18} placeholder={"## 问题\n\n先写现象…\n\n## 根因\n\n…\n\n## 修复\n\n```java\n// 关键代码\n```"}
            className="input mono w-full" style={{ fontSize: 14, lineHeight: 1.7 }} />
        )}
      </div>
      <Field label="原文链接（可选）">
        <input {...FIELDS.saveArticle.sourceUrl} aria-label="原文链接" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)}
          placeholder="https://…" className="input w-full" />
      </Field>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="发布状态">
        {([["draft", "存草稿"], ["published", "发布"]] as const).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={status === value}
            onClick={() => setStatus(value)}
            className="min-h-0 rounded-full px-3.5 py-1.5 text-sm font-medium"
            style={status === value
              ? { background: "linear-gradient(92deg, var(--accent), var(--accent2))", color: "var(--on-accent)", border: "1px solid transparent", fontWeight: 650 }
              : { background: "var(--surface1)", color: "var(--ink-subtle)", border: "1px solid var(--hairline)" }}>
            {label}
          </button>
        ))}
      </div>
      <ErrorText text={localError || error} />
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="btn-primary flex-1 py-3">
          {saving ? "保存中…" : status === "published" ? "保存并发布" : "保存草稿"}
        </button>
        <button type="button" onClick={onCancel} className="btn-secondary px-5">取消</button>
      </div>
    </form>
  );
}

/* ---------- 分类 / 标签 / 关于 ---------- */
export function CategoriesPage({ articles, onPick }: {
  articles: Article[];
  onPick: (filter: string) => void;
}) {
  const categories = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of articles) map.set(a.category, (map.get(a.category) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [articles]);
  const tags = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of articles) for (const t of a.tags) map.set(t, (map.get(t) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [articles]);
  return (
    <div className="fade-in">
      <BlogTitle eyebrow="归档" title="分类与标签" desc={`共 ${articles.length} 篇文章。`} />
      <h2 className="display-tight mb-2 text-lg">分类</h2>
      <div>
        {categories.map(([name, count]) => (
          <button key={name} type="button" onClick={() => onPick(name)}
            className="row-hover reveal flex w-full items-center gap-2 rounded-lg px-2 py-3 text-left"
            style={{ borderBottom: "1px solid var(--hairline)" }}>
            <span className="flex-1 text-[15px] font-medium">{name}</span>
            <span className="mono text-xs text-[var(--ink-subtle)]">{count} 篇</span>
          </button>
        ))}
      </div>
      <h2 className="display-tight mb-3 mt-10 text-lg">标签</h2>
      <div className="flex flex-wrap gap-1.5">
        {tags.map(([name, count]) => (
          <button key={name} type="button" onClick={() => onPick(`#${name}`)}
            className="neon-chip min-h-0 px-3 py-1.5 text-sm">
            #{name} <span className="mono text-xs text-[var(--ink-tertiary)]">{count}</span>
          </button>
        ))}
        {tags.length === 0 && <p className="text-sm text-[var(--ink-subtle)]">还没有标签。</p>}
      </div>
    </div>
  );
}

/* ---------- 个人简介（简历职业经历部分；不含薪资/邮箱/年龄/电话） ---------- */
// 工作经验按入职时间 2024 年 9 月起算，根据当前日期自动计算并向上取整：
// 满一年多一天也算加一年（两年多不到三年写 3 年），正好满整年按整年算。
const WORK_START = { year: 2024, month: 8, day: 1 }; // month 为 0 起：8 = 9 月
export function experienceYears(now = new Date()): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let full = today.getFullYear() - WORK_START.year;
  const anniversaryThisYear = new Date(today.getFullYear(), WORK_START.month, WORK_START.day);
  if (today < anniversaryThisYear) full -= 1;
  const lastAnniversary = new Date(WORK_START.year + full, WORK_START.month, WORK_START.day);
  const years = today > lastAnniversary ? full + 1 : full;
  return Math.max(1, years);
}
export const experienceLabel = () => `${experienceYears()} 年工作经验`;

export const PROFILE = {
  name: "芮傲",
  alias: "RalpRong",
  short: "RA",
  role: "Android 系统工程师",
  city: "深圳",
  get experience() {
    return experienceLabel();
  },
  direction: "Android 系统开发",
  summary:
    "具备 Android 系统定制与 AOSP 源码开发经验，能够独立完成系统应用、Framework、SystemUI、Launcher 等模块的问题定位与功能开发；熟悉智能穿戴业务与设备协议，拥有多产品、多版本及客户定制项目交付经验，能走完从需求分析、源码修改、编译联调到测试回归、量产交付的完整闭环。",
  strengths: [
    {
      title: "系统定制与源码开发",
      desc: "独立完成系统应用、Framework、SystemUI、Launcher 等模块的问题定位与功能开发，Android 8.1 / 13 多版本、多产品及客户定制版本交付。",
    },
    {
      title: "系统稳定性分析",
      desc: "实际处理过 PackageManagerService 权限撤销、Launcher 卡死、Direct Boot、CE/DE 存储、Android 13 闹钟及系统时间异常等复杂问题。",
    },
    {
      title: "智能穿戴与设备协议",
      desc: "熟悉 HTTP/TCP 设备协议、Sensor、GPS、计步、睡眠、心率等智能穿戴业务，具备跨应用、Framework、系统服务及设备协议联合排查能力。",
    },
    {
      title: "多产品交付闭环",
      desc: "从需求分析、源码修改、编译联调到测试回归、量产交付完整闭环；含 FOTA、海外版本及圆屏 / 水滴屏等异形屏适配。",
    },
  ],
  skillGroups: [
    { label: "语言与源码", skills: ["Java / Kotlin", "AOSP 源码"] },
    { label: "系统层", skills: ["Framework", "SystemUI", "Launcher", "权限体系", "Direct Boot"] },
    { label: "设备与协议", skills: ["Sensor / GPS", "HTTP / TCP 协议"] },
    { label: "工具与交付", skills: ["ADB / logcat / dumpsys", "FOTA"] },
  ],
  timeline: [
    {
      period: "2024.09 — 至今",
      title: "深圳市三基同创电子有限公司 · 安卓系统工程师",
      desc: "Android 8.1 / 13 多版本、多产品及客户定制版本交付；系统应用定制、Framework 问题定位、FOTA、海外版本及异形屏（圆屏 / 水滴屏）适配。",
      tag: "工作经历",
    },
    {
      period: "2020 — 2024",
      title: "郑州西亚斯学院 · 本科 · 软件工程",
      desc: "软件工程专业本科。",
      tag: "教育经历",
    },
  ],
  projects: [
    {
      title: "Android 系统定制与多产品版本交付",
      desc: "多产品分支编译验证、FOTA、SystemUI / Launcher / 相机 / 拨号等系统应用定制、多设备形态适配。",
      tags: ["AOSP", "SystemUI", "Launcher", "FOTA"],
    },
    {
      title: "隐私权限控制与设备协议系统",
      desc: "独立负责，权限组 / 单权限二级控制方案，深入 PackageManagerService 定位权限撤销死锁与 Launcher 卡死，HTTP/TCP 协议上报。",
      tags: ["PMS", "权限体系", "HTTP / TCP"],
    },
    {
      title: "智能穿戴运动、睡眠与健康数据平台",
      desc: "睡眠 / 运动 / 计步 / GPS / 心率业务开发、功耗优化、数据上报链路。",
      tags: ["Sensor", "GPS", "健康数据"],
    },
    {
      title: "闹钟、时间与 Direct Boot 稳定性专项",
      desc: "Android 13 闹钟不弹窗、时间跳变、CE/DE 存储访问、多闹钟并发压测。",
      tags: ["Direct Boot", "CE / DE", "稳定性"],
    },
  ],
};

export function ProfileMetaChips() {
  return (
    <div className="flex flex-wrap gap-1.5">
      {[PROFILE.role, `现居${PROFILE.city}`, PROFILE.experience, `方向：${PROFILE.direction}`].map((t) => (
        <span key={t} className="badge">{t}</span>
      ))}
    </div>
  );
}

export function SkillChips({ limit }: { limit?: number }) {
  const skills = PROFILE.skillGroups.flatMap((g) => g.skills);
  const shown = limit ? skills.slice(0, limit) : skills;
  return (
    <div className="flex flex-wrap gap-2">
      {shown.map((s) => <span key={s} className="neon-chip mono">{s}</span>)}
    </div>
  );
}

function ProfileSectionTitle({ index, title }: { index: string; title: string }) {
  return (
    <h2 className="display-tight mb-4 mt-10 flex items-baseline gap-2.5 text-xl">
      <span className="mono text-sm" style={{ color: "var(--accent)" }}>{index}</span>
      {title}
      <span className="title-bar ml-1" aria-hidden="true" style={{ width: 36 }} />
    </h2>
  );
}

export function AboutPage({ articleCount, kpTotal, onArticles, onColumn, mirror }: {
  articleCount: number;
  kpTotal: number;
  onArticles: () => void;
  onColumn: () => void;
  mirror?: boolean;
}) {
  return (
    <div className="fade-in mx-auto max-w-[860px]">
      <BlogTitle eyebrow="关于博主 · PROFILE" title="芮傲 · RalpRong"
        desc="Android 系统工程师，现居深圳。把真实项目里踩过的坑，写成能复用的答案。" />

      {/* 博主卡 */}
      <section aria-label="个人简介" className="panel spot relative overflow-hidden p-5 sm:p-7" style={{ borderRadius: 18 }}>
        <div className="orb" aria-hidden="true"
          style={{ width: 260, height: 260, top: -110, right: -70, background: "var(--glow-magenta)", opacity: 0.4 }} />
        <div className="relative z-10">
          <div className="flex flex-wrap items-center gap-4">
            <span className="mono flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-2xl text-[22px] font-bold"
              style={{
                background: "linear-gradient(135deg, var(--accent), var(--accent2))",
                color: "var(--on-accent)", boxShadow: "0 0 32px -4px var(--glow-cyan)",
              }}
              aria-hidden="true">RA</span>
            <div className="min-w-[230px] flex-1">
              <p className="display-tight text-[26px] leading-tight">
                芮傲 <span className="mono neon-text text-lg font-bold">RalpRong</span>
              </p>
              <p className="mono mt-1 text-[13px]" style={{ color: "var(--accent-hover)" }}>
                &gt; RA = RalpRong 的简写 · {PROFILE.role}
              </p>
              <div className="mt-2.5"><ProfileMetaChips /></div>
            </div>
          </div>
          <p className="mt-5 text-[16px] leading-[1.9] text-[var(--ink)]">{PROFILE.summary}</p>
          <p className="mt-3 text-[15px] leading-[1.85] text-[var(--ink-muted)]">
            这个博客记录真实项目里踩过的坑和解法：故障先写现象，再写根因，最后写修复与验证。
            博客里另有一个「Android Framework 面试学习」专栏，把三场真实面试的 77 道题和 {kpTotal} 个知识点
            整理成精简 / 全面 / 详解三档。
          </p>
        </div>
      </section>

      {/* 个人优势 */}
      <ProfileSectionTitle index="01" title="个人优势" />
      <div className="grid gap-3 sm:grid-cols-2">
        {PROFILE.strengths.map((s, i) => (
          <article key={s.title} className="panel spot reveal p-5">
            <p className="mono text-xs" style={{ color: i % 2 ? "var(--accent2-soft)" : "var(--accent-hover)" }}>
              {String(i + 1).padStart(2, "0")} / STRENGTH
            </p>
            <h3 className="display-tight mt-2 text-[17px]">{s.title}</h3>
            <p className="mt-1.5 text-sm leading-[1.85] text-[var(--ink-muted)]">{s.desc}</p>
          </article>
        ))}
      </div>

      {/* 技能栈 */}
      <ProfileSectionTitle index="02" title="技能栈" />
      <section aria-label="技能栈" className="panel spot p-5 sm:p-6">
        <div className="space-y-4">
          {PROFILE.skillGroups.map((g) => (
            <div key={g.label} className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="eyebrow w-[92px] shrink-0">{g.label}</span>
              <span className="flex flex-wrap gap-2">
                {g.skills.map((s) => <span key={s} className="neon-chip mono">{s}</span>)}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* 经历时间线 */}
      <ProfileSectionTitle index="03" title="经历" />
      <section aria-label="工作与教育经历" className="panel spot p-5 sm:p-6">
        <ol className="profile-timeline">
          {PROFILE.timeline.map((t) => (
            <li key={t.period} className="profile-timeline-item reveal">
              <span className="profile-timeline-dot" aria-hidden="true" />
              <p className="mono flex flex-wrap items-center gap-2 text-[13px]" style={{ color: "var(--accent-hover)" }}>
                {t.period}
                <span className="badge">{t.tag}</span>
              </p>
              <h3 className="display-tight mt-1.5 text-[17px] leading-snug">{t.title}</h3>
              <p className="mt-1 text-sm leading-[1.85] text-[var(--ink-muted)]">{t.desc}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* 代表项目 */}
      <ProfileSectionTitle index="04" title="代表项目" />
      <div className="grid gap-3 sm:grid-cols-2">
        {PROFILE.projects.map((proj, i) => (
          <article key={proj.title} className="panel spot reveal flex flex-col p-5">
            <p className="mono neon-text text-[26px] font-bold leading-none">
              {String(i + 1).padStart(2, "0")}
            </p>
            <h3 className="display-tight mt-3 text-[17px] leading-snug">{proj.title}</h3>
            <p className="mt-1.5 flex-1 text-sm leading-[1.85] text-[var(--ink-muted)]">{proj.desc}</p>
            <div className="mt-3.5 flex flex-wrap gap-1.5">
              {proj.tags.map((t) => <span key={t} className="badge mono">{t}</span>)}
            </div>
          </article>
        ))}
      </div>

      {/* 博客与专栏入口 */}
      <ProfileSectionTitle index="05" title="博客与专栏" />
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={onArticles} className="panel spot reveal p-5 text-left">
          <p className="display-tight mono neon-text text-3xl">{articleCount}</p>
          <p className="mt-1 text-sm text-[var(--ink-subtle)]">博客文章 →</p>
        </button>
        <button type="button" onClick={onColumn} className="panel spot reveal p-5 text-left">
          <p className="display-tight mono neon-text text-3xl">{kpTotal}</p>
          <p className="mt-1 text-sm text-[var(--ink-subtle)]">专栏知识点 →</p>
        </button>
      </div>
      {/* Android APP 下载 */}
      <section aria-label="Android APP 下载" className="panel spot reveal relative mt-4 overflow-hidden p-5 sm:p-6">
        <div className="orb" aria-hidden="true"
          style={{ width: 220, height: 220, top: -100, right: -60, background: "var(--glow-cyan)", opacity: 0.4 }} />
        <div className="relative z-10 flex flex-wrap items-center gap-4">
          <div className="min-w-[230px] flex-1">
            <p className="mono text-xs tracking-[0.14em]" style={{ color: "var(--accent-hover)" }}>
              &gt; ANDROID APP
            </p>
            <h3 className="display-tight mt-1.5 text-[18px]">把博客装进口袋</h3>
            <p className="mt-1 text-sm leading-[1.8] text-[var(--ink-muted)]">
              博客与 Framework 学习专栏的 Android 版，点击直接下载安装包。
              <span className="mono ml-1 text-[13px] text-[var(--ink-subtle)]">{ANDROID_APP_META}</span>
            </p>
          </div>
          <AndroidAppDownloadButton variant="primary" />
        </div>
      </section>
      {/* 主站入口（仅镜像/APP：主站本身不显示自跳链接） */}
      {mirror && (
        <section aria-label="主站入口" className="panel spot reveal relative mt-4 overflow-hidden p-5 sm:p-6">
          <div className="orb" aria-hidden="true"
            style={{ width: 220, height: 220, top: -100, right: -60, background: "var(--glow-magenta)", opacity: 0.4 }} />
          <div className="relative z-10 flex flex-wrap items-center gap-4">
            <div className="min-w-[230px] flex-1">
              <p className="mono text-xs tracking-[0.14em]" style={{ color: "var(--accent2-soft)" }}>
                &gt; MAIN SITE · 主站
              </p>
              <h3 className="display-tight mt-1.5 text-[18px]">完整功能在主站</h3>
              <p className="mt-1 text-sm leading-[1.8] text-[var(--ink-muted)]">
                你现在看的是镜像/APP 版。新账号邮箱验证码注册、找回密码、进度云同步都在主站，
                点击一键跳转（需登录 Muse 账号打开）。
              </p>
              <p className="mono mt-1.5 break-all text-[12px] leading-relaxed text-[var(--ink-tertiary)]">
                {MAIN_SITE_URL}
              </p>
            </div>
            <MainSiteButton label="一键跳转主站" />
          </div>
        </section>
      )}
      <p className="mt-6 text-sm leading-relaxed text-[var(--ink-subtle)]">
        更早的笔记在 <a href="https://galphrui.github.io/ralphrong/" target="_blank" rel="noreferrer"
          style={{ color: "var(--accent-hover)" }}>Ra Android Notes</a>（148 篇），
        本站文章标注原文链接的可对照阅读。
      </p>
      <p className="mono mt-8 text-xs text-[var(--ink-tertiary)]">
        © {new Date().getFullYear()} RalpRong · 芮傲（RA）
      </p>
    </div>
  );
}

/* ---------- 登录 / 注册 / 找回密码（登录后进入个人中心，见 personal.tsx） ---------- */
export function AccountPage({ onAuthed, mirror }: {
  onAuthed: (token: string, user: BlogUser) => void;
  mirror?: boolean;
}) {
  const [tab, setTab] = useState<"login" | "register" | "reset">("login");
  const [identifier, setIdentifier] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [nickname, setNickname] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [code, setCode] = useState("");
  const [website, setWebsite] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [pendingAuth, setPendingAuth] = useState<{
    token: string; user: BlogUser; recoveryCode: string; message: string;
  } | null>(null);
  const [pendingRecovery, setPendingRecovery] = useState<{
    recoveryCode: string; message: string;
  } | null>(null);
  const formStartedAt = useRef(Date.now());
  const interactions = useRef(0);

  const authConfig = useQuery({
    queryKey: ["auth-config", mirror ? "local" : "main"],
    queryFn: () => api.getAuthConfig({}),
    staleTime: 30 * 1000,
  });
  const config = authConfig.data;
  const loginPow = usePowChallenge("login", tab === "login");
  const registerPow = usePowChallenge("register", tab === "register" && !mirror);
  const sendPow = usePowChallenge("send_code", !mirror && (tab === "register" || tab === "reset"));
  const resetPow = usePowChallenge("reset", tab === "reset");

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const antiBot = (pow: typeof loginPow) => ({
    website,
    deviceId: pow.deviceId,
    formStartedAt: formStartedAt.current,
    interactionCount: interactions.current,
    pow: pow.proof ?? { challengeId: "", counter: 0 },
  });
  const touch = () => { interactions.current += 1; };
  const switchTab = (next: typeof tab) => {
    setTab(next);
    setError("");
    setNotice("");
    formStartedAt.current = Date.now();
    interactions.current = 0;
  };
  const validEmail = (value: string) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
  const validPassword = (value: string) =>
    value.length >= 8 && value.length <= 72 &&
    /[A-Za-z]/.test(value) && /\d/.test(value);

  const login = useMutation({
    mutationFn: () => api.login({
      identifier: identifier.trim(), password, ...antiBot(loginPow),
    }),
    onSuccess: (data) => {
      setError(""); setPassword("");
      onAuthed(data.token, data.user);
    },
    onError: (e) => {
      setError(e instanceof Error ? e.message : "登录失败，请重试");
      loginPow.refresh();
    },
  });
  const register = useMutation({
    mutationFn: () => api.register({
      email: email.trim().toLowerCase(),
      username: username.trim() || undefined,
      nickname: nickname.trim() || undefined,
      password,
      verificationCode: code.trim() || undefined,
      ...antiBot(registerPow),
    }),
    onSuccess: (data) => {
      setError(""); setPassword(""); setCode("");
      if (data.recoveryCode) {
        setPendingAuth(data);
      } else {
        setNotice(data.message);
        onAuthed(data.token, data.user);
      }
    },
    onError: (e) => {
      setError(e instanceof Error ? e.message : "注册失败，请重试");
      registerPow.refresh();
    },
  });
  const sendCode = useMutation({
    mutationFn: () => api.sendEmailCode({
      email: (tab === "reset" ? identifier : email).trim().toLowerCase(),
      purpose: tab === "reset" ? "reset" : "register",
      ...antiBot(sendPow),
    }),
    onSuccess: (data) => {
      setError("");
      setNotice(data.message);
      if (data.ok) setCooldown(data.resendCooldownSeconds || 60);
      sendPow.refresh();
    },
    onError: (e) => {
      setError(e instanceof Error ? e.message : "验证码发送失败，请重试");
      sendPow.refresh();
    },
  });
  const reset = useMutation({
    mutationFn: () => api.resetPassword({
      email: identifier.trim().toLowerCase(),
      verificationCode: code.trim(),
      newPassword,
      ...antiBot(resetPow),
    }),
    onSuccess: (data) => {
      setError(""); setNewPassword(""); setCode("");
      if (data.recoveryCode) {
        setPendingRecovery(data);
      } else {
        setNotice(data.message);
        switchTab("login");
        setNotice(data.message);
      }
    },
    onError: (e) => {
      setError(e instanceof Error ? e.message : "重置失败，请重试");
      resetPow.refresh();
    },
  });

  const requestCode = () => {
    const target = tab === "reset" ? identifier : email;
    if (!validEmail(target)) { setError("请输入正确的邮箱"); return; }
    if (!sendPow.ready) { setError("无感知安全校验还没完成，请稍候"); return; }
    setError(""); setNotice("");
    sendCode.mutate();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(""); setNotice("");
    if (tab === "login") {
      if (!identifier.trim()) { setError("请输入邮箱或用户名"); return; }
      if (!password) { setError("请输入密码"); return; }
      if (!loginPow.ready) { setError("无感知安全校验还没完成，请稍候"); return; }
      login.mutate();
      return;
    }
    if (tab === "register") {
      if (mirror) return; // 镜像/APP 不提供注册，见引导面板
      if (!validEmail(email)) { setError("请输入正确的邮箱"); return; }
      if (username.trim() && username.trim().length < 2) {
        setError("用户名至少 2 个字符，也可以不填"); return;
      }
      if (!validPassword(password)) {
        setError("密码需 8–72 位，并同时包含字母和数字"); return;
      }
      if (!/^\d{6}$/.test(code.trim())) {
        setError("请输入邮箱收到的 6 位验证码"); return;
      }
      if (!registerPow.ready) { setError("无感知安全校验还没完成，请稍候"); return; }
      register.mutate();
      return;
    }
    if (!mirror && !validEmail(identifier)) {
      setError("请输入注册邮箱"); return;
    }
    if (mirror && !identifier.trim()) {
      setError("请输入本机账号的邮箱或用户名"); return;
    }
    if (!code.trim()) {
      setError(mirror ? "请输入恢复码" : "请输入邮箱验证码"); return;
    }
    if (!validPassword(newPassword)) {
      setError("新密码需 8–72 位，并同时包含字母和数字"); return;
    }
    if (!resetPow.ready) { setError("无感知安全校验还没完成，请稍候"); return; }
    reset.mutate();
  };

  const benefits = mirror
    ? [
        ["点赞 · 收藏 · 评论", "在本机账号下记录互动"],
        ["私人笔记", "每个知识点都能写自己的理解，只有你看得见"],
        ["错题本", "闪卡/抽题没记住的自动入册，反复复习到掌握"],
        ["打卡与本机保存", "进度、收藏、笔记、错题保存在这台设备"],
        ["继续学习", "首页直接续上上次学到的知识点或文章"],
      ]
    : [
        ["点赞 · 收藏 · 评论", "和站长、其他读者在文章下交流"],
        ["私人笔记", "每个知识点都能写自己的理解，只有你看得见"],
        ["错题本", "闪卡/抽题没记住的自动入册，反复复习到掌握"],
        ["打卡与云同步", "进度、收藏、笔记、错题跟账号走，换设备登录还在"],
        ["继续学习", "首页直接续上上次学到的知识点或文章"],
      ];
  const activePow = tab === "login" ? loginPow : tab === "register" ? registerPow : resetPow;
  const pending = login.isPending || register.isPending || reset.isPending;
  const registrationBlocked = !mirror && config &&
    (config.mode === "closed" ||
      (config.mode === "email" && !config.emailDeliveryConfigured));

  if (pendingAuth || pendingRecovery) {
    const recoveryCode = pendingAuth?.recoveryCode ?? pendingRecovery?.recoveryCode ?? "";
    const message = pendingAuth?.message ?? pendingRecovery?.message ?? "";
    return (
      <div className="fade-in mx-auto max-w-[620px]">
        <BlogTitle eyebrow="本机账号" title="请保存恢复码"
          desc="镜像/APP 没有服务器发邮件，恢复码是忘记密码时重置本机账号的唯一凭证。它只显示这一次，站内只保存哈希。" />
        <section className="panel spot space-y-4 p-5" aria-label="保存恢复码">
          <p className="text-sm leading-relaxed text-[var(--ink-muted)]">{message}</p>
          <p className="mono break-all rounded-xl p-4 text-center text-lg font-bold tracking-wide"
            style={{ background: "var(--surface2)", border: "1px solid var(--hairline-strong)", color: "var(--accent-hover)" }}>
            {recoveryCode}
          </p>
          <button type="button" className="btn-secondary w-full py-3"
            onClick={() => {
              void navigator.clipboard?.writeText(recoveryCode)
                .then(() => setNotice("恢复码已复制，请粘贴保存到安全的地方。"))
                .catch(() => setNotice("复制失败，请手动抄下恢复码。"));
            }}>
            复制恢复码
          </button>
          {notice && <p role="status" className="text-sm" style={{ color: "var(--success)" }}>{notice}</p>}
          <button type="button" className="btn-primary w-full py-3"
            onClick={() => {
              if (pendingAuth) {
                const auth = pendingAuth;
                setPendingAuth(null);
                onAuthed(auth.token, auth.user);
              } else {
                setPendingRecovery(null);
                switchTab("login");
                setNotice("密码已重置，请用新密码登录。");
              }
            }}>
            我已保存，继续
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="fade-in mx-auto max-w-[760px]">
      <BlogTitle eyebrow="账号"
        title={tab === "login" ? "登录" : tab === "register" ? "注册" : "找回密码"}
        desc={mirror
          ? "镜像/APP 已关闭本机注册：新账号统一到主站用邮箱验证码注册。已有本机账号（含本机管理员）可继续登录，点赞评论、笔记错题、进度和编辑保存在当前设备，与主站账号不互通。"
          : "主站账号用邮箱注册，进度、收藏、笔记和错题跟账号云同步。站长用管理员账号登录后可直接增删改全部内容。"} />
      <div className="grid gap-4 sm:grid-cols-[1fr_320px]">
        <div>
          <div className="mb-4 flex rounded-full p-0.5" role="group" aria-label="登录、注册或找回密码"
            style={{ background: "var(--surface1)", border: "1px solid var(--hairline)" }}>
            {([["login", "登录"], ["register", "注册"], ["reset", "找回密码"]] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={tab === value}
                onClick={() => switchTab(value)}
                className="min-h-0 flex-1 rounded-full px-3 py-2 text-sm font-medium"
                style={tab === value
                  ? { background: "linear-gradient(92deg, var(--accent), var(--accent2))", color: "var(--on-accent)", fontWeight: 650 }
                  : { color: "var(--ink-subtle)" }}>
                {label}
              </button>
            ))}
          </div>
          <form onSubmit={submit} onChange={touch} onClick={touch}
            className="panel spot space-y-3 p-5">
            {/* 蜜罐：正常用户与读屏都不会填写，只拦截批量脚本。 */}
            <div aria-hidden="true" style={{
              position: "absolute", left: "-10000px", width: 1, height: 1,
              overflow: "hidden", opacity: 0,
            }}>
              <label>
                网站
                <input aria-hidden="true" tabIndex={-1} autoComplete="off"
                  value={website} onChange={(e) => setWebsite(e.target.value)} />
              </label>
            </div>

            {tab === "login" && (
              <>
                <Field label="邮箱或用户名">
                  <input {...FIELDS.login.identifier} aria-label="邮箱或用户名"
                    autoComplete="username" value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)} className="input w-full" />
                </Field>
                <Field label="密码">
                  <input {...FIELDS.login.password} aria-label="密码" type="password"
                    autoComplete="current-password" value={password}
                    onChange={(e) => setPassword(e.target.value)} className="input w-full" />
                </Field>
              </>
            )}

            {tab === "register" && mirror && (
              <div className="space-y-3">
                <p role="status" className="rounded-xl p-3 text-sm leading-relaxed"
                  style={{ background: "var(--accent-tint)", color: "var(--ink-muted)" }}>
                  注册必须有邮箱验证码。镜像/APP 是静态页面、没有服务器发邮件，
                  发信密钥也不能放进前端代码，所以这里不再提供无验证码的本机注册。
                </p>
                <ol className="list-decimal space-y-2 pl-5 text-sm leading-[1.8] text-[var(--ink-muted)]">
                  <li>点下方按钮一键跳转主站（需登录 Muse 账号打开），在主站里点「登录 / 注册 → 注册」。</li>
                  <li>填邮箱、点「发送验证码」，把邮箱收到的 6 位验证码填回去即可注册并登录。</li>
                  <li>已有本机账号不受影响：切到「登录」照常登录（含本机管理员），忘记密码可用恢复码在「找回密码」重置。</li>
                </ol>
                <MainSiteButton label="一键跳转主站注册" full />
                <p className="mono break-all text-center text-[12px] leading-relaxed text-[var(--ink-tertiary)]">
                  主站地址：{MAIN_SITE_URL}
                </p>
                <p className="text-[13px] leading-relaxed text-[var(--ink-subtle)]">
                  等博客转到自己服务器后，镜像/APP 会接后端 API，届时这里也能直接邮箱验证码注册，全站统一账号。
                </p>
                <button type="button" className="btn-secondary w-full py-3"
                  onClick={() => switchTab("login")}>
                  已有本机账号，去登录
                </button>
              </div>
            )}

            {tab === "register" && !mirror && (
              <>
                {authConfig.isPending && (
                  <p className="text-sm text-[var(--ink-subtle)]">正在读取注册方式…</p>
                )}
                {config?.mode === "closed" && (
                  <p role="status" className="rounded-xl p-3 text-sm leading-relaxed"
                    style={{ background: "var(--danger-tint)", color: "var(--danger)" }}>
                    站长已关闭新用户注册。已有账号仍可登录。
                  </p>
                )}
                {config?.mode === "email" && !config.emailDeliveryConfigured && (
                  <p role="status" className="rounded-xl p-3 text-sm leading-relaxed"
                    style={{ background: "var(--danger-tint)", color: "var(--danger)" }}>
                    站长尚未配置 SMTP 发信通道，暂时无法发送邮箱验证码。注册必须验证码，配置好发信后即可注册。
                  </p>
                )}
                <Field label="邮箱">
                  <input {...FIELDS.register.email} aria-label="邮箱" type="email"
                    autoComplete="email" value={email}
                    onChange={(e) => setEmail(e.target.value)} className="input w-full" />
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="用户名（可选）">
                    <input {...FIELDS.register.username} aria-label="用户名（可选）"
                      autoComplete="username" value={username}
                      onChange={(e) => setUsername(e.target.value)} className="input w-full"
                      placeholder="不填则用邮箱前缀" />
                  </Field>
                  <Field label="昵称（可选）">
                    <input {...FIELDS.register.nickname} aria-label="昵称（可选）"
                      autoComplete="nickname" value={nickname}
                      onChange={(e) => setNickname(e.target.value)} className="input w-full" />
                  </Field>
                </div>
                <Field label="密码（8–72 位，字母+数字）">
                  <input {...FIELDS.register.password} aria-label="密码" type="password"
                    autoComplete="new-password" value={password}
                    onChange={(e) => setPassword(e.target.value)} className="input w-full" />
                </Field>
                {config?.mode !== "closed" && (
                  <Field label="邮箱验证码（10 分钟有效）">
                    <div className="flex gap-2">
                      <input {...FIELDS.register.verificationCode} aria-label="邮箱验证码"
                        inputMode="numeric" autoComplete="one-time-code" value={code}
                        onChange={(e) => setCode(e.target.value)} className="input min-w-0 flex-1"
                        placeholder="6 位数字" />
                      <button type="button" onClick={requestCode}
                        disabled={sendCode.isPending || cooldown > 0 || !config?.emailDeliveryConfigured}
                        className="btn-secondary shrink-0 px-4">
                        {cooldown > 0 ? `${cooldown} 秒后重发` : sendCode.isPending ? "发送中…" : "发送验证码"}
                      </button>
                    </div>
                  </Field>
                )}
              </>
            )}

            {tab === "reset" && (
              <>
                <p role="status" className="rounded-xl p-3 text-sm leading-relaxed"
                  style={{ background: "var(--accent-tint)", color: "var(--ink-muted)" }}>
                  {mirror
                    ? "本机账号无法发邮件找回密码。请输入注册时保存的恢复码；重置成功后会生成新恢复码，旧恢复码和旧登录都会失效。"
                    : "输入注册邮箱并发送验证码。无论邮箱是否已注册，页面提示都相同；重置成功后全部旧登录失效。"}
                </p>
                {!mirror && config && !config.emailDeliveryConfigured && (
                  <p role="status" className="rounded-xl p-3 text-sm leading-relaxed"
                    style={{ background: "var(--danger-tint)", color: "var(--danger)" }}>
                    站长尚未配置 SMTP 发信通道，暂时无法发送找回密码验证码。
                  </p>
                )}
                <Field label={mirror ? "邮箱或用户名" : "注册邮箱"}>
                  <input {...FIELDS.resetPassword.email} aria-label={mirror ? "邮箱或用户名" : "注册邮箱"}
                    type={mirror ? "text" : "email"} autoComplete="username" value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)} className="input w-full" />
                </Field>
                <Field label={mirror ? "恢复码" : "邮箱验证码（10 分钟有效）"}>
                  <div className="flex gap-2">
                    <input {...FIELDS.resetPassword.verificationCode}
                      aria-label={mirror ? "恢复码" : "邮箱验证码"}
                      inputMode={mirror ? "text" : "numeric"}
                      autoComplete="one-time-code" value={code}
                      onChange={(e) => setCode(e.target.value)} className="input min-w-0 flex-1"
                      placeholder={mirror ? "RA-XXXX-XXXX-XXXX-XXXX" : "6 位数字"} />
                    {!mirror && (
                      <button type="button" onClick={requestCode}
                        disabled={sendCode.isPending || cooldown > 0 || !config?.emailDeliveryConfigured}
                        className="btn-secondary shrink-0 px-4">
                        {cooldown > 0 ? `${cooldown} 秒后重发` : sendCode.isPending ? "发送中…" : "发送验证码"}
                      </button>
                    )}
                  </div>
                </Field>
                <Field label="新密码（8–72 位，字母+数字）">
                  <input {...FIELDS.resetPassword.newPassword} aria-label="新密码" type="password"
                    autoComplete="new-password" value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)} className="input w-full" />
                </Field>
              </>
            )}

            {!(mirror && tab === "register") && (
            <div className="flex items-center gap-2 text-[13px] text-[var(--ink-subtle)]" role="status">
              <span className="pulse-dot" aria-hidden="true" />
              <span>{activePow.statusText}，不用看图或滑块。</span>
              {activePow.status === "error" && (
                <button type="button" onClick={activePow.refresh}
                  className="min-h-0 font-medium" style={{ color: "var(--accent-hover)" }}>
                  重试
                </button>
              )}
            </div>
            )}
            {notice && (
              <p role="status" className="text-sm leading-relaxed" style={{ color: "var(--success)" }}>
                {notice}
              </p>
            )}
            <ErrorText text={error} />
            {!(mirror && tab === "register") && (
            <button type="submit"
              disabled={pending || !activePow.ready ||
                (tab === "register" && !!registrationBlocked)}
              className="btn-primary w-full py-3">
              {pending
                ? "处理中…"
                : !activePow.ready
                  ? "安全校验中…"
                  : tab === "login"
                    ? "登录"
                    : tab === "register"
                      ? "注册并登录"
                      : "重置密码"}
            </button>
            )}
          </form>
        </div>
        <aside className="panel spot p-5" aria-label="登录后能做什么">
          <p className="eyebrow" style={{ color: "var(--accent-hover)" }}>&gt; 登录后解锁</p>
          <ul className="mt-3 space-y-3">
            {benefits.map(([title, desc]) => (
              <li key={title}>
                <p className="text-sm font-semibold">{title}</p>
                <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--ink-subtle)]">{desc}</p>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[13px] leading-relaxed text-[var(--ink-subtle)]">
            {mirror
              ? "新注册统一走主站邮箱验证码；已有本机账号与主站账号不互通，换设备或清除浏览器数据后，本机数据不会自动跟过去。"
              : "镜像/APP 已关闭本机注册，新账号都在主站邮箱验证码注册；已有本机账号与主站不互通，主站数据跟账号云同步。"}
          </p>
        </aside>
      </div>
    </div>
  );
}
/* ---------- 知识点编辑器（管理员） ---------- */
export interface KpFormValues {
  moduleId: number; question: string; answer: string; detail: string;
  keywords: string; extra: string; deep: string; isReal: boolean;
}
export function KpEditor({ title, initial, saving, error, onSave, onCancel, mirror }: {
  title: string;
  mirror?: boolean;
  initial: KpFormValues;
  saving: boolean;
  error: string;
  onSave: (values: KpFormValues) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState(initial);
  const [localError, setLocalError] = useState("");
  const set = (patch: Partial<KpFormValues>) => setForm({ ...form, ...patch });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!form.question.trim()) { setLocalError("问题不能为空"); return; }
    if (!form.answer.trim()) { setLocalError("答案不能为空"); return; }
    onSave(form);
  };
  return (
    <form onSubmit={submit} className="fade-in mx-auto max-w-[820px] space-y-4">
      <BlogTitle eyebrow="管理员 · 知识点" title={title}
        desc={mirror
          ? "保存到这台设备并立即生效，不会自动发布到线上；要上线请到主站修改。详解版可在这里手写覆盖。"
          : "保存后立即生效，不用碰 GitHub。详解版留空则登录后首次打开时生成；填了就以你写的为准。"} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="所属模块">
          <select aria-label="所属模块" value={form.moduleId}
            onChange={(e) => set({ moduleId: Number(e.target.value) })} className="input w-full">
            {MODULES.map((m) => <option key={m.id} value={m.id}>{m.id} {m.title}</option>)}
          </select>
        </Field>
        <Field label="真题标记">
          <button type="button" aria-pressed={form.isReal} onClick={() => set({ isReal: !form.isReal })}
            className="btn-secondary w-full">
            {form.isReal ? "★ 已标为真题" : "☆ 标为真题"}
          </button>
        </Field>
      </div>
      <Field label="问题">
        <textarea {...FIELDS.saveKp.question} aria-label="知识点问题" value={form.question} rows={2}
          onChange={(e) => set({ question: e.target.value })} className="input w-full" />
      </Field>
      <Field label="答案（结论先行，全面版/精简版共用）">
        <textarea {...FIELDS.saveKp.answer} aria-label="知识点答案" value={form.answer} rows={4}
          onChange={(e) => set({ answer: e.target.value })} className="input w-full" />
      </Field>
      <Field label="讲解（全面版）">
        <textarea {...FIELDS.saveKp.detail} aria-label="知识点讲解" value={form.detail} rows={8}
          onChange={(e) => set({ detail: e.target.value })} className="input w-full" />
      </Field>
      <Field label="背诵关键词（分号分隔，精简版闪卡）">
        <input {...FIELDS.saveKp.keywords} aria-label="背诵关键词" value={form.keywords}
          onChange={(e) => set({ keywords: e.target.value })} className="input w-full" />
      </Field>
      <Field label="易错点 / 追问 / 失分提醒">
        <textarea {...FIELDS.saveKp.extra} aria-label="易错点与追问" value={form.extra} rows={3}
          onChange={(e) => set({ extra: e.target.value })} className="input w-full" />
      </Field>
      <Field label={mirror ? "详解版（手写覆盖本机内容）" : "详解版（手写覆盖，留空自动生成）"}>
        <textarea {...FIELDS.saveKp.deep} aria-label="详解版内容" value={form.deep} rows={8}
          placeholder="核心结论→原理拆解→完整流程/源码走读→真实例子→易混对比→追问链→一句话收束。零废话。"
          onChange={(e) => set({ deep: e.target.value })} className="input w-full" />
      </Field>
      <ErrorText text={localError || error} />
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="btn-primary flex-1 py-3">
          {saving ? "保存中…" : "保存知识点"}
        </button>
        <button type="button" onClick={onCancel} className="btn-secondary px-5">取消</button>
      </div>
    </form>
  );
}

/* ---------- 详解版视图 ---------- */
export function DeepView({ kpId, moduleId, index, token, isAdmin, mirror, onLogin }: {
  kpId: string;
  moduleId: number;
  index: number;
  token: string;
  isAdmin: boolean;
  mirror?: boolean;
  onLogin: () => void;
}) {
  const queryClient = useQueryClient();
  const [force, setForce] = useState(0);
  const deep = useQuery({
    queryKey: ["deep", kpId, force, token ? "in" : "out"],
    queryFn: () => api.getDeep({
      token: token || undefined, key: kpId, moduleId,
      index: kpId.startsWith("custom-") ? undefined : index,
      force: force > 0,
    }),
    // 镜像版同样走 getDeep：静态数据层返回同步时内嵌的详解缓存。
    staleTime: Infinity,
    retry: false,
  });
  const regenerate = () => {
    setForce((f) => f + 1);
    queryClient.invalidateQueries({ queryKey: ["deep", kpId] });
  };
  if (deep.isPending || deep.isFetching) {
    return (
      <section aria-label="详解版生成中" className="panel spot pop-in p-6 text-center">
        <p className="display-tight text-lg">
          <span className="pulse-dot mr-2 align-middle" aria-hidden="true" />
          {mirror ? "正在加载详解版…" : "正在生成详解版…"}
        </p>
        <p className="mt-2 text-sm leading-relaxed text-[var(--ink-subtle)]">
          按「核心结论 → 原理拆解 → 源码走读 → 真实例子 → 易混对比 → 追问链」逐段写，
          每句都要有信息量。{mirror ? "详解内容已随镜像同步。" : "已缓存时直接读；未缓存时登录后生成约需半分钟。"}
        </p>
      </section>
    );
  }
  if (deep.isError) {
    return (
      <section aria-label="详解版生成失败" className="panel p-5">
        <p className="text-[15px] leading-[1.8]" style={{ color: "var(--danger)" }}>
          详解版生成失败：{deep.error instanceof Error ? deep.error.message : "请重试"}
        </p>
        {!mirror && (
          <button type="button" onClick={regenerate} className="btn-secondary mt-3">重试生成</button>
        )}
      </section>
    );
  }
  const data = deep.data;
  if (!data || data.kind === "missing") {
    return (
      <section aria-label="详解版未生成" className="panel p-5">
        <p className="eyebrow mb-2" style={{ color: "var(--accent-hover)" }}>详解版</p>
        <p className="text-[15px] leading-[1.8] text-[var(--ink-muted)]">
          {mirror
            ? "这个知识点的详解版还没同步到镜像。先看全面版讲解；本机管理员也可在编辑知识点时手写详解。"
            : token
              ? "这个知识点的详解版还没生成。点下方按钮生成并缓存，之后所有访客都能直接看。"
              : "这个知识点的详解版还没生成。登录后即可生成并缓存，之后所有访客都能直接看。"}
        </p>
        {!mirror && (
          <button type="button" onClick={token ? regenerate : onLogin} className="btn-primary mt-4">
            {token ? "生成详解版" : "登录后生成详解版"}
          </button>
        )}
      </section>
    );
  }
  if (data.kind === "text") {
    return (
      <section aria-label="详解版">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="display-tight text-lg">详解版</h2>
          <span className="badge">站长手写</span>
        </div>
        <Markdown text={data.text} />
      </section>
    );
  }
  const d = data.deep;
  if (!d) return null;
  const sections: [string, string][] = [
    ["原理拆解 · 为什么这样设计", d.principle],
    ["完整流程 / 源码走读", d.flow],
    ["真实例子", d.example],
    ["易混点与对比", d.pitfalls],
  ];
  return (
    <section aria-label="详解版">
      <section aria-label="核心结论" className="panel answer-panel spot p-5">
        <p className="eyebrow mb-2" style={{ color: "var(--accent-hover)" }}>详解版 · 核心结论</p>
        <p className="text-[17px] leading-[1.8]" style={{ color: "var(--ink)" }}>{d.conclusion}</p>
      </section>
      {sections.map(([title, body]) => (
        <div key={title} className="reveal mt-8">
          <h2 className="display-tight mb-3 text-lg">{title}</h2>
          <Markdown text={body} />
        </div>
      ))}
      <div className="mt-8">
        <h2 className="display-tight mb-3 text-lg">面试追问链</h2>
        <div className="space-y-4">
          {d.followUps.map((f, i) => (
            <div key={i} className="flex gap-3">
              <span className="mono mt-[3px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px]"
                style={{ background: "var(--accent-tint)", color: "var(--accent-hover)" }}>{i + 1}</span>
              <div className="min-w-0">
                <p className="text-[15px] font-medium leading-relaxed">追问：{f.q}</p>
                <div className="mt-1"><Markdown text={f.a} /></div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <section aria-label="一句话收束" className="panel spot reveal mt-8 p-5">
        <p className="eyebrow mb-2">一句话收束</p>
        <p className="text-[16px] leading-[1.8]" style={{ color: "var(--ink)" }}>{d.summary}</p>
      </section>
      {isAdmin && !mirror && (
        <button type="button" onClick={regenerate} className="btn-secondary mt-4">
          不满意？重新生成详解版
        </button>
      )}
    </section>
  );
}
