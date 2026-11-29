import type { Transaction } from "../../types";
import { formatDisplayDate } from "../../lib/date";
import { Badge } from "../ui/Badge";
import { ListRow } from "../ui/ListRow";
import { EmptyState } from "../ui/EmptyState";
import { CategoryIcon } from "./CategoryIcon";
import { Receipt, Trash2 } from "lucide-react";

interface Props {
  transactions: Transaction[];
  onEdit: (t: Transaction) => void;
  onDelete: (id: string) => void;
}

export function ExpenseList({ transactions, onEdit, onDelete }: Props) {
  if (transactions.length === 0) {
    return (
      // 線画と、始めたくなる一言(UI/UX 調査メモ 第4弾 B-6)。
      <EmptyState
        icon={Receipt}
        illustration="expense"
        title="今月の記録はまだありません"
        description="最初の1件を記録すると、今月のペースが見えてきます。"
      />
    );
  }

  const byDate = new Map<string, Transaction[]>();
  for (const t of [...transactions].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)) {
    if (!byDate.has(t.date)) byDate.set(t.date, []);
    byDate.get(t.date)!.push(t);
  }

  return (
    <div className="space-y-5">
      {[...byDate.entries()].map(([date, items]) => (
        <div key={date}>
          <p className="mb-2 text-xs font-medium text-slate-400">{formatDisplayDate(date)}</p>
          <div className="space-y-2">
            {items.map((t) => (
              <ListRow key={t.id} interactive className="p-0">
                <button
                  type="button"
                  onClick={() => onEdit(t)}
                  aria-label={`${t.category}を編集`}
                  className="absolute inset-0 z-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                />
                <div className="pointer-events-none relative z-10 flex items-center justify-between gap-3 py-3 pl-1 pr-0.5">
                  {/* カテゴリの絵を丸い台に入れて行の頭に(2026-11-29、X の参考 @saifgeeky の「Recent activity」)。
                      目で追う時に、文字を読む前に種類が分かる。収入は青緑の台。 */}
                  <span className={`expense-list__icon${t.type === "income" ? " is-income" : ""}`} aria-hidden="true">
                    <CategoryIcon category={t.category} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-slate-900">{t.category}</span>
                      {t.isFixed && <Badge tone="neutral">固定費</Badge>}
                    </div>
                    {(t.store || t.memo) && (
                      <p className="mt-0.5 truncate text-xs text-slate-400">{t.store || t.memo}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span
                      className={`num text-sm font-semibold ${
                        t.type === "income" ? "text-success" : "text-slate-900"
                      }`}
                    >
                      {t.type === "income" ? "+" : "−"}¥{t.amount.toLocaleString()}
                    </span>
                    <button
                      type="button"
                      // 確認は聞かない。消したあと5秒間「元に戻す」が出る(UI/UX 調査メモ 第4弾 A-2。
                      // お知らせは ExpensePage が出す)。
                      onClick={() => {
                        if (t.id) onDelete(t.id);
                      }}
                      aria-label={`${t.category} ¥${t.amount.toLocaleString()}を削除`}
                      className="pointer-events-auto rounded-full p-1.5 text-slate-300 transition-colors active:bg-red-50 active:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/50"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </ListRow>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
