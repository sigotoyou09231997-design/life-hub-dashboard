import { useEffect, useState, type FormEvent } from "react";
import { Input } from "../ui/Input";
import { Button } from "../ui/Button";
import { useToast } from "../ui/ToastProvider";
import { loadLocalDraftSenderName, normalizeDraftSenderName, refreshDraftSenderName, saveDraftSenderName } from "../../lib/draftSenderName";

/**
 * AI の返信下書きの「〇〇です。」に入れる名前(src/lib/draftSenderName.ts)。
 * 空のままなら、下書きは「お世話になっております。」だけで始まり、名乗りの行は付かない。
 */
export function DraftSenderNameSetting() {
  const showToast = useToast();
  const [saved, setSaved] = useState(() => loadLocalDraftSenderName() ?? "");
  const [value, setValue] = useState(saved);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void refreshDraftSenderName().then((name) => {
      if (cancelled) return;
      setSaved(name);
      setValue((current) => (current === saved ? name : current));
    });
    return () => {
      cancelled = true;
    };
    // 開いた時に1回だけ、別の端末で変えた名前に追いつく。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const next = normalizeDraftSenderName(value);
  const changed = next !== saved;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!changed || saving) return;
    setSaving(true);
    const synced = await saveDraftSenderName(next);
    setSaving(false);
    setSaved(next);
    setValue(next);
    showToast(
      synced
        ? next
          ? `返信の名乗りを「${next}です。」にしました`
          : "返信の名乗りを付けないようにしました"
        : "この端末には保存しました。ほかの端末にも揃えるには、つながっている時にもう一度保存してください",
    );
  }

  return (
    <form className="my-3 flex items-end gap-2 px-1" onSubmit={handleSubmit}>
      <div className="min-w-0 flex-1">
        <Input
          label="返信の名乗り"
          optional
          hint={next ? `下書きは「お世話になっております。${next}です。」で始まります` : "空のままなら、下書きに名乗りの行を付けません"}
          placeholder="例: 山田"
          maxLength={20}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          autoComplete="family-name"
        />
      </div>
      <Button type="submit" variant="secondary" disabled={!changed || saving} className="shrink-0">
        {saving ? "保存中" : "保存"}
      </Button>
    </form>
  );
}
