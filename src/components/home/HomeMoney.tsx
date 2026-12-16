import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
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

/** 金額の札が、押したボタンから数字へ飛ぶ時間(pages/home-board.css の hm-fly と同じ長さ)。飛び終わってから記録する。 */
const FLY_MS = 420;
/** 同じボタンを続けて押しても、2件入らないようにする間。 */
const REPEAT_GUARD_MS = 900;
/** いつもの支出を探す日数(src/lib/homeLayout.ts の quickSpendPresets と同じ)。 */
const LOOKBACK_DAYS = 90;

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
 * 何をいつもの支出にするかは src/lib/homeLayout.ts の quickSpendPresets(直近90日でよく入れた、5,000円までの支出)。
 */
export function HomeMoney({ budget }: { budget: PayPeriodBudget }) {
  const showToast = useToast();
  const today = todayStr();
  const since = toDateStr(addDays(parseISO(today), -LOOKBACK_DAYS));
  const recent = useLiveQuery(() => db.transactions.where("date").between(since, today, true, true).toArray(), [since, today]);
  const presets = useMemo(() => quickSpendPresets(recent ?? [], today), [recent, today]);

  const cardRef = useRef<HTMLDivElement>(null);
  const amountRef = useRef<HTMLParagraphElement>(null);
  const [flying, setFlying] = useState<Flying[]>([]);
  const [guarded, setGuarded] = useState<string | null>(null);
  const timersRef = useRef<number[]>([]);
  /** 札が飛んでいる間の、まだ書き込んでいない記録(途中で画面ごと消えた時に、待たずに書き込むため)。 */
  const pendingRef = useRef<Array<() => void>>([]);

  useEffect(
    () => () => {
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
      pendingRef.current.forEach((write) => write());
    },
    [],
  );

  // 使った額には、カードで使ってまだ記録していないぶんも入れる(残りはそれを引いた額なので)。
  const spent = budget.actualSpending + budget.pendingCardSpending;
  // 使いすぎた時は棒を空に。少しでも使っていれば「残り 100%」とは出さない(切り捨て)。
  const usedRatio = budget.remaining < 0 ? 1 : spent / Math.max(1, spent + budget.remaining);
  const remainingPercent = Math.floor(Math.min(100, Math.max(0, (1 - usedRatio) * 100)));
  const pace = spendPace({
    remaining: budget.remaining,
    spent,
    periodDays: differenceInCalendarDays(budget.period.nextPayday, budget.period.periodStart),
    daysLeft: budget.period.daysUntilNextPayday,
  });

  function save(preset: SpendPreset) {
    const record: Transaction = {
      type: "expense",
      amount: preset.amount,
      category: preset.category,
      method: preset.method,
      store: preset.store ?? "",
      memo: "",
      date: todayStr(),
      isFixed: false,
      createdAt: Date.now(),
    };
    db.transactions
      .add(record)
      .then((key) => {
        const id = String(key);
        showToast(`${preset.label} ¥${preset.amount.toLocaleString("ja-JP")} を記録しました`, {
          action: { label: "元に戻す", onClick: () => Promise.all([db.transactions.delete(id), deleteProjectTagFor(id)]) },
        });
      })
      // 書き込めなかった時(端末の空きが無い・シークレットの窓など)は、黙って消えたように見せない。
      .catch(() => showToast("記録できませんでした。もう一度お試しください", "error"));
  }

  /** いつもの支出を押した。金額の札を数字へ飛ばし、着いてから記録する(動きを減らす設定なら、すぐ記録する)。 */
  function record(preset: SpendPreset, origin: HTMLElement) {
    if (guarded === preset.key) return;
    haptic("light");
    setGuarded(preset.key);
    timersRef.current.push(window.setTimeout(() => setGuarded((key) => (key === preset.key ? null : key)), REPEAT_GUARD_MS));
    const card = cardRef.current;
    const target = amountRef.current;
    if (prefersReducedMotion() || !card || !target) {
      save(preset);
      return;
    }
    const base = card.getBoundingClientRect();
    const from = origin.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    const x = from.left - base.left + from.width / 2;
    const y = from.top - base.top + from.height / 2;
    const id = Date.now() + Math.random();
    const style = { left: x, top: y, "--dx": `${to.left - base.left + Math.min(to.width, 180) / 2 - x}px`, "--dy": `${to.top - base.top + to.height / 2 - y}px` } as CSSProperties;
    setFlying((list) => [...list, { id, text: `−¥${preset.amount.toLocaleString("ja-JP")}`, style }]);
    const write = () => {
      pendingRef.current = pendingRef.current.filter((fn) => fn !== write);
      save(preset);
    };
    pendingRef.current.push(write);
    timersRef.current.push(window.setTimeout(write, FLY_MS));
  }

  return (
    <div className="hm-card hm-money" ref={cardRef}>
      <Link to="/records/expense" className="hm-money__main" data-expand>
        <span className="hm-money__head">
          <span className="hm-money__label">今月あと使える</span>
          <span className="hm-money__aside">給料日まで {budget.period.daysUntilNextPayday}日</span>
        </span>
        {/* 8桁を超える金額は、スマホの幅に収まるよう一回り小さくする(pages/home-board.css の .is-long)。 */}
        <p ref={amountRef} className={`hm-money__amount${budget.remaining < 0 ? " is-negative" : ""}${formatYenDigits(budget.remaining).length >= 10 ? " is-long" : ""}`}>
          {/* 使いすぎた時は「−¥2,309,749」(印は ¥ の前)。 */}
          {yenSign(budget.remaining) && <span className="hm-money__sign">{yenSign(budget.remaining)}</span>}
          <small>¥</small>
          {/* 支出を記録すると、前の残りから数え下がる。開いた時は 0 から数え上がる(useDesignMotion)。減った額は、飛んでくる札(.hm-fly)が見せる。 */}
          <span className="hm-count">
            <CountingAmount value={budget.remaining} format={formatYenDigits} resetKey={toDateStr(budget.period.periodStart)} />
          </span>
        </p>
        {/* 棒は「残り」の割合(満タン＝たくさん残っている。見出しの「あと使える」と同じ向き)。 */}
        <span className="hm-money__bar" aria-hidden="true">
          <i style={{ width: `${remainingPercent}%` }} />
        </span>
        <span className="hm-money__meta">
          <span>
            残り {remainingPercent}%・1日あたり {formatPerDayUsable(budget.perDayUsable)}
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
