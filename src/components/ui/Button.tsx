import type { ButtonHTMLAttributes, ReactNode } from "react";
import { twMerge } from "tailwind-merge";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "md" | "lg" | "icon";

const variantClasses: Record<Variant, string> = {
  primary: "border border-white/25 bg-accent text-white active:bg-accent/90 focus-visible:ring-accent",
  secondary: "border border-white/60 bg-white/35 text-accent shadow-[inset_0_1px_0_rgba(255,255,255,.6)] hover:bg-white/50 active:bg-white/45 focus-visible:ring-accent",
  ghost: "border border-transparent bg-transparent text-slate-600 hover:bg-white/25 active:bg-white/35 focus-visible:ring-accent",
  danger: "border border-red-100/60 bg-red-50/55 text-danger active:bg-red-100 focus-visible:ring-danger",
};

const sizeClasses: Record<Size, string> = {
  md: "px-4 py-2.5 text-sm",
  lg: "px-5 py-3.5 text-base",
  icon: "p-2.5",
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** 処理中。くるくると aria-busy を付け、押せなくする。文字は薄くせず読めるまま(第29弾・@kawai_design 16)。 */
  loading?: boolean;
  /** 文字の右に添える小さな札(例: 保存する金額「¥1,280」)。押すと何が起きるかを、ボタンの中で言い切る
   *  (2026-11-30、X の参考 @AmenaiSabuwala の「Send 3 requests  $138」)。入力欄に見えている値の繰り返しなので、
   *  読み上げには含めない(ボタンの名前は「記録する」のまま変わらない)。 */
  chip?: ReactNode;
}

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  loading = false,
  chip,
  disabled,
  children,
  ...props
}: Props) {
  // 押した時の手応え（沈んで、ばねで戻る）は src/lib/pressFeedback.ts が .app-button に付ける
  // （UI/UX 調査メモ 第4弾 A-1）。前の active:translate-y-px（1px 下がるだけ）はやめた。
  return (
    <button
      className={twMerge(
        "app-button inline-flex min-h-11 items-center justify-center gap-2 rounded-none font-medium transition-[background-color,color,box-shadow,opacity] duration-200 ease-out disabled:opacity-40 data-[loading]:disabled:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 motion-reduce:transition-none",
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-loading={loading || undefined}
    >
      {loading && <span className="button-spinner" aria-hidden />}
      {children}
      {chip != null && chip !== false && (
        <span className="app-button__chip" aria-hidden="true">
          {chip}
        </span>
      )}
    </button>
  );
}
