import { IS_ADDING_ACCOUNT, scopedKey } from "./accounts";
import { auth, getSupabaseConfig, isSupabaseConfigured } from "./supabase";

/**
 * AI の返信下書きの頭に付ける名乗り(「お世話になっております。\n〇〇です。」の〇〇)。
 *
 * 以前はサーバーのコードに本人の名字を直に書いていたが、LIFE HUB は公開リポジトリなので
 * 2026-11-29 にやめて、設定(Gmail の欄)で入れてもらう形にした。空なら名乗りの行を付けない。
 *
 * 置き場所は追従ナビの並びと同じ Supabase のログイン情報(user_metadata)。SQL も新しい表も要らず、
 * 同じアカウントの別の端末でも同じ名前になる。端末の中(localStorage)にも写しを置き、
 * 下書きを作るたびに通信しなくて済むようにする。
 */
export const DRAFT_SENDER_NAME_REMOTE_KEY = "lifeHubDraftSenderName";
const LOCAL_KEY = "lifeHubDraftSenderName:v1";
const MAX_LENGTH = 20;

type NameStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** 1行・20文字まで。サーバー(api/generateDraft.ts の cleanSenderName)と同じ決まり。 */
export function normalizeDraftSenderName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_LENGTH);
}

function defaultStorage(): NameStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** 端末の写し。まだ無ければ null(空文字は「名乗らない」と決めた印なので null と区別する)。 */
export function loadLocalDraftSenderName(storage: NameStorage | null = defaultStorage()): string | null {
  try {
    const value = storage?.getItem(scopedKey(LOCAL_KEY));
    return value === null || value === undefined ? null : normalizeDraftSenderName(value);
  } catch {
    return null;
  }
}

function saveLocal(name: string, storage: NameStorage | null): void {
  try {
    storage?.setItem(scopedKey(LOCAL_KEY), name);
  } catch {
    // 書けない環境では、毎回サーバーから読むだけ。
  }
}

async function accessToken(): Promise<string | null> {
  try {
    const { data } = await auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/** サーバーの値。読めなければ undefined、まだ決めていなければ null。 */
async function readRemote(): Promise<string | null | undefined> {
  if (!isSupabaseConfigured || IS_ADDING_ACCOUNT) return undefined;
  try {
    const token = await accessToken();
    if (!token) return undefined;
    const { url, anonKey } = getSupabaseConfig();
    const response = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: `Bearer ${token}` } });
    if (!response.ok) return undefined;
    const body = (await response.json()) as { user_metadata?: Record<string, unknown> } | null;
    const value = body?.user_metadata?.[DRAFT_SENDER_NAME_REMOTE_KEY];
    return typeof value === "string" ? normalizeDraftSenderName(value) : null;
  } catch {
    return undefined;
  }
}

/** 下書きを作る時に使う名前。端末の写し → 無ければサーバー → どちらも無ければ空。 */
export async function getDraftSenderName(storage: NameStorage | null = defaultStorage()): Promise<string> {
  const local = loadLocalDraftSenderName(storage);
  if (local !== null) return local;
  const remote = await readRemote();
  if (typeof remote === "string") saveLocal(remote, storage);
  return remote ?? "";
}

/** 設定画面を開いた時、別の端末で変えた名前に追いつくための読み直し。読めなければ端末の写しのまま。 */
export async function refreshDraftSenderName(storage: NameStorage | null = defaultStorage()): Promise<string> {
  const remote = await readRemote();
  if (typeof remote === "string") {
    saveLocal(remote, storage);
    return remote;
  }
  return loadLocalDraftSenderName(storage) ?? "";
}

/**
 * 名前を保存する。端末の写しはすぐ変え、サーバーへも送る(送れたら true)。
 * `auth.updateUser` を使わないのは quickActionsSync.ts と同じ理由(同期の組み直しを起こさないため)。
 */
export async function saveDraftSenderName(raw: string, storage: NameStorage | null = defaultStorage()): Promise<boolean> {
  const name = normalizeDraftSenderName(raw);
  saveLocal(name, storage);
  if (!isSupabaseConfigured || IS_ADDING_ACCOUNT) return false;
  try {
    const token = await accessToken();
    if (!token) return false;
    const { url, anonKey } = getSupabaseConfig();
    const response = await fetch(`${url}/auth/v1/user`, {
      method: "PUT",
      headers: { apikey: anonKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ data: { [DRAFT_SENDER_NAME_REMOTE_KEY]: name } }),
    });
    return response.ok;
  } catch {
    return false;
  }
}
