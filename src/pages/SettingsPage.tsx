import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import type { Session } from "@supabase/auth-js";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarArrowUp, CalendarDays, Database, Image as ImageIcon, LayoutGrid, Mail, Pencil, PiggyBank, Plus, Sparkles, Trash2, Wallet } from "lucide-react";
import { db, ensureDefaultSettings } from "../db/schema";
import type { CategoryBudget, GmailAccount, SavingsGoal } from "../types";
import { sortSavingsGoals } from "../lib/savingsGoal";
import { AutoEventToggle } from "../components/settings/AutoEventToggle";
import { AutoTriageToggle } from "../components/settings/AutoTriageToggle";
import { DraftSenderNameSetting } from "../components/settings/DraftSenderNameSetting";
import { DiagnosticsCopyButton } from "../components/settings/DiagnosticsCopyButton";
import { EventPeopleManager } from "../components/settings/EventPeopleManager";
import { FeedbackInbox } from "../components/feedback/FeedbackInbox";
import { GoogleCalendarSyncControl } from "../components/settings/GoogleCalendarSyncControl";
import { HomeAddressSetting } from "../components/settings/HomeAddressSetting";
import { currentVersion, isUpdateAvailable, subscribeUpdateAvailable, updateToLatestNow } from "../lib/pwaUpdate";
import { SettingsOnlySectionContext, SettingsSection, SettingsToc, type SettingsTocItem } from "../components/settings/SettingsToc";
import { ActionList, ActionRow } from "../components/ui/ActionList";
import { useIsDesktop } from "../hooks/useIsDesktop";
import { sortCategoryBudgets, totalCategoryBudget, unbudgetedCategories } from "../lib/categoryBudget";
import { buildCalendarIcs, calendarIcsFilename, downloadIcs } from "../lib/ical";
import { exportBackup, importBackup } from "../lib/backup";
import { startGmailOAuth } from "../lib/gmail";
import { clearMailContentCache } from "../lib/mailContentCache";
import { probeTripCover, type TripCoverProbe } from "../lib/tripCovers";
import { auth, isSupabaseConfigured } from "../lib/supabase";
import { getSupabaseDataClient } from "../lib/supabaseData";
import { CHANGELOG, unreadChangelog } from "../lib/changelog";
import { getSeenChangelogId } from "../lib/changelogSeen";
import { formatDisplayDate } from "../lib/date";
import { PageHeader } from "../components/ui/PageHeader";
import { Badge } from "../components/ui/Badge";
import { Card } from "../components/ui/Card";
import { ListRow } from "../components/ui/ListRow";
import { Button } from "../components/ui/Button";
import { AmountInput, Input } from "../components/ui/Input";
import { Select } from "../components/ui/Select";
import { SwitchField } from "../components/ui/SwitchField";
import { SoccerTeamsCard } from "../components/settings/SoccerTeamsCard";
import { HiddenFeaturesCard } from "../components/settings/HiddenFeaturesCard";
import { SHEET_DEBUG_KEY } from "../components/ui/Sheet";
import { useToast } from "../components/ui/ToastProvider";
import { useConfirm } from "../components/ui/ConfirmProvider";

/** 開発・調べ用の項目(版の印・調査用の記録・画面の大きさの数字)を出すか。ログインして使う本人の画面だけ出し、
 * デモ(/demo)と、Supabase につながっていない撮影用・開発用の画面では出さない(2026-11-27、見せる画面に開発用の言葉が並んでいたため)。
 * 本人の画面では今までどおり出す — iPhone の白い画面などを調べる時に、すぐ使えるように。 */
const showDevTools = isSupabaseConfigured;

export default function SettingsPage() {
  const showToast = useToast();
  const isDesktop = useIsDesktop();
  const [searchParams, setSearchParams] = useSearchParams();
  const sectionParam = searchParams.get("section");
  const confirm = useConfirm();

  // 更新履歴の新着。読んだ印は画面を開いた時に進むので、ここでは数えるだけ。
  const [unreadCount] = useState(() => unreadChangelog(getSeenChangelogId()).length);

  useEffect(() => {
    ensureDefaultSettings();
  }, []);

  const [session, setSession] = useState<Session | null>(null);
  const [updating, setUpdating] = useState(false);
  const [versionNote, setVersionNote] = useState<string | null>(null);
  // 公開されている版を読めなかった時は、「最新です」と言い切らない(2026-11-12、公開先が止まっていた時に
  // 「最新です」と「読めませんでした」が並んでいた)。読めたら戻す。
  const [checkFailed, setCheckFailed] = useState(false);
  // 使う人には「最新です」か「新しい版があります」だけを出し、開発用の識別子は右に小さく(第8弾 ST-3)。
  const [newerAvailable, setNewerAvailable] = useState(() => isUpdateAvailable());
  useEffect(() => subscribeUpdateAvailable(() => setNewerAvailable(true)), []);
  async function handleUpdateNow() {
    setUpdating(true);
    const result = await updateToLatestNow();
    setCheckFailed(result === "unknown");
    if (result === "latest") setVersionNote("すでに最新版です");
    else if (result === "updating") setVersionNote("新しい版に切り替えています…");
    else setVersionNote("公開されている版を読めませんでした(通信を確かめてください)");
    setUpdating(false);
  }
  const [sheetDebug, setSheetDebug] = useState(() => {
    try {
      return window.localStorage.getItem(SHEET_DEBUG_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);

  const gmailAccounts = useLiveQuery(() => db.gmailAccounts.toArray(), []);
  const calendarEvents = useLiveQuery(() => db.calendarEvents.toArray(), []);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 貯金目標は「毎月の目標額1つ」から、名前つきで複数持てるテーブルへ移した
  // (db/schema.ts の v15)。並びは追加した順で、上の目標から順に埋まっていく。
  const savingsGoals = useLiveQuery(async () => sortSavingsGoals(await db.savingsGoals.toArray()), []);
  const [goalDraft, setGoalDraft] = useState<{ id?: string; name: string; amount: string } | null>(null);
  const goalTotal = (savingsGoals ?? []).reduce((sum, goal) => sum + goal.monthlyAmount, 0);
  const goalDraftAmount = Math.max(0, Math.round(Number(goalDraft?.amount ?? "") || 0));
  const goalDraftValid = Boolean(goalDraft && goalDraft.name.trim() && goalDraftAmount > 0);

  async function handleSaveGoal() {
    if (!goalDraft || !goalDraftValid) return;
    const name = goalDraft.name.trim();
    if (goalDraft.id) {
      await db.savingsGoals.update(goalDraft.id, { name, monthlyAmount: goalDraftAmount });
    } else {
      await db.savingsGoals.add({ name, monthlyAmount: goalDraftAmount, createdAt: Date.now() });
    }
    setGoalDraft(null);
    showToast(goalDraft.id ? "貯金目標を保存しました" : "貯金目標を追加しました");
  }

  async function handleDeleteGoal(goal: SavingsGoal) {
    if (!goal.id) return;
    if (!(await confirm({ title: `「${goal.name}」を削除します。よろしいですか?` }))) return;
    await db.savingsGoals.delete(goal.id);
    if (goalDraft?.id === goal.id) setGoalDraft(null);
    showToast("貯金目標を削除しました");
  }

  // カテゴリ別の予算。全体の予算(給与 - 固定費)とは別に持つ、カテゴリごとの上限。
  const categoryBudgets = useLiveQuery(async () => sortCategoryBudgets(await db.categoryBudgets.toArray()), []);
  const [budgetDraft, setBudgetDraft] = useState<{ id?: string; category: string; amount: string } | null>(null);
  const budgetTotal = totalCategoryBudget(categoryBudgets ?? []);
  const budgetDraftAmount = Math.max(0, Math.round(Number(budgetDraft?.amount ?? "") || 0));
  const budgetDraftValid = Boolean(budgetDraft && budgetDraft.category && budgetDraftAmount > 0);
  // 追加のときだけ「まだ予算の無いカテゴリ」に絞る。編集中は自分のカテゴリも選べないと、
  // 金額だけ直したいときに選択肢が空になる。
  const budgetCategoryOptions = budgetDraft?.id
    ? [budgetDraft.category, ...unbudgetedCategories(categoryBudgets ?? [])]
    : unbudgetedCategories(categoryBudgets ?? []);

  async function handleSaveBudget() {
    if (!budgetDraft || !budgetDraftValid) return;
    if (budgetDraft.id) {
      await db.categoryBudgets.update(budgetDraft.id, {
        category: budgetDraft.category,
        monthlyAmount: budgetDraftAmount,
      });
    } else {
      await db.categoryBudgets.add({
        category: budgetDraft.category,
        monthlyAmount: budgetDraftAmount,
        createdAt: Date.now(),
      });
    }
    setBudgetDraft(null);
    showToast(budgetDraft.id ? "予算を保存しました" : "予算を追加しました");
  }

  async function handleDeleteBudget(budget: CategoryBudget) {
    if (!budget.id) return;
    if (!(await confirm({ title: `「${budget.category}」の予算を削除します。よろしいですか?` }))) return;
    await db.categoryBudgets.delete(budget.id);
    if (budgetDraft?.id === budget.id) setBudgetDraft(null);
    showToast("予算を削除しました");
  }

  async function handleExport() {
    try {
      await exportBackup();
      showToast("バックアップを書き出しました");
    } catch {
      showToast("書き出せませんでした。もう一度お試しください", "error");
    }
  }

  function handleExportIcs() {
    const events = calendarEvents ?? [];
    if (events.length === 0) {
      showToast("書き出す予定がありません", "error");
      return;
    }
    try {
      downloadIcs(buildCalendarIcs(events), calendarIcsFilename());
      showToast(`${events.length}件の予定を書き出しました`);
    } catch {
      showToast("書き出せませんでした。もう一度お試しください", "error");
    }
  }

  async function handleImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const ok = await confirm({
      title: "現在のデータをすべて置き換えて復元します。よろしいですか?",
      confirmLabel: "復元する",
    });
    if (!ok) {
      e.target.value = "";
      return;
    }
    try {
      await importBackup(file);
      showToast("データを復元しました");
    } catch {
      showToast("復元できませんでした。LIFE HUB で書き出したファイルか確かめてください", "error");
    } finally {
      e.target.value = "";
    }
  }

  async function handleDisconnectGmail(account: GmailAccount) {
    // Best-effort — Google's revoke endpoint doesn't need the client secret, so it's safe to call from the browser.
    try {
      await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: `token=${encodeURIComponent(account.refreshToken)}`,
      });
    } catch {
      // ignore — we still remove the local account below
    }
    if (session) {
      // best-effort — removes the server-side copy of this account (it fed the former
      // Netlify checkGmailAndNotify poll, retired 2026-10-21); a missed delete is harmless
      // because Google's revoke above invalidates the token anyway.
      try {
        const supabase = await getSupabaseDataClient();
        await supabase.from("gmail_server_accounts").delete().eq("user_id", session.user.id).eq("email", account.email);
      } catch {
        // ignore
      }
    }
    if (account.id == null) return;
    const accountId = account.id;
    // 解除したアカウントのメール本文を、メモリの控えにも残さない。
    clearMailContentCache();
    await db.transaction("rw", [db.gmailAccounts, db.syncedEmails, db.draftReplies], async () => {
      await db.draftReplies.where("accountId").equals(accountId).delete();
      await db.syncedEmails.where("accountId").equals(accountId).delete();
      await db.gmailAccounts.delete(accountId);
    });
    showToast("Gmail連携を解除しました");
  }

  // 旅行の表紙写真が「その土地の写真」になるかを、その場で確かめるためのもの。
  // うまくいかない時に、キー未設定なのか・Places API が未有効なのか・写真が
  // 見つからなかったのかを、画面から切り分けられるようにする。
  const trips = useLiveQuery(() => db.trips.toArray(), []);
  const [coverProbe, setCoverProbe] = useState<TripCoverProbe | null>(null);
  const [coverChecking, setCoverChecking] = useState(false);

  async function handleCheckCover() {
    const trip = trips?.[0];
    setCoverChecking(true);
    try {
      // 旅行がまだ1件も無い端末でも確かめられるよう、その時は見本の旅行名で聞く。
      setCoverProbe(await probeTripCover(trip?.name ?? "神奈川旅行", trip?.destination ?? ""));
    } finally {
      setCoverChecking(false);
    }
  }

  // PC の目次(src/components/settings/SettingsToc.tsx)。並びは下の区切りと同じ。
  const tocItems: SettingsTocItem[] = [
    { id: "settings-news", label: "お知らせ", icon: Sparkles },
    { id: "settings-features", label: "使う機能", icon: LayoutGrid },
    { id: "settings-data", label: "データ", icon: Database },
    { id: "settings-schedule", label: "予定", icon: CalendarDays },
    { id: "settings-trip", label: "旅行", icon: ImageIcon },
    { id: "settings-money", label: "お金", icon: PiggyBank },
    { id: "settings-gmail", label: "Gmail", icon: Mail },
  ];

  // スマホは、最初は区切りの一覧だけ(Things のような形)。押すと ?section=<id> でその区切りだけを1画面に出す(2026-11-27)。
  // 前は全部のカードが縦に並び、約14画面ぶんの長さだった。PC は今までどおり左の目次＋全部(?section= ならそこへ送る)。
  const mobileSection = isDesktop ? undefined : (tocItems.find((item) => item.id === sectionParam)?.id ?? null);
  const mobileSectionLabel = tocItems.find((item) => item.id === mobileSection)?.label;
  useEffect(() => {
    if (!isDesktop || !sectionParam) return;
    document.getElementById(sectionParam)?.scrollIntoView({ block: "start" });
  }, [isDesktop, sectionParam]);

  if (mobileSection === null) {
    return (
      <div className="spatial-page settings-page micro-contrast mx-auto max-w-[1040px] pb-10">
        <PageHeader title="設定" backTo="/" />
        <div className="settings-menu px-5">
          <ActionList title="設定の項目">
            {tocItems.map((item) => (
              <ActionRow key={item.id} icon={item.icon} label={item.label} onClick={() => setSearchParams({ section: item.id })} />
            ))}
          </ActionList>
        </div>
      </div>
    );
  }

  return (
    <div className="spatial-page settings-page micro-contrast mx-auto max-w-[1040px] pb-10 lg:pb-8">
      <PageHeader title={mobileSectionLabel ?? "設定"} backTo={mobileSectionLabel ? "/settings" : "/"} />

      {/* スマホは開いた区切りのカードが1列。PC は左に目次、右に区切りごとのカード(1区切り2列)。 */}
      <SettingsOnlySectionContext.Provider value={mobileSection}>
      <div className="system-control-panel settings-account-grid grid gap-3 px-5 lg:grid-cols-[10.5rem_minmax(0,1fr)] lg:items-start lg:!gap-x-10 lg:px-8 lg:pt-1">
        <SettingsToc items={tocItems} />
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-9">
          <SettingsSection id="settings-news" label="お知らせ">
            <Card className="system-section system-section--changelog lg:col-span-2">
              <div className="system-section__header">
                <div className="system-section__identity"><span><Sparkles size={17} /></span><div><h2>更新履歴</h2></div></div>
                {unreadCount > 0 && <Badge tone="accent">新着 {unreadCount}件</Badge>}
              </div>
              <p className="system-section__description text-xs text-slate-500">
                このアプリに入った変更を、使う人から見た形でまとめています。
                <span className="whitespace-nowrap">最終更新 {formatDisplayDate(CHANGELOG[0].date)}。</span>
              </p>
              {/* 「反映された?」をその場で確かめる(2026-10-12)。押すと、公開されている版と見比べて、違えば切り替える。 */}
              <div className="system-state-control">
                <div>
                  <span>いま使っている版</span>
                  <strong>
                    {newerAvailable ? "新しい版があります(押すと更新)" : checkFailed ? "最新か確かめられていません" : "最新です"}
                    {/* 版の印(コミットの頭7文字・開発中は dev)は、本人の画面だけ。デモ・撮影用の画面では出さない(2026-11-27)。 */}
                    {showDevTools && <span className="settings-version-id">({currentVersion()})</span>}
                  </strong>
                </div>
                {/* 最新の時は大きなボタンを出さない(2026-11-27。「最新です」の横に「最新版にする」が並んでいた)。
                    確かめ直したい時のために、小さな文字のボタンだけ残す。 */}
                {newerAvailable || checkFailed ? (
                  <small>{versionNote ?? "押すと最新版を確かめます"}</small>
                ) : (
                  <button type="button" className="settings-recheck" onClick={handleUpdateNow} disabled={updating}>
                    {updating ? "確かめています…" : versionNote ?? "もう一度確かめる"}
                  </button>
                )}
              </div>
              {(newerAvailable || checkFailed) && (
                <div className="system-section__actions">
                  <Button variant="secondary" className="w-full" onClick={handleUpdateNow} disabled={updating}>
                    {updating ? "確かめています…" : "最新版にする"}
                  </Button>
                </div>
              )}
              <div className="system-section__actions">
                <Link
                  to="/changelog"
                  className="app-button inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-none border border-white/60 bg-white/35 px-4 py-2.5 text-sm font-medium text-accent shadow-[inset_0_1px_0_rgba(255,255,255,.6)] transition-[background-color,box-shadow] duration-200 ease-out hover:bg-white/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
                >
                  何が変わったかを見る
                </Link>
              </div>
              {showDevTools && <DiagnosticsCopyButton />}
            </Card>

            <FeedbackInbox />
          </SettingsSection>

          <SettingsSection id="settings-features" label="使う機能" showLabel={false}>
            <HiddenFeaturesCard />
          </SettingsSection>

          <SettingsSection id="settings-data" label="データ">
            <Card className="system-section system-section--data lg:col-span-2">
              <div className="system-section__header">
                <div className="system-section__identity"><span><Database size={17} /></span><div><h2>データ管理</h2></div></div>
                <div className="system-status is-online"><i />{session ? "端末内 + 同期" : "端末内"}</div>
              </div>
              <p className="system-section__description text-xs text-slate-500">
                {session
                  ? "データはこの端末に保存し、ログインしている間はほかの端末と同期しています。念のためバックアップを取っておくと安心です。"
                  : "データはこの端末の中にだけ保存されています。バックアップを取っておくと安心です。"}
              </p>
              <div className="system-state-control">
                <div><span>保存先</span><strong>{session ? "この端末 + 同期" : "この端末"}</strong></div>
                <small>{session ? "ほかの端末と自動で同期" : "ほかの端末とは同期しません"}</small>
              </div>
              <div className="system-section__actions flex gap-3">
                <Button variant="secondary" className="flex-1" onClick={handleExport}>
                  書き出す
                </Button>
                <Button variant="secondary" className="flex-1" onClick={() => fileInputRef.current?.click()}>
                  復元する
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json"
                  onChange={handleImport}
                  className="hidden"
                />
              </div>
              {/* 入力画面がキーボードにかぶる時に、iPhone の実際の数字を見るため(2026-10-12)。調べ用なので本人の画面だけ。 */}
              {showDevTools && (
              <SwitchField
                label="入力画面に、画面の大きさの数字を出す"
                hint="入力画面がキーボードにかぶる時の調べ用です。入れると、入力画面の見出しの下に小さく数字が出ます。"
                checked={sheetDebug}
                onChange={(on) => {
                  setSheetDebug(on);
                  try {
                    if (on) window.localStorage.setItem(SHEET_DEBUG_KEY, "1");
                    else window.localStorage.removeItem(SHEET_DEBUG_KEY);
                  } catch {
                    // 覚えられない環境では、数字は出ないだけ
                  }
                }}
              />
              )}
            </Card>
          </SettingsSection>

          <SettingsSection id="settings-schedule" label="予定">
            <EventPeopleManager />

            <SoccerTeamsCard />

            <Card className="system-section system-section--calendar lg:col-span-2">
              <div className="system-section__header">
                <div className="system-section__identity"><span><CalendarArrowUp size={17} /></span><div><h2>カレンダーへ書き出す</h2></div></div>
                <div className={`system-status ${(calendarEvents ?? []).length > 0 ? "is-online" : ""}`}><i />{calendarEvents === undefined ? "確認中" : `${calendarEvents.length}件`}</div>
              </div>
              <p className="system-section__description text-xs text-slate-500">
                予定をまとめて .ics ファイルにします。iPhoneの標準カレンダーやGoogleカレンダーに取り込めます。
                書き出した時点の写しなので、あとでこのアプリ側を直しても取り込んだ先には反映されません。
              </p>
              <div className="system-state-control">
                <div><span>書き出す対象</span><strong>予定 {(calendarEvents ?? []).length}件</strong></div>
                <small>タスクは含みません</small>
              </div>
              <div className="system-section__actions">
                <Button variant="secondary" className="w-full" onClick={handleExportIcs} disabled={calendarEvents === undefined}>
                  .icsで書き出す
                </Button>
              </div>
            </Card>
          </SettingsSection>

          <SettingsSection id="settings-trip" label="旅行">
            <Card className="system-section system-section--tripcover lg:col-span-2">
              <div className="system-section__header">
                <div className="system-section__identity"><span><ImageIcon size={17} /></span><div><h2>旅行の表紙写真</h2></div></div>
                <div className={`system-status ${coverProbe?.ok ? "is-online" : ""}`}><i />{coverProbe ? (coverProbe.ok ? "取得できました" : "取得できません") : "未確認"}</div>
              </div>
              <p className="system-section__description text-xs text-slate-500">
                旅行名から地名をAIが読み取り、その土地の写真を表紙にします。写真が変わらない時は、ここで理由を確かめられます。
              </p>
              {coverProbe && (
                <div className="system-state-control">
                  <div className="min-w-0">
                    <span>結果</span>
                    <strong className="block whitespace-normal text-xs leading-relaxed">{coverProbe.message}</strong>
                  </div>
                  {coverProbe.url && (
                    <img src={coverProbe.url} alt="" className="h-14 w-20 shrink-0 rounded-lg object-cover" />
                  )}
                </div>
              )}
              <div className="system-section__actions">
                <Button variant="secondary" className="w-full" onClick={handleCheckCover} disabled={coverChecking}>
                  {coverChecking ? "確かめています…" : "いま写真が取れるか確かめる"}
                </Button>
              </div>
            </Card>

            <HomeAddressSetting />
          </SettingsSection>

          <SettingsSection id="settings-money" label="お金">
            <Card className="system-section system-section--savings">
              <div className="system-section__header">
                <div className="system-section__identity"><span><PiggyBank size={17} /></span><div><h2>貯金目標</h2></div></div>
                <div className={`system-status ${goalTotal > 0 ? "is-online" : ""}`}><i />{goalTotal > 0 ? `${(savingsGoals ?? []).length}件` : "未設定"}</div>
              </div>
              <p className="system-section__description text-xs text-slate-500">
                「旅行用」「生活防衛費用」のように名前を付けて、いくつでも持てます。毎月これだけ残したい、という金額です。
                お金管理のサマリーに、今期の残額が目標に届きそうかを目標ごとに出します(上から順に埋まっていきます)。
              </p>
              <div className="system-state-control">
                <div><span>目標の合計</span><strong>¥{goalTotal.toLocaleString()} / 月</strong></div>
                <small>{goalTotal > 0 ? "サマリーに表示中" : "未設定"}</small>
              </div>

              {(savingsGoals ?? []).length > 0 && (
                <div className="system-account-list space-y-2">
                  {(savingsGoals ?? []).map((goal) => (
                    <ListRow key={goal.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-slate-700">{goal.name}</p>
                        <p className="text-[11px] tabular-nums text-slate-500">¥{goal.monthlyAmount.toLocaleString()} / 月</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setGoalDraft({ id: goal.id, name: goal.name, amount: String(goal.monthlyAmount) })}
                          aria-label={`${goal.name}を編集`}
                          className="settings-row-action"
                        >
                          <Pencil size={16} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteGoal(goal)}
                          aria-label={`${goal.name}を削除`}
                          className="settings-row-action is-danger"
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </div>
                    </ListRow>
                  ))}
                </div>
              )}

              {goalDraft ? (
                <div className="mt-3 space-y-3 border-t border-white/40 pt-3">
                  <Input
                    label="名前"
                    value={goalDraft.name}
                    onChange={(e) => setGoalDraft({ ...goalDraft, name: e.target.value })}
                    placeholder="旅行用"
                    maxLength={30}
                  />
                  <AmountInput
                    label="毎月の目標額"
                    hint="1円以上で登録できます。"
                    value={goalDraft.amount}
                    onChange={(e) => setGoalDraft({ ...goalDraft, amount: e.target.value })}
                    min={0}
                    placeholder="0"
                  />
                  <div className="flex gap-3">
                    <Button variant="secondary" className="flex-1" onClick={() => setGoalDraft(null)}>
                      やめる
                    </Button>
                    <Button className="flex-1" onClick={handleSaveGoal} disabled={!goalDraftValid}>
                      {goalDraft.id ? "保存" : "追加"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="system-section__actions">
                  <Button variant="secondary" className="w-full" onClick={() => setGoalDraft({ name: "", amount: "" })}>
                    {/* 「+」は文字ではなくアイコンで(2026-11-26 仕上げ②。アイコンの決まりにそろえる)。 */}
                    {(savingsGoals ?? []).length > 0 ? (
                      <>
                        <Plus size={18} aria-hidden="true" />
                        目標を追加
                      </>
                    ) : (
                      "貯金目標を作る"
                    )}
                  </Button>
                </div>
              )}
            </Card>

            <Card className="system-section system-section--budget">
              <div className="system-section__header">
                <div className="system-section__identity"><span><Wallet size={17} /></span><div><h2>カテゴリ別の予算</h2></div></div>
                <div className={`system-status ${budgetTotal > 0 ? "is-online" : ""}`}><i />{budgetTotal > 0 ? `${(categoryBudgets ?? []).length}件` : "未設定"}</div>
              </div>
              <p className="system-section__description text-xs text-slate-500">
                「食費は月3万円まで」のように、カテゴリごとの上限を決められます。
                お金管理のサマリーに、今期どのカテゴリで使いすぎているかを出します
                (集計は全体の残額と同じく、給料日から次の給料日までの1期ぶんです)。
              </p>
              <div className="system-state-control">
                <div><span>上限の合計</span><strong>¥{budgetTotal.toLocaleString()} / 月</strong></div>
                <small>{budgetTotal > 0 ? "サマリーに表示中" : "未設定"}</small>
              </div>

              {(categoryBudgets ?? []).length > 0 && (
                <div className="system-account-list space-y-2">
                  {(categoryBudgets ?? []).map((budget) => (
                    <ListRow key={budget.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-slate-700">{budget.category}</p>
                        <p className="text-[11px] tabular-nums text-slate-500">¥{budget.monthlyAmount.toLocaleString()} / 月</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setBudgetDraft({ id: budget.id, category: budget.category, amount: String(budget.monthlyAmount) })
                          }
                          aria-label={`${budget.category}の予算を編集`}
                          className="settings-row-action"
                        >
                          <Pencil size={16} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteBudget(budget)}
                          aria-label={`${budget.category}の予算を削除`}
                          className="settings-row-action is-danger"
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </div>
                    </ListRow>
                  ))}
                </div>
              )}

              {budgetDraft ? (
                <div className="mt-3 space-y-3 border-t border-white/40 pt-3">
                  <Select
                    label="カテゴリ"
                    value={budgetDraft.category}
                    onChange={(e) => setBudgetDraft({ ...budgetDraft, category: e.target.value })}
                  >
                    {budgetCategoryOptions.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </Select>
                  <AmountInput
                    label="1か月あたりの上限"
                    hint="1円以上で登録できます。"
                    value={budgetDraft.amount}
                    onChange={(e) => setBudgetDraft({ ...budgetDraft, amount: e.target.value })}
                    min={0}
                    placeholder="0"
                  />
                  <div className="flex gap-3">
                    <Button variant="secondary" className="flex-1" onClick={() => setBudgetDraft(null)}>
                      やめる
                    </Button>
                    <Button className="flex-1" onClick={handleSaveBudget} disabled={!budgetDraftValid}>
                      {budgetDraft.id ? "保存" : "追加"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="system-section__actions">
                  <Button
                    variant="secondary"
                    className="w-full"
                    disabled={budgetCategoryOptions.length === 0}
                    onClick={() => setBudgetDraft({ category: budgetCategoryOptions[0], amount: "" })}
                  >
                    {budgetCategoryOptions.length === 0
                      ? "すべてのカテゴリに設定済み"
                      : (categoryBudgets ?? []).length > 0
                        ? (
                          <>
                            <Plus size={18} aria-hidden="true" />
                            カテゴリを追加
                          </>
                        )
                        : "カテゴリ別の予算を作る"}
                  </Button>
                </div>
              )}
            </Card>
          </SettingsSection>

          <SettingsSection id="settings-gmail" label="Gmail">
            <Card className="system-section system-section--gmail lg:col-span-2">
              <div className="system-section__header">
                <div className="system-section__identity"><span><Mail size={17} /></span><div><h2>Gmail</h2></div></div>
                <div className={`system-status ${gmailAccounts && gmailAccounts.length > 0 ? "is-online" : ""}`}><i />{gmailAccounts === undefined ? "確認中" : gmailAccounts.length > 0 ? "連携中" : "未連携"}</div>
              </div>
              <p className="system-section__description text-xs text-slate-500">
                受信メールにAIが返信案を作成します。日時が書かれているメールには「予定を追加しますか?」と提案します
                (提案するかどうかの判断は端末の中だけで行い、押したときだけ内容を読み取ります)。
                連携情報はこの端末にのみ保存されます。
              </p>
              <div className="system-state-control">
                <div><span>接続状態</span><strong>{gmailAccounts && gmailAccounts.length > 0 ? `${gmailAccounts.length} アカウント` : "未接続"}</strong></div>
                <small>{gmailAccounts && gmailAccounts.length > 0 ? "AI返信 利用可" : "AI返信 利用不可"}</small>
              </div>
              {gmailAccounts && gmailAccounts.length > 0 && <AutoEventToggle />}
              {gmailAccounts && gmailAccounts.length > 0 && <AutoTriageToggle />}
              {gmailAccounts && gmailAccounts.length > 0 && <DraftSenderNameSetting />}
              {gmailAccounts && gmailAccounts.length > 0 && (
                <div className="system-account-list space-y-2">
                  {gmailAccounts.map((account) => (
                    <ListRow key={account.id} className="flex flex-col gap-2 py-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="truncate text-sm text-slate-700">{account.email}</span>
                        <button
                          type="button"
                          onClick={() => handleDisconnectGmail(account)}
                          aria-label={`${account.email}の連携を解除`}
                          className="settings-row-action is-danger is-text"
                        >
                          解除
                        </button>
                      </div>
                      {/* Gmailと同じGoogleログインで、カレンダーの予定も取り込む(依頼「Googleカレンダーと双方向で同期したい」の第1段)。 */}
                      <GoogleCalendarSyncControl account={account} />
                    </ListRow>
                  ))}
                </div>
              )}
              <div className="system-section__actions">
                <Button variant="secondary" className="w-full" onClick={startGmailOAuth}>
                  {gmailAccounts && gmailAccounts.length > 0 ? (
                    <>
                      <Plus size={18} aria-hidden="true" />
                      アカウントを追加
                    </>
                  ) : (
                    "連携する"
                  )}
                </Button>
              </div>
            </Card>
          </SettingsSection>

        </div>
      </div>
      </SettingsOnlySectionContext.Provider>
    </div>
  );
}
