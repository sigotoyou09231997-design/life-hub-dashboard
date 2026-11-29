import { useState } from "react";
import type { Attachment, Note } from "../../types";
import { splitMemoTasks } from "../../lib/memoTasks";
import { MemoTaskSheet } from "./MemoTaskSheet";
import { db } from "../../db/schema";
import { todayStr } from "../../lib/date";
import { getNoteType, getNoteTypeDef } from "../../lib/noteTypes";
import { PhotoStrip } from "../attachments/PhotoStrip";
import { Badge } from "../ui/Badge";
import { quoted, showUndoToast } from "../ui/undoToast";
import { deleteTaskCascade, UNDOABLE_DELETES } from "../../lib/undoableDeletes";
import { ListRow } from "../ui/ListRow";
import { Pin, CheckSquare, CalendarPlus, Trash2 } from "lucide-react";

interface Props {
  note: Note;
  /** このメモに貼ってある写真(NoteListがまとめて読んで配る)。 */
  photos?: Attachment[];
  onEdit: (note: Note) => void;
  onDelete: (id: string) => void;
}

// 押したのに何も起きたように見えず、もう一度押すと同じタスク・予定が重なって入っていた。
// 入れたらお知らせを出し、「元に戻す」で今入れたものだけを消せるようにする(Claude の共同編集が、
// 変えた所を見せて取り消せるようにしているのと同じ考え方。第72弾)。
async function convertToTask(note: Note) {
  const id = String(
    await db.tasks.add({
      title: note.title,
      priority: "medium",
      completed: false,
      repeat: "none",
      createdAt: Date.now(),
    }),
  );
  showUndoToast(`${quoted(note.title)}をタスクにしました`, () => deleteTaskCascade(id));
}

async function convertToEvent(note: Note) {
  const id = String(
    await db.calendarEvents.add({
      title: note.title,
      date: todayStr(),
      memo: note.body || undefined,
      createdAt: Date.now(),
    }),
  );
  showUndoToast(`${quoted(note.title)}を今日の予定にしました`, () => UNDOABLE_DELETES.calendarEvent.remove(id));
}

function yen(n: number): string {
  return `¥${Math.round(n).toLocaleString()}`;
}

function NoteSummary({ note }: { note: Note }) {
  const type = getNoteType(note);

  if (type === "checklist") {
    const items = note.checklistItems ?? [];
    const checkedCount = items.filter((i) => i.checked).length;
    return (
      <div className="note-widget__progress"><span><i style={{ width: `${items.length ? (checkedCount / items.length) * 100 : 0}%` }} /></span><small>{items.length === 0 ? "項目がありません" : `${checkedCount}/${items.length} 完了`}</small></div>
    );
  }

  if (type === "shopping") {
    const items = note.shoppingItems ?? [];
    const planned = items.reduce((sum, i) => sum + (i.price ?? 0), 0);
    const purchased = items.filter((i) => i.purchased).reduce((sum, i) => sum + (i.price ?? 0), 0);
    return (
      <div className="note-widget__shopping"><strong>{items.length}</strong><span>件</span><small>{items.length === 0 ? "商品がありません" : planned === 0 ? `${items.filter((i) => i.purchased).length}/${items.length} 購入済み` : `${yen(purchased)} / ${yen(planned)}`}</small></div>
    );
  }

  // 本文は3行で切り、行間 1.7(第8弾 N-1)。
  return note.body ? <p className="note-widget__body mt-1 line-clamp-3 text-xs text-slate-500">{note.body}</p> : null;
}

export function NoteCard({ note, photos = [], onEdit, onDelete }: Props) {
  const type = getNoteType(note);
  const typeDef = getNoteTypeDef(type);
  const TypeIcon = typeDef.icon;
  // 箇条書きのメモ(2行以上)は、「タスク化」で1行ずつ選んで入れる(第73弾)。1行だけなら今までどおり1件。
  const [taskSheetOpen, setTaskSheetOpen] = useState(false);
  const hasManyLines = splitMemoTasks(note.body).length >= 2;
  // 名前の無いメモ(同期・復元で入ってきたもの)は、カードが絵だけになり、読み上げも「を編集」になっていた。
  // 入力画面では名前が必須なので、ここに来るのは外から入った時だけ。見た目は薄い灰で「無題の◯◯」と出す(2026-11-29)。
  const title = note.title.trim();
  const displayTitle = title || `無題の${typeDef.label}`;

  return (
    <>
    <ListRow interactive className={`note-widget note-widget--${type} h-full p-0 md:min-h-[190px]`}>
      <button
        type="button"
        onClick={() => onEdit(note)}
        aria-label={`${displayTitle}を編集`}
        className="absolute inset-0 z-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      />
      <div className="pointer-events-none relative z-10 flex h-full flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <TypeIcon size={14} className="shrink-0 text-slate-400" />
              {note.pinned && <Pin size={13} className="shrink-0 text-accent" />}
              <p className={`line-clamp-2 text-sm font-medium ${title ? "text-slate-900" : "text-slate-500"}`} title={displayTitle}>
                {displayTitle}
              </p>
            </div>
            <NoteSummary note={note} />
            {/* カード全体が編集ボタンなので、写真は押せる形にしない
                (押しても編集が開く。大きく見るのは日記の一覧と編集画面から)。 */}
            <PhotoStrip attachments={photos} limit={3} />
            {/* 「メモ」の札は外した(種類はアイコンで分かる)。カテゴリとタグは残す(第8弾 N-1)。 */}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {note.category && <Badge tone="accent">{note.category}</Badge>}
              {note.tags.map((tag) => (
                <Badge key={tag} tone="neutral">
                  #{tag}
                </Badge>
              ))}
            </div>
          </div>
        </div>

        <div className="note-widget__actions pointer-events-auto mt-auto flex items-center gap-2 border-t border-white/35 pt-3">
          {type === "memo" && (
            <>
              <button
                type="button"
                onClick={() => (hasManyLines ? setTaskSheetOpen(true) : convertToTask(note))}
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 transition-colors active:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                <CheckSquare size={14} />
                タスク化
              </button>
              <button
                type="button"
                onClick={() => convertToEvent(note)}
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 transition-colors active:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                <CalendarPlus size={14} />
                予定化
              </button>
            </>
          )}
          <button
            type="button"
            // 確認は聞かない。消したあと5秒間「元に戻す」が出る(UI/UX 調査メモ 第4弾 A-2。
            // お知らせは NotePage が出す)。
            onClick={() => {
              if (note.id) onDelete(note.id);
            }}
            aria-label="削除"
            // 押せる大きさは 28×28(axe の target-size は 24×24 以上。前は 30×22 で足りなかった。2026-11-30)。
            className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg text-xs text-slate-400 transition-colors active:bg-red-50 active:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/50"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    </ListRow>
    {/* シートはカードの外に置く(カードの中だと、カードの変形に引きずられて、一覧の途中に欠けて出る)。 */}
    {hasManyLines && (
      <MemoTaskSheet
        open={taskSheetOpen}
        onClose={() => setTaskSheetOpen(false)}
        title={note.title}
        body={note.body}
        onTitleOnly={() => void convertToTask(note)}
      />
    )}
    </>
  );
}
