import { db } from "../db/schema";

type SyncModule = typeof import("./sync");

let modulePromise: Promise<SyncModule> | null = null;
let loadedModule: SyncModule | null = null;
let desiredUserId: string | null = null;

function loadSyncModule(): Promise<SyncModule> {
  if (!modulePromise) {
    modulePromise = import("./sync")
      .then((module) => {
        loadedModule = module;
        module.registerSyncedTable(db.transactions, "transactions");
        module.registerSyncedTable(db.fixedCosts, "fixed_costs");
        module.registerSyncedTable(db.calendarEvents, "calendar_events");
        module.registerSyncedTable(db.tasks, "tasks");
        module.registerSyncedTable(db.notes, "notes");
        module.registerSyncedTable(db.salaries, "salaries");
        module.registerSyncedTable(db.trips, "trips");
        module.registerSyncedTable(db.tripSchedule, "trip_schedule");
        module.registerSyncedTable(db.tripExpenses, "trip_expenses");
        module.registerSyncedTable(db.tripPackingItems, "trip_packing_items");
        module.registerSyncedTable(db.tripRoutePlaces, "trip_route_places");
        module.registerSyncedTable(db.diaryEntries, "diary_entries");
        module.registerSyncedTable(db.paypayTransactions, "paypay_transactions");
        module.registerSyncedTable(db.eventPeople, "event_people");
        // 2026-09-04、本人が supabase/sql/021・022 を本番で流したという連絡を受けて登録した。
        // テーブルが先、登録があと(逆順だと無いテーブルへ upsert して同期が止まる)。
        module.registerSyncedTable(db.tripExpenseCurrencies, "trip_expense_currencies");
        module.registerSyncedTable(db.transactionProjectTags, "transaction_project_tags");
        // 2026-09-05、本人が supabase/sql/024 を本番で流したという連絡を受けて登録した。
        // これで、アプリを開いていない日でも使いすぎ予測を Web Push で送れるようになった
        // (以前の Netlify の定期通知 checkBudgetAndNotify から上限が見えるようになるため。2026-10-21 に終了)。
        module.registerSyncedTable(db.categoryBudgets, "category_budgets");
        // 2026-10-16、本人が supabase/sql/025・026・032 を本番で流した(表ができたのを公開鍵で確かめた)あとに登録した。
        // 025: メールから作った予定と元のメールのつながり(どの端末でも「元のメールを開く」が出る)。
        // 026: Googleカレンダーから取り込んだ予定との対応表(書き出しの第2段の前提。重複を防ぐ)。
        // 032: サブスクの年払い・無料体験・契約開始日などを端末間で揃える。
        module.registerSyncedTable(db.eventMailLinks, "event_mail_links");
        module.registerSyncedTable(db.googleCalendarLinks, "google_calendar_links");
        module.registerSyncedTable(db.subscriptionDetails, "subscription_details");
        // 2026-11-24、supabase/sql/042 を本番で流した(SQL エディタで Success を確かめた)あとに登録した。
        // 就活タブの応募先を、PC とスマホで揃える(本人がスマホの就活タブに会社と予定を入れてほしいと頼んだが、端末内だけだった)。
        module.registerSyncedTable(db.jobApplications, "job_applications");
        return module;
      })
      .catch((error) => {
        modulePromise = null;
        throw error;
      });
  }
  return modulePromise;
}

export async function startSync(userId: string, accessToken: string): Promise<void> {
  desiredUserId = userId;
  const module = await loadSyncModule();
  if (desiredUserId !== userId) return;
  await module.startSession(userId, accessToken);
  if (desiredUserId !== userId) module.stopSession();
}

export function stopSync(): void {
  desiredUserId = null;
  loadedModule?.stopSession();
}

export async function syncNow(): Promise<string> {
  const module = await loadSyncModule();
  return module.syncNow();
}

/** 一緒に編集している旅行の参加状況を確かめ直す(参加した直後・抜けた直後に、すぐ反映するため)。 */
export async function refreshSharedTrips(): Promise<void> {
  const module = await loadSyncModule();
  return module.refreshSharedTrips();
}
