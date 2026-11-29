import type { ReactNode } from "react";

type Tone = "neutral" | "success" | "warning" | "danger" | "accent";

// 2026-11-27(見せる品質 その3): 札の作りを1つにする — どの色も「その色の淡い面＋濃い字の丸い札」。
// 前は「仕事」(accent)の面が灰色の行と同じ色で消えて文字だけに見え、「プライベート」だけ薄緑の札に見えていた。
const toneClasses: Record<Tone, string> = {
  neutral: "bg-[#e9eeec] text-slate-600",
  // 2026-11-30: 字は #1d735e(面の上で 4.9:1。text-success の濃さだと 4.4:1 で axe の基準に届かなかった)。
  success: "bg-[#e5f1ea] text-[#1d735e]",
  warning: "bg-[#fbf0e2] text-[#a84d08]",
  danger: "bg-[#fbe9e7] text-danger",
  // 2026-11-29: ロゴの青緑の段へ。面は --brand-100、字は --brand-800(面の上で 6.04:1。700 の字だと 4.38:1 で届かなかった)。
  accent: "bg-[var(--brand-100)] text-[var(--brand-800)]",
};

export function Badge({ tone = "neutral", className = "", children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${toneClasses[tone]} ${className}`.trim()}>
      {children}
    </span>
  );
}
