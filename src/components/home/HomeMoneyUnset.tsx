import { Link } from "react-router-dom";
import { CountingAmount } from "../ui/CountingAmount";
import { InlineExpenseEntry } from "./InlineExpenseEntry";

/** 今月の支出のまとめ(給与がまだ無い時に、ホームのお金のカードへ出す)。 */
export interface MonthSpending {
  total: number;
  count: number;
  /** 今日の支出の合計。 */
  today: number;
  /** いちばん新しい支出の、店の名前(無ければカテゴリ)。支出がまだ無ければ null。 */
  latest: string | null;
}

interface Props {
  /** 読み込み中は undefined。 */
  spending: MonthSpending | undefined;
  /** 数えている月の初日(月が替わった時は、数え上げも差額も出さない)。 */
  monthStart: string;
}

/**
 * ホームの「お金」の、給与がまだ無い時の形(HomeMoney.tsx と同じ板・同じ押す所。2026-12-17)。
 * 給与が無いと「あと使える額」は出せないので、給与が無くても分かる「今月の支出」を主役にする(UI/UX 調査メモ A-4)。
 * 今月の記録が1件も無い間は、その場で1件入れる欄(InlineExpenseEntry)。「¥0」が主役だと、入れたくならないため。
 * 中にリンクが2つあるので、板そのものはリンクにしない。
 */
export function HomeMoneyUnset({ spending, monthStart }: Props) {
  if (spending?.count === 0) {
    return (
      <div className="hm-card hm-money">
        <InlineExpenseEntry />
      </div>
    );
  }

  const facts = spending ? [`今日 ¥${spending.today.toLocaleString("ja-JP")}`, spending.latest ? `さいご ${spending.latest}` : null].filter(Boolean).join("・") : "";
  return (
    <div className="hm-card hm-money">
      <div className="hm-money__body">
        <span className="hm-money__head">
          <span className="hm-money__label">今月の支出</span>
          {spending && <span className="hm-money__aside">記録 {spending.count}件</span>}
        </span>
        <p className="hm-money__amount">
          <small>¥</small>
          {/* 支出を記録すると、前の合計から数え上がり、増えた額が浮かぶ(CountingAmount)。 */}
          <span className="hm-count">
            <CountingAmount value={spending?.total} resetKey={monthStart} showDelta />
          </span>
        </p>
        {facts && <p className="hm-money__facts">{facts}</p>}
        <p className="hm-money__hint">給与を入れると、給料日まで1日いくら使えるかも出ます</p>
      </div>
      <div className="hm-money__keys">
        <Link to="/records/expense?new=salary" className="hm-key hm-key--primary">
          給与を登録する
        </Link>
        <Link to="/records/expense?tab=history" className="hm-key">
          支出を見る
        </Link>
      </div>
    </div>
  );
}
