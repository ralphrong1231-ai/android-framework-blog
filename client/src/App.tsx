import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { BATCHES, MODULES, type StudyModule } from "./data/modules";
import { QUESTIONS, SESSIONS, type Question } from "./data/questions";
import {
COMPARE_TABLES,
MOCK_PLAN,
PROJECTS,
QUICK_REFS,
SOURCE_MAP,
WEEKLY_CHECKLIST,
} from "./data/extras";
import { POSTS, postUrl } from "./data/posts";
import {
ALL_KP, DELETED_KP, KNOWLEDGE, TOTAL_KP, kpKey, rebuildKnowledge, type KpRef,
} from "./data/knowledge";
import {
AccountPage, AndroidAppDownloadButton, ANDROID_APP_DOWNLOAD_URL, ANDROID_APP_META, ArticleEditor, ArticlePage,
NAS_SITE_URL,
ArticleRow, ArticlesPage, AboutPage,
AvatarBadge, CategoriesPage, DeepView, KpEditor, PROFILE, ProfileMetaChips, SkillChips,
displayName, fmtDate,
type Article, type ArticleFormValues, type BlogUser, type KpFormValues,
} from "./blog";
import { DailyPage } from "./daily";
import { DAILY_EXCLUDED, DAILY_INCLUDED } from "./data/daily";
import {
NoteEditor, PersonalCenter, streakOf, todayStr,
type HistoryItem, type NoteItem, type WrongItem,
} from "./personal";

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
type Mode = "full" | "condensed" | "deep";
type Theme = "dark" | "light";
type View =
  | { kind: "home" }
  | { kind: "articles"; filter: string }
  | { kind: "article"; id: number }
  | { kind: "articleEdit"; id: number | null }
  | { kind: "categories" }
  | { kind: "daily" }
  | { kind: "about" }
  | { kind: "account" }
  | { kind: "column" }
  | { kind: "kpEdit" }
  | { kind: "module"; id: number }
  | { kind: "kp"; moduleId: number; index: number }
  | { kind: "flash"; moduleId: number; index: number }
  | { kind: "draw" }
  | { kind: "bank" }
  | { kind: "projects" }
  | { kind: "mock" }
  | { kind: "appendix" };

type Progress = Record<string, boolean>;

/* ---------- 基础工具 ---------- */

function moduleTitle(id: number): string {
  return MODULES.find((m) => m.id === id)?.title ?? `模块 ${id}`;
}
function moduleOf(id: number): StudyModule | undefined {
  return MODULES.find((m) => m.id === id);
}
// 知识点完成状态：优先 kp- 键；没有时回退旧版整模块打勾（已有进度不丢失）。
function kpDone(progress: Progress, moduleId: number, index: number): boolean {
  const key = kpAt(moduleId, index)?.id ?? kpKey(moduleId, index);
  if (key in progress) return !!progress[key];
  return !!progress[`module-${moduleId}`];
}
function moduleStats(progress: Progress, moduleId: number) {
  const refs = ALL_KP.filter((r) => r.moduleId === moduleId);
  const done = refs.filter((r) => kpDone(progress, r.moduleId, r.index)).length;
  return { done, total: refs.length, pct: refs.length ? Math.round((done / refs.length) * 100) : 0 };
}
function isRealKp(ref: KpRef): boolean {
  return !!ref.kp[4] && ref.kp[4].includes("真题");
}
function firstUnfinished(progress: Progress, moduleId?: number): KpRef | null {
  return (
    ALL_KP.find(
      (r) => (moduleId === undefined || r.moduleId === moduleId) && !kpDone(progress, r.moduleId, r.index),
    ) ?? null
  );
}
function kpAt(moduleId: number, index: number): KpRef | null {
  return ALL_KP.find((r) => r.moduleId === moduleId && r.index === index) ?? null;
}
function adjacentKp(moduleId: number, index: number, dir: 1 | -1): KpRef | null {
  const pos = ALL_KP.findIndex((r) => r.moduleId === moduleId && r.index === index);
  if (pos < 0) return null;
  return ALL_KP[pos + dir] ?? null;
}
function loadLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function saveLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

/* ---------- 图标（细线条，Linear 式克制） ---------- */

function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const I = {
  menu: "M4 6h16M4 12h16M4 18h16",
  search: "M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12Zm4.5 10.5L20 20",
  home: "M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1Z",
  shuffle: "M4 6h4l8 12h4m0 0-3-3m3 3-3 3M20 6h-4l-2.5 3.7M4 18h4l2.5-3.7M20 6l-3-3m3 3-3 3",
  list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z",
  chat: "M21 12a8 8 0 0 1-8 8H4l2.3-2.9A8 8 0 1 1 21 12Z",
  book: "M5 4a2 2 0 0 1 2-2h13v18H7a2 2 0 0 0-2 2Zm0 16a2 2 0 0 1 2-2h13",
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-14v2m0 14v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4",
  moon: "M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z",
  chevR: "m9 5 7 7-7 7",
  chevD: "m5 9 7 7 7-7",
  arrowL: "M19 12H5m6-7-7 7 7 7",
  arrowR: "M5 12h14m-6-7 7 7-7 7",
  check: "m4.5 12.5 5 5 10-11",
  x: "M6 6l12 12M18 6L6 18",
  layers: "m12 3 9 5-9 5-9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5",
  zap: "M13 2 4 14h6l-1 8 9-12h-6Z",
  pen: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z",
  tag: "M12 2H2v10l9.3 9.3a1 1 0 0 0 1.4 0l8.6-8.6a1 1 0 0 0 0-1.4Zm-5 6h.01",
  user: "M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
  star: "m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21 7 14.2 2 9.3l6.9-1Z",
  calendar: "M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm-1 5h16M8 3v4m8-4v4m-8 7h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01",
};

/* ---------- 小组件 ---------- */

function Stars({ n }: { n: number }) {
  if (n === 0) return null;
  return (
    <span aria-label={`优先级 ${n} 星`} className="shrink-0 text-[11px] tracking-[0.12em]"
      style={{ color: "var(--accent-hover)" }}>
      {"★".repeat(n)}
    </span>
  );
}

function ProgressBar({ pct, height = 4 }: { pct: number; height?: number }) {
  return (
    <div className="overflow-hidden rounded-full" style={{ height, background: "var(--surface3)" }}
      role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className={`progress-fill h-full rounded-full ${pct >= 100 ? "done" : ""}`}
        style={{ width: `${pct}%` }} />
    </div>
  );
}

function CheckCircle({ done, label, onClick, size = 22 }: {
  done: boolean; label: string; onClick: () => void; size?: number;
}) {
  return (
    <button type="button" role="checkbox" aria-checked={done} aria-label={label} onClick={(e) => {
      e.stopPropagation();
      onClick();
    }}
      className="flex min-h-0 shrink-0 items-center justify-center rounded-full border transition-colors"
      style={{
        width: size, height: size,
        borderColor: done ? "var(--success)" : "var(--hairline-strong)",
        background: done ? "var(--success)" : "transparent",
        boxShadow: done ? "0 0 12px -2px var(--success)" : "none",
        color: "#fff",
      }}>
      {done && <Icon d={I.check} size={size - 9} />}
    </button>
  );
}

function PageTitle({ eyebrow, title, desc }: { eyebrow?: string; title: string; desc?: string }) {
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

/* 数字滚动：进入页面时从 0 滚到目标值（reduced-motion 时直接显示） */
function CountUp({ value, suffix = "" }: { value: number; suffix?: string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(value);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / 1100));
      setShown(Math.round(value * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{shown}{suffix}</>;
}

/* 命令行打字机 */
function Typewriter({ text }: { text: string }) {
  const [shown, setShown] = useState("");
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(text);
      return;
    }
    setShown("");
    let i = 0;
    const timer = window.setInterval(() => {
      i += 1;
      setShown(text.slice(0, i));
      if (i >= text.length) window.clearInterval(timer);
    }, 42);
    return () => window.clearInterval(timer);
  }, [text]);
  return <span className="type-caret">{shown}</span>;
}

/* 讲解富文本：源码路径/命令用等宽，①②③ 步骤拆成编号列表 */
const CODE_RE =
  /((?:frameworks|hardware|system|packages|kernel|device|vendor)\/[\w./-]+|\/[\w.-]+(?:\/[\w.-]+)+|[\w-]+\.(?:java|cpp|h|aidl|rc|te|bp|mk|xml|so)\b|dumpsys\s+[\w.-]+|adb\s+[\w.-]+)/g;

function RichInline({ text }: { text: string }) {
  const parts = text.split(CODE_RE);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <code key={i} className="mono rounded px-1 py-px"
            style={{ background: "var(--surface2)", color: "var(--ink)", overflowWrap: "anywhere" }}>
            {part}
          </code>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

function RichText({ text, className = "reading" }: { text: string; className?: string }) {
  const paras = text.split("\n").map((p) => p.trim()).filter(Boolean);
  return (
    <div className="space-y-4">
      {paras.map((para, pi) => {
        if (/[①-⑩]/.test(para)) {
          const segments = para.split(/[①-⑩]/).map((s) => s.trim()).filter(Boolean);
          const hasIntro = !/^[①-⑩]/.test(para);
          const intro = hasIntro ? segments[0] : null;
          const steps = hasIntro ? segments.slice(1) : segments;
          return (
            <div key={pi} className="space-y-3">
              {intro && <p className={className}><RichInline text={intro} /></p>}
              <ol className="space-y-2.5">
                {steps.map((step, si) => (
                  <li key={si} className="flex gap-3">
                    <span className="mono mt-[5px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px]"
                      style={{ background: "var(--accent-tint)", color: "var(--accent-hover)" }}>
                      {si + 1}
                    </span>
                    <span className={className}><RichInline text={step.replace(/[；;]$/, "")} /></span>
                  </li>
                ))}
              </ol>
            </div>
          );
        }
        return (
          <p key={pi} className={className}><RichInline text={para} /></p>
        );
      })}
    </div>
  );
}

function KeywordChips({ keywords }: { keywords: string }) {
  const items = keywords.split(/[；;]/).map((s) => s.trim()).filter(Boolean);
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((k) => (
        <span key={k} className="rounded-md px-2 py-1 text-[13px] leading-snug"
          style={{ background: "var(--surface2)", border: "1px solid var(--hairline)", color: "var(--ink)" }}>
          {k}
        </span>
      ))}
    </div>
  );
}

/* 知识点完整内容（阅读页与抽题共用） */
function KpContent({ refKp }: { refKp: KpRef }) {
  const [, answer, detail, keywords, extra] = refKp.kp;
  return (
    <div>
      <section aria-label="答案" className="panel answer-panel spot p-5">
        <p className="eyebrow mb-2" style={{ color: "var(--accent-hover)" }}>答案 · 先说结论</p>
        <p className="text-[17px] leading-[1.8]" style={{ color: "var(--ink)" }}>
          <RichInline text={answer} />
        </p>
      </section>

      <section aria-label="讲解" className="mt-8">
        <h2 className="display-tight mb-3 text-lg">讲解</h2>
        <RichText text={detail} />
      </section>

      <section aria-label="背诵关键词" className="mt-8">
        <h2 className="display-tight mb-3 text-lg">背诵关键词</h2>
        <KeywordChips keywords={keywords} />
      </section>

      {extra && (
        <section aria-label="易错点与追问" className="panel reveal mt-8 p-5">
          <p className="eyebrow mb-2">
            {extra.includes("真题") ? "真题 · 失分提醒" : "易错点 / 追问"}
          </p>
          <RichText text={extra} className="text-[15px] leading-[1.8] text-[var(--ink-muted)]" />
        </section>
      )}
    </div>
  );
}

function QuestionDetail({ q }: { q: Question }) {
  return (
    <div className="space-y-3">
      <p className="text-[15px] leading-[1.8] text-[var(--ink-muted)]">
        <span className="font-medium text-[var(--ink)]">当时回答要点：</span>
        <RichInline text={q.notes} />
      </p>
      {q.pitfalls.length > 0 && (
        <p className="rounded-lg px-3.5 py-2.5 text-[15px] leading-relaxed"
          style={{ background: "var(--danger-tint)", color: "var(--danger)" }}>
          失分提醒：{q.pitfalls.join("、")}——这题当时就栽在这里，先把正确答法背熟。
        </p>
      )}
      <p className="text-xs text-[var(--ink-tertiary)]">
        对应模块 {q.moduleId} · {moduleTitle(q.moduleId)}
      </p>
    </div>
  );
}

/* ---------- 主框架 ---------- */

const BLOG_NAV: { kind: View["kind"]; label: string; icon: string }[] = [
  { kind: "home", label: "首页", icon: I.home },
  { kind: "articles", label: "文章", icon: I.pen },
  { kind: "categories", label: "分类 / 标签", icon: I.tag },
  { kind: "column", label: "专栏 · Framework 学习", icon: I.layers },
  { kind: "daily", label: "每日面试题记录", icon: I.calendar },
  { kind: "about", label: "关于", icon: I.user },
];
const NAV_ITEMS: { kind: View["kind"]; label: string; icon: string }[] = [
  { kind: "draw", label: "随机抽题", icon: I.shuffle },
  { kind: "bank", label: "真题题库", icon: I.list },
  { kind: "projects", label: "项目经验库", icon: I.folder },
  { kind: "mock", label: "面试模拟", icon: I.chat },
  { kind: "appendix", label: "附录与速查", icon: I.book },
  { kind: "account", label: "错题本 · 个人中心", icon: I.star },
];

export function App({ blog = false }: { blog?: boolean }) {
  const queryClient = useQueryClient();
  const mirror = blog; // GitHub 静态镜像/APP：账号与个人数据走 NAS 后端统一同步，文章/知识点内嵌兜底离线阅读
  const [token, setToken] = useState<string>(() => loadLocal<string>("fw-token", ""));
  const state = useQuery({
    queryKey: ["state", token],
    queryFn: () => api.getState({ token: token || undefined }),
  });
  const blogData = useQuery({
    queryKey: ["blog", token],
    queryFn: () => api.getBlog({ token: token || undefined }),
  });
  const user: BlogUser | null = blogData.data?.user ?? null;
  const isAdmin = user?.role === "admin";
  const articles: Article[] = blogData.data?.articles ?? [];
  const favorites: string[] = blogData.data?.favorites ?? [];
  const likeCounts = blogData.data?.likeCounts ?? {};
  const commentCounts = blogData.data?.commentCounts ?? {};
  const likedArticleIds = blogData.data?.likedArticleIds ?? [];
  useMemo(() => {
    rebuildKnowledge(blogData.data?.kpOverrides ?? []);
  }, [blogData.data]);
  const [editingKp, setEditingKp] = useState<{
    key: string; moduleId: number; index: number; isCustom: boolean; initial: KpFormValues;
  } | null>(null);
  const [editError, setEditError] = useState("");
  const [view, setView] = useState<View>({ kind: "home" });
  const [mode, setMode] = useState<Mode>(() => {
    const saved = loadLocal<string>("fw-mode", "full");
    return saved === "condensed" || saved === "deep" ? saved : "full";
  });
  const [theme, setTheme] = useState<Theme>(() =>
    loadLocal<string>("fw-theme", "dark") === "light" ? "light" : "dark",
  );
  const [query, setQuery] = useState("");
  const [drawer, setDrawer] = useState(false);
  const [bankModule, setBankModule] = useState<number | 0>(0);
  const [bankSession, setBankSession] = useState<string>("全部");
  const [expandedQuestion, setExpandedQuestion] = useState<string | null>(null);
  const [expandedProject, setExpandedProject] = useState<string | null>(PROJECTS[0]?.id ?? null);

  useEffect(() => saveLocal("fw-mode", mode), [mode]);
  useEffect(() => {
    saveLocal("fw-theme", theme);
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view, query]);
  useEffect(() => {
    if (view.kind === "kp" || view.kind === "flash") {
      saveLocal("fw-last", { moduleId: view.moduleId, index: view.index });
    }
  }, [view]);
  // 登录用户打开文章/知识点时记录最近阅读（继续学习 + 自动打卡），同一条不重复记。
  const lastRecorded = useRef("");
  useEffect(() => {
    if (!user) return;
    let payload: Parameters<typeof recordReading.mutate>[0] | null = null;
    if (view.kind === "article") {
      const article = articles.find((a) => a.id === view.id);
      if (article) {
        payload = {
          itemKey: `article-${article.id}`, kind: "article",
          title: article.title, articleId: article.id,
        };
      }
    } else if (view.kind === "kp" || view.kind === "flash") {
      const ref = kpAt(view.moduleId, view.index);
      if (ref) {
        payload = {
          itemKey: ref.id, kind: "kp", title: ref.kp[0],
          moduleId: view.moduleId, kpIndex: view.index,
        };
      }
    }
    if (!payload) return;
    const stamp = `${user.id}:${payload.itemKey}`;
    if (lastRecorded.current === stamp) return;
    lastRecorded.current = stamp;
    recordReading.mutate(payload);
    // recordReading/articles 变化不重复触发，只跟页面与登录用户走
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, user?.id]);
  // 卡片聚光：指针位置写进 .spot 的 CSS 变量（委托监听，零重渲染）
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(".spot");
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - r.left}px`);
      el.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  const progress = state.data?.progress ?? {};
  const doneKp = ALL_KP.filter((r) => kpDone(progress, r.moduleId, r.index)).length;
  const pct = TOTAL_KP ? Math.round((doneKp / TOTAL_KP) * 100) : 0;
  const searching = query.trim().length > 0;

  const setProgress = useMutation({
    mutationFn: (args: { key: string; done: boolean }) =>
      api.setProgress({ ...args, token: token || undefined, today: todayStr() }),
    onMutate: async (args) => {
      await queryClient.cancelQueries({ queryKey: ["state", token] });
      const prev = queryClient.getQueryData<State>(["state", token]);
      if (prev) {
        queryClient.setQueryData<State>(["state", token], {
          ...prev,
          progress: { ...prev.progress, [args.key]: args.done },
        });
      }
      return { prev };
    },
    onError: (_e, _args, context) => {
      if (context?.prev) queryClient.setQueryData(["state", token], context.prev);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["state"] }),
  });

  const setProgressBulk = useMutation({
    mutationFn: (args: { keys: string[]; done: boolean }) =>
      api.setProgressBulk({ ...args, token: token || undefined, today: todayStr() }),
    onMutate: async (args) => {
      await queryClient.cancelQueries({ queryKey: ["state", token] });
      const prev = queryClient.getQueryData<State>(["state", token]);
      if (prev) {
        const next = { ...prev.progress };
        for (const k of args.keys) next[k] = args.done;
        queryClient.setQueryData<State>(["state", token], { ...prev, progress: next });
      }
      return { prev };
    },
    onError: (_e, _args, context) => {
      if (context?.prev) queryClient.setQueryData(["state", token], context.prev);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["state"] }),
  });

  const canSaveProgress = () => {
    if (!mirror && !user) { setView({ kind: "account" }); return false; }
    return true;
  };
  const toggleKp = (moduleId: number, index: number) => {
    if (!canSaveProgress()) return;
    setProgress.mutate({
      key: kpAt(moduleId, index)?.id ?? kpKey(moduleId, index),
      done: !kpDone(progress, moduleId, index),
    });
  };
  const setKpDone = (moduleId: number, index: number, done: boolean) => {
    if (kpDone(progress, moduleId, index) !== done && canSaveProgress()) {
      setProgress.mutate({ key: kpAt(moduleId, index)?.id ?? kpKey(moduleId, index), done });
    }
  };
  const toggleModuleAll = (m: StudyModule) => {
    if (!canSaveProgress()) return;
    const stats = moduleStats(progress, m.id);
    const keys = ALL_KP.filter((r) => r.moduleId === m.id).map((r) => r.id);
    setProgressBulk.mutate({ keys: [...keys, `module-${m.id}`], done: stats.done < stats.total });
  };

  const invalidateBlog = () => {
    queryClient.invalidateQueries({ queryKey: ["blog"] });
    queryClient.invalidateQueries({ queryKey: ["state"] });
  };
  const saveArticle = useMutation({
    mutationFn: (args: { id?: number; values: ArticleFormValues }) =>
      api.saveArticle({ token, id: args.id, ...args.values }),
    onSuccess: (data) => { setEditError(""); invalidateBlog(); go({ kind: "article", id: data.id }); },
    onError: (e) => setEditError(e instanceof Error ? e.message : "保存失败"),
  });
  const deleteArticle = useMutation({
    mutationFn: (id: number) => api.deleteArticle({ token, id }),
    onSuccess: () => { invalidateBlog(); go({ kind: "articles", filter: "全部" }); },
    onError: (e) => setEditError(e instanceof Error ? e.message : "删除失败"),
  });
  const saveKp = useMutation({
    mutationFn: (values: KpFormValues) => {
      if (!editingKp) throw new Error("没有正在编辑的知识点");
      return api.saveKp({
        token, key: editingKp.key, isCustom: editingKp.isCustom, ...values,
      });
    },
    onSuccess: () => {
      const target = editingKp;
      setEditError("");
      invalidateBlog();
      if (target) go({ kind: "module", id: target.moduleId });
    },
    onError: (e) => setEditError(e instanceof Error ? e.message : "保存失败"),
  });
  const deleteKp = useMutation({
    mutationFn: (args: { key: string; moduleId: number; isCustom: boolean }) =>
      api.deleteKp({ token, ...args }),
    onSuccess: (_data, args) => { invalidateBlog(); go({ kind: "module", id: args.moduleId }); },
    onError: (e) => setEditError(e instanceof Error ? e.message : "删除失败"),
  });
  const toggleFav = useMutation({
    mutationFn: (itemKey: string) => api.toggleFavorite({ token, itemKey }),
    onSuccess: invalidateBlog,
  });
  const onToggleFav = (itemKey: string) => {
    if (!user) { go({ kind: "account" }); return; }
    toggleFav.mutate(itemKey);
  };
  const toggleLike = useMutation({
    mutationFn: (articleId: number) => api.toggleLike({ token, articleId }),
    onSuccess: invalidateBlog,
  });
  const onToggleLike = (articleId: number) => {
    if (!user) { go({ kind: "account" }); return; }
    toggleLike.mutate(articleId);
  };
  const markWrong = useMutation({
    mutationFn: (args: { kpKey: string; moduleId: number }) =>
      api.markWrong({ token, ...args, today: todayStr() }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["state"] }),
  });
  const markMastered = useMutation({
    mutationFn: (kpKey: string) => api.markMastered({ token, kpKey }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["state"] }),
  });
  const wrongKeys = new Set((state.data?.wrongBook ?? []).map((w) => w.kpKey));
  const recordReading = useMutation({
    mutationFn: (args: {
      itemKey: string; kind: "article" | "kp"; title: string;
      moduleId?: number; kpIndex?: number; articleId?: number;
    }) => api.recordReading({ token, ...args, today: todayStr() }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["state"] }),
  });
  const openKpEditor = (refKp: KpRef | null, moduleId: number) => {
    setEditError("");
    if (refKp) {
      setEditingKp({
        key: refKp.id, moduleId: refKp.moduleId, index: refKp.index,
        isCustom: !!refKp.isCustom,
        initial: {
          moduleId: refKp.moduleId, question: refKp.kp[0], answer: refKp.kp[1],
          detail: refKp.kp[2], keywords: refKp.kp[3], extra: refKp.kp[4] ?? "",
          deep: "", isReal: isRealKp(refKp),
        },
      });
    } else {
      setEditingKp({
        key: `custom-${Date.now()}`, moduleId, index: -1, isCustom: true,
        initial: {
          moduleId, question: "", answer: "", detail: "", keywords: "",
          extra: "", deep: "", isReal: false,
        },
      });
    }
    go({ kind: "kpEdit" });
  };

  const go = (v: View) => {
    setQuery("");
    setDrawer(false);
    setView(v);
  };
  const goKp = (moduleId: number, index: number) =>
    go(mode === "condensed" ? { kind: "flash", moduleId, index } : { kind: "kp", moduleId, index });
  const switchMode = (next: Mode) => {
    setMode(next);
    if (next === "condensed" && view.kind === "kp") {
      setView({ kind: "flash", moduleId: view.moduleId, index: view.index });
    }
    if (next !== "condensed" && view.kind === "flash") {
      setView({ kind: "kp", moduleId: view.moduleId, index: view.index });
    }
  };

  /* 个人中心数据：把服务端笔记/错题/历史解析成可展示、可跳转的条目 */
  const noteItems: NoteItem[] = (state.data?.notes ?? []).map((n) => {
    const ref = ALL_KP.find((r) => r.id === n.kpKey);
    return {
      kpKey: n.kpKey, moduleId: n.moduleId, body: n.body, updatedAt: n.updatedAt,
      question: ref?.kp[0] ?? "（知识点已删除）",
      sub: `专栏 · 模块 ${n.moduleId} ${moduleTitle(n.moduleId)}`,
      onOpen: () => { if (ref) goKp(ref.moduleId, ref.index); },
    };
  });
  const wrongItems: WrongItem[] = (state.data?.wrongBook ?? []).map((w) => {
    const ref = ALL_KP.find((r) => r.id === w.kpKey);
    const real = ref ? undefined : QUESTIONS.find((q) => q.id === w.kpKey);
    return {
      key: w.kpKey, moduleId: w.moduleId, wrongCount: w.wrongCount, lastWrongAt: w.lastWrongAt,
      question: ref?.kp[0] ?? real?.question ?? "（题目已删除）",
      answer: ref?.kp[1] ?? (real ? `${real.notes}${real.pitfalls.length ? `\n失分提醒：${real.pitfalls.join("、")}` : ""}` : ""),
      keywords: ref?.kp[3] ?? "",
      sub: real
        ? `真题 · ${real.session} · 模块 ${w.moduleId} ${moduleTitle(w.moduleId)}`
        : `专栏 · 模块 ${w.moduleId} ${moduleTitle(w.moduleId)}`,
      onOpen: () => {
        if (ref) goKp(ref.moduleId, ref.index);
        else if (real) {
          setBankModule(0);
          setBankSession("全部");
          setExpandedQuestion(real.id);
          go({ kind: "bank" });
        }
      },
    };
  });
  const historyItems: HistoryItem[] = (state.data?.history ?? []).map((h) => ({
    itemKey: h.itemKey, kind: h.kind, title: h.title, updatedAt: h.updatedAt,
    sub: h.kind === "article"
      ? "博客文章"
      : `专栏 · 模块 ${h.moduleId ?? "-"} ${h.moduleId ? moduleTitle(h.moduleId) : ""}`,
    onOpen: () => {
      if (h.kind === "article" && h.articleId) go({ kind: "article", id: h.articleId });
      else if (h.moduleId && h.kpIndex !== null) goKp(h.moduleId, h.kpIndex);
    },
  }));

  const activeModuleId =
    view.kind === "module" ? view.id : view.kind === "kp" || view.kind === "flash" ? view.moduleId : null;
  const inReading = view.kind === "kp" || view.kind === "flash";
  const inColumn = ["column", "module", "kp", "flash", "kpEdit", "draw", "bank", "projects", "mock", "appendix"]
    .includes(view.kind);
  const pageKey = searching
    ? "search"
    : view.kind === "module" ? `module-${view.id}`
    : view.kind === "kp" || view.kind === "flash" ? `${view.kind}-${view.moduleId}-${view.index}`
    : view.kind === "article" ? `article-${view.id}`
    : view.kind === "articleEdit" ? `articleEdit-${view.id ?? "new"}`
    : view.kind;

  const sidebar = (
    <Sidebar
      blog={mirror}
      view={view}
      progress={progress}
      activeModuleId={activeModuleId}
      user={user}
      articleCount={articles.length}
      articles={articles}
      onNavigate={go}
    />
  );

  return (
    <div data-theme={theme} className="min-h-screen text-[var(--ink)]" style={{ background: "var(--canvas)" }}>
      {/* 桌面左侧栏 */}
      <aside className="glass fixed inset-y-0 left-0 z-30 hidden w-[288px] flex-col lg:flex"
        style={{ background: "var(--surface1)", borderRight: "1px solid var(--hairline)" }}>
        {sidebar}
      </aside>

      {/* 手机抽屉 */}
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-label="博客导航">
          <button type="button" aria-label="关闭导航" className="absolute inset-0 h-full w-full"
            style={{ background: "var(--overlay)" }} onClick={() => setDrawer(false)} />
          <aside className="glass absolute inset-y-0 left-0 flex w-[300px] max-w-[86vw] flex-col fade-in"
            style={{ background: "var(--surface1)", borderRight: "1px solid var(--hairline)" }}>
            {sidebar}
          </aside>
        </div>
      )}

      <div className="lg:pl-[288px]">
        {/* 顶栏 */}
        <header className="glass sticky top-0 z-20 pt-safe"
          style={{ background: "var(--canvas)", borderBottom: "1px solid var(--hairline)" }}>
          <div className="mx-auto flex h-14 w-full max-w-[920px] items-center gap-2 px-4 sm:gap-3 sm:px-6">
            <button type="button" aria-label="打开博客导航" onClick={() => setDrawer(true)}
              className="btn-secondary flex min-h-0 items-center justify-center lg:hidden" style={{ padding: 8 }}>
              <Icon d={I.menu} />
            </button>
            <div className="relative min-w-0 flex-1">
              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ink-tertiary)]">
                <Icon d={I.search} size={16} />
              </span>
              <input
                aria-label="搜索文章、知识点、真题、项目"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索文章、知识点：SELinux、死锁…"
                className="input w-full pl-9 pr-8"
                style={{ minHeight: 38 }}
              />
              {searching && (
                <button type="button" aria-label="清除搜索" onClick={() => setQuery("")}
                  className="absolute right-1 top-1/2 flex min-h-0 -translate-y-1/2 items-center justify-center rounded-md p-1.5 text-[var(--ink-subtle)]">
                  <Icon d={I.x} size={15} />
                </button>
              )}
            </div>
            {inColumn && (
            <div className="flex shrink-0 items-center rounded-full p-0.5" role="group" aria-label="专栏版本切换"
              style={{ background: "var(--surface1)", border: "1px solid var(--hairline)" }}>
              {([["condensed", "精简"], ["full", "全面"], ["deep", "详解"]] as [Mode, string][]).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={mode === value}
                  onClick={() => switchMode(value)}
                  className="min-h-0 rounded-full px-2.5 py-1.5 text-[13px] font-medium sm:px-3.5"
                  style={
                    mode === value
                      ? { background: "linear-gradient(92deg, var(--accent), var(--accent2))", color: "var(--on-accent)", fontWeight: 650 }
                      : { color: "var(--ink-subtle)" }
                  }>
                  {label}
                </button>
              ))}
            </div>
            )}
            <button type="button" onClick={() => go({ kind: "account" })}
                aria-label={user ? `个人中心 ${displayName(user)}` : "登录或注册"}
                className="btn-secondary flex min-h-0 shrink-0 items-center gap-1.5"
                style={{ padding: "5px 10px 5px 6px" }}>
                {user ? (
                  <AvatarBadge avatar={user.avatar} nickname={user.nickname}
                    username={user.username} size={24} />
                ) : (
                  <Icon d={I.user} size={16} />
                )}
                <span className="hidden max-w-[90px] truncate text-[13px] sm:inline">
                  {user ? displayName(user) : "登录"}
                </span>
            </button>
            <button type="button"
              aria-label={theme === "dark" ? "切换到浅色" : "切换到深色"}
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className="btn-secondary flex min-h-0 shrink-0 items-center justify-center" style={{ padding: 8 }}>
              <Icon d={theme === "dark" ? I.sun : I.moon} />
            </button>
          </div>
        </header>

        <main className={`mx-auto w-full max-w-[920px] px-4 pt-6 sm:px-6 sm:pt-8 ${inReading ? "pb-32" : "pb-28 lg:pb-16"}`}>
          {mirror && blogData.data?.backend && !blogData.data.backend.online && (
            <div role="status" className="mb-4 flex flex-wrap items-center gap-2 rounded-xl px-4 py-3 text-sm leading-relaxed"
              style={{ background: "var(--danger-tint)", color: "var(--danger)", border: "1px solid var(--danger)" }}>
              <span className="min-w-[220px] flex-1">
                NAS 后端暂时不可达：正在显示镜像内嵌内容，文章和知识点仍可阅读；登录、注册与云同步恢复后可用。
              </span>
              <button type="button" className="btn-secondary shrink-0 px-4 py-2"
                onClick={() => { void blogData.refetch(); void state.refetch(); }}>
                重试连接
              </button>
            </div>
          )}
          <div key={pageKey} className={inReading ? "fade-soft" : "fade-in"}>
          {state.isPending ? (
            <p className="py-20 text-center text-sm text-[var(--ink-subtle)]">加载中…</p>
          ) : searching ? (
            <SearchResults
              query={query.trim()}
              progress={progress}
              onKp={goKp}
              onModule={(id) => go({ kind: "module", id })}
              onQuestion={(q) => {
                setBankModule(0);
                setBankSession("全部");
                setExpandedQuestion(q.id);
                go({ kind: "bank" });
              }}
              onProject={(id) => {
                setExpandedProject(id);
                go({ kind: "projects" });
              }}
              articles={articles}
              mirror={mirror}
              token={token}
              onArticle={(id) => go({ kind: "article", id })}
            />
          ) : view.kind === "home" ? (
            <BlogHome
              mirror={mirror}
              articles={articles}
              progress={progress}
              doneKp={doneKp}
              pct={pct}
              mode={mode}
              user={user}
              history={historyItems}
              streak={streakOf(state.data?.checkins ?? [])}
              wrongCount={wrongItems.length}
              likeCounts={likeCounts}
              commentCounts={commentCounts}
              onKp={goKp}
              onNavigate={go}
            />
          ) : view.kind === "articles" ? (
            <ArticlesPage
              key={view.filter}
              articles={articles}
              isAdmin={isAdmin}
              initialFilter={view.filter}
              likeCounts={likeCounts}
              commentCounts={commentCounts}
              onOpen={(id) => go({ kind: "article", id })}
              onNew={() => { setEditError(""); go({ kind: "articleEdit", id: null }); }}
            />
          ) : view.kind === "article" ? (
            (() => {
              const article = articles.find((a) => a.id === view.id);
              if (!article) return <p className="py-16 text-center text-[var(--ink-subtle)]">文章不存在或尚未发布。</p>;
              return (
                <ArticlePage
                  article={article}
                  isAdmin={isAdmin}
                  favorited={favorites.includes(`article-${article.id}`)}
                  onToggleFav={() => onToggleFav(`article-${article.id}`)}
                  likeCount={likeCounts[String(article.id)] ?? 0}
                  liked={likedArticleIds.includes(article.id)}
                  onToggleLike={() => onToggleLike(article.id)}
                  token={token}
                  user={user}
                  onLogin={() => go({ kind: "account" })}
                  onEdit={() => { setEditError(""); go({ kind: "articleEdit", id: article.id }); }}
                  onDelete={() => deleteArticle.mutate(article.id)}
                  onBack={() => go({ kind: "articles", filter: "全部" })}
                  mirror={mirror}
                />
              );
            })()
          ) : view.kind === "articleEdit" ? (
            isAdmin ? (
              <ArticleEditor
                article={view.id ? articles.find((a) => a.id === view.id) ?? null : null}
                token={token}
                mirror={mirror}
                saving={saveArticle.isPending}
                error={editError}
                onSave={(values) => saveArticle.mutate({ id: view.id ?? undefined, values })}
                onCancel={() => go({ kind: "articles", filter: "全部" })}
              />
            ) : (
              <p className="py-16 text-center text-[var(--ink-subtle)]">只有管理员能写文章，请用 ruiao 登录。</p>
            )
          ) : view.kind === "categories" ? (
            <CategoriesPage articles={articles}
              onPick={(filter) => go({ kind: "articles", filter })} />
          ) : view.kind === "about" ? (
            <AboutPage articleCount={articles.length} kpTotal={TOTAL_KP} mirror={mirror}
              onArticles={() => go({ kind: "articles", filter: "全部" })}
              onColumn={() => go({ kind: "column" })} />
          ) : view.kind === "account" ? (
            user ? (
              <PersonalCenter
                user={user}
                token={token}
                mirror={mirror}
                favorites={favorites.map((key) => {
                  if (key.startsWith("article-")) {
                    const a = articles.find((x) => `article-${x.id}` === key);
                    return { key, label: a?.title ?? "（文章已删除）", sub: "博客文章" };
                  }
                  const ref = ALL_KP.find((r) => r.id === key);
                  return {
                    key, label: ref?.kp[0] ?? "（知识点已删除）",
                    sub: ref ? `专栏 · 模块 ${ref.moduleId} ${moduleTitle(ref.moduleId)}` : "专栏知识点",
                  };
                })}
                onOpenFavorite={(key) => {
                  if (key.startsWith("article-")) go({ kind: "article", id: Number(key.slice(8)) });
                  else {
                    const ref = ALL_KP.find((r) => r.id === key);
                    if (ref) goKp(ref.moduleId, ref.index);
                  }
                }}
                doneKp={doneKp}
                totalKp={TOTAL_KP}
                pct={pct}
                modules={MODULES.map((m) => ({ id: m.id, title: m.title, ...moduleStats(progress, m.id) }))}
                onModule={(id) => go({ kind: "module", id })}
                notes={noteItems}
                wrong={wrongItems}
                history={historyItems}
                checkins={state.data?.checkins ?? []}
                mockRecords={state.data?.mockRecords ?? []}
                onGoMock={() => go({ kind: "mock" })}
                onLogout={async () => {
                  try { await api.logout({ token }); } catch { /* 本地先退出 */ }
                  setToken("");
                  saveLocal("fw-token", "");
                  lastRecorded.current = "";
                  invalidateBlog();
                }}
              />
            ) : (
              <AccountPage
                mirror={mirror}
                onAuthed={(newToken) => {
                  setToken(newToken);
                  saveLocal("fw-token", newToken);
                  invalidateBlog();
                }}
              />
            )
          ) : view.kind === "kpEdit" ? (
            isAdmin && editingKp ? (
              <KpEditor
                mirror={mirror}
                title={editingKp.index >= 0 ? "编辑知识点" : "新增知识点"}
                initial={editingKp.initial}
                saving={saveKp.isPending}
                error={editError}
                onSave={(values) => saveKp.mutate(values)}
                onCancel={() => go({ kind: "module", id: editingKp.moduleId })}
              />
            ) : (
              <p className="py-16 text-center text-[var(--ink-subtle)]">只有管理员能编辑知识点，请用 ruiao 登录。</p>
            )
          ) : view.kind === "column" ? (
            <Home
              blog={mirror}
              progress={progress}
              doneKp={doneKp}
              pct={pct}
              mode={mode}
              onKp={goKp}
              onModule={(id) => go({ kind: "module", id })}
              onNavigate={go}
            />
          ) : view.kind === "module" ? (
            <ModulePage
              key={view.id}
              moduleId={view.id}
              progress={progress}
              mode={mode}
              onKp={goKp}
              onFlash={(index) => go({ kind: "flash", moduleId: view.id, index })}
              onToggleKp={toggleKp}
              onToggleAll={toggleModuleAll}
              onBank={() => {
                setBankModule(view.id);
                setBankSession("全部");
                go({ kind: "bank" });
              }}
              onHome={() => go({ kind: "column" })}
              isAdmin={isAdmin}
              onAddKp={() => openKpEditor(null, view.id)}
              onEditKp={(index) => openKpEditor(kpAt(view.id, index), view.id)}
              onDeleteKp={(index) => {
                const ref = kpAt(view.id, index);
                if (ref) deleteKp.mutate({ key: ref.id, moduleId: view.id, isCustom: !!ref.isCustom });
              }}
            />
          ) : view.kind === "kp" ? (
            <KpPage
              key={`${view.moduleId}-${view.index}`}
              moduleId={view.moduleId}
              index={view.index}
              progress={progress}
              mode={mode === "condensed" ? "full" : mode}
              onModeChange={switchMode}
              token={token}
              mirror={mirror}
              isAdmin={isAdmin}
              favorited={favorites.includes(kpAt(view.moduleId, view.index)?.id ?? "")}
              onToggleFav={() => {
                const ref = kpAt(view.moduleId, view.index);
                if (ref) onToggleFav(ref.id);
              }}
              onEdit={() => openKpEditor(kpAt(view.moduleId, view.index), view.moduleId)}
              onDelete={() => {
                const ref = kpAt(view.moduleId, view.index);
                if (ref) deleteKp.mutate({ key: ref.id, moduleId: view.moduleId, isCustom: !!ref.isCustom });
              }}
              onLogin={() => go({ kind: "account" })}
              user={user}
              noteBody={(state.data?.notes ?? []).find(
                (n) => n.kpKey === (kpAt(view.moduleId, view.index)?.id ?? ""))?.body ?? ""}
              inWrong={wrongKeys.has(kpAt(view.moduleId, view.index)?.id ?? "")}
              onMarkWrong={() => {
                const ref = kpAt(view.moduleId, view.index);
                if (!user) { go({ kind: "account" }); return; }
                if (ref) markWrong.mutate({ kpKey: ref.id, moduleId: ref.moduleId });
              }}
              onToggleKp={toggleKp}
              onSetDone={setKpDone}
              onGo={(m, i) => go({ kind: "kp", moduleId: m, index: i })}
              onModule={(id) => go({ kind: "module", id })}
            />
          ) : view.kind === "flash" ? (
            <FlashPage
              key={`${view.moduleId}-${view.index}`}
              moduleId={view.moduleId}
              index={view.index}
              progress={progress}
              user={user}
              inWrong={wrongKeys.has(kpAt(view.moduleId, view.index)?.id ?? "")}
              onMarkWrong={() => {
                const ref = kpAt(view.moduleId, view.index);
                if (user && ref) markWrong.mutate({ kpKey: ref.id, moduleId: ref.moduleId });
              }}
              onRemembered={() => {
                const ref = kpAt(view.moduleId, view.index);
                if (user && ref && wrongKeys.has(ref.id)) markMastered.mutate(ref.id);
              }}
              onLogin={() => go({ kind: "account" })}
              onSetDone={setKpDone}
              onGo={(m, i) => go({ kind: "flash", moduleId: m, index: i })}
              onModule={(id) => go({ kind: "module", id })}
              onRead={(m, i) => {
                setMode("full");
                go({ kind: "kp", moduleId: m, index: i });
              }}
            />
          ) : view.kind === "draw" ? (
            <Draw
              onKp={goKp}
              user={user}
              wrongKeys={wrongKeys}
              onMarkWrong={(kpKey, moduleId) => {
                if (user) markWrong.mutate({ kpKey, moduleId });
              }}
              onMastered={(kpKey) => {
                if (user && wrongKeys.has(kpKey)) markMastered.mutate(kpKey);
              }}
              onLogin={() => go({ kind: "account" })}
            />
          ) : view.kind === "bank" ? (
            <Bank
              moduleFilter={bankModule}
              setModuleFilter={setBankModule}
              sessionFilter={bankSession}
              setSessionFilter={setBankSession}
              expanded={expandedQuestion}
              setExpanded={setExpandedQuestion}
              onModule={(id) => go({ kind: "module", id })}
            />
          ) : view.kind === "projects" ? (
            <Projects expanded={expandedProject} setExpanded={setExpandedProject} />
          ) : view.kind === "daily" ? (
            <DailyPage />
          ) : view.kind === "mock" ? (
            <Mock records={state.data?.mockRecords ?? []} loadError={state.isError}
              token={token} canEdit={!!user} loggedIn={!!user} mirror={mirror}
              onLogin={() => go({ kind: "account" })} onRetry={() => state.refetch()} />
          ) : (
            <Appendix
              progress={progress}
              onToggleWeekly={(i) => {
                if (canSaveProgress()) {
                  setProgress.mutate({ key: `weekly-${i}`, done: !progress[`weekly-${i}`] });
                }
              }}
              onResetWeekly={() => {
                if (!canSaveProgress()) return;
                WEEKLY_CHECKLIST.forEach((_, i) => {
                  if (progress[`weekly-${i}`]) setProgress.mutate({ key: `weekly-${i}`, done: false });
                });
              }}
            />
          )}
          {state.isError && !searching && view.kind !== "mock" && (
            <p className="mt-8 text-center text-sm text-[var(--ink-subtle)]">
              进度数据加载失败，内容仍可查看。
              <button type="button" onClick={() => state.refetch()} className="ml-2 font-medium"
                style={{ color: "var(--accent-hover)" }}>
                重试
              </button>
            </p>
          )}
          </div>
          <footer className="mt-14 pt-6" style={{ borderTop: "1px solid var(--hairline)" }}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="mono flex items-center gap-2 text-[13px]">
                <span className="flex h-6 w-6 items-center justify-center rounded-md text-[10px] font-bold"
                  style={{ background: "linear-gradient(135deg, var(--accent), var(--accent2))", color: "var(--on-accent)" }}
                  aria-hidden="true">RA</span>
                <span className="neon-text font-bold">RalpRong</span>
                <span className="text-[var(--ink-subtle)]">芮傲的个人博客</span>
              </span>
              <nav aria-label="页脚导航" className="ml-auto flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <button type="button" className="min-h-0 text-[var(--ink-subtle)]"
                  onClick={() => go({ kind: "articles", filter: "全部" })}>文章</button>
                <button type="button" className="min-h-0 text-[var(--ink-subtle)]"
                  onClick={() => go({ kind: "categories" })}>分类 / 标签</button>
                <button type="button" className="min-h-0 text-[var(--ink-subtle)]"
                  onClick={() => go({ kind: "column" })}>Framework 专栏</button>
                <button type="button" className="min-h-0 text-[var(--ink-subtle)]"
                  onClick={() => go({ kind: "daily" })}>每日面试题</button>
                <button type="button" className="min-h-0 text-[var(--ink-subtle)]"
                  onClick={() => go({ kind: "about" })}>关于</button>
                {mirror && (
                  <a href={NAS_SITE_URL} target="_blank" rel="noreferrer"
                    aria-label="打开 NAS 站（统一账号）"
                    className="inline-flex items-center gap-1 font-medium no-underline"
                    style={{ color: "var(--accent-hover)", textShadow: "0 0 12px var(--glow-cyan)" }}>
                    NAS 站
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M7 17 17 7" /><path d="M8 7h9v9" />
                    </svg>
                  </a>
                )}
                <a href={ANDROID_APP_DOWNLOAD_URL}
                  download="RA-blog.apk" target="_blank" rel="noreferrer"
                  aria-label={`下载 Android APP（${ANDROID_APP_META}）`}
                  className="inline-flex items-center gap-1 font-medium no-underline"
                  style={{ color: "var(--accent2-soft)", textShadow: "0 0 12px var(--glow-magenta)" }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 3v11" /><path d="m7 10 5 5 5-5" /><path d="M4 21h16" />
                  </svg>
                  下载 Android APP
                </a>
              </nav>
            </div>
            <p className="mono mt-3 text-xs text-[var(--ink-tertiary)]">
              © {new Date().getFullYear()} RalpRong · 芮傲（RA）— 把踩过的坑，写成能复用的答案。
              <span className="ml-2">Android APP · {ANDROID_APP_META}</span>
            </p>
          </footer>
        </main>
      </div>

      {/* 手机底部导航（阅读/闪卡时让位给翻页条） */}
      {!inReading && (
        <nav aria-label="主要版块" className="glass fixed inset-x-0 bottom-0 z-20 pb-safe lg:hidden"
          style={{ background: "var(--surface1)", borderTop: "1px solid var(--hairline)" }}>
          <div className="grid grid-cols-5">
            {([
              { kind: "home", label: "首页", icon: I.home },
              { kind: "articles", label: "文章", icon: I.pen },
              { kind: "categories", label: "分类", icon: I.tag },
              { kind: "column", label: "专栏", icon: I.layers },
              { kind: "account", label: user ? "我的" : "登录", icon: I.user },
            ] as { kind: View["kind"]; label: string; icon: string }[]).map((item) => {
              const active = !searching && (view.kind === item.kind ||
                (item.kind === "column" && inColumn) ||
                (item.kind === "articles" && view.kind === "article"));
              return (
                <button key={item.kind} type="button" aria-pressed={active}
                  onClick={() => go(item.kind === "articles" ? { kind: "articles", filter: "全部" } : ({ kind: item.kind } as View))}
                  className="relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium"
                  style={{ color: active ? "var(--accent-hover)" : "var(--ink-subtle)" }}>
                  {active && (
                    <span className="absolute inset-x-6 top-0 h-0.5 rounded-full"
                      style={{ background: "linear-gradient(92deg, var(--accent), var(--accent2))", boxShadow: "0 0 12px var(--glow-cyan)" }} />
                  )}
                  <Icon d={item.icon} size={20} />
                  {item.label}
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}

function Sidebar({ blog, view, progress, activeModuleId, user, articleCount, articles, onNavigate }: {
  blog?: boolean;
  view: View;
  progress: Progress;
  activeModuleId: number | null;
  user: BlogUser | null;
  articleCount: number;
  articles: Article[];
  onNavigate: (v: View) => void;
}) {
  const doneKp = ALL_KP.filter((r) => kpDone(progress, r.moduleId, r.index)).length;
  const pct = TOTAL_KP ? Math.round((doneKp / TOTAL_KP) * 100) : 0;
  // 博客为主：只有进入专栏后，侧栏才展开专栏工具与 28 模块目录；
  // 在博客页面，侧栏是博主、博客导航、分类与一个紧凑的专栏入口。
  const inColumn = ["column", "module", "kp", "flash", "kpEdit", "draw", "bank", "projects", "mock", "appendix"]
    .includes(view.kind);
  const categories = [...articles.reduce((map, a) => {
    map.set(a.category, (map.get(a.category) ?? 0) + 1);
    return map;
  }, new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]);
  return (
    <>
      <div className="px-4 pt-safe">
        <button type="button" onClick={() => onNavigate({ kind: "home" })}
          className="block pt-5 text-left" aria-label="RA · RalpRong（芮傲）的博客首页">
          <span className="mono flex items-center gap-2 text-[13px] tracking-[0.14em]">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg text-[13px] font-bold"
              style={{
                background: "linear-gradient(135deg, var(--accent), var(--accent2))",
                color: "var(--on-accent)", boxShadow: "0 0 16px -2px var(--glow-cyan)",
              }}
              aria-hidden="true">RA</span>
            <span>
              <span style={{ color: "var(--accent)" }}>&gt;_</span>{" "}
              <span className="neon-text font-bold">RA.SYS</span>
              <span className="pulse-dot ml-2 align-middle" aria-hidden="true" />
            </span>
          </span>
          <span className="display-tight mt-2.5 block text-[19px] leading-snug">
            芮傲 <span className="mono text-[15px] font-semibold">RalpRong</span>
          </span>
          <span className="mt-1 block text-[13px] leading-relaxed text-[var(--ink-subtle)]">
            Android 系统工程师 · 现居深圳
          </span>
          <span className="mt-0.5 block text-[13px] leading-relaxed text-[var(--ink-tertiary)]">
            {blog ? "镜像/APP · NAS 统一账号" : "项目实战、故障复盘与系统笔记"}
          </span>
        </button>
      </div>
      <nav aria-label="博客导航" className="mt-4 space-y-0.5 px-2">
        {BLOG_NAV.map((item) => {
          const active = view.kind === item.kind ||
            (item.kind === "articles" && (view.kind === "article" || view.kind === "articleEdit")) ||
            (item.kind === "column" && inColumn);
          return (
            <button key={item.kind} type="button" aria-pressed={active}
              onClick={() => onNavigate(
                item.kind === "articles" ? { kind: "articles", filter: "全部" }
                : ({ kind: item.kind } as View))}
              className={`row-hover flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium ${active ? "nav-active" : ""}`}
              style={{ color: active ? "var(--ink)" : "var(--ink-subtle)" }}>
              <Icon d={item.icon} size={17} />
              {item.label}
              {item.kind === "articles" && (
                <span className="mono ml-auto text-xs text-[var(--ink-tertiary)]">{articleCount}</span>
              )}
              {item.kind === "daily" && (
                <span className="mono ml-auto text-xs text-[var(--ink-tertiary)]">
                  {DAILY_INCLUDED.length + DAILY_EXCLUDED.length}
                </span>
              )}
            </button>
          );
        })}
        <button type="button" aria-pressed={view.kind === "account"}
            onClick={() => onNavigate({ kind: "account" })}
            className={`row-hover flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium ${view.kind === "account" ? "nav-active" : ""}`}
            style={{ color: view.kind === "account" ? "var(--ink)" : "var(--ink-subtle)" }}>
            {user ? (
              <AvatarBadge avatar={user.avatar} nickname={user.nickname}
                username={user.username} size={22} />
            ) : (
              <Icon d={I.user} size={17} />
            )}
            <span className="min-w-0 truncate">
              {user
                ? `${displayName(user)}${user.role === "admin" ? " · 管理员" : " · 个人中心"}`
                : "登录 / 注册"}
            </span>
        </button>
      </nav>
      {!inColumn ? (
        <div className="thin-scroll mt-2 flex-1 overflow-y-auto px-2 pb-6">
          {categories.length > 0 && (
            <>
              <p className="eyebrow px-2.5 pb-1.5 pt-3">文章分类</p>
              <div className="space-y-0.5">
                {categories.map(([name, count]) => (
                  <button key={name} type="button"
                    onClick={() => onNavigate({ kind: "articles", filter: name })}
                    className="row-hover flex w-full items-center gap-2 rounded-lg px-2.5 py-[7px] text-left">
                    <span className="min-w-0 flex-1 truncate text-sm text-[var(--ink-muted)]">{name}</span>
                    <span className="mono shrink-0 text-[11px] text-[var(--ink-tertiary)]">{count} 篇</span>
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="panel spot mx-1 mt-5 p-4">
            <p className="eyebrow" style={{ color: "var(--accent-hover)" }}>专栏</p>
            <p className="mt-1.5 text-[15px] font-medium leading-snug">Android Framework 面试学习</p>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--ink-subtle)]">
              28 模块 · {TOTAL_KP} 知识点 · 77 道真题，已学 {doneKp}/{TOTAL_KP}（{pct}%）
            </p>
            <div className="mt-2.5"><ProgressBar pct={pct} /></div>
            <button type="button" className="btn-secondary mt-3 w-full"
              onClick={() => onNavigate({ kind: "column" })}>
              进入专栏 →
            </button>
          </div>
          <p className="mono px-2.5 pt-5 text-[11px] leading-relaxed text-[var(--ink-tertiary)]">
            © RalpRong · 芮傲
          </p>
        </div>
      ) : (
        <>
          <div className="px-4 pb-2 pt-4">
            <div className="flex items-baseline justify-between">
              <p className="eyebrow">专栏工具</p>
              <p className="mono text-xs text-[var(--ink-subtle)]">{doneKp}/{TOTAL_KP} · {pct}%</p>
            </div>
            <div className="mt-2"><ProgressBar pct={pct} /></div>
          </div>
          <nav aria-label="专栏工具" className="space-y-0.5 px-2">
            {NAV_ITEMS.map((item) => {
              const active = view.kind === item.kind;
              return (
                <button key={item.kind} type="button" aria-pressed={active}
                  onClick={() => onNavigate({ kind: item.kind } as View)}
                  className={`row-hover flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium ${active ? "nav-active" : ""}`}
                  style={{ color: active ? "var(--ink)" : "var(--ink-subtle)" }}>
                  <Icon d={item.icon} size={17} />
                  {item.label}
                  {item.kind === "bank" && <span className="mono ml-auto text-xs text-[var(--ink-tertiary)]">77</span>}
                  {item.kind === "projects" && (
                    <span className="mono ml-auto text-xs text-[var(--ink-tertiary)]">{PROJECTS.length}</span>
                  )}
                </button>
              );
            })}
          </nav>
          <div className="thin-scroll mt-4 flex-1 overflow-y-auto px-2 pb-6">
            {BATCHES.map((b) => (
              <div key={b.batch} className="mb-4">
                <p className="eyebrow px-2.5 pb-1.5 pt-1">
                  {b.name}
                </p>
                <div className="space-y-0.5">
                  {MODULES.filter((m) => m.batch === b.batch).map((m) => {
                    const stats = moduleStats(progress, m.id);
                    const active = activeModuleId === m.id;
                    const allDone = stats.total > 0 && stats.done === stats.total;
                    return (
                      <button key={m.id} type="button" aria-current={active ? "page" : undefined}
                        onClick={() => onNavigate({ kind: "module", id: m.id })}
                        className={`row-hover flex w-full items-center gap-2 rounded-lg px-2.5 py-[7px] text-left ${active ? "nav-active" : ""}`}>
                        <span className="mono w-6 shrink-0 text-xs"
                          style={{ color: active ? "var(--accent-hover)" : "var(--ink-tertiary)" }}>
                          {String(m.id).padStart(2, "0")}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm"
                          style={{ color: active ? "var(--ink)" : "var(--ink-muted)", fontWeight: active ? 500 : 400 }}>
                          {m.title}
                        </span>
                        {allDone ? (
                          <span className="flex shrink-0 items-center gap-1" style={{ color: "var(--success)" }}>
                            <Icon d={I.check} size={13} />
                            <span className="mono text-[11px]">{stats.done}/{stats.total}</span>
                          </span>
                        ) : (
                          <span className="mono shrink-0 text-[11px] text-[var(--ink-tertiary)]">
                            {stats.done}/{stats.total}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/* ---------- 博客首页 ---------- */

function BlogHome({ mirror, articles, progress, doneKp, pct, mode, user, history, streak,
  wrongCount, likeCounts, commentCounts, onKp, onNavigate }: {
  mirror?: boolean;
  articles: Article[];
  progress: Progress;
  doneKp: number;
  pct: number;
  mode: Mode;
  user: BlogUser | null;
  history: HistoryItem[];
  streak: number;
  wrongCount: number;
  likeCounts: Record<string, number>;
  commentCounts: Record<string, number>;
  onKp: (m: number, i: number) => void;
  onNavigate: (v: View) => void;
}) {
  const last = loadLocal<{ moduleId: number; index: number } | null>("fw-last", null);
  const lastRef = last ? kpAt(last.moduleId, last.index) : null;
  const continueRef = lastRef ?? firstUnfinished(progress);
  const latest = articles.slice(0, 4);
  const categories = [...articles.reduce((map, a) => {
    map.set(a.category, (map.get(a.category) ?? 0) + 1);
    return map;
  }, new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]);
  const tags = [...articles.reduce((map, a) => {
    for (const t of a.tags) map.set(t, (map.get(t) ?? 0) + 1);
    return map;
  }, new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]);
  const topics = [
    "项目实战", "故障复盘", "AOSP 定制", "源码走读", "SELinux", "Binder", "Sensor 接入",
    "SystemUI", "运行时权限", "系统服务守护", "面试复盘", "学习专栏",
  ];
  return (
    <div>
      {/* 博主 Hero：RA / RalpRong / 芮傲 本人是主角，G2 赛博霓虹保留 */}
      <section aria-label="博主介绍"
        className="panel relative overflow-hidden px-5 pb-14 pt-10 sm:px-10 sm:pb-16 sm:pt-14"
        style={{ borderRadius: 20 }}>
        <div className="orb" aria-hidden="true"
          style={{ width: 300, height: 300, top: -110, left: -70, background: "var(--glow-cyan)", opacity: 0.5 }} />
        <div className="orb" aria-hidden="true"
          style={{ width: 340, height: 340, top: -130, right: -90, background: "var(--glow-magenta)", opacity: 0.45, animationDelay: "-5s" }} />
        <div className="grid-floor" aria-hidden="true" />
        <div className="relative z-10">
          <p className="mono rise flex items-center gap-2 text-[13px] tracking-[0.18em]"
            style={{ color: "var(--accent-hover)" }}>
            <span className="pulse-dot" aria-hidden="true" />
            &gt; RA.SYS ONLINE · 个人博客
          </p>
          <h1 aria-label="芮傲 RalpRong 的个人博客" className="rise mt-4 font-extrabold"
            style={{ fontSize: "clamp(42px, 10.5vw, 82px)", lineHeight: 1.08, letterSpacing: "-0.01em", animationDelay: "0.08s" }}>
            <span aria-hidden="true" className="glitch block uppercase" data-text="RALPRONG"
              style={{ textShadow: "0 0 26px var(--glow-cyan)" }}>RalpRong</span>
            <span aria-hidden="true" className="glitch neon-text block" data-text="芮傲 · RA">芮傲 · RA</span>
          </h1>
          <p className="rise mt-4 text-[17px] font-medium leading-relaxed" style={{ animationDelay: "0.14s" }}>
            把踩过的坑，写成能复用的答案。
          </p>
          <p className="rise mt-2 max-w-[620px] text-[15px] leading-[1.85] text-[var(--ink-muted)]"
            style={{ animationDelay: "0.18s" }}>
            我是芮傲（RalpRong，简写 RA），Android 系统工程师，现居深圳，{PROFILE.experience}。
            做 Android 系统定制与 AOSP 源码开发（8.1 / 13）：系统应用、Framework、SystemUI、Launcher
            的问题定位与功能开发，多产品、多版本及客户定制交付。这里是我的个人博客：
            真实项目的实战记录、故障复盘与系统笔记，先写现象，再写根因，最后写修复与验证。
          </p>
          <p className="mono rise mt-5 text-[13px] sm:text-sm"
            style={{ color: "var(--accent-hover)", animationDelay: "0.24s" }}
            aria-label="命令行：whoami，芮傲 RalpRong，Android 系统工程师">
            <span aria-hidden="true">
              <Typewriter text="$ whoami --name=芮傲 --alias=RA --role=android-system-engineer --city=深圳" />
            </span>
          </p>
          <div className="rise mt-5 flex flex-wrap gap-2" style={{ animationDelay: "0.32s" }}>
            {["AOSP 源码", "Framework · SystemUI", "权限与稳定性", "Sensor · GPS", "项目实战", "故障复盘"].map((t) => (
              <span key={t} className="neon-chip">{t}</span>
            ))}
          </div>
          <div className="rise mt-7 flex flex-wrap gap-2.5" style={{ animationDelay: "0.4s" }}>
            <button type="button" className="btn-primary px-6 py-3 text-[15px]"
              onClick={() => onNavigate({ kind: "articles", filter: "全部" })}>读最新文章 →</button>
            <button type="button" className="btn-secondary px-5 py-3"
              onClick={() => onNavigate({ kind: "about" })}>关于我</button>
            <button type="button" className="btn-secondary px-5 py-3"
              onClick={() => onNavigate({ kind: "column" })}>Framework 学习专栏</button>
            <AndroidAppDownloadButton />
          </div>
          <p className="mono rise mt-2.5 text-xs text-[var(--ink-tertiary)]" style={{ animationDelay: "0.44s" }}>
            Android APP · {ANDROID_APP_META}
          </p>
          <dl className="rise mt-9 grid grid-cols-4 gap-3 pt-6"
            style={{ borderTop: "1px solid var(--hairline)", animationDelay: "0.48s" }}>
            {[
              { value: articles.length, label: "博客文章" },
              { value: categories.length, label: "文章分类" },
              { value: tags.length, label: "标签" },
              { value: 1, label: "学习专栏" },
            ].map((stat) => (
              <div key={stat.label}>
                <dd className="mono neon-text text-[26px] font-bold leading-none sm:text-[34px]">
                  <CountUp value={stat.value} />
                </dd>
                <dt className="mt-1.5 text-xs text-[var(--ink-subtle)]">{stat.label}</dt>
              </div>
            ))}
          </dl>
          {mirror && (
            <p className="mt-5 text-[13px] leading-relaxed text-[var(--ink-tertiary)]">
              这是 GitHub 镜像/APP 版：账号与 NAS 站统一，邮箱验证码注册、登录、找回密码都在这里完成，
              收藏、进度、笔记和错题跟账号云同步；NAS 不可达时文章与知识点仍可离线阅读。
              <a href={NAS_SITE_URL} target="_blank" rel="noreferrer"
                aria-label="打开 NAS 站（统一账号）"
                className="ml-1.5 font-medium no-underline"
                style={{ color: "var(--accent-hover)", textShadow: "0 0 12px var(--glow-cyan)" }}>
                NAS 站 ↗
              </a>
            </p>
          )}
        </div>
      </section>

      {/* 登录用户：继续学习；未登录：登录解锁引导（不打扰浏览） */}
      {user && (
        <section aria-label="继续学习" className="panel spot reveal mt-6 p-5 sm:p-6"
          style={{ borderRadius: 16 }}>
          <div className="flex flex-wrap items-center gap-4">
            <AvatarBadge avatar={user.avatar} nickname={user.nickname}
              username={user.username} size={48} />
            <div className="min-w-[220px] flex-1">
              <p className="eyebrow" style={{ color: "var(--accent-hover)" }}>
                &gt; {displayName(user)} · {streak > 0 ? `连续打卡 ${streak} 天` : "今天还没打卡"}
                {wrongCount > 0 ? ` · 错题本 ${wrongCount} 题待复习` : ""}
              </p>
              {history[0] ? (
                <>
                  <p className="mt-1.5 text-[15px] leading-relaxed">
                    <span className="text-[var(--ink-subtle)]">上次{history[0].kind === "article" ? "读到" : "学到"}：</span>
                    {history[0].title}
                  </p>
                  <p className="mt-0.5 text-[13px] text-[var(--ink-tertiary)]">{history[0].sub}</p>
                </>
              ) : (
                <p className="mt-1.5 text-[15px] leading-relaxed">
                  还没有阅读记录，打开任意文章或知识点，这里就能一键续上。
                </p>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {history[0] && (
                <button type="button" className="btn-primary px-5" onClick={history[0].onOpen}>
                  继续{history[0].kind === "article" ? "阅读" : "学习"} →
                </button>
              )}
              <button type="button" className="btn-secondary"
                onClick={() => onNavigate({ kind: "account" })}>
                个人中心
              </button>
            </div>
          </div>
        </section>
      )}
      {!user && (
        <section aria-label="登录解锁" className="panel spot reveal mt-6 flex flex-wrap items-center gap-3 p-5"
          style={{ borderRadius: 16 }}>
          <p className="min-w-[240px] flex-1 text-sm leading-[1.8] text-[var(--ink-muted)]">
            <span className="font-semibold text-[var(--ink)]">注册一个账号，博客就不只是能看了：</span>
            {mirror
              ? "在这里用邮箱验证码注册即可，账号与 NAS 站统一；点赞评论、私人笔记、错题本、学习打卡和进度跟账号云同步。"
              : "点赞评论、私人笔记、错题本、学习打卡，进度跟账号云同步，换设备登录还在。"}
          </p>
          <button type="button" className="btn-primary shrink-0 px-5"
            onClick={() => onNavigate({ kind: "account" })}>
            登录 / 注册
          </button>
        </section>
      )}

      {/* 博客主题跑马灯 */}
      <div className="marquee mt-6" aria-hidden="true">
        <div className="marquee-track">
          {[0, 1].map((copy) => (
            <span key={copy} className="flex shrink-0 items-center">
              {topics.map((t) => (
                <span key={`${copy}-${t}`} className="mono flex items-center text-sm text-[var(--ink-subtle)]">
                  <span className="px-4">{t}</span>
                  <span style={{ color: "var(--accent2)" }}>✦</span>
                </span>
              ))}
            </span>
          ))}
        </div>
      </div>

      <section aria-label="最新文章" className="mt-10">
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="display-tight text-xl">
            <span className="mono mr-2 text-sm" style={{ color: "var(--accent)" }}>&gt;</span>最新文章
          </h2>
          <button type="button" onClick={() => onNavigate({ kind: "articles", filter: "全部" })}
            className="min-h-0 text-sm font-medium" style={{ color: "var(--accent-hover)" }}>
            全部文章 →
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {latest.map((a) => (
            <button key={a.id} type="button"
              onClick={() => onNavigate({ kind: "article", id: a.id })}
              className="panel spot reveal block min-w-0 p-5 text-left">
              <span className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-subtle)]">
                <span className="mono">{fmtDate(a.createdAt)}</span>
                <span className="badge">{a.category}</span>
                {a.status === "draft" && <span className="badge" style={{ color: "var(--danger)" }}>草稿</span>}
                <span>芮傲</span>
              </span>
              <span className="mt-2.5 block text-[16px] font-semibold leading-relaxed [overflow-wrap:anywhere]">{a.title}</span>
              {a.summary && (
                <span className="mt-1.5 line-clamp-2 block text-sm leading-relaxed text-[var(--ink-subtle)] [overflow-wrap:anywhere]">
                  {a.summary}
                </span>
              )}
              <span className="mt-3 flex flex-wrap items-center gap-2 text-xs" style={{ color: "var(--accent-hover)" }}>
                {a.tags.slice(0, 3).map((t) => <span key={t}>#{t}</span>)}
                {((likeCounts[String(a.id)] ?? 0) > 0 || (commentCounts[String(a.id)] ?? 0) > 0) && (
                  <span className="mono ml-auto text-[var(--ink-subtle)]">
                    {(likeCounts[String(a.id)] ?? 0) > 0 ? `♥ ${likeCounts[String(a.id)]}` : ""}
                    {(likeCounts[String(a.id)] ?? 0) > 0 && (commentCounts[String(a.id)] ?? 0) > 0 ? " · " : ""}
                    {(commentCounts[String(a.id)] ?? 0) > 0 ? `评论 ${commentCounts[String(a.id)]}` : ""}
                  </span>
                )}
              </span>
            </button>
          ))}
          {latest.length === 0 && (
            <p className="py-10 text-center text-sm text-[var(--ink-subtle)] sm:col-span-2">
              文章加载中或暂无文章。
            </p>
          )}
        </div>
      </section>

      {(categories.length > 0 || tags.length > 0) && (
        <section aria-label="分类与标签" className="mt-10">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="display-tight text-xl">
              <span className="mono mr-2 text-sm" style={{ color: "var(--accent)" }}>&gt;</span>分类与标签
            </h2>
            <button type="button" onClick={() => onNavigate({ kind: "categories" })}
              className="min-h-0 text-sm font-medium" style={{ color: "var(--accent-hover)" }}>
              全部归档 →
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {categories.map(([name, count]) => (
              <button key={name} type="button"
                onClick={() => onNavigate({ kind: "articles", filter: name })}
                className="panel spot reveal flex min-w-0 items-center gap-3 p-4 text-left">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{name}</span>
                  <span className="mt-0.5 block text-[13px] text-[var(--ink-subtle)]">{count} 篇文章</span>
                </span>
                <span className="shrink-0 text-[var(--ink-tertiary)]"><Icon d={I.chevR} size={16} /></span>
              </button>
            ))}
          </div>
          {tags.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {tags.slice(0, 14).map(([name, count]) => (
                <button key={name} type="button"
                  onClick={() => onNavigate({ kind: "articles", filter: `#${name}` })}
                  className="neon-chip min-h-0 px-3 py-1.5 text-sm">
                  #{name} <span className="mono text-xs text-[var(--ink-tertiary)]">{count}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 专栏入口：Framework 学习只是博客里的一个专栏 */}
      <section aria-label="学习专栏" className="panel spot reveal mt-10 p-5 sm:p-6" style={{ borderRadius: 16 }}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="badge badge-accent">专栏</span>
          <span className="text-xs text-[var(--ink-subtle)]">
            Android Framework 面试学习 · 28 模块 · {TOTAL_KP} 知识点 · 77 道真题
          </span>
        </div>
        <h2 className="display-tight mt-3 text-lg">Android Framework 面试学习专栏</h2>
        <p className="mt-1.5 max-w-[620px] text-sm leading-[1.8] text-[var(--ink-subtle)]">
          博客里的一个学习专栏：把三场真实面试的 77 道题与 {TOTAL_KP} 个知识点做成
          精简 / 全面 / 详解三档，边学边打勾，还有项目卡与模拟面试记录。
        </p>
        <div className="mt-4 flex items-baseline gap-3">
          <span className="display-tight mono neon-text text-4xl">
            <CountUp value={pct} suffix="%" />
          </span>
          <span className="text-sm text-[var(--ink-subtle)]">已学 {doneKp}/{TOTAL_KP} 个知识点</span>
        </div>
        <div className="mt-2.5"><ProgressBar pct={pct} height={5} /></div>
        {continueRef && (
          <p className="mt-4 text-[15px] leading-relaxed">
            <span className="text-[var(--ink-subtle)]">{lastRef ? "上次学到：" : "下一个："}</span>
            {continueRef.kp[0]}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {continueRef && (
            <button type="button" className="btn-primary"
              onClick={() => onKp(continueRef.moduleId, continueRef.index)}>
              {mode === "condensed" ? "闪卡继续" : mode === "deep" ? "详解版继续" : "继续学习"} →
            </button>
          )}
          <button type="button" className="btn-secondary"
            onClick={() => onNavigate({ kind: "column" })}>专栏首页</button>
          <button type="button" className="btn-secondary"
            onClick={() => onNavigate({ kind: "draw" })}>随机抽题</button>
        </div>
      </section>

      <section aria-label="关于博主" className="panel spot reveal relative mt-6 overflow-hidden p-5 sm:p-6"
        style={{ borderRadius: 16 }}>
        <div className="orb" aria-hidden="true"
          style={{ width: 220, height: 220, top: -100, right: -60, background: "var(--glow-cyan)", opacity: 0.35 }} />
        <div className="relative z-10">
          <div className="flex flex-wrap items-center gap-4">
            <span className="mono flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-lg font-bold"
              style={{
                background: "linear-gradient(135deg, var(--accent), var(--accent2))",
                color: "var(--on-accent)", boxShadow: "0 0 24px -4px var(--glow-cyan)",
              }}
              aria-hidden="true">RA</span>
            <div className="min-w-[220px] flex-1">
              <p className="display-tight text-lg">
                芮傲 <span className="mono neon-text text-sm font-bold">RalpRong</span>
                <span className="ml-2 text-sm font-medium text-[var(--ink-subtle)]">个人简介</span>
              </p>
              <div className="mt-2"><ProfileMetaChips /></div>
            </div>
            <button type="button" className="btn-secondary shrink-0"
              onClick={() => onNavigate({ kind: "about" })}>关于我 →</button>
          </div>
          <p className="mt-4 text-sm leading-[1.85] text-[var(--ink-muted)]">{PROFILE.summary}</p>
          <p className="mono mt-3 text-[13px] leading-relaxed" style={{ color: "var(--accent-hover)" }}>
            &gt; 2024.09 — 至今 · 深圳市三基同创电子有限公司 · 安卓系统工程师
          </p>
          <div className="mt-4"><SkillChips limit={8} /></div>
          <ul className="mt-4 grid gap-x-5 gap-y-1.5 sm:grid-cols-2">
            {PROFILE.projects.map((proj, i) => (
              <li key={proj.title} className="flex items-baseline gap-2 text-sm text-[var(--ink-muted)]">
                <span className="mono shrink-0 text-xs" style={{ color: "var(--accent)" }}>
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span>{proj.title}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

/* ---------- 专栏首页 ---------- */

function Home({ blog, progress, doneKp, pct, mode, onKp, onModule, onNavigate }: {
  blog?: boolean;
  progress: Progress;
  doneKp: number;
  pct: number;
  mode: Mode;
  onKp: (m: number, i: number) => void;
  onModule: (id: number) => void;
  onNavigate: (v: View) => void;
}) {
  const last = loadLocal<{ moduleId: number; index: number } | null>("fw-last", null);
  const lastRef = last ? kpAt(last.moduleId, last.index) : null;
  const nextRef = firstUnfinished(progress);
  const continueRef = lastRef ?? nextRef;
  const modulesDone = MODULES.filter((m) => {
    const s = moduleStats(progress, m.id);
    return s.total > 0 && s.done === s.total;
  }).length;
  const upcoming = MODULES.filter((m) => {
    const s = moduleStats(progress, m.id);
    return s.done < s.total;
  }).slice(0, 5);

  return (
    <div className="fade-in">
      <PageTitle
        eyebrow="专栏 · Android Framework 面试学习"
        title={doneKp === 0 ? "从第一批开始学" : pct >= 100 ? "全部学完了" : "继续学习"}
        desc={`28 个模块、${TOTAL_KP} 个知识点，三档学法：精简版闪卡背诵、全面版讲解、详解版巨细拆解；77 道真题融在对应知识点里，带失分提醒。`}
      />

      {continueRef ? (
        <section aria-label="继续学习" className="panel spot p-5 sm:p-6" style={{ borderRadius: 16 }}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="badge badge-accent">{lastRef ? "上次学到这里" : "下一个知识点"}</span>
            <span className="text-xs text-[var(--ink-subtle)]">
              模块 {continueRef.moduleId} · {moduleTitle(continueRef.moduleId)} · 知识点 {continueRef.index + 1}/
              {(KNOWLEDGE[continueRef.moduleId] ?? []).length}
            </span>
            {isRealKp(continueRef) && <span className="badge">真题</span>}
          </div>
          <p className="display-tight mt-3 text-xl leading-snug">{continueRef.kp[0]}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" className="btn-primary"
              onClick={() => onKp(continueRef.moduleId, continueRef.index)}>
              {mode === "condensed" ? "闪卡继续" : "继续学习"} →
            </button>
            {nextRef && lastRef && (nextRef.moduleId !== lastRef.moduleId || nextRef.index !== lastRef.index) && (
              <button type="button" className="btn-secondary"
                onClick={() => onKp(nextRef.moduleId, nextRef.index)}>
                跳到第一个未学
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={() => onNavigate({ kind: "draw" })}>
              随机抽一道
            </button>
          </div>
        </section>
      ) : (
        <section aria-label="全部完成" className="panel spot p-6" style={{ borderRadius: 16 }}>
          <p className="display-tight text-xl">254 个知识点全部打勾了</p>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-subtle)]">
            接下来用随机抽题和模拟面试检验能不能说出来——学完不等于答得出。
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" className="btn-primary" onClick={() => onNavigate({ kind: "draw" })}>随机抽题自测</button>
            <button type="button" className="btn-secondary" onClick={() => onNavigate({ kind: "mock" })}>去模拟面试</button>
          </div>
        </section>
      )}

      <section aria-label="学习进度" className="mt-8">
        <div className="flex items-baseline gap-3">
          <span className="display-tight mono neon-text text-4xl"><CountUp value={pct} suffix="%" /></span>
          <span className="text-sm text-[var(--ink-subtle)]">
            已学 {doneKp}/{TOTAL_KP} 个知识点 · 完成 {modulesDone}/28 个模块
          </span>
        </div>
        <div className="mt-3"><ProgressBar pct={pct} height={6} /></div>
        <div className="mt-5 space-y-4">
          {BATCHES.map((b) => {
            const mods = MODULES.filter((m) => m.batch === b.batch);
            const total = mods.reduce((s, m) => s + (KNOWLEDGE[m.id]?.length ?? 0), 0);
            const done = mods.reduce((s, m) => s + moduleStats(progress, m.id).done, 0);
            const bpct = total ? Math.round((done / total) * 100) : 0;
            return (
              <div key={b.batch}>
                <div className="mb-1.5 flex items-baseline justify-between gap-2">
                  <p className="text-sm font-medium">
                    {b.name}
                    <span className="ml-2 hidden text-xs font-normal text-[var(--ink-tertiary)] sm:inline">{b.hint}</span>
                  </p>
                  <p className="mono shrink-0 text-xs text-[var(--ink-subtle)]">{done}/{total}</p>
                </div>
                <ProgressBar pct={bpct} />
              </div>
            );
          })}
        </div>
      </section>

      {upcoming.length > 0 && (
        <section aria-label="接下来学" className="mt-10">
          <h2 className="display-tight mb-1 text-lg">接下来学</h2>
          <p className="mb-2 text-sm text-[var(--ink-subtle)]">按优先级排的未完成模块，点进去逐个知识点学。</p>
          <div>
            {upcoming.map((m) => (
              <ModuleRow key={m.id} m={m} progress={progress} onClick={() => onModule(m.id)} />
            ))}
          </div>
        </section>
      )}

      <section aria-label="快捷入口" className="mt-10">
        <h2 className="display-tight mb-2 text-lg">练一练</h2>
        <div className="panel divide-y overflow-hidden" style={{ borderColor: "var(--hairline)" }}>
          {[
            { view: { kind: "draw" } as View, icon: I.shuffle, title: "随机抽题", desc: "77 道真题 + 254 个知识点，先答出声再看答案" },
            { view: { kind: "projects" } as View, icon: I.folder, title: "项目经验库", desc: `${PROJECTS.length} 张真实项目卡：背景、难点、方案、预判追问` },
            { view: { kind: "mock" } as View, icon: I.chat, title: "面试模拟", desc: "四种场次计划与每场得分、复盘记录" },
            { view: { kind: "bank" } as View, icon: I.list, title: "77 道真题题库", desc: "三场真实面试提取，标注失分点" },
            { view: { kind: "account" } as View, icon: I.star, title: "错题本 · 个人中心", desc: "没记住的题、私人笔记、打卡与进度，登录后跟账号同步" },
          ].map((item) => (
            <button key={item.title} type="button" onClick={() => onNavigate(item.view)}
              className="row-hover flex w-full items-center gap-3.5 px-4 py-3.5 text-left"
              style={{ borderColor: "var(--hairline)" }}>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                style={{ background: "var(--accent-tint)", color: "var(--accent-hover)", boxShadow: "inset 0 0 0 1px var(--hairline)" }}>
                <Icon d={item.icon} size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-medium">{item.title}</span>
                <span className="block truncate text-[13px] text-[var(--ink-subtle)]">{item.desc}</span>
              </span>
              <span className="shrink-0 text-[var(--ink-tertiary)]"><Icon d={I.chevR} size={16} /></span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

function ModuleRow({ m, progress, onClick }: { m: StudyModule; progress: Progress; onClick: () => void }) {
  const stats = moduleStats(progress, m.id);
  const allDone = stats.total > 0 && stats.done === stats.total;
  return (
    <button type="button" onClick={onClick}
      className="row-hover reveal flex w-full items-center gap-3 rounded-lg px-2 py-3 text-left"
      style={{ borderBottom: "1px solid var(--hairline)" }}>
      <span className="mono w-7 shrink-0 text-sm text-[var(--ink-tertiary)]">
        {String(m.id).padStart(2, "0")}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-[15px] font-medium" style={{ color: allDone ? "var(--ink-subtle)" : "var(--ink)" }}>
            {m.title}
          </span>
          <Stars n={m.stars} />
        </span>
        <span className="mt-1.5 block max-w-[320px]"><ProgressBar pct={stats.pct} height={3} /></span>
      </span>
      <span className="mono shrink-0 text-xs text-[var(--ink-subtle)]">
        {allDone ? "✓ 完成" : `${stats.done}/${stats.total}`}
      </span>
      <span className="shrink-0 text-[var(--ink-tertiary)]"><Icon d={I.chevR} size={16} /></span>
    </button>
  );
}

/* ---------- 模块页 ---------- */

function ModulePage({ moduleId, progress, mode, onKp, onFlash, onToggleKp, onToggleAll, onBank, onHome,
  isAdmin, onAddKp, onEditKp, onDeleteKp }: {
  moduleId: number;
  progress: Progress;
  mode: Mode;
  onKp: (m: number, i: number) => void;
  onFlash: (index: number) => void;
  onToggleKp: (m: number, i: number) => void;
  onToggleAll: (m: StudyModule) => void;
  onBank: () => void;
  onHome: () => void;
  isAdmin: boolean;
  onAddKp: () => void;
  onEditKp: (index: number) => void;
  onDeleteKp: (index: number) => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const m = moduleOf(moduleId);
  const [showTopics, setShowTopics] = useState(false);
  if (!m) return <p className="py-16 text-center text-[var(--ink-subtle)]">模块不存在。</p>;
  const kps = KNOWLEDGE[m.id] ?? [];
  const stats = moduleStats(progress, m.id);
  const allDone = stats.total > 0 && stats.done === stats.total;
  const next = firstUnfinished(progress, m.id);
  const related = QUESTIONS.filter((q) => q.moduleId === m.id).length;
  const materials = POSTS.filter((post) => post.category === "series" && post.moduleId === m.id);
  const batch = BATCHES.find((b) => b.batch === m.batch);

  return (
    <div className="fade-in">
      <button type="button" onClick={onHome}
        className="mb-4 flex min-h-0 items-center gap-1.5 text-sm text-[var(--ink-subtle)]">
        <Icon d={I.arrowL} size={15} /> 专栏首页
        <span className="text-[var(--ink-tertiary)]">/ {batch?.name}</span>
      </button>

      <div className="flex flex-wrap items-center gap-2">
        <span className="mono text-sm text-[var(--ink-tertiary)]">模块 {String(m.id).padStart(2, "0")}</span>
        <Stars n={m.stars} />
        <span className="badge">{stats.done}/{stats.total} 个知识点</span>
        {allDone && <span className="badge" style={{ color: "var(--success)" }}>已完成</span>}
      </div>
      <h1 className="display-tight mt-2 text-[28px] leading-[1.25]">{m.title}</h1>

      <section aria-label="核心概念" className="panel answer-panel spot mt-5 p-5">
        <p className="eyebrow mb-2" style={{ color: "var(--accent-hover)" }}>核心概念</p>
        <p className="text-[16px] leading-[1.8] text-[var(--ink)]">{m.card.concept}</p>
        <ol className="mt-4 space-y-2">
          {m.card.steps.map((step, i) => (
            <li key={i} className="flex gap-3 text-[15px] leading-relaxed text-[var(--ink-muted)]">
              <span className="mono mt-[3px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px]"
                style={{ background: "var(--surface2)", color: "var(--ink-subtle)" }}>
                {i + 1}
              </span>
              <span><RichInline text={step} /></span>
            </li>
          ))}
        </ol>
      </section>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        {next ? (
          <button type="button" className="btn-primary" onClick={() => onKp(m.id, next.index)}>
            {stats.done > 0 ? "继续本模块" : "开始学习"} · 知识点 {next.index + 1}
          </button>
        ) : (
          <button type="button" className="btn-primary" onClick={() => onFlash(0)}>闪卡复习本模块</button>
        )}
        <button type="button" className="btn-secondary" onClick={() => onFlash(next?.index ?? 0)}>
          闪卡背诵
        </button>
        {related > 0 && (
          <button type="button" className="btn-secondary" onClick={onBank}>相关真题 {related} 道</button>
        )}
        <button type="button" className="btn-secondary" onClick={() => onToggleAll(m)}>
          {allDone ? "取消全部打勾" : "全部打勾"}
        </button>
        {isAdmin && (
          <button type="button" className="btn-secondary" onClick={onAddKp}>＋ 新增知识点</button>
        )}
      </div>
      <div className="mt-4"><ProgressBar pct={stats.pct} height={5} /></div>

      <section aria-label="知识点列表" className="mt-8">
        <h2 className="display-tight text-lg">
          知识点
          <span className="ml-2 text-sm font-normal text-[var(--ink-subtle)]">
            {mode === "condensed" ? "精简版：点开是闪卡，先默答再翻"
              : mode === "deep" ? "详解版：原理、源码走读、例子、追问链"
              : "全面版：点开逐个学，学完打勾"}
          </span>
        </h2>
        <div className="mt-2">
          {kps.map((kp, i) => {
            if (DELETED_KP.has(kpKey(m.id, i))) return null;
            const done = kpDone(progress, m.id, i);
            const real = !!kp[4] && kp[4].includes("真题");
            return (
              <div key={i} className="row-hover flex items-center gap-3 rounded-lg px-2 py-1"
                style={{ borderBottom: "1px solid var(--hairline)" }}>
                <CheckCircle done={done} label={`标记知识点「${kp[0]}」${done ? "未学" : "已学"}`}
                  onClick={() => onToggleKp(m.id, i)} />
                <button type="button" onClick={() => onKp(m.id, i)}
                  className="flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left">
                  <span className="mono w-9 shrink-0 text-xs text-[var(--ink-tertiary)]">{m.id}.{i + 1}</span>
                  <span className="min-w-0 flex-1 text-[15px] leading-relaxed"
                    style={{ color: done ? "var(--ink-subtle)" : "var(--ink)" }}>
                    {kp[0]}
                  </span>
                  {real && <span className="badge badge-accent shrink-0">真题</span>}
                  <span className="shrink-0 text-[var(--ink-tertiary)]"><Icon d={I.chevR} size={15} /></span>
                </button>
                {isAdmin && confirmDelete !== i && (
                  <>
                    <button type="button" aria-label={`编辑知识点「${kp[0]}」`}
                      onClick={() => onEditKp(i)}
                      className="min-h-0 shrink-0 rounded-md px-2 py-1 text-sm text-[var(--ink-subtle)]">
                      编辑
                    </button>
                    <button type="button" aria-label={`删除知识点「${kp[0]}」`}
                      onClick={() => setConfirmDelete(i)}
                      className="min-h-0 shrink-0 rounded-md px-2 py-1 text-sm"
                      style={{ color: "var(--danger)" }}>
                      删除
                    </button>
                  </>
                )}
                {isAdmin && confirmDelete === i && (
                  <>
                    <button type="button" onClick={() => onDeleteKp(i)}
                      className="btn-primary min-h-0 shrink-0" style={{ background: "var(--danger)", padding: "5px 10px" }}>
                      确认删除
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(null)}
                      className="min-h-0 shrink-0 rounded-md px-2 py-1 text-sm text-[var(--ink-subtle)]">
                      取消
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section aria-label="常考题" className="mt-10">
        <h2 className="display-tight mb-3 text-lg">常考题速答</h2>
        <div className="space-y-4">
          {m.card.qa.map((item) => (
            <div key={item.q}>
              <p className="text-[15px] font-medium leading-relaxed">{item.q}</p>
              <p className="mt-1 text-[15px] leading-[1.8] text-[var(--ink-muted)]">
                <RichInline text={item.a} />
              </p>
            </div>
          ))}
        </div>
      </section>

      <div className="mt-10">
        <button type="button" aria-expanded={showTopics} onClick={() => setShowTopics(!showTopics)}
          className="flex min-h-0 items-center gap-1.5 text-sm font-medium text-[var(--ink-subtle)]">
          本模块覆盖范围（{m.topics.length} 项）
          <span style={{ transform: showTopics ? "rotate(180deg)" : "none", display: "inline-flex" }}>
            <Icon d={I.chevD} size={15} />
          </span>
        </button>
        {showTopics && (
          <ul className="mt-3 space-y-1.5">
            {m.topics.map((t) => (
              <li key={t} className="flex gap-2.5 text-sm leading-relaxed text-[var(--ink-muted)]">
                <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full" style={{ background: "var(--ink-tertiary)" }} />
                <span><RichInline text={t} /></span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {materials.length > 0 && (
        <section aria-label="深入阅读" className="mt-10">
          <h2 className="display-tight mb-2 text-lg">深入阅读 · 你的笔记</h2>
          <div>
            {materials.map((post) => (
              <a key={post.slug} href={postUrl(post.slug)} target="_blank" rel="noreferrer"
                className="row-hover flex items-center gap-2 rounded-lg px-2 py-2.5 text-[15px]"
                style={{ borderBottom: "1px solid var(--hairline)", color: "var(--ink-muted)" }}>
                <span className="min-w-0 flex-1">{post.title}</span>
                <span className="shrink-0 text-[var(--ink-tertiary)]">↗</span>
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/* ---------- 知识点阅读页 ---------- */

function ReadingBar({ children }: { children: ReactNode }) {
  return (
    <div className="glass fixed inset-x-0 bottom-0 z-20 pb-safe lg:left-[288px]"
      style={{ background: "var(--surface1)", borderTop: "1px solid var(--hairline)" }}>
      <div className="mx-auto flex w-full max-w-[760px] items-center gap-2 px-4 py-3 sm:px-6">
        {children}
      </div>
    </div>
  );
}

function KpPage({ moduleId, index, progress, mode, onModeChange, token, mirror, isAdmin,
  favorited, onToggleFav, onEdit, onDelete, onLogin, user, noteBody, inWrong, onMarkWrong,
  onToggleKp, onSetDone, onGo, onModule }: {
  moduleId: number;
  index: number;
  progress: Progress;
  mode: "full" | "deep";
  onModeChange: (m: Mode) => void;
  token: string;
  mirror?: boolean;
  isAdmin: boolean;
  favorited: boolean;
  onToggleFav: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onLogin: () => void;
  user: BlogUser | null;
  noteBody: string;
  inWrong: boolean;
  onMarkWrong: () => void;
  onToggleKp: (m: number, i: number) => void;
  onSetDone: (m: number, i: number, done: boolean) => void;
  onGo: (m: number, i: number) => void;
  onModule: (id: number) => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const refKp = kpAt(moduleId, index);
  const prev = adjacentKp(moduleId, index, -1);
  const next = adjacentKp(moduleId, index, 1);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowLeft" && prev) onGo(prev.moduleId, prev.index);
      if (e.key === "ArrowRight" && next) onGo(next.moduleId, next.index);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, onGo]);

  if (!refKp) return <p className="py-16 text-center text-[var(--ink-subtle)]">知识点不存在。</p>;
  const done = kpDone(progress, moduleId, index);
  const total = (KNOWLEDGE[moduleId] ?? []).length;
  const stats = moduleStats(progress, moduleId);

  return (
    <div className="mx-auto max-w-[760px]">
      <button type="button" onClick={() => onModule(moduleId)}
        className="mb-5 flex min-h-0 items-center gap-1.5 text-sm text-[var(--ink-subtle)]">
        <Icon d={I.arrowL} size={15} />
        模块 {moduleId} · {moduleTitle(moduleId)}
        <span className="text-[var(--ink-tertiary)]">（已学 {stats.done}/{stats.total}）</span>
      </button>

      <div className="flex flex-wrap items-center gap-2">
        <span className="mono text-sm text-[var(--ink-tertiary)]">{moduleId}.{index + 1} / {total}</span>
        {isRealKp(refKp) && <span className="badge badge-accent">真题</span>}
        {done && <span className="badge" style={{ color: "var(--success)" }}>已打勾</span>}
      </div>
      <h1 className="display-tight mt-3 text-[26px] leading-[1.4] sm:text-[30px]">{refKp.kp[0]}</h1>
      <div className="mt-5"><ProgressBar pct={Math.round(((index + 1) / total) * 100)} height={3} /></div>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-full p-0.5" role="group" aria-label="知识点版本切换"
          style={{ background: "var(--surface1)", border: "1px solid var(--hairline)" }}>
          {([["condensed", "精简版闪卡"], ["full", "全面版"], ["deep", "详解版"]] as [Mode, string][]).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={mode === value}
              onClick={() => onModeChange(value)}
              className="min-h-0 rounded-full px-3 py-1.5 text-[13px] font-medium"
              style={mode === value
                ? { background: "linear-gradient(92deg, var(--accent), var(--accent2))", color: "var(--on-accent)", fontWeight: 650 }
                : { color: "var(--ink-subtle)" }}>
              {label}
            </button>
          ))}
        </div>
        <button type="button" aria-pressed={favorited} onClick={onToggleFav} className="btn-secondary">
          {favorited ? "★ 已收藏" : "☆ 收藏"}
        </button>
        <button type="button" onClick={onMarkWrong} className="btn-secondary"
          style={inWrong ? { color: "var(--danger)", borderColor: "var(--danger)" } : undefined}>
          {inWrong ? "已在错题本" : "没记住，进错题本"}
        </button>
        {isAdmin && <button type="button" onClick={onEdit} className="btn-secondary">编辑知识点</button>}
        {isAdmin && !confirmDelete && (
          <button type="button" onClick={() => setConfirmDelete(true)} className="btn-secondary"
            style={{ color: "var(--danger)" }}>删除</button>
        )}
        {isAdmin && confirmDelete && (
          <>
            <button type="button" onClick={onDelete} className="btn-primary"
              style={{ background: "var(--danger)" }}>确认删除这个知识点</button>
            <button type="button" onClick={() => setConfirmDelete(false)} className="btn-secondary">取消</button>
          </>
        )}
      </div>

      <div className="mt-7">
        {mode === "deep" ? (
          <DeepView kpId={refKp.id} moduleId={moduleId} index={index} token={token}
            isAdmin={isAdmin} mirror={mirror} onLogin={onLogin} />
        ) : (
          <KpContent refKp={refKp} />
        )}
      </div>

      <NoteEditor key={refKp.id}
        token={token} kpKey={refKp.id} moduleId={moduleId} mirror={mirror}
        initialBody={noteBody} user={user} onLogin={onLogin} />

      {next && (
        <button type="button"
          onClick={() => {
            onSetDone(moduleId, index, true);
            onGo(next.moduleId, next.index);
          }}
          className="panel spot mt-10 flex w-full items-center gap-3 p-5 text-left">
          <span className="min-w-0 flex-1">
            <span className="eyebrow block">学完了，打勾并学下一个</span>
            <span className="mt-1 block truncate text-[15px] font-medium">
              {next.moduleId !== moduleId ? `模块 ${next.moduleId} ${moduleTitle(next.moduleId)} · ` : ""}
              {next.kp[0]}
            </span>
          </span>
          <span className="shrink-0 text-[var(--ink-subtle)]"><Icon d={I.arrowR} size={18} /></span>
        </button>
      )}

      <ReadingBar>
        <button type="button" disabled={!prev}
          onClick={() => prev && onGo(prev.moduleId, prev.index)}
          className="btn-secondary flex items-center gap-1.5 disabled:opacity-40">
          <Icon d={I.arrowL} size={15} /> 上一个
        </button>
        <button type="button" aria-pressed={done} onClick={() => onToggleKp(moduleId, index)}
          className="flex flex-1 items-center justify-center gap-1.5"
          style={
            done
              ? {
                  background: "var(--surface2)", color: "var(--success)",
                  border: "1px solid var(--hairline)", borderRadius: 8,
                  fontSize: 14, fontWeight: 500, padding: "9px 16px",
                }
              : undefined
          }
          {...(done ? {} : { className: "btn-primary flex flex-1 items-center justify-center gap-1.5" })}>
          <Icon d={I.check} size={15} /> {done ? "已打勾" : "学完了，打勾"}
        </button>
        <button type="button" disabled={!next}
          onClick={() => next && onGo(next.moduleId, next.index)}
          className="btn-secondary flex items-center gap-1.5 disabled:opacity-40">
          下一个 <Icon d={I.arrowR} size={15} />
        </button>
      </ReadingBar>
    </div>
  );
}

/* ---------- 精简版闪卡 ---------- */

function FlashPage({ moduleId, index, progress, user, inWrong, onMarkWrong, onRemembered,
  onLogin, onSetDone, onGo, onModule, onRead }: {
  moduleId: number;
  index: number;
  progress: Progress;
  user: BlogUser | null;
  inWrong: boolean;
  onMarkWrong: () => void;
  onRemembered: () => void;
  onLogin: () => void;
  onSetDone: (m: number, i: number, done: boolean) => void;
  onGo: (m: number, i: number) => void;
  onModule: (id: number) => void;
  onRead: (m: number, i: number) => void;
}) {
  const [flipped, setFlipped] = useState(false);
  const refKp = kpAt(moduleId, index);
  const prev = adjacentKp(moduleId, index, -1);
  const next = adjacentKp(moduleId, index, 1);
  const total = (KNOWLEDGE[moduleId] ?? []).length;

  useEffect(() => setFlipped(false), [moduleId, index]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === " ") {
        e.preventDefault();
        setFlipped((f) => !f);
      }
      if (e.key === "ArrowLeft" && prev) onGo(prev.moduleId, prev.index);
      if (e.key === "ArrowRight" && next) onGo(next.moduleId, next.index);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, onGo]);

  if (!refKp) return <p className="py-16 text-center text-[var(--ink-subtle)]">知识点不存在。</p>;
  const done = kpDone(progress, moduleId, index);
  const [, answer, , keywords, extra] = refKp.kp;

  const advance = (markDone: boolean) => {
    if (markDone) {
      onSetDone(moduleId, index, true);
      onRemembered(); // 在错题本里的，记住了就移出
    } else {
      onMarkWrong(); // 没记住自动进错题本（登录用户）
    }
    if (next) onGo(next.moduleId, next.index);
    else setFlipped(false);
  };

  return (
    <div className="mx-auto max-w-[760px]">
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => onModule(moduleId)}
          className="flex min-h-0 items-center gap-1.5 text-sm text-[var(--ink-subtle)]">
          <Icon d={I.arrowL} size={15} /> 模块 {moduleId} · {moduleTitle(moduleId)}
        </button>
        <span className="badge">精简版闪卡</span>
        <label className="ml-auto flex items-center gap-2 text-sm text-[var(--ink-subtle)]">
          <span className="sr-only">切换闪卡模块</span>
          <select aria-label="切换闪卡模块" value={moduleId}
            onChange={(e) => onGo(Number(e.target.value), 0)}
            className="input" style={{ minHeight: 38, fontSize: 14, maxWidth: 190 }}>
            {MODULES.map((m) => (
              <option key={m.id} value={m.id}>{m.id} {m.title}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="mb-2 flex items-center justify-between text-xs text-[var(--ink-subtle)]">
        <span className="mono">{moduleId}.{index + 1} / {total}</span>
        <span>{done ? "已打勾" : "未打勾"}{isRealKp(refKp) ? " · 真题" : ""}</span>
      </div>
      <ProgressBar pct={Math.round(((index + 1) / total) * 100)} height={3} />

      <button type="button" aria-expanded={flipped}
        aria-label={flipped ? "翻回问题面" : "翻开看关键词与背诵版答案"}
        onClick={() => setFlipped(!flipped)}
        className="panel spot mt-5 flex min-h-[380px] w-full flex-col p-6 text-left sm:p-8"
        style={{ borderRadius: 16 }}>
        <span key={String(flipped)} className="flip-in flex flex-1 flex-col">
        {!flipped ? (
          <span className="flex flex-1 flex-col items-center justify-center text-center">
            <span className="eyebrow mb-4">先自己默答，再翻开</span>
            <span className="display-tight max-w-[560px] text-[24px] leading-[1.5]">{refKp.kp[0]}</span>
            <span className="mt-8 text-sm" style={{ color: "var(--accent-hover)" }}>点击翻开看关键词</span>
          </span>
        ) : (
          <span className="block">
            <span className="eyebrow block">问题</span>
            <span className="mt-1.5 block text-lg font-medium leading-relaxed">{refKp.kp[0]}</span>
            <span className="eyebrow mb-2 mt-6 block" style={{ color: "var(--accent-hover)" }}>背诵关键词</span>
            <KeywordChips keywords={keywords} />
            <span className="eyebrow mb-2 mt-6 block">背诵版答案</span>
            <span className="block text-[16px] leading-[1.85] text-[var(--ink)]">
              <RichInline text={answer} />
            </span>
            {extra && (
              <span className="mt-5 block rounded-lg px-3.5 py-2.5 text-sm leading-relaxed text-[var(--ink-muted)]"
                style={{ background: "var(--surface2)" }}>
                {extra}
              </span>
            )}
          </span>
        )}
        </span>
      </button>

      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn-secondary flex-1" onClick={() => advance(false)}
          style={inWrong ? { color: "var(--danger)", borderColor: "var(--danger)" } : undefined}>
          {user ? (inWrong ? "还没记住（已在错题本）" : "没记住，进错题本") : "还不熟，下一张"}
        </button>
        <button type="button" className="btn-primary flex flex-1 items-center justify-center gap-1.5"
          onClick={() => advance(true)}>
          <Icon d={I.check} size={15} /> 记住了，打勾
        </button>
      </div>
      {!user && (
        <p className="mt-2 text-center text-[13px] text-[var(--ink-tertiary)]">
          <button type="button" onClick={onLogin} className="min-h-0 font-medium"
            style={{ color: "var(--accent-hover)" }}>登录</button>
          后「没记住」的题会自动进错题本，进度保存在你的账号中。
        </p>
      )}
      <button type="button" onClick={() => onRead(moduleId, index)}
        className="mt-3 w-full py-1 text-center text-sm font-medium"
        style={{ color: "var(--accent-hover)" }}>
        这题不熟？切到全面版看讲解
      </button>
      {!next && (
        <p className="mt-2 text-center text-sm text-[var(--ink-subtle)]">这是最后一个知识点，刷完了。</p>
      )}

      <ReadingBar>
        <button type="button" disabled={!prev}
          onClick={() => prev && onGo(prev.moduleId, prev.index)}
          className="btn-secondary flex items-center gap-1.5 disabled:opacity-40">
          <Icon d={I.arrowL} size={15} /> 上一张
        </button>
        <button type="button" onClick={() => setFlipped(!flipped)} className="btn-secondary flex-1">
          {flipped ? "翻回问题" : "翻开答案"}
        </button>
        <button type="button" disabled={!next}
          onClick={() => next && onGo(next.moduleId, next.index)}
          className="btn-secondary flex items-center gap-1.5 disabled:opacity-40">
          下一张 <Icon d={I.arrowR} size={15} />
        </button>
      </ReadingBar>
    </div>
  );
}

/* ---------- 搜索 ---------- */

function SearchGroup({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <section aria-label={title} className="mt-8">
      <h2 className="display-tight mb-1 text-lg">
        {title}
        <span className="mono ml-2 text-sm font-normal text-[var(--ink-tertiary)]">{count}</span>
      </h2>
      <div>{children}</div>
    </section>
  );
}

function SearchResults({ query, progress, onKp, onModule, onQuestion, onProject, articles, token, onArticle }: {
  query: string;
  progress: Progress;
  onKp: (m: number, i: number) => void;
  onModule: (id: number) => void;
  onQuestion: (q: Question) => void;
  onProject: (id: string) => void;
  articles: Article[];
  mirror: boolean;
  token: string;
  onArticle: (id: number) => void;
}) {
  // 服务端全文搜索（镜像/APP 走 NAS，断网回退内嵌文章）；本地标题/标签命中先即时显示，结果回来后合并去重。
  const serverSearch = useQuery({
    queryKey: ["searchArticles", query, token],
    queryFn: () => api.searchArticles({ token: token || undefined, query }),
    enabled: query.length > 0,
  });
  const q = query.toLowerCase();
  const kps = ALL_KP.filter((r) => r.kp.some((part) => part && part.toLowerCase().includes(q))).slice(0, 30);
  const mods = MODULES.filter(
    (m) =>
      m.title.toLowerCase().includes(q) ||
      m.topics.some((t) => t.toLowerCase().includes(q)) ||
      m.card.concept.toLowerCase().includes(q),
  );
  const questions = QUESTIONS.filter(
    (item) =>
      item.question.toLowerCase().includes(q) ||
      item.theme.toLowerCase().includes(q) ||
      item.notes.toLowerCase().includes(q),
  );
  const projects = PROJECTS.filter(
    (p) =>
      p.title.toLowerCase().includes(q) ||
      p.background.toLowerCase().includes(q) ||
      p.solution.toLowerCase().includes(q) ||
      p.pitch30s.toLowerCase().includes(q),
  );
  const posts = POSTS.filter(
    (item) =>
      item.title.toLowerCase().includes(q) ||
      item.summary.toLowerCase().includes(q) ||
      item.tags.some((t) => t.toLowerCase().includes(q)),
  ).slice(0, 20);
  const localArticles = articles.filter(
    (a) =>
      a.title.toLowerCase().includes(q) ||
      a.summary.toLowerCase().includes(q) ||
      a.category.toLowerCase().includes(q) ||
      a.tags.some((t) => t.toLowerCase().includes(q)) ||
      (a.body?.toLowerCase().includes(q) ?? false),
  );
  const blogArticles = useMemo(() => {
    const byId = new Map<number, Article>();
    for (const a of serverSearch.data?.articles ?? []) byId.set(a.id, a);
    for (const a of localArticles) if (!byId.has(a.id)) byId.set(a.id, a);
    return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    // localArticles 每渲染新建，依赖其内容等价的 articles/query 即可
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverSearch.data, articles, query]);
  const empty = kps.length + mods.length + questions.length + projects.length + posts.length + blogArticles.length === 0;

  return (
    <div className="fade-in">
      <PageTitle eyebrow="搜索" title={`「${query}」`}
        desc={`${blogArticles.length} 篇文章 · ${kps.length} 个知识点 · ${mods.length} 个模块 · ${questions.length} 道真题 · ${projects.length} 个项目 · ${posts.length} 篇笔记`} />
      {empty && (
        <p className="py-16 text-center text-sm text-[var(--ink-subtle)]">没有找到，换个关键词试试。</p>
      )}

      <SearchGroup title="博客文章" count={blogArticles.length}>
        {blogArticles.map((a) => (
          <ArticleRow key={a.id} article={a} onOpen={() => onArticle(a.id)} />
        ))}
      </SearchGroup>

      <SearchGroup title="知识点" count={kps.length}>
        {kps.map((r) => (
          <button key={`${r.moduleId}-${r.index}`} type="button" onClick={() => onKp(r.moduleId, r.index)}
            className="row-hover flex w-full items-center gap-3 rounded-lg px-2 py-3 text-left"
            style={{ borderBottom: "1px solid var(--hairline)" }}>
            <span className="mono w-10 shrink-0 text-xs text-[var(--ink-tertiary)]">{r.moduleId}.{r.index + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] leading-relaxed">{r.kp[0]}</span>
              <span className="mt-0.5 block text-xs text-[var(--ink-subtle)]">
                模块 {r.moduleId} {moduleTitle(r.moduleId)}
                {kpDone(progress, r.moduleId, r.index) ? " · 已学" : ""}
              </span>
            </span>
            {isRealKp(r) && <span className="badge badge-accent shrink-0">真题</span>}
          </button>
        ))}
      </SearchGroup>

      <SearchGroup title="模块" count={mods.length}>
        {mods.map((m) => (
          <ModuleRow key={m.id} m={m} progress={progress} onClick={() => onModule(m.id)} />
        ))}
      </SearchGroup>

      <SearchGroup title="真题" count={questions.length}>
        {questions.map((item) => (
          <button key={item.id} type="button" onClick={() => onQuestion(item)}
            className="row-hover w-full rounded-lg px-2 py-3 text-left"
            style={{ borderBottom: "1px solid var(--hairline)" }}>
            <span className="block text-xs text-[var(--ink-subtle)]">
              {item.session} · 第{item.num}题 · {item.theme}
              {item.pitfalls.length > 0 && <span style={{ color: "var(--danger)" }}> · 失分</span>}
            </span>
            <span className="mt-0.5 block text-[15px] font-medium leading-relaxed">{item.question}</span>
          </button>
        ))}
      </SearchGroup>

      <SearchGroup title="项目" count={projects.length}>
        {projects.map((p) => (
          <button key={p.id} type="button" onClick={() => onProject(p.id)}
            className="row-hover w-full rounded-lg px-2 py-3 text-left"
            style={{ borderBottom: "1px solid var(--hairline)" }}>
            <span className="block text-[15px] font-medium leading-relaxed">{p.title}</span>
            <span className="mt-0.5 block truncate text-sm text-[var(--ink-subtle)]">{p.pitch30s}</span>
          </button>
        ))}
      </SearchGroup>

      <SearchGroup title="笔记文章" count={posts.length}>
        {posts.map((item) => (
          <a key={item.slug} href={postUrl(item.slug)} target="_blank" rel="noreferrer"
            className="row-hover block rounded-lg px-2 py-3"
            style={{ borderBottom: "1px solid var(--hairline)" }}>
            <span className="block text-xs text-[var(--ink-subtle)]">
              {item.date} · {item.tags.join(" / ")}
            </span>
            <span className="mt-0.5 block text-[15px] font-medium leading-relaxed">{item.title} ↗</span>
          </a>
        ))}
      </SearchGroup>
    </div>
  );
}

/* ---------- 随机抽题 ---------- */

type DrawItem = { kind: "real"; q: Question } | { kind: "kp"; ref: KpRef };

function FilterPills<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {options.map((opt) => (
        <button key={opt.value} type="button" aria-pressed={value === opt.value}
          onClick={() => onChange(opt.value)}
          className="min-h-0 rounded-full px-3 py-1.5 text-sm font-medium"
          style={
            value === opt.value
              ? { background: "linear-gradient(92deg, var(--accent), var(--accent2))", color: "var(--on-accent)", border: "1px solid transparent", fontWeight: 650 }
              : { background: "var(--surface1)", color: "var(--ink-subtle)", border: "1px solid var(--hairline)" }
          }>
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function Draw({ onKp, user, wrongKeys, onMarkWrong, onMastered, onLogin }: {
  onKp: (m: number, i: number) => void;
  user: BlogUser | null;
  wrongKeys: Set<string>;
  onMarkWrong: (kpKey: string, moduleId: number) => void;
  onMastered: (kpKey: string) => void;
  onLogin: () => void;
}) {
  const [source, setSource] = useState<"all" | "real" | "kp">("all");
  const [session, setSession] = useState<string>("全部");
  const [moduleId, setModuleId] = useState<number | 0>(0);
  const [current, setCurrent] = useState<DrawItem | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [drawn, setDrawn] = useState(0);
  const [judged, setJudged] = useState<"" | "right" | "wrong">("");

  const pool = useMemo<DrawItem[]>(() => {
    const real: DrawItem[] =
      source === "kp"
        ? []
        : QUESTIONS.filter(
            (q) => (session === "全部" || q.session === session) && (moduleId === 0 || q.moduleId === moduleId),
          ).map((q) => ({ kind: "real" as const, q }));
    const kps: DrawItem[] =
      source === "real"
        ? []
        : ALL_KP.filter((r) => moduleId === 0 || r.moduleId === moduleId).map((ref) => ({
            kind: "kp" as const,
            ref,
          }));
    return [...real, ...kps];
  }, [source, session, moduleId]);

  const itemId = (item: DrawItem) =>
    item.kind === "real" ? item.q.id : `kp-${item.ref.moduleId}-${item.ref.index}`;

  const draw = () => {
    if (pool.length === 0) return;
    let next = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1 && current) {
      while (next && itemId(next) === itemId(current)) {
        next = pool[Math.floor(Math.random() * pool.length)];
      }
    }
    setCurrent(next ?? null);
    setRevealed(false);
    setJudged("");
    setDrawn((d) => d + 1);
  };

  const currentKey = current
    ? current.kind === "real" ? current.q.id : current.ref.id
    : "";
  const currentModule = current
    ? current.kind === "real" ? current.q.moduleId : current.ref.moduleId
    : 0;
  const judge = (right: boolean) => {
    if (!current || judged) return;
    if (!user) { onLogin(); return; }
    if (right) onMastered(currentKey);
    else onMarkWrong(currentKey, currentModule);
    setJudged(right ? "right" : "wrong");
  };

  return (
    <div className="fade-in">
      <PageTitle eyebrow="自测" title="随机抽题"
        desc={`题池含 77 道真实面试题 + ${TOTAL_KP} 个知识点问题。先自己答出声，再展开答案与讲解。`} />

      <FilterPills
        label="按来源筛选"
        value={source}
        onChange={setSource}
        options={[
          { value: "all", label: "全部" },
          { value: "real", label: "只抽真题" },
          { value: "kp", label: "只抽知识点" },
        ]}
      />
      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">场次（真题）</span>
          <select aria-label="按场次筛选" value={session} disabled={source === "kp"}
            onChange={(e) => setSession(e.target.value)} className="input w-full disabled:opacity-40">
            <option value="全部">全部三场</option>
            {SESSIONS.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">模块</span>
          <select aria-label="按模块筛选" value={moduleId}
            onChange={(e) => setModuleId(Number(e.target.value))} className="input w-full">
            <option value={0}>全部模块</option>
            {MODULES.map((m) => (
              <option key={m.id} value={m.id}>{m.id} {m.title}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="mt-2 text-xs text-[var(--ink-tertiary)]">
        当前题池 {pool.length} 道{drawn > 0 ? ` · 已抽 ${drawn} 次` : ""}
      </p>

      {pool.length === 0 ? (
        <p className="py-16 text-center text-sm text-[var(--ink-subtle)]">这个筛选下没有题，换个组合试试。</p>
      ) : current === null ? (
        <button type="button" onClick={draw} className="btn-primary mt-6 w-full py-4 text-base">
          抽一道题
        </button>
      ) : (
        <>
          <article key={drawn} className="panel spot pop-in mt-5 p-5 sm:p-6" style={{ borderRadius: 16 }}>
            {current.kind === "real" ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="badge badge-accent">真题</span>
                  <span className="text-xs text-[var(--ink-subtle)]">
                    {current.q.session}
                    {current.q.time ? ` · ${current.q.time}` : ""} · 第{current.q.num}题 · {current.q.theme}
                  </span>
                </div>
                <p className="display-tight mt-3 text-xl leading-relaxed">{current.q.question}</p>
                {revealed && (
                  <div className="fade-in mt-5 pt-5" style={{ borderTop: "1px solid var(--hairline)" }}>
                    <QuestionDetail q={current.q} />
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="badge">知识点</span>
                  <span className="text-xs text-[var(--ink-subtle)]">
                    模块 {current.ref.moduleId} {moduleTitle(current.ref.moduleId)} · {current.ref.moduleId}.{current.ref.index + 1}
                  </span>
                  {isRealKp(current.ref) && <span className="badge badge-accent">真题</span>}
                </div>
                <p className="display-tight mt-3 text-xl leading-relaxed">{current.ref.kp[0]}</p>
                {revealed && (
                  <div className="fade-in mt-5">
                    <KpContent refKp={current.ref} />
                    <button type="button"
                      onClick={() => onKp(current.ref.moduleId, current.ref.index)}
                      className="mt-5 text-sm font-medium" style={{ color: "var(--accent-hover)" }}>
                      去这个知识点的阅读页 →
                    </button>
                  </div>
                )}
              </>
            )}
            {!revealed && (
              <button type="button" onClick={() => setRevealed(true)} className="btn-secondary mt-6 w-full py-3">
                我答完了，展开答案
              </button>
            )}
            {revealed && (
              <div className="mt-6">
                {judged === "" ? (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => judge(false)}
                        className="btn-secondary flex-1 py-3"
                        style={wrongKeys.has(currentKey)
                          ? { color: "var(--danger)", borderColor: "var(--danger)" } : undefined}>
                        {user
                          ? wrongKeys.has(currentKey) ? "又答错了（已在错题本）" : "答错了 / 没记住，进错题本"
                          : "答错了 / 没记住"}
                      </button>
                      <button type="button" onClick={() => judge(true)}
                        className="btn-primary flex flex-1 items-center justify-center gap-1.5 py-3">
                        <Icon d={I.check} size={15} /> 答对了
                      </button>
                    </div>
                    {!user && (
                      <p className="mt-2 text-center text-[13px] text-[var(--ink-tertiary)]">
                        登录后答错的题会自动进错题本，答对自动移出。
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-center text-sm" role="status"
                    style={{ color: judged === "right" ? "var(--success)" : "var(--danger)" }}>
                    {judged === "right"
                      ? wrongKeys.has(currentKey) ? "答对了，已从错题本移出 ✓" : "答对了 ✓"
                      : "已加入错题本，去个人中心反复复习。"}
                  </p>
                )}
              </div>
            )}
          </article>
          <button type="button" onClick={draw} className="btn-primary mt-3 w-full py-3.5 text-base">
            再抽一道
          </button>
        </>
      )}
    </div>
  );
}

/* ---------- 真题题库 ---------- */

const INTERVIEW_REFS: { title: string; slug: string; note: string }[] = [
  { title: "第二份：62 道完整面试题与详细标准答案｜直接背诵版", slug: "第二份62-道完整面试题与详细标准答案直接背诵版", note: "62 道题标准答案，背诵主力" },
  { title: "第三份：62 道强化面试题与答案｜追问补强版", slug: "第三份62-道强化面试题与答案追问补强版", note: "追问补强，防深挖" },
  { title: "Android Framework 权限控制项目——面试复习与问答版", slug: "android-framework-权限控制项目面试复习与问答版", note: "主线项目问答版" },
  { title: "Android ASP / Framework Sensor 接入——面试复习与标准答案", slug: "android-asp-framework-sensor-接入面试复习与标准答案", note: "Sensor 接入标准答案" },
  { title: "Android Framework 系统服务守护与重启——面试快速背诵版", slug: "android-framework-系统服务守护与重启面试快速背诵版", note: "服务保活背诵版" },
  { title: "Android dumpsys 总结", slug: "android-dumpsys-总结", note: "dumpsys 命令与输出解读" },
  { title: "Android 系统工程师笔试题整理 + 标准答案 + 深度解析", slug: "android-系统工程师笔试题整理-标准答案-深度解析", note: "笔试题解析" },
  { title: "Android 系统开发工程师｜简历项目经历整理", slug: "android-系统开发工程师简历项目经历整理", note: "简历项目经历，自我介绍素材" },
];

function Bank({ moduleFilter, setModuleFilter, sessionFilter, setSessionFilter, expanded, setExpanded, onModule }: {
  moduleFilter: number | 0;
  setModuleFilter: (v: number | 0) => void;
  sessionFilter: string;
  setSessionFilter: (v: string) => void;
  expanded: string | null;
  setExpanded: (v: string | null) => void;
  onModule: (id: number) => void;
}) {
  const list = QUESTIONS.filter(
    (q) =>
      (sessionFilter === "全部" || q.session === sessionFilter) &&
      (moduleFilter === 0 || q.moduleId === moduleFilter),
  );
  return (
    <div className="fade-in">
      <PageTitle eyebrow="三场真实面试" title="77 道真题题库"
        desc="劳动路2号 20 题 · 2026-09-23 下午 34 题 · 2026-09-16 上午 23 题。点开看回答要点与失分点。" />

      <FilterPills
        label="按场次筛选"
        value={sessionFilter}
        onChange={setSessionFilter}
        options={[
          { value: "全部", label: "全部三场" },
          ...SESSIONS.map((s) => ({ value: s as string, label: s as string })),
        ]}
      />
      <label className="mt-3 block">
        <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">按模块筛选</span>
        <select aria-label="题库按模块筛选" value={moduleFilter}
          onChange={(e) => setModuleFilter(Number(e.target.value))} className="input w-full">
          <option value={0}>全部模块</option>
          {MODULES.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id} {m.title}（{QUESTIONS.filter((q) => q.moduleId === m.id).length} 题）
            </option>
          ))}
        </select>
      </label>
      <p className="mt-2 text-xs text-[var(--ink-tertiary)]">共 {list.length} 道</p>

      <div className="mt-2">
        {list.map((q) => (
          <article key={q.id} style={{ borderBottom: "1px solid var(--hairline)" }}>
            <button type="button" aria-expanded={expanded === q.id}
              onClick={() => setExpanded(expanded === q.id ? null : q.id)}
              className="row-hover w-full rounded-lg px-2 py-3.5 text-left">
              <span className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-subtle)]">
                <span>{q.session} · 第{q.num}题{q.time ? ` · ${q.time}` : ""}</span>
                <span className="badge">{q.theme}</span>
                {q.pitfalls.length > 0 && (
                  <span className="font-medium" style={{ color: "var(--danger)" }}>失分</span>
                )}
                <span className="ml-auto text-[var(--ink-tertiary)]"
                  style={{ transform: expanded === q.id ? "rotate(180deg)" : "none", display: "inline-flex" }}>
                  <Icon d={I.chevD} size={15} />
                </span>
              </span>
              <span className="mt-1 block text-[15px] font-medium leading-relaxed">{q.question}</span>
            </button>
            {expanded === q.id && (
              <div className="px-2 pb-4">
                <QuestionDetail q={q} />
                <button type="button" onClick={() => onModule(q.moduleId)}
                  className="mt-3 text-sm font-medium" style={{ color: "var(--accent-hover)" }}>
                  去模块 {q.moduleId} {moduleTitle(q.moduleId)} 学对应知识点 →
                </button>
              </div>
            )}
          </article>
        ))}
        {list.length === 0 && (
          <p className="py-16 text-center text-sm text-[var(--ink-subtle)]">这个筛选下没有题。</p>
        )}
      </div>

      <section aria-label="背诵版参考" className="mt-12">
        <h2 className="display-tight text-lg">背诵版参考 · 笔记站面试文章</h2>
        <p className="mb-2 mt-1 text-sm text-[var(--ink-subtle)]">你站里已有的面试整理，和上面 77 道真题对照背。</p>
        <div>
          {INTERVIEW_REFS.map((ref) => (
            <a key={ref.slug} href={postUrl(ref.slug)} target="_blank" rel="noreferrer"
              className="row-hover block rounded-lg px-2 py-3"
              style={{ borderBottom: "1px solid var(--hairline)" }}>
              <span className="block text-[15px] font-medium leading-relaxed">{ref.title} ↗</span>
              <span className="mt-0.5 block text-sm text-[var(--ink-subtle)]">{ref.note}</span>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}

/* ---------- 项目经验库 ---------- */

function Projects({ expanded, setExpanded }: {
  expanded: string | null;
  setExpanded: (v: string | null) => void;
}) {
  return (
    <div className="fade-in">
      <PageTitle eyebrow="Ra Android Notes · 148 篇笔记" title="项目经验库"
        desc={`${PROJECTS.length} 个真实项目 / 故障复盘，每张卡含背景、职责、难点、方案、结果、5 个预判追问和原文链接。面试挖项目，就从这里讲。`} />
      <a href="https://galphrui.github.io/ralphrong/" target="_blank" rel="noreferrer"
        className="btn-secondary inline-flex items-center gap-1.5">
        打开 Ra Android Notes ↗
      </a>

      <div className="mt-6 space-y-3">
        {PROJECTS.map((p, pi) => {
          const open = expanded === p.id;
          return (
            <article key={p.id} className="panel spot reveal overflow-hidden">
              <button type="button" aria-expanded={open}
                onClick={() => setExpanded(open ? null : p.id)}
                className="row-hover flex w-full items-center gap-3 px-4 py-4 text-left sm:px-5">
                <span className="mono shrink-0 text-xs text-[var(--ink-tertiary)]">
                  {String(pi + 1).padStart(2, "0")}
                </span>
                <span className="min-w-0 flex-1 text-[15px] font-medium leading-relaxed">{p.title}</span>
                <span className="shrink-0 text-[var(--ink-tertiary)]"
                  style={{ transform: open ? "rotate(180deg)" : "none", display: "inline-flex" }}>
                  <Icon d={I.chevD} size={16} />
                </span>
              </button>
              {open && (
                <div className="px-4 pb-5 sm:px-5" style={{ borderTop: "1px solid var(--hairline)" }}>
                  <section aria-label="30 秒讲法" className="mt-4 rounded-lg p-4"
                    style={{ background: "var(--accent-tint)" }}>
                    <p className="eyebrow mb-1.5" style={{ color: "var(--accent-hover)" }}>30 秒讲法</p>
                    <p className="text-[15px] leading-[1.8] text-[var(--ink)]">{p.pitch30s}</p>
                  </section>
                  <div className="mt-5 space-y-4">
                    {([
                      ["背景", p.background],
                      ["你的职责", p.role],
                      ["难点", p.difficulty],
                      ["方案", p.solution],
                      ["结果", p.result],
                    ] as [string, string][]).map(([label, value]) => (
                      <div key={label}>
                        <h3 className="eyebrow mb-1">{label}</h3>
                        <p className="text-[15px] leading-[1.85] text-[var(--ink-muted)]">
                          <RichInline text={value} />
                        </p>
                      </div>
                    ))}
                  </div>
                  <h3 className="display-tight mb-3 mt-7 text-base">预判追问</h3>
                  <div className="space-y-4">
                    {p.followUps.map((f, fi) => (
                      <div key={f.q} className="flex gap-3">
                        <span className="mono mt-[3px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px]"
                          style={{ background: "var(--surface2)", color: "var(--ink-subtle)" }}>
                          {fi + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-[15px] font-medium leading-relaxed">{f.q}</p>
                          <p className="mt-1 text-[15px] leading-[1.8] text-[var(--ink-muted)]">
                            <RichInline text={f.a} />
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-6 text-sm leading-relaxed text-[var(--ink-subtle)]">
                    能回答的真题：{p.relatedQuestions}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {p.sources.map((src) => (
                      <a key={src.slug} href={postUrl(src.slug)} target="_blank" rel="noreferrer"
                        className="badge" style={{ color: "var(--accent-hover)", padding: "4px 10px" }}>
                        原文：{src.title} ↗
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
      <p className="mt-5 text-sm leading-relaxed text-[var(--ink-subtle)]">
        其余项目 / 故障类文章（工程模式、Wi-Fi 键盘、禁用最近任务、闹钟系列等）在附录文章索引里，
        按「项目/故障」筛选可看全部。
      </p>
    </div>
  );
}

/* ---------- 面试模拟 ---------- */

type MockRecord = State["mockRecords"][number];

function Mock({ records, loadError, token, canEdit, loggedIn, mirror, onLogin, onRetry }: {
  records: MockRecord[];
  loadError: boolean;
  token: string;
  canEdit: boolean;
  loggedIn: boolean;
  mirror?: boolean;
  onLogin: () => void;
  onRetry: () => void;
}) {
  const queryClient = useQueryClient();
  const [date, setDate] = useState(todayStr());
  const [sessionType, setSessionType] = useState(MOCK_PLAN.sessions[0]?.type ?? "基础场");
  const [score, setScore] = useState("");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const add = useMutation({
    mutationFn: () =>
      api.addMockRecord({
        token: token || undefined,
        date,
        sessionType,
        score: score.trim() === "" ? null : Number(score),
        notes: notes.trim(),
        today: todayStr(),
      }),
    onSuccess: () => {
      setScore("");
      setNotes("");
      setFormError("");
      invalidate();
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : "保存失败，请重试"),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteMockRecord({ token: token || undefined, id }),
    onSettled: invalidate,
  });

  const scored = records.filter((r) => r.score !== null);
  const avg = scored.length
    ? Math.round(scored.reduce((sum, r) => sum + (r.score ?? 0), 0) / scored.length)
    : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFormError("请填写日期");
      return;
    }
    if (score.trim() !== "" && (Number.isNaN(Number(score)) || Number(score) < 0 || Number(score) > 100)) {
      setFormError("得分填 0–100 的数字，或留空");
      return;
    }
    add.mutate();
  };

  return (
    <div className="fade-in">
      <PageTitle eyebrow="每周 2–3 场 · 每场 30–45 分钟" title="面试模拟" />

      <section aria-label="模拟计划" className="panel space-y-2.5 p-5 text-[15px] leading-[1.8]">
        {([
          ["形式", MOCK_PLAN.form],
          ["题源", MOCK_PLAN.source],
          ["流程", MOCK_PLAN.flow],
          ["联动", MOCK_PLAN.linkage],
        ] as [string, string][]).map(([label, value]) => (
          <p key={label} className="text-[var(--ink-muted)]">
            <span className="font-medium text-[var(--ink)]">{label}：</span>
            {value}
          </p>
        ))}
      </section>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {MOCK_PLAN.sessions.map((s) => (
          <div key={s.type} className="panel spot reveal p-4">
            <p className="text-[15px] font-medium">{s.type}</p>
            <p className="mt-1 text-sm leading-relaxed text-[var(--ink-subtle)]">{s.desc}</p>
          </div>
        ))}
      </div>

      <h2 className="display-tight mb-3 mt-10 text-lg">
        模拟记录
        {records.length > 0 && (
          <span className="ml-2 text-sm font-normal text-[var(--ink-subtle)]">
            共 {records.length} 场{avg !== null ? ` · 平均分 ${avg}` : ""}
          </span>
        )}
      </h2>

      {loadError && (
        <p className="mb-3 text-sm text-[var(--ink-subtle)]">
          记录加载失败。
          <button type="button" onClick={onRetry} className="ml-2 font-medium" style={{ color: "var(--accent-hover)" }}>
            重试
          </button>
        </p>
      )}

      {!canEdit && (
        <div className="panel flex flex-wrap items-center gap-3 p-4">
          <p className="min-w-[220px] flex-1 text-sm text-[var(--ink-subtle)]">
            登录后可以记录自己的模拟面试（得分、复盘要点），跟账号同步，也会出现在个人中心。
          </p>
          <button type="button" onClick={onLogin} className="btn-primary shrink-0 px-5">
            登录 / 注册
          </button>
        </div>
      )}
      {canEdit && loggedIn && (
        <p className="mb-3 text-sm text-[var(--ink-subtle)]">
          这是你的模拟记录，跟账号同步，个人中心也能看到。
        </p>
      )}
      {canEdit && (
      <form onSubmit={submit} className="panel space-y-3 p-4 sm:p-5">
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">日期</span>
            <input type="date" aria-label="模拟日期" value={date}
              onChange={(e) => setDate(e.target.value)} className="input w-full" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">场次类型</span>
            <select aria-label="场次类型" value={sessionType}
              onChange={(e) => setSessionType(e.target.value)} className="input w-full">
              {MOCK_PLAN.sessions.map((s) => (
                <option key={s.type} value={s.type}>{s.type}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">得分（0–100，可留空）</span>
          <input {...FIELDS.addMockRecord.score} inputMode="numeric" aria-label="得分" value={score}
            onChange={(e) => setScore(e.target.value)} placeholder="例如 72" className="input w-full" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">复盘要点</span>
          <textarea {...FIELDS.addMockRecord.notes} aria-label="复盘要点" value={notes}
            onChange={(e) => setNotes(e.target.value)} rows={3}
            placeholder="答错的题、卡壳的地方、下次重点练什么…" className="input w-full" />
        </label>
        {formError && (
          <p role="alert" className="text-sm font-medium" style={{ color: "var(--danger)" }}>{formError}</p>
        )}
        <button type="submit" disabled={add.isPending} className="btn-primary w-full py-3">
          {add.isPending ? "保存中…" : "保存这场模拟"}
        </button>
      </form>
      )}

      <div className="mt-2">
        {records.length === 0 && !loadError && (
          <p className="py-10 text-center text-sm text-[var(--ink-subtle)]">
            还没有模拟记录。学完一个模块，来一场模拟吧。
          </p>
        )}
        {records.map((r) => (
          <article key={r.id} className="px-2 py-3.5" style={{ borderBottom: "1px solid var(--hairline)" }}>
            <div className="flex items-center gap-2.5">
              <span className="mono text-sm text-[var(--ink-subtle)]">{r.date}</span>
              <span className="badge">{r.sessionType}</span>
              {r.score !== null && (
                <span className="mono ml-auto text-lg font-semibold"
                  style={{ color: r.score >= 80 ? "var(--success)" : r.score >= 60 ? "var(--ink)" : "var(--danger)" }}>
                  {r.score} 分
                </span>
              )}
              {canEdit && (
              <button type="button" aria-label={`删除 ${r.date} 的${r.sessionType}记录`}
                onClick={() => remove.mutate(r.id)}
                className={`min-h-0 rounded-md px-2 py-1 text-sm text-[var(--ink-tertiary)] ${r.score !== null ? "" : "ml-auto"}`}>
                删除
              </button>
              )}
            </div>
            {r.notes && (
              <p className="mt-1.5 whitespace-pre-wrap text-[15px] leading-[1.8] text-[var(--ink-muted)]">{r.notes}</p>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}

/* ---------- 附录与速查 ---------- */

function Appendix({ progress, onToggleWeekly, onResetWeekly }: {
  progress: Progress;
  onToggleWeekly: (i: number) => void;
  onResetWeekly: () => void;
}) {
  const weeklyDone = WEEKLY_CHECKLIST.filter((_, i) => progress[`weekly-${i}`]).length;
  return (
    <div className="fade-in space-y-12">
      <section aria-label="每周检查清单">
        <PageTitle eyebrow="附录" title="每周检查清单"
          desc={`本周已完成 ${weeklyDone}/${WEEKLY_CHECKLIST.length} 项。`} />
        <div>
          {WEEKLY_CHECKLIST.map((item, i) => {
            const done = !!progress[`weekly-${i}`];
            return (
              <div key={item} className="row-hover flex items-center gap-3 rounded-lg px-2 py-1"
                style={{ borderBottom: "1px solid var(--hairline)" }}>
                <CheckCircle done={done} label={item} onClick={() => onToggleWeekly(i)} />
                <button type="button" onClick={() => onToggleWeekly(i)}
                  className="flex-1 py-2.5 text-left text-[15px] leading-relaxed"
                  style={{ color: done ? "var(--ink-subtle)" : "var(--ink)", textDecoration: done ? "line-through" : "none" }}>
                  {item}
                </button>
              </div>
            );
          })}
        </div>
        {weeklyDone > 0 && (
          <button type="button" onClick={onResetWeekly} className="btn-secondary mt-4 w-full py-2.5">
            新的一周，重置清单
          </button>
        )}
      </section>

      <section aria-label="对比表">
        <h2 className="display-tight mb-1 text-xl">对比表</h2>
        <p className="mb-4 text-sm text-[var(--ink-subtle)]">精简版速查：面试最爱问的「区别」题，一张表说清。</p>
        <div className="space-y-4">
          {COMPARE_TABLES.map((t) => (
            <div key={t.title} className="panel reveal overflow-hidden">
              <h3 className="px-4 py-3 text-[15px] font-medium" style={{ borderBottom: "1px solid var(--hairline)" }}>
                {t.title}
              </h3>
              <table className="w-full table-fixed text-sm">
                <thead>
                  <tr style={{ background: "var(--surface2)" }}>
                    {t.headers.map((h, i) => (
                      <th key={i} className="px-3 py-2 text-left font-medium text-[var(--ink-muted)]">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {t.rows.map((row, ri) => (
                    <tr key={ri} style={{ borderTop: "1px solid var(--hairline)" }}>
                      {row.map((cell, ci) => (
                        <td key={ci}
                          className="break-words px-3 py-2 align-top leading-relaxed"
                          style={{ color: ci === 0 ? "var(--ink)" : "var(--ink-muted)", fontWeight: ci === 0 ? 500 : 400 }}>
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </section>

      <section aria-label="排查速查">
        <h2 className="display-tight mb-4 text-xl">排查速查</h2>
        <div className="space-y-3">
          {QUICK_REFS.map((r) => (
            <div key={r.title} className="panel spot reveal p-4 sm:p-5">
              <h3 className="mb-3 text-[15px] font-medium">{r.title}</h3>
              <ol className="space-y-2.5">
                {r.steps.map((s, i) => (
                  <li key={s} className="flex gap-3 text-[15px] leading-relaxed text-[var(--ink-muted)]">
                    <span className="mono mt-[3px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px]"
                      style={{ background: "var(--surface2)", color: "var(--ink-subtle)" }}>
                      {i + 1}
                    </span>
                    <span><RichInline text={s} /></span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </section>

      <section aria-label="源码地图">
        <h2 className="display-tight mb-2 text-xl">源码地图</h2>
        <div>
          {SOURCE_MAP.map((s) => (
            <div key={s.area} className="flex flex-col gap-0.5 px-2 py-2.5 sm:flex-row sm:items-baseline sm:gap-4"
              style={{ borderBottom: "1px solid var(--hairline)" }}>
              <p className="w-36 shrink-0 text-[15px] font-medium">{s.area}</p>
              <p className="mono break-all text-[13px] text-[var(--ink-subtle)]">{s.path}</p>
            </div>
          ))}
        </div>
      </section>

      <ArticleIndex />

      <section aria-label="附录索引" className="pb-4">
        <h2 className="display-tight mb-3 text-xl">去哪找什么</h2>
        <ul className="space-y-2 text-[15px] leading-relaxed text-[var(--ink-muted)]">
          <li>· 77 道真题 → 「真题题库」，按场次 / 模块筛选，标注失分点。</li>
          <li>· 项目经验 → 「项目经验库」，{PROJECTS.length} 张真实项目卡。</li>
          <li>· AOSP 01–25 系列 → 挂在对应模块页底部的「深入阅读」。</li>
          <li>· 背诵自测 → 顶部切「精简版」，知识点变成闪卡连续刷。</li>
        </ul>
      </section>
    </div>
  );
}

const CATEGORY_LABEL: Record<string, string> = {
  project: "项目/故障",
  interview: "面试整理",
  series: "AOSP 系列",
  basic: "基础笔记",
};

function ArticleIndex() {
  const [cat, setCat] = useState<string>("basic");
  const [kw, setKw] = useState("");
  const list = POSTS.filter(
    (post) =>
      (cat === "all" || kw.trim() !== "" || post.category === cat) &&
      (kw.trim() === "" ||
        post.title.toLowerCase().includes(kw.trim().toLowerCase()) ||
        post.tags.some((t) => t.toLowerCase().includes(kw.trim().toLowerCase()))),
  );
  return (
    <section aria-label="文章索引">
      <h2 className="display-tight text-xl">笔记文章索引（{POSTS.length} 篇）</h2>
      <p className="mb-4 mt-1 text-sm text-[var(--ink-subtle)]">
        Ra Android Notes 全站索引，默认显示基础类，可切换分类或搜索。
      </p>
      <input aria-label="搜索文章" value={kw} onChange={(e) => setKw(e.target.value)}
        placeholder="搜索文章标题或标签…" className="input w-full" />
      <div className="mt-3">
        <FilterPills
          label="文章分类"
          value={cat}
          onChange={setCat}
          options={["basic", "project", "interview", "series", "all"].map((c) => ({
            value: c,
            label: `${c === "all" ? "全部" : CATEGORY_LABEL[c]}（${
              c === "all" ? POSTS.length : POSTS.filter((post) => post.category === c).length
            }）`,
          }))}
        />
      </div>
      <div className="mt-2">
        {list.map((post) => (
          <a key={post.slug} href={postUrl(post.slug)} target="_blank" rel="noreferrer"
            className="row-hover block rounded-lg px-2 py-3"
            style={{ borderBottom: "1px solid var(--hairline)" }}>
            <span className="block text-xs text-[var(--ink-subtle)]">
              {post.date} · {CATEGORY_LABEL[post.category]}
              {post.moduleId ? ` · 模块 ${post.moduleId} ${moduleTitle(post.moduleId)}` : ""}
              {post.tags.length > 0 ? ` · ${post.tags.join(" / ")}` : ""}
            </span>
            <span className="mt-0.5 block text-[15px] font-medium leading-relaxed">{post.title} ↗</span>
            {post.summary && (
              <span className="mt-0.5 line-clamp-2 block text-sm leading-relaxed text-[var(--ink-subtle)]">
                {post.summary}
              </span>
            )}
          </a>
        ))}
        {list.length === 0 && (
          <p className="py-10 text-center text-sm text-[var(--ink-subtle)]">没有匹配的文章。</p>
        )}
      </div>
    </section>
  );
}
