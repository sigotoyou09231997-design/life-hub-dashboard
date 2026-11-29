import { getSupabaseDataClient } from "./supabaseData";
import { getDeviceId } from "./deviceId";
import type { GmailAccount } from "../types";

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY ?? "";

/** True once VITE_VAPID_PUBLIC_KEY is set — lets the UI hide the background-notification
 * toggle entirely on deployments that haven't configured Web Push yet. */
export const isPushConfigured = Boolean(VAPID_PUBLIC_KEY);

/** PushManager.subscribe wants a raw BufferSource, not the base64url string Web Push
 * tooling hands out — this is the standard conversion (matches the MDN/web.dev recipe).
 * Built via `new Uint8Array(length)` + index assignment rather than `Uint8Array.from`
 * so the result stays typed as `Uint8Array<ArrayBuffer>` (what `BufferSource` wants) —
 * `.from()` infers the wider `ArrayBufferLike`, which TS 5.7 no longer accepts there. */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const bytes = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) bytes[i] = rawData.charCodeAt(i);
  return bytes;
}

export async function getPushSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator)) return null;
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

/** Subscribes this device to Web Push and upserts (1) the subscription itself and
 * (2) every currently-connected Gmail account's refresh token into Supabase, so
 * the former Netlify checkGmailAndNotify poll (retired 2026-10-21 with the Netlify site)
 * could poll on this user's behalf while the app was closed. Requires an active Supabase-Auth session (same login as PC/スマホ同期,
 * not a new auth system) — the caller is expected to gate on `session` already existing. */
export async function subscribeToPush(accounts: GmailAccount[], userId: string): Promise<void> {
  if (!isPushConfigured) throw new Error("バックグラウンド通知が設定されていません");
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    throw new Error("この端末・ブラウザはプッシュ通知に対応していません");
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error("プッシュ購読情報の取得に失敗しました");
  }

  const supabase = await getSupabaseDataClient();
  const { error: subError } = await supabase.from("push_subscriptions").upsert(
    {
      id: crypto.randomUUID(),
      user_id: userId,
      device_id: getDeviceId(),
      endpoint: json.endpoint,
      p256dh: json.keys.p256dh,
      auth_key: json.keys.auth,
    },
    { onConflict: "endpoint" },
  );
  if (subError) throw subError;

  if (accounts.length > 0) {
    const { error: accountsError } = await supabase.from("gmail_server_accounts").upsert(
      accounts.map((account) => ({
        id: crypto.randomUUID(),
        user_id: userId,
        email: account.email,
        refresh_token: account.refreshToken,
      })),
      { onConflict: "user_id,email" },
    );
    if (accountsError) throw accountsError;
  }
}

/** Closes any OS notifications from this app still sitting open on this device
 * (e.g. Gmail push notifications not yet tapped/dismissed) — called on app load so
 * stale notifications (including ones from a sender blocked after they were sent)
 * don't linger once the user has actually opened the app and can see the inbox
 * directly. Uses `getRegistration()` rather than `navigator.serviceWorker.ready`,
 * which never resolves if no service worker is registered (e.g. local dev). */
export async function clearShownPushNotifications(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return;
  const notifications = await registration.getNotifications();
  notifications.forEach((notification) => notification.close());
}

/** Removes only this device's push subscription (both locally and in Supabase).
 * Deliberately leaves gmail_server_accounts untouched — another device's subscription
 * may still rely on it; that table is cleaned up per-account when a Gmail account is
 * fully disconnected in SettingsPage instead (handleDisconnectGmail). */
export async function unsubscribeFromPush(): Promise<void> {
  const subscription = await getPushSubscription();
  if (!subscription) return;
  const supabase = await getSupabaseDataClient();
  await supabase.from("push_subscriptions").delete().eq("endpoint", subscription.endpoint);
  await subscription.unsubscribe();
}

/** バックグラウンド通知の種類。以前の Netlify の定期通知(checkGmailAndNotify/checkAppUpdate/
 * checkRemindersAndNotify/checkBudgetAndNotify/checkTripBudgetAndNotify/
 * sendMorningBriefing/checkFeedbackAndNotify。2026-10-21 に終了)が、この端末の購読(push_subscriptions.disabled_categories)に
 * 含まれる種類だけ送信を飛ばしていた。disabled_categories は text[] なので、種類を足しても
 * SQL は要らない(足した種類は、止めるまで「有効」)。 */
export const NOTIFICATION_CATEGORIES = [
  { key: "gmail", label: "Gmailの新着" },
  { key: "app_update", label: "アプリの更新" },
  { key: "events", label: "予定" },
  { key: "tasks", label: "タスクの期限" },
  { key: "fixed_costs", label: "固定費の支払日" },
  { key: "budget", label: "使いすぎ・予算オーバー" },
  { key: "trip_budget", label: "旅行の予算オーバー" },
  { key: "morning_briefing", label: "朝のまとめ（毎朝7時）" },
  // 持ち主(要望の受信箱の app_feedback_owner)の端末にだけ届く。設定でも持ち主にだけ出す。
  { key: "feedback", label: "修正依頼が届いた時" },
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number]["key"];

/** この端末の購読で止めているカテゴリ。まだ購読していなければ空(=すべて有効)を返す。 */
export async function getDisabledCategories(): Promise<Set<NotificationCategory>> {
  const subscription = await getPushSubscription();
  if (!subscription) return new Set();
  const supabase = await getSupabaseDataClient();
  const { data } = await supabase
    .from("push_subscriptions")
    .select("disabled_categories")
    .eq("endpoint", subscription.endpoint)
    .maybeSingle();
  return new Set(((data as { disabled_categories: string[] | null } | null)?.disabled_categories ?? []) as NotificationCategory[]);
}

/** この端末で止めるカテゴリを丸ごと置き換える。 */
export async function setDisabledCategories(categories: NotificationCategory[]): Promise<void> {
  const subscription = await getPushSubscription();
  if (!subscription) return;
  const supabase = await getSupabaseDataClient();
  await supabase.from("push_subscriptions").update({ disabled_categories: categories }).eq("endpoint", subscription.endpoint);
}

const PUSH_RETIRED_KEY = "lifehub.pushRetired.v1";

/**
 * 画面外の通知(Web Push)は 2026-10-21 にやめた(本人「画面外もういらない」。送っていた Netlify のサイトを消した)。
 * 前に通知をオンにしていた端末で、この端末の購読を外し、サーバーに預けていたもの
 * (push_subscriptions のこの人の行と、Gmail を見張るために預けた gmail_server_accounts の refresh token)を消す。
 * もう誰も使わないので、Gmail の鍵の控えはこの人の分を全部消す。ログインしている時に1回だけ行い、済んだら端末に印を付ける。
 */
export async function retirePushSubscription(userId: string): Promise<void> {
  try {
    if (localStorage.getItem(PUSH_RETIRED_KEY)) return;
  } catch {
    // 覚えられない端末でも、毎回やって困ることはない(消すものが無ければ何もしない)。
  }
  const supabase = await getSupabaseDataClient();
  let subscription: PushSubscription | null = null;
  if ("serviceWorker" in navigator) {
    // ready は Service Worker が無いと終わらないので、getRegistration で見る(clearShownPushNotifications と同じ)。
    const registration = await navigator.serviceWorker.getRegistration();
    subscription = (await registration?.pushManager?.getSubscription()) ?? null;
  }
  // 送る仕組みがもう無いので、この人の購読はどの端末の分も消す(他の端末を開かなくても片付くように)。
  await supabase.from("push_subscriptions").delete().eq("user_id", userId);
  if (subscription) await subscription.unsubscribe();
  const { error } = await supabase.from("gmail_server_accounts").delete().eq("user_id", userId);
  if (error) throw error;
  try {
    localStorage.setItem(PUSH_RETIRED_KEY, String(Date.now()));
  } catch {
    // 印を付けられなくても、次に開いた時にもう一度確かめるだけ。
  }
}
