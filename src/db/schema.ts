import Dexie, { type EntityTable, type Transaction as DexieTransaction } from "dexie";
import { BOOT_DB_NAME, DEFAULT_DB_NAME } from "../lib/accounts";
import { legacySavingsGoalFrom } from "../lib/savingsGoal";
import { subscribeDexieHook } from "../lib/dexieHook";
import type {
  Transaction,
  FixedCost,
  CalendarEvent,
  Task,
  Note,
  Settings,
  PayPayLedgerEntry,
  SalaryEntry,
  Trip,
  TripScheduleItem,
  TripExpense,
  TripPackingItem,
  TripRoutePlace,
  DiaryEntry,
  GmailAccount,
  SyncedEmail,
  DraftReply,
  BlockedSender,
  SavingsGoal,
  JobApplication,
  CategoryBudget,
  Attachment,
  EventPerson,
  TripDocument,
  FixedCostAmountChange,
  PendingCardCharge,
  PlaceReminder,
  TripExpenseCurrency,
  TransactionProjectTag,
  EventMailLink,
  GoogleCalendarLink,
  SubscriptionDetail,
} from "../types";

/** Local-only outbox for the PC/スマホ同期機能: one row per (table, rowId) pending push to Supabase. */
export interface SyncQueueEntry {
  id?: number;
  table: string;
  rowId: string;
  op: "upsert" | "delete";
  queuedAt: number;
  /** サーバーに弾かれた理由(通信の失敗は入れない)。送れたら行ごと消える。索引は張らない。
   * ベルの「同期できていない変更」はこれを見る(src/lib/syncProblems.ts)。 */
  lastError?: string;
  failedAt?: number;
}

interface TableSchema {
  name: string;
  /** Dexie index string, excluding the primary key. */
  indexes: string;
  fks: { field: string; refTable: string }[];
  /** True for tables whose type carries `updatedAt` — these get it auto-stamped
   * on every create/update, independent of whether sync is registered for them
   * yet (see the hook loop at the bottom of the constructor). */
  hasUpdatedAt: boolean;
}

/** The app's runtime table list: drives the UUID/updatedAt hooks at the bottom of
 * the constructor. Adding a table here does not enroll it in sync (see
 * src/lib/sync.ts's registerSyncedTable calls). */
const TABLE_SCHEMAS: TableSchema[] = [
  { name: "transactions", indexes: "type, date, category, externalId", fks: [], hasUpdatedAt: true },
  { name: "fixedCosts", indexes: "", fks: [], hasUpdatedAt: true },
  { name: "calendarEvents", indexes: "date", fks: [], hasUpdatedAt: true },
  {
    name: "tasks",
    indexes: "dueDate, parentTaskId",
    fks: [{ field: "parentTaskId", refTable: "tasks" }],
    hasUpdatedAt: true,
  },
  { name: "notes", indexes: "*tags", fks: [], hasUpdatedAt: true },
  { name: "settings", indexes: "", fks: [], hasUpdatedAt: false },
  { name: "paypayTransactions", indexes: "externalId, importedAt", fks: [], hasUpdatedAt: true },
  { name: "salaries", indexes: "month", fks: [], hasUpdatedAt: true },
  { name: "trips", indexes: "", fks: [], hasUpdatedAt: true },
  { name: "tripSchedule", indexes: "tripId", fks: [{ field: "tripId", refTable: "trips" }], hasUpdatedAt: true },
  { name: "tripExpenses", indexes: "tripId", fks: [{ field: "tripId", refTable: "trips" }], hasUpdatedAt: true },
  { name: "tripPackingItems", indexes: "tripId", fks: [{ field: "tripId", refTable: "trips" }], hasUpdatedAt: true },
  { name: "gmailAccounts", indexes: "email", fks: [], hasUpdatedAt: false },
  {
    name: "syncedEmails",
    indexes: "accountId, gmailMessageId, receivedAt, status, [accountId+gmailMessageId]",
    fks: [{ field: "accountId", refTable: "gmailAccounts" }],
    hasUpdatedAt: false,
  },
  {
    name: "draftReplies",
    indexes: "emailId, accountId, status",
    fks: [
      { field: "emailId", refTable: "syncedEmails" },
      { field: "accountId", refTable: "gmailAccounts" },
    ],
    hasUpdatedAt: true,
  },
];

/** 日記・目標・習慣で使っていた、v11で削除済みのテーブル。もう画面も型も無いが、
 * v6-v9のUUID移行チェーンはこの4つを含んだ当時の形のまま再現しないといけない —
 * ここから外すと、v8で主キーを文字列idに作り直した実DBに対して、Dexieがv1の
 * `++id`(自動採番の数値)を突き合わせて「主キーの変更は未サポート」で開けなくなる。
 * v11の削除もチェーンを最後まで通ってからでないと効かないため、履歴として残す。 */
const RETIRED_TABLE_SCHEMAS: TableSchema[] = [
  { name: "diaryEntries", indexes: "date", fks: [], hasUpdatedAt: true },
  { name: "goals", indexes: "deadline", fks: [], hasUpdatedAt: true },
  { name: "habits", indexes: "", fks: [], hasUpdatedAt: true },
  {
    name: "habitLogs",
    indexes: "habitId, date, [habitId+date]",
    fks: [{ field: "habitId", refTable: "habits" }],
    hasUpdatedAt: true,
  },
];

/** v6-v9のUUID移行チェーンが見るテーブル一覧(当時存在した全テーブル)。 */
const MIGRATION_TABLE_SCHEMAS: TableSchema[] = [...TABLE_SCHEMAS, ...RETIRED_TABLE_SCHEMAS];

/** UUID移行チェーン(v6-v9)が済んだ後に足したテーブル。TABLE_SCHEMASには入れられない —
 * あの配列はMIGRATION_TABLE_SCHEMASを通じてチェーンにも流れ込むので、加えると新規
 * インストール時にv6がまだ作られていないテーブルを読みにいって開けなくなる。主キーは
 * 最初からUUID文字列なので移行そのものが要らず、フックだけここから登録する。 */
const POST_MIGRATION_TABLE_SCHEMAS: TableSchema[] = [
  { name: "blockedSenders", indexes: "accountId, email, [accountId+email]", fks: [], hasUpdatedAt: false },
  { name: "tripRoutePlaces", indexes: "tripId", fks: [], hasUpdatedAt: true },
  { name: "diaryEntries", indexes: "date", fks: [], hasUpdatedAt: true },
  { name: "savingsGoals", indexes: "", fks: [], hasUpdatedAt: true },
  { name: "jobApplications", indexes: "nextDate", fks: [], hasUpdatedAt: true },
  { name: "categoryBudgets", indexes: "category", fks: [], hasUpdatedAt: true },
  { name: "attachments", indexes: "ownerType, [ownerType+ownerId]", fks: [], hasUpdatedAt: true },
  { name: "eventPeople", indexes: "", fks: [], hasUpdatedAt: true },
  { name: "tripDocuments", indexes: "tripId", fks: [], hasUpdatedAt: true },
  { name: "fixedCostAmountChanges", indexes: "fixedCostId", fks: [], hasUpdatedAt: true },
  { name: "pendingCardCharges", indexes: "externalId, date", fks: [], hasUpdatedAt: true },
  { name: "placeReminders", indexes: "[ownerType+ownerId]", fks: [], hasUpdatedAt: true },
  { name: "tripExpenseCurrencies", indexes: "expenseId", fks: [], hasUpdatedAt: true },
  { name: "transactionProjectTags", indexes: "transactionId, tag", fks: [], hasUpdatedAt: true },
  { name: "eventMailLinks", indexes: "eventId", fks: [], hasUpdatedAt: true },
  { name: "googleCalendarLinks", indexes: "eventId, [accountEmail+googleEventId]", fks: [], hasUpdatedAt: true },
  { name: "subscriptionDetails", indexes: "fixedCostId", fks: [], hasUpdatedAt: true },
];

/** UUID採番・updatedAt付与のフックを張る対象(移行の有無は関係なく全テーブル)。 */
const HOOKED_TABLE_SCHEMAS: TableSchema[] = [...TABLE_SCHEMAS, ...POST_MIGRATION_TABLE_SCHEMAS];

function withStringId(indexes: string): string {
  return indexes ? `id, ${indexes}` : "id";
}

/** Reads every row of every migrating table twice: once to mint a UUID per
 * old numeric id, once more to write the row (with FK fields remapped
 * through the id maps built in the first pass) into the parallel `_v2`
 * table. Both passes must run to completion across ALL tables before any
 * row is written, since FKs can point at rows that sort later in the list
 * (e.g. tasks.parentTaskId points back into tasks itself). */
async function migrateToUuidIds(tx: DexieTransaction): Promise<void> {
  const idMaps = new Map<string, Map<number, string>>();

  for (const schema of MIGRATION_TABLE_SCHEMAS) {
    const rows: Record<string, unknown>[] = await tx.table(schema.name).toArray();
    const map = new Map<number, string>();
    for (const row of rows) {
      map.set(row.id as number, crypto.randomUUID());
    }
    idMaps.set(schema.name, map);
  }

  for (const schema of MIGRATION_TABLE_SCHEMAS) {
    const rows: Record<string, unknown>[] = await tx.table(schema.name).toArray();
    if (rows.length === 0) continue;
    const remapped = rows.map((row) => {
      const newRow: Record<string, unknown> = { ...row, id: idMaps.get(schema.name)!.get(row.id as number) };
      for (const fk of schema.fks) {
        const oldValue = row[fk.field] as number | undefined;
        newRow[fk.field] = oldValue != null ? (idMaps.get(fk.refTable)!.get(oldValue) ?? null) : oldValue;
      }
      return newRow;
    });
    await tx.table(`${schema.name}_v2`).bulkAdd(remapped);
  }
}

export class LifeHubDB extends Dexie {
  transactions!: EntityTable<Transaction, "id">;
  fixedCosts!: EntityTable<FixedCost, "id">;
  calendarEvents!: EntityTable<CalendarEvent, "id">;
  tasks!: EntityTable<Task, "id">;
  notes!: EntityTable<Note, "id">;
  settings!: EntityTable<Settings, "id">;
  paypayTransactions!: EntityTable<PayPayLedgerEntry, "id">;
  salaries!: EntityTable<SalaryEntry, "id">;
  trips!: EntityTable<Trip, "id">;
  tripSchedule!: EntityTable<TripScheduleItem, "id">;
  tripExpenses!: EntityTable<TripExpense, "id">;
  tripPackingItems!: EntityTable<TripPackingItem, "id">;
  tripRoutePlaces!: EntityTable<TripRoutePlace, "id">;
  diaryEntries!: EntityTable<DiaryEntry, "id">;
  gmailAccounts!: EntityTable<GmailAccount, "id">;
  syncedEmails!: EntityTable<SyncedEmail, "id">;
  draftReplies!: EntityTable<DraftReply, "id">;
  blockedSenders!: EntityTable<BlockedSender, "id">;
  savingsGoals!: EntityTable<SavingsGoal, "id">;
  jobApplications!: EntityTable<JobApplication, "id">;
  categoryBudgets!: EntityTable<CategoryBudget, "id">;
  attachments!: EntityTable<Attachment, "id">;
  eventPeople!: EntityTable<EventPerson, "id">;
  tripDocuments!: EntityTable<TripDocument, "id">;
  fixedCostAmountChanges!: EntityTable<FixedCostAmountChange, "id">;
  pendingCardCharges!: EntityTable<PendingCardCharge, "id">;
  placeReminders!: EntityTable<PlaceReminder, "id">;
  tripExpenseCurrencies!: EntityTable<TripExpenseCurrency, "id">;
  transactionProjectTags!: EntityTable<TransactionProjectTag, "id">;
  eventMailLinks!: EntityTable<EventMailLink, "id">;
  googleCalendarLinks!: EntityTable<GoogleCalendarLink, "id">;
  subscriptionDetails!: EntityTable<SubscriptionDetail, "id">;
  syncQueue!: EntityTable<SyncQueueEntry, "id">;

  /** DB名はアカウントごとに変える(src/lib/accounts.ts)。同じ端末で2つのアカウントを
   * 持てるようにするための唯一の仕掛けで、画面側は今まで通り db をそのまま読むだけでよい。 */
  constructor(dbName: string = DEFAULT_DB_NAME) {
    super(dbName);

    // Note: IndexedDB key paths cannot be boolean, so flags like isFixed/active/
    // completed/pinned are intentionally left un-indexed and filtered in JS.
    this.version(1).stores({
      transactions: "++id, type, date, category",
      fixedCosts: "++id",
      calendarEvents: "++id, date",
      tasks: "++id, dueDate, parentTaskId",
      notes: "++id, *tags",
      diaryEntries: "++id, date",
      goals: "++id, deadline",
      habits: "++id",
      habitLogs: "++id, habitId, date, [habitId+date]",
      settings: "++id",
    });

    this.version(2).stores({
      transactions: "++id, type, date, category, externalId",
      paypayTransactions: "++id, externalId, importedAt",
    });

    this.version(3).stores({
      salaries: "++id, month",
    });

    this.version(4).stores({
      trips: "++id",
      tripSchedule: "++id, tripId",
      tripExpenses: "++id, tripId",
      tripPackingItems: "++id, tripId",
    });

    // Gmail連携用。refreshTokenとメール本文を含むため、バックアップ書き出し(backup.ts)の対象からは意図的に除外する。
    this.version(5).stores({
      gmailAccounts: "++id, email",
      syncedEmails: "++id, accountId, gmailMessageId, receivedAt, status, [accountId+gmailMessageId]",
      draftReplies: "++id, emailId, accountId, status",
    });

    // v6-v9: PC/スマホ同期機能の前提として、全テーブルの主キーを端末ごとの連番整数(++id)から
    // 端末間で衝突しないUUID文字列へ移行する。Dexieは1バージョン内でのキー仕様変更(型変更含む)を
    // サポートしないため、並行テーブル(_v2)へコピー→旧テーブル削除→本来の名前で再作成→_v2削除、
    // という4バージョンの連続移行にする(ユーザーには初回起動時の一瞬の処理として見えるだけ)。
    const v2Stores: Record<string, string> = { syncQueue: "++id, [table+rowId]" };
    for (const schema of MIGRATION_TABLE_SCHEMAS) {
      v2Stores[`${schema.name}_v2`] = withStringId(schema.indexes);
    }
    this.version(6)
      .stores(v2Stores)
      .upgrade((tx) => migrateToUuidIds(tx));

    const dropOriginals: Record<string, null> = {};
    for (const schema of MIGRATION_TABLE_SCHEMAS) dropOriginals[schema.name] = null;
    this.version(7).stores(dropOriginals);

    const recreatedStores: Record<string, string> = {};
    for (const schema of MIGRATION_TABLE_SCHEMAS) recreatedStores[schema.name] = withStringId(schema.indexes);
    this.version(8)
      .stores(recreatedStores)
      .upgrade(async (tx) => {
        for (const schema of MIGRATION_TABLE_SCHEMAS) {
          const rows = await tx.table(`${schema.name}_v2`).toArray();
          if (rows.length) await tx.table(schema.name).bulkAdd(rows);
        }
      });

    const dropV2: Record<string, null> = {};
    for (const schema of MIGRATION_TABLE_SCHEMAS) dropV2[`${schema.name}_v2`] = null;
    this.version(9).stores(dropV2);

    // ブロックした送信者(このアプリ内でのみ受信一覧から除外、Gmail本体には影響しない)。
    // TABLE_SCHEMASには加えない — その配列はMIGRATION_TABLE_SCHEMAS経由でv6-v9のUUID
    // 移行チェーンにも流れ込んでおり、
    // 追加すると新規インストール時にそのチェーンがこのテーブルをまだ存在しない時点で
    // 参照してしまう。UUID採番フックはこのテーブル専用に個別登録する。
    this.version(10).stores({
      blockedSenders: "id, accountId, email, [accountId+email]",
    });

    // 日記・目標・習慣を廃止(画面ごと削除)したので、その4テーブルを落として端末から
    // データも消す。移行チェーン(v6-v9)は当時の形のままRETIRED_TABLE_SCHEMASを含めて
    // 走らせ、最後にここで削除する — チェーンから外すとDexieが主キーの不一致を見て
    // DBごと開けなくなる(RETIRED_TABLE_SCHEMASのコメント参照)。
    this.version(11).stores({
      diaryEntries: null,
      goals: null,
      habits: null,
      habitLogs: null,
    });

    // 旅行の「行きたい場所」(ルート)。v10のblockedSendersと同じくTABLE_SCHEMASには
    // 加えず、ここで作ってPOST_MIGRATION_TABLE_SCHEMAS側からフックを張る。
    this.version(12).stores({
      tripRoutePlaces: "id, tripId",
    });

    // 日記を作り直す。v11で一度落とした同じ名前のテーブルだが、中身は別物
    // (本文と気分に加えて、書いた場所の緯度経度を持つ)。v11の削除より後の
    // バージョンで作るので、古い端末でも「落としてから作る」の順で流れる。
    this.version(13).stores({
      diaryEntries: "id, date",
    });

    // 複数のアカウントに入れた同じ予定を結び付ける印(types/index.ts の CalendarEvent.linkId)。
    // 相手のアカウントのDBから引くので索引を張る。既存の予定には付かないままでよい —
    // 印が無い予定は「1つのアカウントにしか無い予定」として今までどおり扱う。
    this.version(14).stores({
      calendarEvents: "id, date, linkId",
    });

    // 貯金目標を「毎月の目標額1つ」(settings.savingsGoalMonthly)から、名前つきで
    // 複数持てるテーブルへ移す。v10のblockedSendersと同じくTABLE_SCHEMASには加えず、
    // ここで作ってPOST_MIGRATION_TABLE_SCHEMAS側からフックを張る。
    // すでに入っている目標額は消さず、「貯金目標」という名前の1件目として引き継ぐ。
    this.version(15)
      .stores({ savingsGoals: "id" })
      .upgrade(async (tx) => {
        const settingsRows: { savingsGoalMonthly?: number }[] = await tx.table("settings").toArray();
        const legacy = legacySavingsGoalFrom(settingsRows, Date.now());
        if (!legacy) return;
        // 移行の中なので、UUIDのフックには頼らず id を明示的に入れる。
        await tx.table("savingsGoals").add({ id: crypto.randomUUID(), ...legacy });
      });

    // 就活の応募先。v10のblockedSendersと同じくTABLE_SCHEMASには加えず、ここで作って
    // POST_MIGRATION_TABLE_SCHEMAS側からフックを張る。既存のデータには触らない。
    this.version(16).stores({
      jobApplications: "id, nextDate",
    });

    // カテゴリごとの予算。v10のblockedSendersと同じくTABLE_SCHEMASには加えず、ここで
    // 作ってPOST_MIGRATION_TABLE_SCHEMAS側からフックを張る。今までの全体の予算
    // (給与 - 固定費)はそのままで、これはそこに足す形の上限なので既存データには触らない。
    this.version(17).stores({
      categoryBudgets: "id, category",
    });

    // メモ・日記に貼った写真。画像そのもの(Blob)をここに置き、メモ・日記の行には
    // 何も足さない(types/index.ts の Attachment)。v10のblockedSendersと同じく
    // TABLE_SCHEMASには加えず、ここで作ってPOST_MIGRATION_TABLE_SCHEMAS側から
    // フックを張る。既存のメモ・日記には触らない。
    this.version(18).stores({
      attachments: "id, ownerType, [ownerType+ownerId]",
    });

    // カレンダーの「誰の予定か」の名前と色(types/index.ts の EventPerson)。
    // v10のblockedSendersと同じくTABLE_SCHEMASには加えず、ここで作って
    // POST_MIGRATION_TABLE_SCHEMAS側からフックを張る。予定の側(calendarEvents)は
    // personIdsを持つだけで索引は張らない — 絞り込みは読み込んだ配列の上で行うので、
    // 索引を足すと移行が1つ増えるだけで得が無い。既存の予定には触らない。
    this.version(19).stores({
      eventPeople: "id",
    });

    // 旅行の書類ポケット(types/index.ts の TripDocument)。パスポート番号や予約の控えが
    // 入るので、同期の対象にはしない(src/lib/syncRuntime.ts) — 端末の中だけに置く。
    // 写真はメモ・日記と同じ attachments テーブルへ ownerType "tripDocument" で貼るので、
    // ここで作るのはこの1つだけでよい。v10のblockedSendersと同じくTABLE_SCHEMASには
    // 加えず、POST_MIGRATION_TABLE_SCHEMAS側からフックを張る。既存の旅行には触らない。
    this.version(20).stores({
      tripDocuments: "id, tripId",
    });

    // 固定費の金額を変えた記録(types/index.ts の FixedCostAmountChange)。
    // fixed_costs 側に列を足すと人が本番でSQLを流す必要があるので、まずは端末の中
    // だけに貯める(同期の対象にしない)。v10のblockedSendersと同じくTABLE_SCHEMASには
    // 加えず、POST_MIGRATION_TABLE_SCHEMAS側からフックを張る。既存の固定費には触らない。
    this.version(21).stores({
      fixedCostAmountChanges: "id, fixedCostId",
    });

    // カードの未確定利用(types/index.ts の PendingCardCharge)。取り込んだ端末の中だけに
    // 置く(同期の対象にしない)。v10のblockedSendersと同じくTABLE_SCHEMASには加えず、
    // POST_MIGRATION_TABLE_SCHEMAS側からフックを張る。既存の支出には触らない。
    this.version(22).stores({
      pendingCardCharges: "id, externalId, date",
    });

    // 場所をきっかけにしたリマインド(types/index.ts の PlaceReminder)。タスク・メモの
    // 行に緯度経度を足すと Supabase 側の列追加(人が本番で流すSQL)が要るので、別の
    // テーブルに逃がして端末の中だけに置く(同期の対象にしない)。v10のblockedSendersと
    // 同じくTABLE_SCHEMASには加えず、POST_MIGRATION_TABLE_SCHEMAS側からフックを張る。
    // 既存のタスク・メモには触らない。
    this.version(23).stores({
      placeReminders: "id, [ownerType+ownerId]",
    });

    // 旅行の支出を現地通貨で入れたときの内訳(types/index.ts の TripExpenseCurrency)。
    // TripExpense に通貨の列を足すと、その列が無い Supabase 側で同期が失敗するので、
    // 別テーブルに逃がして端末の中だけに置く(同期の対象にしない)。円の金額
    // (TripExpense.amount)は今までどおりなので、既存の支出には触らない。
    this.version(24).stores({
      tripExpenseCurrencies: "id, expenseId",
    });

    // 支出・収入に付ける案件タグ(types/index.ts の TransactionProjectTag)。
    // Transaction に列を足すと、その列が無い Supabase 側で同期が失敗するので、
    // 別テーブルに逃がして端末の中だけに置く(同期の対象にしない)。
    // 既存の支出・収入には触らない — タグの付いていないものは今までどおり。
    this.version(25).stores({
      transactionProjectTags: "id, transactionId, tag",
    });

    // 為替レートの持ち主の名前を rate → exchangeRate に付け替える。
    // v24 で作った時は端末の中だけのテーブルだったので名前は自由だったが、
    // 2026-09-04 に本人が supabase/sql/021 を本番で流し、その列名が exchange_rate に
    // なった。sync.ts は camelToSnake で列名を作る(rate → rate)ので、名前が食い違うと
    // 「列 rate が無い」＋「exchange_rate は not null」で upsert が失敗し、
    // drainQueue が break して**他のテーブルぶんの送信まで止まる**。
    // 直せるのはアプリ側だけ(SQLはもう流れている)なので、こちらを合わせる。
    // 索引は "id, expenseId" のままなので stores は据え置き、中身だけ書き換える。
    this.version(26)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table("tripExpenseCurrencies")
          .toCollection()
          .modify((row: { rate?: number; exchangeRate?: number }) => {
            if (row.exchangeRate === undefined) row.exchangeRate = row.rate ?? 0;
            delete row.rate;
          });
      });

    // メールから作った予定と元のメールのつながり(types/index.ts の EventMailLink)。
    // CalendarEvent に列を足すと、その列が無い Supabase 側で同期が失敗するので、
    // 別テーブルに逃がす(v24/v25 と同じ)。予定の編集画面で1件ぶん引くので eventId に索引。
    // 既存の予定には触らない — さかのぼって紐付けはしない、という依頼のとおり。
    this.version(27).stores({
      eventMailLinks: "id, eventId",
    });

    // Googleカレンダーから取り込んだ予定と、Google側の予定のつながり
    // (types/index.ts の GoogleCalendarLink)。取り込んだ予定そのものは calendarEvents に
    // 普通の予定として入る。calendar_events に列を足さないのは v27 と同じ理由。
    // 既存の予定には触らない。
    this.version(28).stores({
      googleCalendarLinks: "id, eventId, [accountEmail+googleEventId]",
    });

    // 固定費をサブスクとして扱うための付け足し(types/index.ts の SubscriptionDetail)。
    // fixed_costs に列を足さないのは v27 と同じ理由。1件の固定費に1行なので fixedCostId に索引。
    // 既存の固定費には触らない — 行が無いものは「毎月払い」のまま扱う。
    this.version(29).stores({
      subscriptionDetails: "id, fixedCostId",
    });

    // UUID移行後は主キーが自動採番されないため、明示的にidを渡さなかった.add()呼び出しに
    // UUIDを補うフックを全テーブルへ登録する(Dexie公式が示すUUID主キーの標準パターン)。
    for (const schema of HOOKED_TABLE_SCHEMAS) {
      this.table(schema.name).hook("creating", (_primKey, obj: { id?: string }) => {
        if (!obj.id) obj.id = crypto.randomUUID();
      });
    }

    // updatedAtはLWW同期の判定に使うため、同期対象になり得るテーブルでは常にDB層で付与する
    // (まだsrc/lib/sync.tsのregisterSyncedTableを呼んでいないテーブルの.add()/.update()呼び出し
    // 側を書き換えずに済ませるため)。
    for (const schema of HOOKED_TABLE_SCHEMAS.filter((s) => s.hasUpdatedAt)) {
      this.table(schema.name).hook("creating", (_primKey, obj: { updatedAt?: number }) => {
        if (obj.updatedAt === undefined) obj.updatedAt = Date.now();
      });
      subscribeDexieHook(
        this.table(schema.name),
        "updating",
        function (modifications: Record<string, unknown>, _primKey: unknown, _obj: unknown, _transaction: unknown) {
          if (modifications.updatedAt === undefined) return { updatedAt: Date.now() };
          return undefined;
        },
      );
    }
  }
}

export const db = new LifeHubDB(BOOT_DB_NAME);

export async function ensureDefaultSettings(): Promise<Settings> {
  const existing = await db.settings.toCollection().first();
  if (existing) return existing;

  const defaults: Settings = {
    monthlyIncome: 0,
    savingsGoalMonthly: 0,
    paypayBalance: 0,
    paypayBalanceUpdatedAt: 0,
    cashBalance: 0,
    cashBalanceUpdatedAt: 0,
    autoDraftEnabled: false,
  };
  const id = await db.settings.add(defaults);
  return { ...defaults, id };
}
