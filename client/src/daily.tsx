import { useState } from "react";
import { BlogTitle, Markdown } from "./blog";
import { DAILY_EXCLUDED, DAILY_INCLUDED, type DailyIncluded } from "./data/daily";

/* 每日面试题记录：每日推送一题，站长确认去留。
   已进博客的写完整问答；未进的记录题目与原因，两部分都留档方便回顾。 */

function IncludedEntry({ entry, defaultOpen }: { entry: DailyIncluded; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <article className="panel spot overflow-hidden">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="row-hover flex w-full items-start gap-3 px-5 py-4 text-left">
        <span className="mono mt-0.5 shrink-0 rounded-md px-2 py-1 text-[13px]"
          style={{ background: "var(--accent-tint)", color: "var(--accent-hover)", border: "1px solid var(--hairline-strong)" }}>
          {entry.date}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[16px] font-semibold leading-snug text-[var(--ink)]">{entry.topic}</span>
            <span className="badge badge-accent">已进博客</span>
          </span>
          <span className="mt-1 block text-sm leading-relaxed text-[var(--ink-subtle)]">{entry.question}</span>
        </span>
        <span aria-hidden="true" className="mt-1 shrink-0 text-[var(--ink-tertiary)]"
          style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform 0.25s ease" }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="m5 9 7 7 7-7" />
          </svg>
        </span>
      </button>
      {open && (
        <div className="fade-soft px-5 pb-6 pt-1" style={{ borderTop: "1px solid var(--hairline)" }}>
          <Markdown text={entry.answer} />
        </div>
      )}
    </article>
  );
}

export function DailyPage() {
  const included = [...DAILY_INCLUDED].sort((a, b) => b.date.localeCompare(a.date));
  const excluded = [...DAILY_EXCLUDED].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <div>
      <BlogTitle
        eyebrow="Daily Interview Q&A"
        title="每日面试题记录"
        desc="每天推送一道 Android Framework 高频面试题：确认「进」的写成完整问答收进博客，回复「不进」的连同原因一起留档。两部分都在这里，方便随时回顾推送过什么、为什么进或没进。"
      />
      <div className="mb-8 flex flex-wrap gap-2" aria-label="每日面试题统计">
        <span className="neon-chip">已推送 {included.length + excluded.length} 题</span>
        <span className="neon-chip">已进博客 {included.length} 题</span>
        <span className="neon-chip">未进博客 {excluded.length} 题</span>
      </div>

      <section aria-label="已进博客" className="reveal">
        <h2 className="display-tight mb-1 text-[21px]">
          已进博客 <span className="mono text-sm font-medium" style={{ color: "var(--accent-hover)" }}>{included.length} 题</span>
        </h2>
        <p className="mb-4 text-sm leading-relaxed text-[var(--ink-subtle)]">
          确认收录的题，完整问答在此，按推送日期倒序。点标题可展开 / 收起。
        </p>
        {included.length === 0 ? (
          <div className="panel p-6 text-center text-sm leading-relaxed text-[var(--ink-subtle)]">
            还没有确认进博客的题。每日推送后回复「进」，题目就会写成完整问答收录到这里。
          </div>
        ) : (
          <div className="space-y-4">
            {included.map((entry, i) => (
              <IncludedEntry key={`${entry.date}-${entry.topic}`} entry={entry} defaultOpen={i === 0} />
            ))}
          </div>
        )}
      </section>

      <section aria-label="未进博客及原因" className="reveal mt-12">
        <h2 className="display-tight mb-1 text-[21px]">
          未进博客及原因 <span className="mono text-sm font-medium" style={{ color: "var(--accent2-soft)" }}>{excluded.length} 题</span>
        </h2>
        <p className="mb-4 text-sm leading-relaxed text-[var(--ink-subtle)]">
          回复「不进」的题不写进博客正文，但题目和原因会记录在这里，避免重复推送、方便复盘筛选标准。
        </p>
        {excluded.length === 0 ? (
          <div className="panel p-6 text-center">
            <p className="text-[15px] font-medium text-[var(--ink)]">暂无未进博客的题</p>
            <p className="mx-auto mt-1.5 max-w-[480px] text-sm leading-relaxed text-[var(--ink-subtle)]">
              目前推送过的题都已确认进博客。之后若有题回复「不进」并说明原因，会连同题目一起记录到这一部分。
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {excluded.map((entry) => (
              <article key={`${entry.date}-${entry.topic}`} className="panel spot px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mono rounded-md px-2 py-1 text-[13px]"
                    style={{ background: "var(--accent2-tint)", color: "var(--accent2-soft)", border: "1px solid var(--accent2)" }}>
                    {entry.date}
                  </span>
                  <span className="text-[16px] font-semibold leading-snug text-[var(--ink)]">{entry.topic}</span>
                  <span className="badge">未进博客</span>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">{entry.question}</p>
                <p className="mt-3 rounded-lg px-3.5 py-2.5 text-sm leading-relaxed"
                  style={{ background: "var(--surface2)", border: "1px solid var(--hairline)", color: "var(--ink-muted)" }}>
                  <span className="font-medium" style={{ color: "var(--accent2-soft)" }}>未进原因：</span>
                  {entry.reason}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
