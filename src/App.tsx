import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { APP_PAGES } from "./lib/commandPalette";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import type { Session } from "@supabase/auth-js";
import { ensureDefaultSettings } from "./db/schema";
import { auth, isSupabaseConfigured } from "./lib/supabase";
import { clearShownPushNotifications, retirePushSubscription } from "./lib/pushNotifications";
import { flushDueSnoozedNotifications } from "./lib/snoozedNotifications";
import { startSync, stopSync } from "./lib/syncRuntime";
import { ensureDataOwner } from "./lib/dataOwner";
import { useBootStallWatch } from "./lib/bootStall";
import { useGmailStateRealtime } from "./hooks/useGmailStateRealtime";
import { logLifecycle } from "./lib/lifecycleLog";
import { IS_ADDING_ACCOUNT } from "./lib/accounts";
import { isOAuthConsentPath, rememberPendingConsent } from "./lib/oauthConsent";
import { refreshViewportGap } from "./lib/viewport";
import { finishAddAccount, isRestarting, rememberSignedInAccount } from "./lib/accountSwitch";
import { hasInterruptedDeletes } from "./lib/deferredDelete";
import { replayInterruptedDeletes } from "./lib/undoableDeletes";
import { ToastProvider } from "./components/ui/ToastProvider";
import { ConfirmProvider } from "./components/ui/ConfirmProvider";
import { InAppFeedbackButton } from "./components/feedback/FeedbackButton";
import { AddChooserHost } from "./components/layout/AddChooser";
import { UpdateBanner } from "./components/ui/UpdateBanner";
import { AmbientBackground } from "./components/layout/AmbientBackground";
import { pageBackground } from "./lib/pageBackground";
import { usePageSheet } from "./hooks/usePageSheet";
import { PageSkeleton } from "./components/ui/PageSkeleton";
import { AppHeader } from "./components/layout/AppHeader";
import { DemoBanner } from "./components/layout/DemoBanner";
import { IS_DEMO } from "./lib/demoMode";
import { DesktopSidebar } from "./components/layout/DesktopSidebar";
import { QuickActionBar } from "./components/layout/QuickActionBar";
import { usePageMotion } from "./hooks/usePageMotion";
import { useDesignMotion } from "./hooks/useDesignMotion";
import { useExpandNavigation } from "./hooks/useExpandNavigation";
import { usePlaceReminderWatch } from "./hooks/usePlaceReminderWatch";
import { installCalendarExportWatcher } from "./lib/googleCalendarExportWatch";
import { HiddenFeaturesSync } from "./components/layout/HiddenFeaturesSync";

import AuthGatePage from "./pages/AuthGatePage";
import { markLoggedIn } from "./lib/loginMemory";
import { SkipLink } from "./components/layout/SkipLink";
import TopPage from "./pages/TopPage";
import AuthCallbackPage from "./pages/AuthCallbackPage";

const SchedulePage = lazy(() => import("./pages/SchedulePage"));
const TripsPage = lazy(() => import("./pages/TripsPage"));
const TripDetailPage = lazy(() => import("./pages/TripDetailPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const AiNewsPage = lazy(() => import("./pages/AiNewsPage"));
const AccountPage = lazy(() => import("./pages/AccountPage"));
const ChangelogPage = lazy(() => import("./pages/ChangelogPage"));
const ReviewPage = lazy(() => import("./pages/ReviewPage"));
const ExpensePage = lazy(() => import("./pages/records/ExpensePage"));
const NotePage = lazy(() => import("./pages/records/NotePage"));
const GmailPage = lazy(() => import("./pages/GmailPage"));
const GmailMailPage = lazy(() => import("./pages/GmailMailPage"));
const GmailCallbackPage = lazy(() => import("./pages/GmailCallbackPage"));
const SharedTripPage = lazy(() => import("./pages/SharedTripPage"));
const OAuthConsentPage = lazy(() => import("./pages/OAuthConsentPage"));

/** 共有リンクで開く閲覧専用ページ。ログインの壁の外に出す唯一のページ
 * (/auth/callback と同じ扱い)。src/lib/tripShare.ts。 */
const SHARED_TRIP_PREFIX = "/share/trip/";

function LazyRoute({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={<PageSkeleton />}
    >
      {children}
    </Suspense>
  );
}

/** 画面のどこからでも使う土台(トースト・確認ダイアログ)をまとめる。 */
function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <ConfirmProvider>{children}</ConfirmProvider>
    </ToastProvider>
  );
}

export default function App() {
  const location = useLocation();
  // HOME以外の全ページに、HOMEと同じ出現アニメーションとスクロール連動を与える。
  const pageMotionRef = usePageMotion<HTMLDivElement>(location.pathname);
  useDesignMotion(location.pathname);
  useExpandNavigation();
  // 写真の上に乗る白いシートの始まりを、画面ごとの見出しの下端に合わせる(src/hooks/usePageSheet.ts)。
  usePageSheet(location.pathname);
  // 場所リマインドの見張り。下の早期returnより前に置く(フックの数を変えないため)。
  // リマインドが1件も無いうちは位置情報に触らないので、使っていない人には何も起きない。
  usePlaceReminderWatch();
  // 予定を足した・変えた・消した数秒後に、Googleカレンダーへ書き出す見張り(同期を入にしてある人だけ動く)。
  useEffect(() => {
    installCalendarExportWatcher();
  }, []);
  // 画面を切り替えたら、画面下に貼りつくもの(追従ナビ・追加ボタン)の位置を測り直す。
  // iOSは、キーボードが出ている入力欄が画面ごと消えると focusout を出さないことが
  // あり、そのままだと短いままの画面の高さが残って、ナビとボタンが画面の途中に
  // 貼りついたままになる(src/lib/viewport.ts の refreshViewportGap 参照)。
  useEffect(() => {
    refreshViewportGap();
  }, [location.pathname]);
  // 一覧(/gmail)だけ、内部スクロールのメールリストを1画面に収める固定高さのflex
  // レイアウト(下記)が必要。/gmail/mail/:id(一覧から同じタブで開くメール1通の画面)は
  // 他の通常ページと同じ、ページ全体が自然にスクロールする挙動にする — 固定高さ+
  // overflow-hiddenのままだと、長い本文/AI返信文が内部スクロール領域に閉じ込められ、
  // スクロールしないと全文が見えなくなってしまうため(2026-08-15 修正)。
  const isGmailListRoute = location.pathname === "/gmail";
  // 共有リンクで開いた人は、この端末のアカウントとも端末内データとも関係がない。
  // ログイン確認・同期・既定設定の作成をどれも行わず、下でこのページだけを出す。
  const isSharedTripRoute = location.pathname.startsWith(SHARED_TRIP_PREFIX);
  // ChatGPT などが LIFE HUB への接続を求めてきた時の「許可しますか?」の画面(src/lib/oauthConsent.ts)。
  // ログインの壁は通す(本人のアカウントで許可するため)。未ログインで来た人が、Google ログインの
  // 往復(/auth/callback → 設定画面)のあとも戻れるよう、依頼の印を先に預かる。
  const isOAuthConsentRoute = isOAuthConsentPath(location.pathname);
  // タブ・履歴・共有で、どの画面か分かるように、画面ごとにタブの題名を変える(第71弾)。
  // 前はどの画面も「LIFE HUB」だけで、タブを何枚か開いた時や履歴に並んだ時に見分けられなかった。
  // 共有リンクの画面は、旅行の名前を自分で題名にしているので触らない。
  useEffect(() => {
    if (isSharedTripRoute) return;
    const page = APP_PAGES.find((entry) => location.pathname === entry.path || location.pathname.startsWith(`${entry.path}/`));
    document.title = page ? `${page.label} — LIFE HUB` : "LIFE HUB";
  }, [location.pathname, isSharedTripRoute]);
  useEffect(() => {
    if (isOAuthConsentRoute) rememberPendingConsent(location.search);
  }, [isOAuthConsentRoute, location.search]);

  // undefined = still checking, null = confirmed logged out, Session = logged in.
  // Gates the entire app behind account registration/login — nothing (TOP, data,
  // any route) renders without a session. /auth/callback is exempt: it's the
  // landing page for the Google OAuth redirect itself, reached precisely while
  // still logged out, so gating it too would make that login path unreachable.
  // /share/trip/:token also stays outside the gate — it is the shared itinerary
  // itself, meant to be opened by someone who has no account here at all.
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [syncReady, setSyncReady] = useState(false);
  useEffect(() => {
    if (!isSupabaseConfigured || isSharedTripRoute) return;
    let active = true;
    let transition = 0;
    /** 同期の準備が済んだ人。この人のトークン更新などの知らせでは、画面を「準備中」の空白に戻さない。 */
    let readyUserId: string | null = null;
    const applySession = async (next: Session | null) => {
      const currentTransition = ++transition;
      if (!active) return;
      // 切り替え・追加・ログアウトのどれかで既にページの開き直しが始まっている
      // (src/lib/accountSwitch.ts の restart())。その一瞬にトークン自動更新などで
      // ここがもう一度呼ばれると、rememberSignedInAccount が古いアカウントIDで
      // ACTIVE_KEY を上書きし、開き直った先で切り替え前のアカウントに戻ってしまう
      // (2026-09-27、タイミング次第で起きるため「時々切り替わらない」という
      // 報告になっていた)。開き直りが始まっていたら、以降は何もしない。
      if (isRestarting()) return;
      // 「アカウントを追加」の最中のログインは、いま開いているアカウントとは別物。
      // 画面に反映する前に打ち切って、追加したアカウントの側でページごと開き直す —
      // ここでsetSessionしてしまうと、読み込み直しが始まるまでの一瞬だけ「新しい
      // アカウントでログイン中なのに、中身は元のアカウントの端末内データ」になる。
      if (next && IS_ADDING_ACCOUNT) {
        finishAddAccount(next);
        return;
      }
      setSession(next);
      if (!next) {
        readyUserId = null;
        stopSync();
        setSyncReady(true);
        return;
      }
      // この端末に登録済みのアカウント一覧に記録する(ヘッダーの切り替えがここを読む)。
      rememberSignedInAccount(next);
      // 同じ人のトークン更新・アプリに戻った時の「ログイン中」の知らせ(Supabase は、アプリを開き直すたびや
      // 約1時間ごとに出す)。同期の準備はもう済んでいるので、「準備中」に戻さない — 戻すと、そのたびに
      // 画面が真っ白になり、メールなどが出なくなる(2026-10-13、本人「gmailの画面になった時に毎回、更新が入って
      // 画面にメールが表示されずに真っ白になる」)。リアルタイム同期のトークンだけ新しくする。
      if (readyUserId === next.user.id) {
        try {
          await startSync(next.user.id, next.access_token);
        } catch (error) {
          console.error("[sync] failed to refresh token:", error);
        }
        return;
      }
      setSyncReady(false);
      // 同期を始める前に、この端末のローカルデータが本当にこのユーザーのものか確かめる。
      // 別アカウントでログインし直した場合は空にしてから同期する(src/lib/dataOwner.ts)。
      // ここで失敗しても同期の開始は止めない — 持ち主の確認ができないことより、
      // 同期そのものが黙って動かなくなる方が実害が大きい。
      try {
        if (await ensureDataOwner(next.user.id)) await ensureDefaultSettings();
      } catch (error) {
        console.error("[dataOwner] failed to verify local data owner:", error);
      }
      try {
        await startSync(next.user.id, next.access_token);
      } catch (error) {
        console.error("[sync] failed to initialize:", error);
      }
      if (active && transition === currentTransition) {
        readyUserId = next.user.id;
        setSyncReady(true);
        logLifecycle(`起動の準備が済んだ(${Math.round(performance.now() / 100) / 10}秒)`);
      }
    };
    auth.getSession().then(({ data }) => void applySession(data.session));
    const { data: listener } = auth.onAuthStateChange((_event, next) => void applySession(next));
    return () => {
      active = false;
      stopSync();
      listener.subscription.unsubscribe();
    };
    // 起動時に1回だけ(共有リンクかどうかは、開いたページで決まり、同じ画面の中では変わらない)。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const isAuthCallbackRoute = location.pathname === "/auth/callback";
  // 起動の待ち(ログインの確認 → 同期の準備)。この間は下で白い待ち画面を出す。終わらない時の立て直しは src/lib/bootStall.ts。
  const bootWaiting = Boolean(
    isSupabaseConfigured && !isSharedTripRoute && (session === undefined || (session && !syncReady)) && !isAuthCallbackRoute,
  );
  const bootGaveUp = useBootStallWatch(bootWaiting);
  // 他の端末で付けたメールの既読・重要を、その場で受け取る(同期の準備が済んでから。src/hooks/useGmailStateRealtime.ts)。
  useGmailStateRealtime(session && syncReady && !isSharedTripRoute ? session.user.id : null);

  useEffect(() => {
    // 共有リンクの人の端末に、この人のものではない設定やDBを作らない。
    if (isSharedTripRoute) return;
    ensureDefaultSettings();
    // アプリを開いた時点でGmailプッシュ通知はもう本人が確認できる状態なので、端末の通知
    // センターに残っている分(ブロック後に届いた古い通知を含む)をここでまとめて閉じる。
    // そのあとで「あとで」(スヌーズ)の出し直しを見る — 順番が逆だと、出したそばから
    // ここで閉じてしまう。Service Workerが止められて待てなかったぶんの受け皿
    // (src/lib/snoozedNotifications.ts)。
    void (async () => {
      await clearShownPushNotifications();
      await flushDueSnoozedNotifications();
    })();
    // 起動時に1回だけ(共有リンクかどうかは、開いたページで決まり、同じ画面の中では変わらない)。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ログインできた端末だと覚える。次にログイン画面を出す時は「ログイン」から開く
  // (src/lib/loginMemory.ts)。
  useEffect(() => {
    if (session) markLoggedIn();
  }, [session]);

  // 画面外の通知は 2026-10-21 にやめた。前にオンにしていた端末の購読と、サーバーに預けていた分を片付ける
  // (src/lib/pushNotifications.ts の retirePushSubscription。済んだ端末では何もしない)。
  useEffect(() => {
    if (!session || isSharedTripRoute) return;
    void retirePushSubscription(session.user.id).catch((error) => {
      console.warn("[push] failed to retire the old push subscription:", error);
    });
  }, [session, isSharedTripRoute]);

  // ページ切り替え時の「読み込み中…」表示を体感上ほぼ無くすため、ログイン後の暇な
  // タイミング(requestIdleCallback)で全lazyページのJSチャンクを先読みしておく。
  // 初回起動直後の重要な描画とは competing しないよう、あえて即時ではなくidle時に行う。
  useEffect(() => {
    if (isSharedTripRoute) return;
    if (isSupabaseConfigured && !(session && syncReady)) return;
    const prefetch = () => {
      void import("./pages/SchedulePage");
      void import("./pages/TripsPage");
      void import("./pages/TripDetailPage");
      void import("./pages/SettingsPage");
      void import("./pages/AccountPage");
      void import("./pages/ReviewPage");
      void import("./pages/records/ExpensePage");
      void import("./pages/records/NotePage");
      void import("./pages/GmailPage");
      void import("./pages/GmailMailPage");
      // Gmail の一覧は端末から読み出すのが遅い(iPhone で数百〜千通)ので、先に読んで控えておく。
      // 押してから読むと、起動後の最初の1回だけ一覧が出るまでが長かった(src/lib/gmailWarmup.ts)。
      window.setTimeout(() => void import("./lib/gmailWarmup").then((module) => module.warmGmail()), 800);
    };
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(prefetch);
    } else {
      window.setTimeout(prefetch, 1000);
    }
  }, [isSharedTripRoute, session, syncReady]);

  // 「削除しました・元に戻す」を待っている間にアプリが閉じられた削除を、ここで消し切る
  // (UI/UX 調査メモ 第4弾 A-2、src/lib/deferredDelete.ts の控え)。同期の準備ができてから —
  // 先に消すと syncQueue に積まれず、サーバーに残った行がまた降りてくる。
  useEffect(() => {
    if (isSharedTripRoute) return;
    if (isSupabaseConfigured && !(session && syncReady)) return;
    if (hasInterruptedDeletes()) void replayInterruptedDeletes();
  }, [isSharedTripRoute, session, syncReady]);

  // 共有リンク。アプリの外枠(ヘッダー・サイドバー・追従ナビ)も、ログインの確認も
  // 通さずに、しおり1枚だけを出す(src/pages/SharedTripPage.tsx)。
  if (isSharedTripRoute) {
    return (
      // しおりのページにも「修正」ボタンを置くので、トースト・確認ダイアログの土台で包む。
      <AppProviders>
      <Suspense fallback={<div className="shared-trip" />}>
        <Routes location={location}>
          <Route path="/share/trip/:token" element={<SharedTripPage />} />
          {/* 合鍵の付いていない /share/trip/ も、同じ「共有は終了しました」に落とす
              (どのRouteにも当たらないと真っ白な画面になるため)。 */}
          <Route path="*" element={<SharedTripPage />} />
        </Routes>
      </Suspense>
      </AppProviders>
    );
  }

  if (bootWaiting) {
    // 一瞬でも未ログイン画面がちらつくのを避けるための空白 — セッション確認は
    // 通常ミリ秒単位(localStorageから即読める)なので、ローディング表示は最小限でよい。
    // 待ちが終わらない時は useBootStallWatch が1回だけ読み込み直し、それでもだめならボタンを出す(src/lib/bootStall.ts)。
    return (
      <>
        <AmbientBackground photo={pageBackground(location.pathname, new Date().getHours())} />
        <div className="min-h-screen">
          {/* 待っている間は、白いままにせず画面の形の下書きを出す(0.6秒たってから。src/components/ui/PageSkeleton.tsx)。 */}
          {!bootGaveUp && <PageSkeleton delayMs={600} />}
          {bootGaveUp && (
            <div className="boot-stall" role="alert">
              <p className="boot-stall__title">読み込みに時間がかかっています</p>
              <p className="boot-stall__note">通信が戻っていないかもしれません。もう一度読み込むと開けることが多いです。</p>
              <button type="button" className="boot-stall__button" onClick={() => window.location.reload()}>
                読み込み直す
              </button>
            </div>
          )}
        </div>
      </>
    );
  }

  if (isSupabaseConfigured && !session && !isAuthCallbackRoute) {
    // アカウント追加の最中は、同じログイン画面を「追加」用に出す — 追加用の一時領域を
    // 見ているのでセッションが無く、ここに落ちてくる(src/lib/accountSwitch.ts)。
    return (
      <ToastProvider>
        <AmbientBackground />
        <AuthGatePage addingAccount={IS_ADDING_ACCOUNT} />
      </ToastProvider>
    );
  }

  if (isOAuthConsentRoute) {
    // アプリの外枠(ヘッダー・サイドバー)は出さず、この画面だけを出す。
    return (
      <ToastProvider>
        <AmbientBackground />
        <Suspense fallback={<div className="min-h-screen" />}>
          <OAuthConsentPage />
        </Suspense>
      </ToastProvider>
    );
  }

  return (
    <AppProviders>
      <AmbientBackground photo={pageBackground(location.pathname, new Date().getHours())} />
      <UpdateBanner />
      <div className="app-viewport">
        {/* キーボードで開いた時、最初の Tab で出る「本文へ移動」(src/components/layout/SkipLink.tsx)。 */}
        <SkipLink />
        <div className={`app-shell glass-shell ${isGmailListRoute ? "app-shell--fixed" : ""}`}>
          <DesktopSidebar />
          <div className="app-workspace">
            <DemoBanner />
            <AppHeader />
            <main id="main-content" className={`app-main ${isGmailListRoute ? "app-main--fixed" : ""}`}>
              <div key={location.pathname} ref={pageMotionRef} className="page-transition">
                <Routes location={location}>
              <Route path="/" element={<TopPage />} />
              <Route path="/schedule" element={<LazyRoute><SchedulePage /></LazyRoute>} />
              <Route path="/trips" element={<LazyRoute><TripsPage /></LazyRoute>} />
              <Route path="/trips/:id" element={<LazyRoute><TripDetailPage /></LazyRoute>} />
              {/* 予定・タスクは /schedule に統合済み。旧ブックマーク/リンク対策として残す。 */}
              <Route path="/calendar" element={<Navigate to="/schedule" replace />} />
              <Route path="/records/tasks" element={<Navigate to="/schedule" replace />} />
              <Route path="/review" element={<LazyRoute><ReviewPage /></LazyRoute>} />
              <Route path="/records/expense" element={<LazyRoute><ExpensePage /></LazyRoute>} />
              <Route path="/records/notes" element={<LazyRoute><NotePage /></LazyRoute>} />
              {/* 目標・習慣は廃止。日記は旅行詳細のタブに入れたので単独の画面は無い。
                  旧ブックマーク/リンク対策として、いずれもホームへ返す。 */}
              <Route path="/records" element={<Navigate to="/" replace />} />
              <Route path="/records/diary" element={<Navigate to="/" replace />} />
              <Route path="/records/goals" element={<Navigate to="/" replace />} />
              <Route path="/records/habits" element={<Navigate to="/" replace />} />
              <Route path="/settings" element={<LazyRoute><SettingsPage /></LazyRoute>} />
              <Route path="/account" element={<LazyRoute><AccountPage /></LazyRoute>} />
              <Route path="/ai-news" element={<LazyRoute><AiNewsPage /></LazyRoute>} />
              <Route path="/changelog" element={<LazyRoute><ChangelogPage /></LazyRoute>} />
              <Route path="/gmail" element={<LazyRoute><GmailPage /></LazyRoute>} />
              <Route path="/gmail/mail/:emailId" element={<LazyRoute><GmailMailPage /></LazyRoute>} />
              <Route path="/gmail/callback" element={<LazyRoute><GmailCallbackPage /></LazyRoute>} />
              <Route path="/auth/callback" element={<AuthCallbackPage />} />
              {/* 知らないURLはヘッダーとサイドバーだけの真っ白な画面になっていた
                  (どのRouteにも当たらないと中身が何も描かれない)。ホームに戻す。 */}
              <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </div>
            </main>
            {/* 右下の丸ボタン(PageFab)の置き場。ページの中(.page-transition)に置くと、
                切り替えのアニメーションが position:fixed の基準になってボタンが動いて
                見えるので、その外側に出す(src/components/ui/PageFab.tsx)。 */}
            <div id="page-fab-root" />
            {/* 「ここ直した方がいい」を送る入口。右下の「＋」の真上(src/components/feedback/FeedbackButton.tsx)。
                直している最中は「対応中」になる。持ち主(本人)にも出す。 */}
            {/* デモ(/demo)では出さない — 見に来た人の文章が、本人の要望の受信箱(と自動で直す見張り)に入らないように。 */}
            {/* 2026-11-27: Supabase につながっていない画面(撮影用・開発用)でも出さない。要望は Supabase に送るので、
                その画面では送れないうえ、中身に重なって写っていた。ログインした本人の画面では今までどおり出す。 */}
            {!IS_DEMO && isSupabaseConfigured && <InAppFeedbackButton />}
            {/* 「何を追加しますか?」(ホームの「＋」・PCの上の帯の「＋追加」から開く)。 */}
            <AddChooserHost />
          </div>
          <QuickActionBar />
          {/* 設定の「使う機能」(隠す機能)を、アカウントに紐づけて別の端末とそろえる。ログインして同期の準備が済んだ後の画面にだけ置く。 */}
          <HiddenFeaturesSync />
        </div>
      </div>
    </AppProviders>
  );
}
