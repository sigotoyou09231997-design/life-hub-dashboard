import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Link2Off, Mail, Repeat, Reply, Settings2, TrendingUp, type LucideIcon } from "lucide-react";
import type { Concern, ConcernKind } from "../../lib/homeLayout";
import { openQuickAdd } from "../layout/AddChooser";

/** 解消した行が右へすっと消える時間(ms)。CSS の .hm-arow.is-leaving と同じ長さ。 */
export const LEAVE_MS = 260;

/** 左のアイコン(行の種類ごと)。色は pages/home-board.css の .hm-arow__icon.is-◯◯。 */
const ICONS: Record<ConcernKind, LucideIcon> = { mail: Mail, waiting: Reply, budget: TrendingUp, billing: Repeat, reauth: Link2Off, setup: Settings2 };
/** 右が「押して何かをする」ボタンの形になる行。それ以外(見るだけ)は山かっこ。 */
const WITH_KEY: ConcernKind[] = ["mail", "waiting", "reauth", "setup"];

interface Props {
  concerns: Concern[];
  /** メールの行を押した時(中身のシートを開く)。渡さなければ受信トレイへ移る。 */
  onMail?: () => void;
}

/**
 * ホームの「気になること」。その時に当てはまる物だけを、同じ形の1行で出す(2026-12-17 に行の形をそろえた。
 * 元は Cowork「ホームの組み直し」1-2、2026-10-17)。行 = アイコン ＋ 1行とひとこと ＋ 右に押す所1つ。
 * 行の元(どれを出すか)は src/lib/homeLayout.ts の buildConcerns。1件も無い日は、欄ごと出さない(見出しは呼ぶ側)。
 *
 * 解消した行(返信が来た・住所を入れた)は、すぐ消さずに LEAVE_MS のあいだ右へ流れてから消える。
 * 「視差効果を減らす」の時は、CSS 側で動きを無くす。
 */
export function HomeAttention({ concerns, onMail }: Props) {
  // いま出ている行と、消えかけの行。消えかけは LEAVE_MS 後に落とす。
  const [leaving, setLeaving] = useState<Concern[]>([]);
  const prevRef = useRef<Concern[]>(concerns);
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = concerns;
    const ids = new Set(concerns.map((c) => c.id));
    const gone = prev.filter((c) => !ids.has(c.id));
    if (gone.length === 0) return;
    setLeaving((rows) => [...rows.filter((r) => !ids.has(r.id)), ...gone.filter((g) => !rows.some((r) => r.id === g.id))]);
    const timer = window.setTimeout(() => setLeaving((rows) => rows.filter((r) => !gone.some((g) => g.id === r.id))), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [concerns]);

  if (concerns.length === 0 && leaving.length === 0) return null;

  const shown: { concern: Concern; isLeaving: boolean }[] = [
    ...concerns.map((concern) => ({ concern, isLeaving: false })),
    ...leaving.map((concern) => ({ concern, isLeaving: true })),
  ];
  return (
    // 一覧として読み上げられるように <ul>(list-style を消すと Safari が一覧と見なさなくなるので、role も付ける)。
    <ul className="hm-card hm-list hm-attention" role="list">
      {shown.map(({ concern, isLeaving }) => {
        const Icon = ICONS[concern.kind];
        const className = `hm-arow is-${concern.tone}${isLeaving ? " is-leaving" : ""}`;
        const body = (
          <>
            <span className={`hm-arow__icon is-${concern.kind}`} aria-hidden="true">
              <Icon size={16} strokeWidth={2.1} />
            </span>
            <span className="hm-arow__copy">
              <strong>{concern.text}</strong>
              {concern.note && <small>{concern.note}</small>}
            </span>
            {WITH_KEY.includes(concern.kind) ? (
              <span className="hm-key hm-key--sm hm-arow__cta">{concern.cta}</span>
            ) : (
              <span className="hm-arow__go">
                <span className="sr-only">{concern.cta}</span>
                <ChevronRight size={16} aria-hidden="true" />
              </span>
            )}
          </>
        );
        // 消えかけの行は、読み上げにも操作にも出さない。
        if (isLeaving) {
          return (
            <li key={concern.id} className="hm-attention__item" aria-hidden="true">
              <div className={className}>{body}</div>
            </li>
          );
        }
        // その場で入力を開く行(最初の支出・最初の予定)。
        const quickAdd = concern.action === "expense" || concern.action === "event" ? concern.action : null;
        return (
          <li key={concern.id} className="hm-attention__item">
            {concern.action === "mail" && onMail ? (
              <button type="button" className={className} onClick={onMail}>
                {body}
              </button>
            ) : quickAdd ? (
              <button type="button" className={className} onClick={() => openQuickAdd(quickAdd)}>
                {body}
              </button>
            ) : (
              <Link to={concern.to ?? "/"} className={className}>
                {body}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
