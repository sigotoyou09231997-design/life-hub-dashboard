import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { NotebookPen, Plus } from "lucide-react";
import { db } from "../../db/schema";
import type { DiaryEntry, Note, NoteType } from "../../types";
import { NOTE_TYPE_DEFS, getNoteType } from "../../lib/noteTypes";
import { selectOnThisDay, selectStandaloneDiaries } from "../../lib/diaryEntries";
import { todayStr } from "../../lib/date";
import { deleteAttachmentsFor } from "../../lib/attachments";
import { AREA_ACCENT_STYLE } from "../../lib/areaColors";
import { PageHeader } from "../../components/ui/PageHeader";
import { PageFab } from "../../components/ui/PageFab";
import { Sheet } from "../../components/ui/Sheet";
import { Tabs } from "../../components/ui/Tabs";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { NoteList } from "../../components/notes/NoteList";
import { MemoForm } from "../../components/notes/MemoForm";
import { ChecklistForm } from "../../components/notes/ChecklistForm";
import { ShoppingForm } from "../../components/notes/ShoppingForm";
import { DiaryList } from "../../components/diary/DiaryList";
import { OnThisDay } from "../../components/diary/OnThisDay";
import { DiaryForm } from "../../components/diary/DiaryForm";
import { useToast } from "../../components/ui/ToastProvider";
import { deleteRowWithUndo, quoted } from "../../components/ui/undoToast";
import { useWithoutPendingDeletes } from "../../hooks/usePendingDeletes";
import { ListSkeleton } from "../../components/ui/ListSkeleton";
import { useDelayedFlag } from "../../hooks/useDelayedFlag";
import { useNotesStatus } from "../../hooks/usePageStatus";

type Editing = { mode: "new"; type: NoteType } | { mode: "edit"; note: Note } | null;
type Tab = "notes" | "diary";

const FORM_TITLE: Record<NoteType, { new: string; edit: string }> = {
  memo: { new: "メモを追加", edit: "メモを編集" },
  checklist: { new: "チェックリストを追加", edit: "チェックリストを編集" },
  shopping: { new: "買い物リストを追加", edit: "買い物リストを編集" },
};

export default function NotePage() {
  const notesStatus = useNotesStatus();
  const showToast = useToast();
  const [tab, setTab] = useState<Tab>("notes");
  const [addTypeOpen, setAddTypeOpen] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);
  const [editingDiary, setEditingDiary] = useState<DiaryEntry | "new" | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  // まとめて検索の「メモを書く」やホームの「＋」から ?new=note で来たときは、右下の「＋」と
  // 同じ「何を追加しますか?」を開いた状態で始める。保存したものが見えるよう、メモ・リストの
  // タブへ移す。開いたら印はURLから消す(残すと、閉じたあとの再読み込みや戻るでまた開く)。
  // ExpensePage.tsx の ?new=expense と同じ作り。
  useEffect(() => {
    if (searchParams.get("new") !== "note") return;
    setTab("notes");
    setAddTypeOpen(true);
    const rest = new URLSearchParams(searchParams);
    rest.delete("new");
    setSearchParams(rest, { replace: true });
  }, [searchParams, setSearchParams]);

  const notesResult = useLiveQuery(() => db.notes.toArray(), []);
  const showSkeleton = useDelayedFlag(notesResult === undefined);
  // 「削除しました・元に戻す」の間は、まだ DB にあるメモを隠す(UI/UX 調査メモ 第4弾 A-2、
  // src/lib/deferredDelete.ts)。
  const notes = useWithoutPendingDeletes("notes", notesResult);

  const diaryEntries = useLiveQuery(() => db.diaryEntries.toArray().then(selectStandaloneDiaries), []);
  const showDiarySkeleton = useDelayedFlag(diaryEntries === undefined);

  // 「1年前の今日」は旅行中に書いたものも含めて拾う(振り返りたいのはその日であって、
  // 旅行の中か外かではない)ので、絞り込む前の全件から出す。
  const onThisDay = useLiveQuery(
    () => db.diaryEntries.toArray().then((all) => selectOnThisDay(all, todayStr())),
    [],
  );

  const editingType = editing ? (editing.mode === "new" ? editing.type : getNoteType(editing.note)) : null;
  const editingInitial = editing?.mode === "edit" ? editing.note : undefined;

  function closeEditing() {
    setEditing(null);
  }

  function handleSaved() {
    closeEditing();
    showToast("保存しました");
  }

  function handleDelete(id: string) {
    // 確認は聞かずに一覧から消し、5秒間「元に戻す」を出す(UI/UX 調査メモ 第4弾 A-2)。
    // 本当に消すのはお知らせが閉じた時(src/lib/deferredDelete.ts)。貼った写真と場所リマインドも
    // その時に一緒に落とす(src/lib/undoableDeletes.ts)。
    const title = notes?.find((n) => n.id === id)?.title;
    deleteRowWithUndo("note", id, `${quoted(title) || "メモ"}を削除しました`);
  }

  return (
    <div className="spatial-page notes-page micro-contrast pb-10 lg:pb-8" style={AREA_ACCENT_STYLE.notes}>
      <PageHeader title="メモ・リスト" subtitle={notesStatus ?? ""} backTo="/" photo="notes" />

      <div className="spatial-page-tabs mx-5 mb-4 lg:mx-8 lg:mb-6 lg:max-w-[420px]">
        <Tabs
          options={[
            { value: "notes", label: "メモ" },
            { value: "diary", label: "日記" },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>

      <div className="spatial-page-content notes-workspace px-5 lg:px-8">
        {tab === "notes" &&
          (showSkeleton ? (
            <ListSkeleton />
          ) : (
            <NoteList
              notes={notes ?? []}
              onEdit={(note) => setEditing({ mode: "edit", note })}
              onDelete={handleDelete}
              onAdd={() => setAddTypeOpen(true)}
            />
          ))}

        {tab === "diary" && !showDiarySkeleton && (
          <OnThisDay items={onThisDay ?? []} onOpen={(item) => setEditingDiary(item.entry)} />
        )}

        {tab === "diary" &&
          (showDiarySkeleton ? (
            <ListSkeleton />
          ) : (diaryEntries ?? []).length === 0 ? (
            // 日記0件のときはこのカード1枚しか出ず、下に背景写真だけの帯が残る。
            // カードを画面の下まで伸ばす(.is-empty-fill、foundation/surfaces.css)。
            <div className="is-empty-fill">
              <EmptyState
                icon={NotebookPen}
                illustration="diary"
                title="まだ白いページです"
                description="旅行に関係なく、その日のことを一行から残せます。"
                action={{ label: "日記を書く", onClick: () => setEditingDiary("new") }}
                card
              />
            </div>
          ) : (
            <>
              <DiaryList
                entries={diaryEntries ?? []}
                onEdit={(entry) => setEditingDiary(entry)}
                onDelete={(id) => {
                  void Promise.all([db.diaryEntries.delete(id), deleteAttachmentsFor("diary", id)]);
                  showToast("削除しました");
                }}
              />
              <Button className="mt-4 w-full" onClick={() => setEditingDiary("new")}>
                日記を書く
              </Button>
            </>
          ))}
      </div>

      {/* 追加ボタンは他のページと同じ画面右下(src/components/ui/PageFab.tsx)。
          日記タブにいるときは、選ばせずに日記の入力へ直行する。 */}
      <PageFab
        onClick={() => (tab === "diary" ? setEditingDiary("new") : setAddTypeOpen(true))}
        label={tab === "diary" ? "日記を書く" : "メモ・リストを追加"}
      >
        <Plus size={24} />
      </PageFab>

      <Sheet open={addTypeOpen} onClose={() => setAddTypeOpen(false)} title="何を追加しますか?">
        {/* 選ぶだけの画面なので、入力欄と同じ面ではなく「押す的」として見せる。 */}
        <div className="choice-grid choice-grid--three">
          {NOTE_TYPE_DEFS.map((def) => {
            const Icon = def.icon;
            return (
              <button
                key={def.value}
                type="button"
                onClick={() => {
                  setAddTypeOpen(false);
                  setEditing({ mode: "new", type: def.value });
                }}
                className="choice-grid__option"
              >
                <span className="choice-grid__icon">
                  <Icon size={22} />
                </span>
                <strong>{def.label}</strong>
              </button>
            );
          })}
        </div>
      </Sheet>

      <Sheet
        open={editing !== null}
        onClose={closeEditing}
        title={editingType ? FORM_TITLE[editingType][editing?.mode === "new" ? "new" : "edit"] : undefined}
      >
        {editingType === "memo" && (
          <MemoForm initial={editingInitial} onSaved={handleSaved} onCancel={closeEditing} />
        )}
        {editingType === "checklist" && (
          <ChecklistForm initial={editingInitial} onSaved={handleSaved} onCancel={closeEditing} />
        )}
        {editingType === "shopping" && (
          <ShoppingForm initial={editingInitial} onSaved={handleSaved} onCancel={closeEditing} />
        )}
      </Sheet>

      <Sheet
        open={editingDiary !== null}
        onClose={() => setEditingDiary(null)}
        title={editingDiary === "new" ? "日記を書く" : "日記を編集"}
      >
        {editingDiary && (
          <DiaryForm
            initial={editingDiary === "new" ? undefined : editingDiary}
            onSaved={() => {
              setEditingDiary(null);
              showToast("保存しました");
            }}
            onCancel={() => setEditingDiary(null)}
          />
        )}
      </Sheet>
    </div>
  );
}
