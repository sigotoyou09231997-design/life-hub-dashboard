import type { GoTrueClient } from "@supabase/auth-js";
import { BOOT_SLOT } from "./accounts";
import { IS_DEMO } from "./demoMode";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL ?? "";
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY ?? "";

/** True once VITE_SUPABASE_URL/VITE_SUPABASE_ANON_KEY are set — lets the UI hide
 * the account-sync section entirely on deployments that haven't configured it yet. */
// デモ(src/lib/demoMode.ts)では「未設定」として動かす — ログイン・同期・サーバーへの保存が全部止まり、
// 端末の中の見本のデータだけで動く(未設定の時の作りをそのまま使う)。
export const isSupabaseConfigured = !IS_DEMO && Boolean(supabaseUrl && supabaseAnonKey);

const resolvedUrl = supabaseUrl || "https://placeholder.supabase.co";
const resolvedAnonKey = supabaseAnonKey || "placeholder";
const projectRef = new URL(resolvedUrl).hostname.split(".")[0];

/** アカウントごとのセッションの置き場所。slot が null のアカウントだけが、Supabaseの
 * 既定と同じキーを使う — この機能より前からログインしている端末で、そのままログイン
 * 状態を引き継ぐため。2つ目以降はキーを分けるので、切り替えても互いのログインが
 * 消えない(保存先はどちらもlocalStorageで、Supabaseの既定の置き方と同じ)。 */
export function authStorageKey(slot: string | null): string {
  return slot === null ? `sb-${projectRef}-auth-token` : `sb-${projectRef}-auth-token-${slot}`;
}

/**
 * ログインの部品(GoTrueClient)は、初めて使う時に読む(2026-12-02)。
 * 前は最初に読む本体に入っていて(圧縮前 約390KB)、ログインを使わない /demo でも毎回読んでいた。
 * Lighthouse でスマホの表示までが 7 秒台だった主な原因の1つ。
 *
 * 呼び方は前と同じ(auth.getSession() など)。中身は下の Proxy が、読み終わった本物へ渡す。
 * - 非同期のメソッド(getSession・signInWithOAuth・signOut…)は、読み終わってから呼んだ結果の Promise を返す。
 * - onAuthStateChange は、その場で { data: { subscription } } を返す(読み終わったら本物に登録し直す)。
 * - auth.oauth.* も同じように渡す。
 * 設定は createClient() のブラウザの既定と同じ(前からログインしている端末のセッションと、OAuth の戻りをそのまま使えるように)。
 * PWA は全部の部品を先に保存しているので、2回目以降は読み込みの待ちは無い。
 */
let authPromise: Promise<GoTrueClient> | null = null;

export function loadAuth(): Promise<GoTrueClient> {
  authPromise ??= import("@supabase/auth-js").then(
    ({ GoTrueClient: Client }) =>
      new Client({
        url: `${resolvedUrl}/auth/v1`,
        headers: {
          apikey: resolvedAnonKey,
          Authorization: `Bearer ${resolvedAnonKey}`,
        },
        storageKey: authStorageKey(BOOT_SLOT),
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
        flowType: "implicit",
      }),
  );
  return authPromise;
}

type AnyFn = (...args: unknown[]) => unknown;

/** 読み終わった本物の、path の先にあるメソッドを呼ぶ(path は ["getSession"] や ["oauth", "listGrants"])。 */
function callLater(path: string[], args: unknown[]): Promise<unknown> {
  return loadAuth().then((client) => {
    let owner: Record<string, unknown> = client as unknown as Record<string, unknown>;
    for (const key of path.slice(0, -1)) owner = owner[key] as Record<string, unknown>;
    return (owner[path[path.length - 1]] as AnyFn).apply(owner, args);
  });
}

function onAuthStateChangeLater(callback: unknown) {
  let real: { unsubscribe: () => void } | null = null;
  let cancelled = false;
  void loadAuth().then((client) => {
    if (cancelled) return;
    real = client.onAuthStateChange(callback as Parameters<GoTrueClient["onAuthStateChange"]>[0]).data.subscription;
  });
  return {
    data: {
      subscription: {
        id: "lazy",
        callback,
        unsubscribe: () => {
          cancelled = true;
          real?.unsubscribe();
        },
      },
    },
  };
}

function lazyObject(path: string[]): unknown {
  return new Proxy(function () {} as unknown as object, {
    get(_target, prop) {
      if (typeof prop !== "string" || prop === "then") return undefined;
      if (path.length === 0 && prop === "onAuthStateChange") return onAuthStateChangeLater;
      // auth.oauth のような入れ物は、その中のメソッドへさらに渡す。
      if (path.length === 0 && prop === "oauth") return lazyObject([prop]);
      return (...args: unknown[]) => callLater([...path, prop], args);
    },
  });
}

export const auth = lazyObject([]) as GoTrueClient;

/** 保存済みセッションを別の置き場所へ移す。アカウント追加のログインが終わったあと、
 * 一時領域に入った新しいセッションをそのアカウント専用のキーへ移すために使う。 */
export function moveStoredSession(fromSlot: string | null, toSlot: string | null): void {
  try {
    const value = window.localStorage.getItem(authStorageKey(fromSlot));
    if (value === null) return;
    window.localStorage.setItem(authStorageKey(toSlot), value);
    window.localStorage.removeItem(authStorageKey(fromSlot));
  } catch {
    // 書けない環境では移せないが、この直後の再読み込みでログイン画面に戻るだけ。
  }
}

export function clearStoredSession(slot: string | null): void {
  try {
    window.localStorage.removeItem(authStorageKey(slot));
  } catch {
    // 同上。
  }
}

export function getSupabaseConfig(): { url: string; anonKey: string } {
  return { url: resolvedUrl, anonKey: resolvedAnonKey };
}

export function getRedirectUri(): string {
  return `${window.location.origin}/auth/callback`;
}
