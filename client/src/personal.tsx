import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import {
  AVATAR_PRESETS, AvatarBadge, BlogTitle, displayName, fmtDate, type BlogUser,
} from "./blog";

const FIELDS = actionFields<typeof Actions>();

/* ---------- 日期 / 打卡 ---------- */
export function todayStr(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function shiftDate(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return todayStr(d);
}
/** 连续打卡天数：今天已打从今天算，今天没打但昨天打了从昨天算（还没断）。 */
export function streakOf(checkins: string[]): number {
  const set = new Set(checkins);
  let cursor = todayStr();
  if (!set.has(cursor)) cursor = shiftDate(cursor, -1);
  let streak = 0;
  while (set.has(cursor)) {
    streak += 1;
    cursor = shiftDate(cursor, -1);
  }
  return streak;
}

function SectionTitle({ id, title, count, action }: {
  id: string; title: string; count?: number; action?: ReactNode;
}) {
  return (
    <div id={id} className="mb-3 mt-10 flex scroll-mt-20 items-baseline gap-2">
      <h2 className="display-tight text-lg">
        <span className="mono mr-2 text-sm" style={{ color: "var(--accent)" }}>&gt;</span>
        {title}
        {count !== undefined && (
          <span className="ml-2 text-sm font-normal text-[var(--ink-subtle)]">{count}</span>
        )}
      </h2>
      {action && <span className="ml-auto">{action}</span>}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="panel px-4 py-8 text-center text-sm text-[var(--ink-subtle)]">{text}</p>;
}

/* ---------- 知识点私人笔记 ---------- */
export function NoteEditor({ token, kpKey, moduleId, initialBody, user, onLogin, mirror }: {
  token: string;
  mirror?: boolean;
  kpKey: string;
  moduleId: number;
  initialBody: string;
  user: BlogUser | null;
  onLogin: () => void;
}) {
  const queryClient = useQueryClient();
  const [body, setBody] = useState(initialBody);
  const [msg, setMsg] = useState("");
  const save = useMutation({
    mutationFn: (value: string) =>
      api.saveNote({ token, kpKey, moduleId, body: value, today: todayStr() }),
    onSuccess: (_data, value) => {
      setMsg(value.trim() ? "笔记已保存，只有你能看到。" : "笔记已删除。");
      if (!value.trim()) setBody("");
      queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "保存失败，请重试"),
  });

  if (!user) {
    return (
      <section aria-label="私人笔记" className="panel mt-10 flex flex-wrap items-center gap-3 p-4">
        <p className="min-w-[200px] flex-1 text-sm text-[var(--ink-subtle)]">
          {mirror
            ? "登录本机账号后可以给这个知识点写私人笔记（只有你能看到），还能用错题本和打卡，数据保存在这台设备。"
            : "登录后可以给这个知识点写私人笔记（只有你能看到），还能用错题本和打卡，全部跟账号同步。"}
        </p>
        <button type="button" onClick={onLogin} className="btn-primary shrink-0 px-5">登录 / 注册</button>
      </section>
    );
  }
  const dirty = body !== initialBody;
  return (
    <section aria-label="私人笔记" className="panel spot mt-10 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="display-tight text-base">我的笔记</h2>
        <span className="badge">仅自己可见</span>
        <span className="mono ml-auto text-xs text-[var(--ink-tertiary)]">{body.length}/5000</span>
      </div>
      <textarea {...FIELDS.saveNote.body} aria-label="知识点私人笔记" value={body}
        onChange={(e) => { setBody(e.target.value); setMsg(""); }} rows={4}
        placeholder="用自己的话复述一遍、记下易错点、面试时打算怎么讲…"
        className="input mt-3 w-full" />
      {msg && <p className="mt-2 text-sm text-[var(--ink-muted)]" role="status">{msg}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={!dirty || save.isPending}
          onClick={() => save.mutate(body)} className="btn-primary px-5 disabled:opacity-50">
          {save.isPending ? "保存中…" : "保存笔记"}
        </button>
        {initialBody && (
          <button type="button" disabled={save.isPending}
            onClick={() => save.mutate("")} className="btn-secondary"
            style={{ color: "var(--danger)" }}>
            删除笔记
          </button>
        )}
      </div>
    </section>
  );
}

/* ---------- 个人中心 ---------- */
export interface FavoriteItem { key: string; label: string; sub: string }
export interface WrongItem {
  key: string; moduleId: number; wrongCount: number; lastWrongAt: string;
  question: string; answer: string; keywords: string; sub: string; onOpen: () => void;
}
export interface NoteItem {
  kpKey: string; moduleId: number; body: string; updatedAt: string;
  question: string; sub: string; onOpen: () => void;
}
export interface HistoryItem {
  itemKey: string; kind: string; title: string; sub: string; updatedAt: string;
  onOpen: () => void;
}
export interface ModuleProgress { id: number; title: string; done: number; total: number; pct: number }
export interface MockItem {
  id: number; date: string; sessionType: string; score: number | null; notes: string;
}

export function PersonalCenter({ user, token, favorites, onOpenFavorite, doneKp, totalKp, pct,
  modules, onModule, notes, wrong, history, checkins, mockRecords, onGoMock, onLogout, mirror }: {
  user: BlogUser;
  token: string;
  mirror?: boolean;
  favorites: FavoriteItem[];
  onOpenFavorite: (key: string) => void;
  doneKp: number;
  totalKp: number;
  pct: number;
  modules: ModuleProgress[];
  onModule: (id: number) => void;
  notes: NoteItem[];
  wrong: WrongItem[];
  history: HistoryItem[];
  checkins: string[];
  mockRecords: MockItem[];
  onGoMock: () => void;
  onLogout: () => void;
}) {
  const queryClient = useQueryClient();
  const streak = streakOf(checkins);
  const checkedToday = checkins.includes(todayStr());
  const [editingProfile, setEditingProfile] = useState(false);
  const [nickname, setNickname] = useState(user.nickname);
  const [avatar, setAvatar] = useState(user.avatar);
  const [profileMsg, setProfileMsg] = useState("");
  const [showAllModules, setShowAllModules] = useState(false);
  const [revealedWrong, setRevealedWrong] = useState<string | null>(null);

  const invalidateState = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const saveProfile = useMutation({
    mutationFn: () => api.updateProfile({ token, nickname: nickname.trim(), avatar }),
    onSuccess: () => {
      setEditingProfile(false);
      setProfileMsg("资料已更新。");
      queryClient.invalidateQueries({ queryKey: ["blog"] });
    },
    onError: (e) => setProfileMsg(e instanceof Error ? e.message : "保存失败"),
  });
  const checkIn = useMutation({
    mutationFn: () => api.checkIn({ token, date: todayStr() }),
    onSuccess: invalidateState,
  });
  const mastered = useMutation({
    mutationFn: (kpKey: string) => api.markMastered({ token, kpKey }),
    onSuccess: invalidateState,
  });

  const scored = mockRecords.filter((r) => r.score !== null);
  const avgScore = scored.length
    ? Math.round(scored.reduce((sum, r) => sum + (r.score ?? 0), 0) / scored.length)
    : null;
  const startedModules = modules.filter((m) => m.done > 0);
  const shownModules = showAllModules ? modules : startedModules;
  const last14 = Array.from({ length: 14 }, (_, i) => shiftDate(todayStr(), i - 13));
  const checkinSet = new Set(checkins);

  const stats: { label: string; value: string; target: string }[] = [
    { label: "连续打卡", value: `${streak} 天`, target: "me-checkin" },
    { label: "已学知识点", value: `${doneKp}/${totalKp}`, target: "me-progress" },
    { label: "错题本", value: `${wrong.length} 题`, target: "me-wrong" },
    { label: "私人笔记", value: `${notes.length} 条`, target: "me-notes" },
    { label: "收藏", value: `${favorites.length}`, target: "me-favorites" },
    { label: "模拟面试", value: `${mockRecords.length} 场`, target: "me-mock" },
  ];

  return (
    <div className="fade-in mx-auto max-w-[820px]">
      <BlogTitle eyebrow="个人中心" title={displayName(user)}
        desc={mirror
          ? user.role === "admin"
            ? "本机管理员：可增删改这台设备上的文章与知识点、管理本机用户。修改不会自动发布到线上，要上线请到主站。"
            : "你的收藏、进度、笔记、错题本、打卡和模拟记录都保存在这台设备，与主站账号不互通。"
          : user.role === "admin"
            ? "管理员 · 最高权限：可增删改文章与知识点、管理注册用户。下面是你的学习数据，全部跟账号同步。"
            : "你的收藏、进度、笔记、错题本、打卡和模拟记录都在这里，全部跟账号同步，换设备登录还在。"} />

      {/* 资料卡 */}
      <section aria-label="我的资料" className="panel spot relative overflow-hidden p-5 sm:p-6"
        style={{ borderRadius: 16 }}>
        <div className="orb" aria-hidden="true"
          style={{ width: 200, height: 200, top: -90, right: -50, background: "var(--glow-magenta)", opacity: 0.35 }} />
        <div className="relative z-10 flex flex-wrap items-center gap-4">
          <AvatarBadge avatar={editingProfile ? avatar : user.avatar}
            nickname={editingProfile ? nickname : user.nickname}
            username={user.username} size={64} />
          <div className="min-w-[180px] flex-1">
            <p className="display-tight text-xl">{displayName(user)}</p>
            <p className="mono mt-1 text-[13px] text-[var(--ink-subtle)]">
              @{user.username} · {mirror && user.role === "admin" ? "本机管理员" : user.role === "admin" ? "管理员" : "普通用户"}
            </p>
            {user.email && (
              <p className="mt-1 break-all text-[13px] text-[var(--ink-subtle)]">
                {user.email} · {mirror ? "本机账号（邮箱未验证）" : user.emailVerified ? "邮箱已验证" : "邮箱未验证"}
              </p>
            )}
            <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
              {streak > 0 ? `已连续学习 ${streak} 天` : "今天还没打卡，学一个知识点就自动打卡"}
              {checkins.length > 0 ? ` · 累计打卡 ${checkins.length} 天` : ""}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button type="button" className="btn-secondary"
              onClick={() => {
                setNickname(user.nickname);
                setAvatar(user.avatar);
                setEditingProfile(!editingProfile);
              }}>
              {editingProfile ? "取消编辑" : "编辑资料"}
            </button>
            <button type="button" className="btn-secondary" onClick={onLogout}>退出登录</button>
          </div>
        </div>
        {profileMsg && !editingProfile && (
          <p className="relative z-10 mt-3 text-sm text-[var(--ink-muted)]" role="status">{profileMsg}</p>
        )}
        {editingProfile && (
          <form className="relative z-10 mt-5 space-y-4" onSubmit={(e: FormEvent) => {
            e.preventDefault();
            saveProfile.mutate();
          }}>
            <label className="block max-w-[320px]">
              <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">
                昵称（留空显示用户名）
              </span>
              <input {...FIELDS.updateProfile.nickname} aria-label="昵称" value={nickname}
                onChange={(e) => setNickname(e.target.value)} placeholder={user.username}
                className="input w-full" />
            </label>
            <div>
              <p className="mb-2 text-xs font-medium text-[var(--ink-subtle)]">头像</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="选择头像">
                <button type="button" aria-pressed={avatar === ""} aria-label="头像：昵称首字"
                  onClick={() => setAvatar("")}
                  className="rounded-full p-0.5"
                  style={avatar === "" ? { boxShadow: "0 0 0 2px var(--accent), 0 0 14px var(--glow-cyan)" } : undefined}>
                  <AvatarBadge avatar="" nickname={nickname} username={user.username} size={44} />
                </button>
                {AVATAR_PRESETS.map((p) => (
                  <button key={p.id} type="button" aria-pressed={avatar === p.id}
                    aria-label={`头像 ${p.emoji}`} onClick={() => setAvatar(p.id)}
                    className="rounded-full p-0.5"
                    style={avatar === p.id ? { boxShadow: "0 0 0 2px var(--accent), 0 0 14px var(--glow-cyan)" } : undefined}>
                    <AvatarBadge avatar={p.id} nickname="" username={user.username} size={44} />
                  </button>
                ))}
              </div>
            </div>
            {profileMsg && <p className="text-sm" style={{ color: "var(--danger)" }}>{profileMsg}</p>}
            <button type="submit" disabled={saveProfile.isPending} className="btn-primary px-6">
              {saveProfile.isPending ? "保存中…" : "保存资料"}
            </button>
          </form>
        )}
      </section>

      {/* 数据概览 */}
      <div className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-6">
        {stats.map((s) => (
          <button key={s.label} type="button"
            onClick={() => document.getElementById(s.target)?.scrollIntoView({ behavior: "smooth" })}
            className="panel spot px-2 py-3.5 text-center">
            <span className="mono neon-text block text-lg font-bold leading-none">{s.value}</span>
            <span className="mt-1.5 block text-xs text-[var(--ink-subtle)]">{s.label}</span>
          </button>
        ))}
      </div>

      {/* 打卡 */}
      <SectionTitle id="me-checkin" title="学习打卡" />
      <section aria-label="学习打卡" className="panel spot p-5">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <p className="mono neon-text text-4xl font-bold leading-none">
              {streak}<span className="ml-1 text-base">天</span>
            </p>
            <p className="mt-1.5 text-xs text-[var(--ink-subtle)]">
              连续打卡 · 累计 {checkins.length} 天
            </p>
          </div>
          <div className="min-w-[220px] flex-1">
            <div className="flex items-end gap-1.5" aria-label="最近 14 天打卡情况">
              {last14.map((date) => {
                const done = checkinSet.has(date);
                const isToday = date === todayStr();
                return (
                  <span key={date} title={`${date}${done ? " 已打卡" : ""}`}
                    className="flex flex-1 flex-col items-center gap-1">
                    <span className="block w-full rounded-full"
                      style={{
                        height: done ? 26 : 12,
                        background: done
                          ? "linear-gradient(180deg, var(--accent), var(--accent2))"
                          : "var(--surface3)",
                        boxShadow: done ? "0 0 10px -2px var(--glow-cyan)" : "none",
                        outline: isToday ? "1px solid var(--accent-hover)" : "none",
                        outlineOffset: 2,
                      }} />
                    <span className="mono text-[10px] text-[var(--ink-tertiary)]">
                      {Number(date.slice(8))}
                    </span>
                  </span>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-[var(--ink-tertiary)]">
              学知识点、写笔记、刷错题都会自动打卡，也可以手动打。
            </p>
          </div>
          <button type="button" disabled={checkedToday || checkIn.isPending}
            onClick={() => checkIn.mutate()}
            className={checkedToday ? "btn-secondary shrink-0" : "btn-primary shrink-0 px-5"}>
            {checkedToday ? "今日已打卡 ✓" : checkIn.isPending ? "打卡中…" : "今日打卡"}
          </button>
        </div>
      </section>

      {/* 最近阅读 / 继续学习 */}
      <SectionTitle id="me-history" title="最近阅读" count={history.length} />
      {history.length === 0 ? (
        <Empty text="还没有阅读记录。打开任意文章或知识点，这里就会记住，首页也能一键续上。" />
      ) : (
        <div>
          {history.slice(0, 10).map((h) => (
            <button key={h.itemKey} type="button" onClick={h.onOpen}
              className="row-hover block w-full rounded-lg px-2 py-3 text-left"
              style={{ borderBottom: "1px solid var(--hairline)" }}>
              <span className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-subtle)]">
                <span className="badge">{h.kind === "article" ? "文章" : "知识点"}</span>
                <span>{h.sub}</span>
                <span className="mono ml-auto">{fmtDate(h.updatedAt)}</span>
              </span>
              <span className="mt-1 block text-[15px] font-medium leading-relaxed">{h.title}</span>
            </button>
          ))}
        </div>
      )}

      {/* 我的进度 */}
      <SectionTitle id="me-progress" title="我的进度"
        action={<span className="mono text-sm text-[var(--ink-subtle)]">{doneKp}/{totalKp} · {pct}%</span>} />
      <div className="panel spot p-5">
        <div className="overflow-hidden rounded-full" style={{ height: 6, background: "var(--surface3)" }}
          role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
          aria-label="专栏总进度">
          <div className={`progress-fill h-full rounded-full ${pct >= 100 ? "done" : ""}`}
            style={{ width: `${pct}%` }} />
        </div>
        {startedModules.length === 0 && !showAllModules ? (
          <p className="mt-4 text-sm text-[var(--ink-subtle)]">
            {mirror ? "还没开始学。进度保存在这台设备。" : "还没开始学。进度跟账号走，换设备登录还在。"}
          </p>
        ) : (
          <div className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {shownModules.map((m) => (
              <button key={m.id} type="button" onClick={() => onModule(m.id)}
                className="row-hover rounded-lg px-2 py-1.5 text-left"
                aria-label={`模块 ${m.id} ${m.title}，已学 ${m.done}/${m.total}`}>
                <span className="flex items-baseline gap-2 text-sm">
                  <span className="mono shrink-0 text-xs text-[var(--ink-tertiary)]">
                    {String(m.id).padStart(2, "0")}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{m.title}</span>
                  <span className="mono shrink-0 text-xs text-[var(--ink-subtle)]">
                    {m.done}/{m.total}
                  </span>
                </span>
                <span className="mt-1.5 block overflow-hidden rounded-full"
                  style={{ height: 4, background: "var(--surface3)" }}>
                  <span className={`progress-fill block h-full rounded-full ${m.pct >= 100 ? "done" : ""}`}
                    style={{ width: `${m.pct}%` }} />
                </span>
              </button>
            ))}
          </div>
        )}
        <button type="button" onClick={() => setShowAllModules(!showAllModules)}
          className="mt-4 text-sm font-medium" style={{ color: "var(--accent-hover)" }}>
          {showAllModules ? "收起，只看学过的模块" : `展开全部 ${modules.length} 个模块`}
        </button>
      </div>

      {/* 错题本 */}
      <SectionTitle id="me-wrong" title="错题本" count={wrong.length} />
      {wrong.length === 0 ? (
        <Empty text="错题本是空的。精简版闪卡或随机抽题时标记「没记住」，题目会自动进这里，反复复习到掌握为止。" />
      ) : (
        <div className="space-y-3">
          {wrong.map((w) => {
            const revealed = revealedWrong === w.key;
            return (
              <article key={w.key} className="panel spot p-4 sm:p-5">
                <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-subtle)]">
                  <span className="badge" style={{ color: "var(--danger)" }}>错 {w.wrongCount} 次</span>
                  <span>{w.sub}</span>
                  <span className="mono ml-auto">最近 {fmtDate(w.lastWrongAt)}</span>
                </p>
                <p className="mt-2 text-[16px] font-medium leading-relaxed">{w.question}</p>
                {revealed && (
                  <div className="fade-in mt-3 pt-3" style={{ borderTop: "1px solid var(--hairline)" }}>
                    {w.keywords && (
                      <p className="text-sm leading-relaxed">
                        <span className="font-medium" style={{ color: "var(--accent-hover)" }}>关键词：</span>
                        {w.keywords}
                      </p>
                    )}
                    <p className="mt-2 whitespace-pre-wrap text-[15px] leading-[1.85] text-[var(--ink-muted)]">
                      {w.answer}
                    </p>
                  </div>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" aria-expanded={revealed}
                    onClick={() => setRevealedWrong(revealed ? null : w.key)}
                    className="btn-secondary">
                    {revealed ? "收起答案" : "先默答，再看答案"}
                  </button>
                  <button type="button" onClick={w.onOpen} className="btn-secondary">
                    去知识点复习
                  </button>
                  <button type="button" disabled={mastered.isPending}
                    onClick={() => mastered.mutate(w.key)} className="btn-primary px-4">
                    已掌握，移出
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* 私人笔记 */}
      <SectionTitle id="me-notes" title="我的笔记" count={notes.length} />
      {notes.length === 0 ? (
        <Empty text="还没有笔记。在任意知识点页面底部写下你的理解，会集中出现在这里，只有你能看到。" />
      ) : (
        <div className="space-y-3">
          {notes.map((n) => (
            <article key={n.kpKey} className="panel spot p-4 sm:p-5">
              <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-subtle)]">
                <span className="badge">私人笔记</span>
                <span>{n.sub}</span>
                <span className="mono ml-auto">{fmtDate(n.updatedAt)} 更新</span>
              </p>
              <button type="button" onClick={n.onOpen}
                className="mt-2 block text-left text-[15px] font-medium leading-relaxed"
                style={{ color: "var(--accent-hover)" }}>
                {n.question} →
              </button>
              <p className="mt-2 whitespace-pre-wrap text-[15px] leading-[1.85] text-[var(--ink-muted)]">
                {n.body}
              </p>
            </article>
          ))}
        </div>
      )}

      {/* 收藏 */}
      <SectionTitle id="me-favorites" title="我的收藏" count={favorites.length} />
      {favorites.length === 0 ? (
        <Empty text="还没有收藏。在文章或知识点页面点「收藏」，就会出现在这里。" />
      ) : (
        <div>
          {favorites.map((f) => (
            <button key={f.key} type="button" onClick={() => onOpenFavorite(f.key)}
              className="row-hover block w-full rounded-lg px-2 py-3 text-left"
              style={{ borderBottom: "1px solid var(--hairline)" }}>
              <span className="block text-[15px] font-medium leading-relaxed">{f.label}</span>
              <span className="mt-0.5 block text-xs text-[var(--ink-subtle)]">{f.sub}</span>
            </button>
          ))}
        </div>
      )}

      {/* 模拟面试记录 */}
      <SectionTitle id="me-mock" title="我的模拟面试记录" count={mockRecords.length}
        action={
          <button type="button" onClick={onGoMock} className="min-h-0 text-sm font-medium"
            style={{ color: "var(--accent-hover)" }}>
            去记录一场 →
          </button>
        } />
      {mockRecords.length === 0 ? (
        <Empty text="还没有模拟记录。学完一个模块，来一场模拟面试，把得分和复盘记下来。" />
      ) : (
        <>
          {avgScore !== null && (
            <p className="mb-2 text-sm text-[var(--ink-subtle)]">
              共 {mockRecords.length} 场 · 平均分 <span className="mono font-semibold text-[var(--ink)]">{avgScore}</span>
            </p>
          )}
          <div>
            {mockRecords.slice(0, 8).map((r) => (
              <article key={r.id} className="px-2 py-3" style={{ borderBottom: "1px solid var(--hairline)" }}>
                <p className="flex items-center gap-2.5">
                  <span className="mono text-sm text-[var(--ink-subtle)]">{r.date}</span>
                  <span className="badge">{r.sessionType}</span>
                  {r.score !== null && (
                    <span className="mono ml-auto text-lg font-semibold"
                      style={{ color: r.score >= 80 ? "var(--success)" : r.score >= 60 ? "var(--ink)" : "var(--danger)" }}>
                      {r.score} 分
                    </span>
                  )}
                </p>
                {r.notes && (
                  <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-sm leading-[1.8] text-[var(--ink-muted)]">
                    {r.notes}
                  </p>
                )}
              </article>
            ))}
          </div>
        </>
      )}

      <AccountSettings user={user} token={token} mirror={mirror} />
    </div>
  );
}

/* ---------- 账号设置：改密码 + 管理员用户管理 ---------- */
function AccountSettings({ user, token, mirror }: {
  user: BlogUser; token: string; mirror?: boolean;
}) {
  const queryClient = useQueryClient();
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwMsg, setPwMsg] = useState("");
  const [resetPw, setResetPw] = useState<Record<number, string>>({});
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryMsg, setRecoveryMsg] = useState("");

  const changePw = useMutation({
    mutationFn: () => api.changePassword({ token, oldPassword, newPassword }),
    onSuccess: () => {
      setOldPassword("");
      setNewPassword("");
      setPwMsg(mirror
        ? "本机密码已修改，其他本机登录已失效。"
        : "密码已修改，其他设备上的登录已失效。");
    },
    onError: (e) => setPwMsg(e instanceof Error ? e.message : "修改失败"),
  });
  const regenerateRecovery = useMutation({
    mutationFn: () => api.regenerateRecoveryCode({ token, password: recoveryPassword }),
    onSuccess: (data) => {
      setRecoveryPassword("");
      setRecoveryCode(data.recoveryCode);
      setRecoveryMsg(data.message);
    },
    onError: (e) => setRecoveryMsg(e instanceof Error ? e.message : "生成失败"),
  });
  const users = useQuery({
    queryKey: ["users", token],
    queryFn: () => api.listUsers({ token }),
    enabled: user.role === "admin",
  });
  const manage = useMutation({
    mutationFn: (args: { userId: number; action: "disable" | "enable" | "resetPassword"; newPassword?: string }) =>
      api.adminManageUser({ token, ...args }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      setPwMsg("已处理。");
    },
    onError: (e) => setPwMsg(e instanceof Error ? e.message : "操作失败"),
  });

  return (
    <>
      <SectionTitle id="me-settings" title="账号设置" />
      <form className="panel space-y-3 p-5" onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (
          newPassword.length < 8 || newPassword.length > 72 ||
          !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)
        ) { setPwMsg("新密码需 8–72 位，并同时包含字母和数字"); return; }
        changePw.mutate();
      }}>
        <p className="text-sm font-medium">修改密码</p>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">旧密码</span>
          <input {...FIELDS.changePassword.oldPassword} aria-label="旧密码" type="password"
            autoComplete="current-password" value={oldPassword}
            onChange={(e) => setOldPassword(e.target.value)} className="input w-full" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">新密码（8–72 位，字母+数字）</span>
          <input {...FIELDS.changePassword.newPassword} aria-label="新密码" type="password"
            autoComplete="new-password" value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)} className="input w-full" />
        </label>
        {pwMsg && <p className="text-sm text-[var(--ink-muted)]" role="status">{pwMsg}</p>}
        <button type="submit" disabled={changePw.isPending} className="btn-primary w-full py-2.5">
          {changePw.isPending ? "修改中…" : "修改密码"}
        </button>
      </form>

      {mirror && (
        <>
          <SectionTitle id="me-recovery" title="恢复码" />
          <form className="panel space-y-3 p-5" onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!recoveryPassword) { setRecoveryMsg("请输入当前密码"); return; }
            regenerateRecovery.mutate();
          }}>
            <p className="text-sm leading-relaxed text-[var(--ink-muted)]">
              本机账号没有服务器发邮件。忘记密码时用恢复码重置；重新生成后旧恢复码立即作废，新恢复码只显示一次。
            </p>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">当前密码</span>
              <input {...FIELDS.regenerateRecoveryCode.password} aria-label="当前密码"
                type="password" autoComplete="current-password" value={recoveryPassword}
                onChange={(e) => setRecoveryPassword(e.target.value)} className="input w-full" />
            </label>
            {recoveryCode && (
              <p className="mono break-all rounded-xl p-4 text-center text-base font-bold"
                style={{ background: "var(--surface2)", border: "1px solid var(--hairline-strong)", color: "var(--accent-hover)" }}>
                {recoveryCode}
              </p>
            )}
            {recoveryMsg && <p className="text-sm text-[var(--ink-muted)]" role="status">{recoveryMsg}</p>}
            <button type="submit" disabled={regenerateRecovery.isPending}
              className="btn-secondary w-full py-2.5">
              {regenerateRecovery.isPending ? "生成中…" : "重新生成恢复码"}
            </button>
          </form>
        </>
      )}

      {user.role === "admin" && <SecuritySettings token={token} mirror={mirror} />}

      {user.role === "admin" && (
        <>
          <SectionTitle id="me-users" title={mirror ? "本机用户管理" : "注册用户管理"} count={users.data?.users.length} />
          {users.isPending && <p className="text-sm text-[var(--ink-subtle)]">加载中…</p>}
          <div>
            {(users.data?.users ?? []).map((u) => (
              <div key={u.id} className="px-2 py-3" style={{ borderBottom: "1px solid var(--hairline)" }}>
                <div className="flex flex-wrap items-center gap-2.5">
                  <AvatarBadge avatar={u.avatar} nickname={u.nickname} username={u.username} size={32} />
                  <span className="text-[15px] font-medium">{displayName(u)}</span>
                  <span className="mono text-xs text-[var(--ink-tertiary)]">@{u.username}</span>
                  <span className="badge">{mirror && u.role === "admin" ? "本机管理员" : u.role === "admin" ? "管理员" : "普通用户"}</span>
                  {u.email && (
                    <span className="break-all text-xs text-[var(--ink-subtle)]">
                      {u.email} · {mirror ? "本机邮箱" : u.emailVerified ? "已验证" : "未验证"}
                    </span>
                  )}
                  {u.disabled && <span className="badge" style={{ color: "var(--danger)" }}>已禁用</span>}
                  <span className="mono text-xs text-[var(--ink-tertiary)]">{fmtDate(u.createdAt)} 注册</span>
                  {u.role !== "admin" && (
                    <button type="button" className="btn-secondary ml-auto"
                      onClick={() => manage.mutate({ userId: u.id, action: u.disabled ? "enable" : "disable" })}>
                      {u.disabled ? "启用" : "禁用"}
                    </button>
                  )}
                </div>
                {u.role !== "admin" && (
                  <div className="mt-2 flex gap-2">
                    <input {...FIELDS.adminManageUser.newPassword}
                      aria-label={`重置 ${u.username} 的密码`} type="text"
                      placeholder="重置为新密码（8–72 位，字母+数字）"
                      value={resetPw[u.id] ?? ""}
                      onChange={(e) => setResetPw({ ...resetPw, [u.id]: e.target.value })}
                      className="input flex-1" style={{ minHeight: 38, fontSize: 14 }} />
                    <button type="button" className="btn-secondary"
                      onClick={() => manage.mutate({
                        userId: u.id, action: "resetPassword", newPassword: resetPw[u.id] ?? "",
                      })}>
                      重置密码
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/* ---------- 管理员注册安全 / SMTP 发信 ---------- */
function SecuritySettings({ token, mirror }: { token: string; mirror?: boolean }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"email" | "open" | "closed">("email");
  const [difficulty, setDifficulty] = useState(16);
  const [msg, setMsg] = useState("");
  const [msgError, setMsgError] = useState(false);
  const showMsg = (text: string, error = false) => { setMsg(text); setMsgError(error); };
  const [host, setHost] = useState("");
  const [port, setPort] = useState(587);
  const [secure, setSecure] = useState(false);
  const [username, setUsername] = useState("");
  const [smtpPassword, setSmtpPassword] = useState("");
  const [from, setFrom] = useState("");
  const [fromName, setFromName] = useState("RA · RalpRong（芮傲）的博客");
  const [testTo, setTestTo] = useState("");

  const authConfig = useQuery({
    queryKey: ["auth-config", mirror ? "local" : "main"],
    queryFn: () => api.getAuthConfig({}),
  });
  const mailConfig = useQuery({
    queryKey: ["mail-config", token],
    queryFn: () => api.adminGetMailConfig({ token }),
    enabled: !mirror,
  });
  useEffect(() => {
    if (!authConfig.data) return;
    if (authConfig.data.mode === "open" || authConfig.data.mode === "closed") {
      setMode(authConfig.data.mode);
    } else {
      setMode("email");
    }
    setDifficulty(authConfig.data.powDifficulty);
  }, [authConfig.data]);
  useEffect(() => {
    if (!mailConfig.data) return;
    setHost(mailConfig.data.host);
    setPort(mailConfig.data.port || 587);
    setSecure(mailConfig.data.secure);
    setUsername(mailConfig.data.username);
    setFrom(mailConfig.data.from);
    setFromName(mailConfig.data.fromName || "RA · RalpRong（芮傲）的博客");
    if (mailConfig.data.from) {
      setTestTo((prev) => prev || mailConfig.data.from);
    }
  }, [mailConfig.data]);

  const saveSettings = useMutation({
    mutationFn: () => api.adminUpdateSecuritySettings({
      token, mode, powDifficulty: difficulty,
    }),
    onSuccess: () => {
      showMsg(mirror ? "本机无感知校验难度已保存。" : "注册安全设置已保存。");
      queryClient.invalidateQueries({ queryKey: ["auth-config"] });
    },
    onError: (e) => showMsg(e instanceof Error ? e.message : "保存失败", true),
  });
  const saveMail = useMutation({
    mutationFn: () => api.adminSaveMailConfig({
      token, host: host.trim(), port, secure,
      username: username.trim(), password: smtpPassword,
      from: from.trim(), fromName: fromName.trim(),
    }),
    onSuccess: (data) => {
      setSmtpPassword("");
      setSecure(data.secure);
      showMsg(
        `SMTP 配置已保存：${data.host}:${data.port}（${data.secure ? "SSL/TLS 直连" : "STARTTLS"}），密码加密存储、不会回显。现在可以发送测试邮件。`,
      );
      queryClient.invalidateQueries({ queryKey: ["mail-config"] });
      queryClient.invalidateQueries({ queryKey: ["auth-config"] });
    },
    onError: (e) => showMsg(
      `SMTP 配置保存失败：${e instanceof Error ? e.message : "未知错误"}`, true,
    ),
  });
  const testMail = useMutation({
    mutationFn: () => api.adminTestMailConfig({ token, to: testTo.trim() }),
    onSuccess: (data) => showMsg(data.message),
    onError: (e) => showMsg(
      e instanceof Error ? e.message : "测试邮件发送失败：未知错误", true,
    ),
  });

  return (
    <>
      <SectionTitle id="me-security" title={mirror ? "本机注册安全" : "注册安全与发信"} />
      <section className="panel space-y-4 p-5" aria-label="注册安全设置">
        {mirror ? (
          <p className="text-sm leading-relaxed text-[var(--ink-muted)]">
            镜像/APP 使用邮箱格式注册、蜜罐、无感知 PoW、本地限流和恢复码。没有服务器，所以不能发邮箱验证码；这里只能调整这台设备的 PoW 难度。
          </p>
        ) : (
          <>
            <p className="text-sm leading-relaxed text-[var(--ink-muted)]">
              默认邮箱验证码注册。未配置 SMTP 时注册会明确提示不可用，不会假装已发送；你也可以临时开放注册或关闭注册。无感知校验包含蜜罐、表单时长和 PoW，不用图片/滑块。
            </p>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">注册模式</span>
              <select aria-label="注册模式" value={mode}
                onChange={(e) => setMode(e.target.value as typeof mode)}
                className="input w-full">
                <option value="email">邮箱验证码注册（推荐）</option>
                <option value="open">临时开放注册（邮箱未验证，仍有 PoW/限流）</option>
                <option value="closed">关闭新用户注册</option>
              </select>
            </label>
            {mode === "email" && authConfig.data && !authConfig.data.emailDeliveryConfigured && (
              <p role="status" className="rounded-xl p-3 text-sm leading-relaxed"
                style={{ background: "var(--danger-tint)", color: "var(--danger)" }}>
                当前尚未配置 SMTP，邮箱验证码注册和找回密码都不可用。请在下方保存发信配置并发送测试邮件。
              </p>
            )}
          </>
        )}
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">
            无感知校验难度（10–22，默认 16；越高越抗批量注册，手机等待越久）
          </span>
          <input {...FIELDS.adminUpdateSecuritySettings.powDifficulty} aria-label="无感知校验难度" type="number"
            value={difficulty}
            onChange={(e) => setDifficulty(Math.min(22, Math.max(10, Number(e.target.value) || 16)))}
            className="input w-full" />
        </label>
        <button type="button" disabled={saveSettings.isPending}
          onClick={() => saveSettings.mutate()} className="btn-primary w-full py-2.5">
          {saveSettings.isPending ? "保存中…" : "保存注册安全设置"}
        </button>

        {!mirror && (
          <form className="space-y-3 pt-2" style={{ borderTop: "1px solid var(--hairline)" }}
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (!host.trim() || !from.trim()) {
                setMsgError(true);
                setMsg("请填写 SMTP 主机和发件邮箱（Gmail 主机填 smtp.gmail.com）。");
                return;
              }
              saveMail.mutate();
            }}>
            <p className="text-sm font-medium">SMTP 发信配置</p>
            <p className="text-[13px] leading-relaxed text-[var(--ink-subtle)]">
              配置保存在站点数据库（密码加密存储、不回显），不进公开源码。独立部署可用 SMTP_* 环境变量覆盖页面配置。Gmail：主机 smtp.gmail.com、端口 587 不勾 SSL 直连（465 才勾），密码用应用专用密码（空格会自动去掉）。
              {mailConfig.data?.configured
                ? ` 当前已配置：${mailConfig.data.host}:${mailConfig.data.port}（来源：${mailConfig.data.source === "env" ? "环境变量" : mailConfig.data.source === "db" ? "页面保存" : "私有文件"}）。`
                : " 当前未配置。"}
            </p>
            <div className="grid gap-3 sm:grid-cols-[1fr_130px]">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">SMTP 主机</span>
                <input {...FIELDS.adminSaveMailConfig.host} aria-label="SMTP 主机"
                  value={host} onChange={(e) => setHost(e.target.value)}
                  placeholder="smtp.example.com" className="input w-full" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">端口</span>
                <input {...FIELDS.adminSaveMailConfig.port} aria-label="SMTP 端口"
                  type="number" value={port}
                  onChange={(e) => setPort(Number(e.target.value) || 587)}
                  className="input w-full" />
              </label>
            </div>
            <label className="flex items-center gap-2 text-sm text-[var(--ink-muted)]">
              <input aria-label="使用 SSL/TLS 直连" type="checkbox" checked={secure}
                onChange={(e) => setSecure(e.target.checked)} />
              使用 SSL/TLS 直连（465 常用；587 通常不勾，会自动 STARTTLS）
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">SMTP 用户名</span>
                <input {...FIELDS.adminSaveMailConfig.username} aria-label="SMTP 用户名"
                  autoComplete="username" value={username}
                  onChange={(e) => setUsername(e.target.value)} className="input w-full" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">
                  SMTP 密码/授权码{mailConfig.data?.hasPassword ? "（已保存，留空不改）" : ""}
                </span>
                <input {...FIELDS.adminSaveMailConfig.password} aria-label="SMTP 密码或授权码"
                  type="password" autoComplete="new-password" value={smtpPassword}
                  onChange={(e) => setSmtpPassword(e.target.value)} className="input w-full" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">发件邮箱</span>
                <input {...FIELDS.adminSaveMailConfig.from} aria-label="发件邮箱" type="email"
                  value={from} onChange={(e) => setFrom(e.target.value)} className="input w-full" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-subtle)]">发件人名称</span>
                <input {...FIELDS.adminSaveMailConfig.fromName} aria-label="发件人名称"
                  value={fromName} onChange={(e) => setFromName(e.target.value)}
                  className="input w-full" />
              </label>
            </div>
            <button type="submit" disabled={saveMail.isPending}
              className="btn-primary w-full py-2.5">
              {saveMail.isPending ? "保存中…" : "保存 SMTP 配置"}
            </button>
            <div className="flex gap-2">
              <input {...FIELDS.adminTestMailConfig.to} aria-label="测试邮件收件邮箱"
                type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)}
                placeholder="测试邮件发到哪个邮箱" className="input min-w-0 flex-1" />
              <button type="button" disabled={testMail.isPending || !testTo.trim()}
                onClick={() => testMail.mutate()} className="btn-secondary shrink-0 px-4">
                {testMail.isPending ? "发送中…" : "发送测试邮件"}
              </button>
            </div>
          </form>
        )}
        {msg && (
          <p className="rounded-xl p-3 text-sm leading-relaxed" role="status"
            style={msgError
              ? { background: "var(--danger-tint)", color: "var(--danger)" }
              : { background: "var(--accent-tint)", color: "var(--ink-muted)" }}>
            {msg}
          </p>
        )}
      </section>
    </>
  );
}
