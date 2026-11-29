/**
 * Dexie の `table.hook("creating" | "updating" | "deleting", 関数)` を呼ぶ時の型(2026-11-30、ESLint の no-explicit-any を外すため)。
 * Dexie の型定義は、フックの関数の this(onsuccess を足す)まで合わせると書きにくいので、
 * 前は `(table.hook as any)(…)` と書いていた。呼び方(イベント名と関数)だけを型にして、any を使わない。
 */
export type DexieHookEvent = "creating" | "updating" | "deleting";

type DexieHookSubscribe = (eventName: DexieHookEvent, subscriber: (...args: never[]) => unknown) => void;

export function subscribeDexieHook(table: { hook: unknown }, eventName: DexieHookEvent, subscriber: (...args: never[]) => unknown): void {
  (table.hook as DexieHookSubscribe)(eventName, subscriber);
}
