import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { addDays, differenceInCalendarDays, parseISO } from "date-fns";
import { Plus } from "lucide-react";
import { db } from "../../db/schema";
import type { PayPeriodBudget } from "../../hooks/usePayPeriodBudget";
import { toDateStr, todayStr } from "../../lib/date";
import { deleteProjectTagFor } from "../../lib/projectTags";
import { formatPerDayUsable } from "../../lib/payPeriod";
import { formatYenDigits, yenSign } from "../../lib/yen";
import { quickSpendPresets, spendPace, type SpendPreset } from "../../lib/homeLayout";
import { haptic } from "../../lib/haptics";
import { prefersReducedMotion } from "../../lib/reducedMotion";
import { CountingAmount } from "../ui/CountingAmount";
import { useToast } from "../ui/ToastProvider";
import { openQuickAdd } from "../layout/AddChooser";
import type { Transaction } from "../../types";

/** 金額の札が、押したボタンから数字へ飛ぶ時間(pages/home-board.css の hm-fly と同じ長さ)。着いてから数字を減らす。 */
const FLY_MS = 420;
/** 同じボタンを続けて押しても、2件入らないようにする間。 */
const REPEAT_GUARD_MS = 900;
/** いつもの支出を探す日数(src/lib/homeLayout.ts の quickSpendPresets と同じ)。 */
const LOOKBACK_DAYS = 90;

/** いつもの支出がまだ無い時の、空の並び(描くたびに新しい配列を作らないため)。 */
const NO_PRESETS: SpendPreset[] = [];

interface Flying {
  id: number;
  text: string;
  style: CSSProperties;
}

/**
 * ホームの「お金」(2026-12-17)。今月あと使える額が主役。下に、残りの棒と1行(残りの割合・1日あたり・使うペース)、
 * その下に押す所3つ:「記録」(金額を入れる画面)と、いつもの支出2つ(1回押すと、その金額で今日の支出を記録する)。
 * 上の面(数字のあたり)を押すと、お金管理へ移る。
 *
 * いつもの支出を押すと、金額の札が数字へ飛び、数字が数え下がる(CountingAmount)。記録のあと5秒間「元に戻す」が出る。
 * 書き込みは押した時に済ませる(演出を待ってから書くと、押してすぐ画面を閉じた時に落ちる)。数字と棒は、札が着くまで
 * 押す前のまま出しておき、着いてから減らす。
 * 何をいつもの支出にするかは src/lib/homeLayout.ts の quickSpendPresets(直近90日に2回以上入れた、5,000円までの支出)。
 * 並びは、開いている間は動かさない(押した直後に、いま入れた1件で順番が入れ替わると、続けて押す時に押しまちがえる)。
 */
export function HomeMoney({ budget }: { budget: PayPeriodBudget }) {
  const showToast = useToast();
  const today = todayStr();
  const since = toDateStr(addDays(parseISO(today), -LOOKBACK_DAYS));
  const recent = useLiveQuery(() => db.transactions.where("date").between(since, today, true, true).toArray(), [since, today]);
  // ボタンが出たら、その並びで固定する(日付が変わったら選び直す)。まだ1つも無い間は固定しない
  // (開いたあとに同期で記録が届いた時に、「履歴を見る」のままにしない)。
  const [frozen, setFrozen] = useState<{ day: string; list: SpendPreset[] } | null>(null);
  useEffect(() => {
    if (!recent || (frozen?.day === today && frozen.list.length > 0)) return;
    const list = quickSpendPresets(recent, today);
    if (frozen?.day !== today || list.length > 0) setFrozen({ day: today, list });
  }, [recent, today, frozen]);
  const presets = frozen?.list ?? NO_PRESETS;

  const cardRef = useRef<HTMLDivElement>(null);
  const amountRef = useRef<HTMLParagraphElement>(null);
  const [flying, setFlying] = useState<Flying[]>([]);
  const [guarded, setGuarded] = useState<string | null>(null);
  const timersRef = useRef<number[]>([]);
  /** 札が着いてから出す「記録しました」のうち、まだ出していない物(途中で画面を移った時に、待たずに出すため)。 */
  const pendingRef = useRef<Array<() => void>>([]);
  /** 札が飛んでいる間に出しておく、押す前の数字。 */
  const [held, setHeld] = useState<PayPeriodBudget | null>(null);

  useEffect(
    () => () => {
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
      pendingRef.current.forEach((announce) => announce());
    },
    [],
  );
  // 飛んでいる札が無くなったら、いまの数字に戻す(ここで数え下がる)。
  useEffect(() => {
    if (flying.length === 0) setHeld(null);
  }, [flying.length]);

  const view = held ?? budget;
  // 使った額には、カードで使ってまだ記録していないぶんも入れる(残りはそれを引いた額なので)。
  const spent = view.actualSpending + view.pendingCardSpending;
  // 使いすぎた時は棒を空に。少しでも使っていれば「残り 100%」とは出さない(切り捨て)。
  const usedRatio = view.remaining < 0 ? 1 : spent / Math.max(1, spent + view.remaining);
  const remainingPercent = Math.floor(Math.min(100, Math.max(0, (1 - usedRatio) * 100)));
  const pace = spendPace({
    remaining: view.remaining,
    spent,
    periodDays: differenceInCalendarDays(view.period.nextPayday, view.period.periodStart),
    daysLeft: view.period.daysUntilNextPayday,
  });

  function later(fn: () => void, ms: number) {
    timersRef.current.push(window.setTimeout(fn, ms));
  }

  /** いつもの支出を押した。すぐ書き込み、金額の札を数字へ飛ばす(動きを減らす設定なら、飛ばさない)。 */
  function record(preset: SpendPreset, origin: HTMLElement) {
    if (guarded === preset.key) return;
    haptic("light");
    setGuarded(preset.key);
    later(() => setGuarded((key) => (key === preset.key ? null : key)), REPEAT_GUARD_MS);

    const card = cardRef.current;
    const target = amountRef.current;
    const animate = !prefersReducedMotion() && card !== null && target !== null;
    const pressedAt = Date.now();
    if (animate) {
      const base = card.getBoundingClientRect();
      const from = origin.getBoundingClientRect();
      const to = target.getBoundingClientRect();
      const x = from.left - base.left + from.width / 2;
      const y = from.top - base.top + from.height / 2;
      const id = pressedAt + Math.random();
      const style = { left: x, top: y, "--dx": `${to.left - base.left + Math.min(to.width, 180) / 2 - x}px`, "--dy": `${to.top - base.top + to.height / 2 - y}px` } as CSSProperties;
      setHeld((current) => current ?? budget);
      setFlying((list) => [...list, { id, text: `−¥${preset.amount.toLocaleString("ja-JP")}`, style }]);
      // 動きの終わりの合図が来なかった時(途中で隠れた等)の保険。札を片付けないと、押す前の数字のままになる。
      later(() => setFlying((list) => list.filter((item) => item.id !== id)), FLY_MS + 200);
    }

    const entry: Transaction = {
      type: "expense",
      amount: preset.amount,
      category: preset.category,
      method: preset.method,
      store: preset.store ?? "",
      memo: "",
      date: todayStr(),
      isFixed: false,
      createdAt: pressedAt,
    };
    db.transactions
      .add(entry)
      .then((key) => {
        const id = String(key);
        const announce = () => {
          pendingRef.current = pendingRef.current.filter((fn) => fn !== announce);
          showToast(`${preset.label} ¥${preset.amount.toLocaleString("ja-JP")} を記録しました`, {
            action: { label: "元に戻す", onClick: () => Promise.all([db.transactions.delete(id), deleteProjectTagFor(id)]) },
          });
        };
        // 「記録しました」は、札が着く頃に出す。
        const wait = animate ? Math.max(0, FLY_MS - (Date.now() - pressedAt)) : 0;
        if (wait === 0) announce();
        else {
          pendingRef.current.push(announce);
          later(announce, wait);
        }
      })
      // 書き込めなかった時(端末の空きが無い・シークレットの窓など)は、黙って消えたように見せない。
      .catch(() => showToast("記録できませんでした。もう一度お試しください", "error"));
  }

  return (
    <div className="hm-card hm-money" ref={cardRef}>
      <Link to="/records/expense" className="hm-money__main" data-expand>
        <span className="hm-money__head">
          <span className="hm-money__label">今月あと使える</span>
          <span className="hm-money__aside">給料日まで {view.period.daysUntilNextPayday}日</span>
        </span>
        {/* 8桁を超える金額は、スマホの幅に収まるよう一回り小さくする(pages/home-board.css の .is-long)。 */}
        <p ref={amountRef} className={`hm-money__amount${view.remaining < 0 ? " is-negative" : ""}${formatYenDigits(view.remaining).length >= 10 ? " is-long" : ""}`}>
          {/* 使いすぎた時は「−¥2,309,749」(印は ¥ の前)。 */}
          {yenSign(view.remaining) && <span className="hm-money__sign">{yenSign(view.remaining)}</span>}
          <small>¥</small>
          {/* 支出を記録すると、前の残りから数え下がる。開いた時は 0 から数え上がる(useDesignMotion)。減った額は、飛んでくる札(.hm-fly)が見せる。 */}
          <span className="hm-count">
            <CountingAmount value={view.remaining} format={formatYenDigits} resetKey={toDateStr(view.period.periodStart)} />
          </span>
        </p>
        {/* 棒は「残り」の割合(満タン＝たくさん残っている。見出しの「あと使える」と同じ向き)。 */}
        <span className="hm-money__bar" aria-hidden="true">
          <i style={{ width: `${remainingPercent}%` }} />
        </span>
        <span className="hm-money__meta">
          <span>
            残り {remainingPercent}%・1日あたり {formatPerDayUsable(view.perDayUsable)}
          </span>
          <b className={`hm-money__pace is-${pace.tone}`}>{pace.label}</b>
        </span>
      </Link>
      <div className="hm-money__keys" role="group" aria-label="支出の記録">
        <button type="button" className="hm-key hm-key--primary" onClick={() => openQuickAdd("expense")}>
          <Plus size={16} strokeWidth={2.4} aria-hidden="true" />
          <span>
            <span className={presets.length > 0 ? "hm-key__wide" : undefined}>支出を</span>記録
          </span>
        </button>
        {presets.map((preset) => (
          <button key={preset.key} type="button" className="hm-key hm-money__preset" onClick={(event) => record(preset, event.currentTarget)}>
            <span className="hm-money__preset-name">{preset.label}</span>
            <b>¥{preset.amount.toLocaleString("ja-JP")}</b>
            <span className="sr-only">を記録</span>
          </button>
        ))}
        {presets.length === 0 && (
          <Link to="/records/expense?tab=history" className="hm-key">
            履歴を見る
          </Link>
        )}
      </div>
      {flying.map((chip) => (
        <span key={chip.id} className="hm-fly" style={chip.style} aria-hidden="true" onAnimationEnd={() => setFlying((list) => list.filter((item) => item.id !== chip.id))}>
          {chip.text}
        </span>
      ))}
    </div>
  );
}
