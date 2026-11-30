import type { ReactNode } from "react";

type Tone = "neutral" | "success" | "warning" | "danger" | "accent";

// 2026-11-27(見せる品質 その3): 札の作りを1つにする — どの色も「その色の淡い面＋濃い字の丸い札」。
// 前は「仕事」(accent)の面が灰色の行と同じ色で消えて文字だけに見え、「プライベート」だけ薄緑の札に見えていた。
const toneClasses: Record<Tone, string> = {
  // 2026-11-30「静かな地」: 状態の札(下書きあり・AI下書き・準備完了…)は、灰の面＋墨の字にそろえた(src/styles/base/tokens.css の
  // --status-*)。青緑はロゴ・大事な数字・グラフだけ。注意(warning)と危険(danger)だけ、意味のある色を残す。
  neutral: "bg-[var(--status-surface)] text-[var(--ink-2)]",
  success: "bg-[var(--status-surface)] text-[var(--status-ink)]",
  warning: "bg-[#fbf0e2] text-[#a84d08]",
  danger: "bg-[#fbe9e7] text-danger",
  accent: "bg-[var(--status-surface)] text-[var(--status-ink)]",
};

export function Badge({ tone = "neutral", className = "", children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${toneClasses[tone]} ${className}`.trim()}>
      {children}
    </span>
  );
}
