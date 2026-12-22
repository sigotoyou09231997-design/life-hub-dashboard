import { createHash, createPublicKey, verify as verifySignature } from "node:crypto";
import { VercelRequest, VercelResponse } from "@vercel/node";
import { MAX_ITEMS, deliverTripPlan, normalizeDate, normalizeTime, parseItems } from "./receiveTripPlan.js";

/**
 * LIFE HUB の ChatGPT プラグイン用の MCP サーバー(ステートレスな Streamable HTTP・応答は JSON)。
 *
 * ツールは2系統ある:
 * - send_trip_plan: 送信コードで、本人の「受信箱」へ旅程を置く(認証なし。日程には入らず、アプリの確認画面を通す)。
 *   カスタムGPT(2026-12-11に終了)の代わりに、自分用のプラグインで使う。
 * - list_trips / create_trip / add_schedule_items / get_trip_schedule: **ChatGPT から LIFE HUB のアカウントに
 *   ログイン(OAuth)して、旅行と日程を直接作る**(tabiori と同じ形)。ログインは Supabase Auth の OAuth 2.1
 *   サーバーが行い、ここは渡されたアクセストークンを検証して、**その人の権限のまま** Supabase(PostgREST)を呼ぶ。
 *   だから既存の行レベルの制限(自分の行しか読み書きできない)がそのまま効き、強い鍵は持たない。
 *   書いた行は、アプリの同期が自動で拾う(src/lib/sync.ts)。
 *
 * 直接書く系の決まり(読み違いがそのまま日程に入るので、守りを固くしている):
 * - **削除はしない。既存の行を上書きもしない。**足すだけ。(例外は2つだけ: 就活の応募先の更新 update_job_application と、
 *   予定を1件だけ「消した印」にする delete_event。どちらも決まった列しか変えられず、行そのものは消えない。SQL 045 / 046)
 * - 予定の ID は (旅行・日付・時刻・題名) から決まる値。同じ旅程を2回送っても二重にならず、
 *   本人が消した予定が勝手に戻ることもない(INSERT … ON CONFLICT DO NOTHING)。
 * - 旅行の期間の外の日付は入れない。1回200件まで。金額は受け取らない。
 *
 * 応答はステートレスなので、メッセージの中身とヘッダーだけで答えが決まる。サーバーからの通知は無いので GET は 405。
 *
 * 本番は Vercel だけ(以前は Netlify にも同じ中身の写しがあったが、2026-11-30 に消した)。
 * テストは api/__tests__/mcp.test.ts。
 * 同じフォルダの receiveTripPlan は、拡張子 .js を付けて import する。package.json が type: module なので、
 * Node の ESM は拡張子の無い相対 import を読み込めず、Vercel 上で関数ごと落ちる(FUNCTION_INVOCATION_FAILED。
 * 2026-10-07 に ./receiveTripPlan と書いて実際に落ちた)。TypeScript と vitest は .js を .ts として解決する。
 */

export const SERVER_INFO = { name: "life-hub-trip-inbox", title: "LIFE HUB", version: "2.5.0" };

/** 受け付ける MCP の版。クライアントが挙げた版が無ければ、先頭(いちばん新しい)を返す。 */
export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

export const SEND_TRIP_PLAN = "send_trip_plan";
export const LIST_TRIPS = "list_trips";
export const CREATE_TRIP = "create_trip";
export const ADD_SCHEDULE_ITEMS = "add_schedule_items";
export const GET_TRIP_SCHEDULE = "get_trip_schedule";
// 読むだけのツール(SQL 043 で、OAuth のトークンに読み取りだけを許した表)。
export const GET_EVENTS = "get_events";
export const GET_TASKS = "get_tasks";
export const SEARCH_NOTES = "search_notes";
export const GET_JOB_APPLICATIONS = "get_job_applications";
// 足すだけのツール(SQL 044 で、OAuth のトークンに tasks・calendar_events への insert だけを許した)。消す・書き換えはしない。
export const ADD_TASK = "add_task";
export const ADD_EVENT = "add_event";
export const UPDATE_JOB_APPLICATION = "update_job_application";
// 就活の応募先を足す(SQL 047 で、OAuth のトークンに job_applications への insert を許した)。
export const ADD_JOB_APPLICATIONS = "add_job_applications";
// 予定を1件だけ消す(SQL 046。行は消さず、アプリの「削除」と同じ deleted_at の印を付けるだけ)。
export const DELETE_EVENT = "delete_event";

const ITEM_TYPES = ["transport", "lodging", "meal", "sightseeing", "other"];

/** 公開されている LIFE HUB の URL(OAuth の resource とメタデータの場所の元)。 */
export function publicBaseUrl(env: Record<string, string | undefined> = process.env): string {
  return (env.PUBLIC_BASE_URL || "https://life-hub-dashboard.vercel.app").replace(/\/+$/, "");
}

export const resourceUrl = (baseUrl: string) => `${baseUrl}/api/mcp`;
export const resourceMetadataUrl = (baseUrl: string) => `${baseUrl}/.well-known/oauth-protected-resource/api/mcp`;

/** 日程の項目の入力定義。public/chatgpt/openapi.json の定義と同じ項目(テストが突き合わせる)。 */
const ITEM_SCHEMA = {
  type: "object",
  required: ["date", "title"],
  properties: {
    date: { type: "string", description: "その予定の日。YYYY-MM-DD(年つき)", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    startTime: { type: "string", description: "開始時刻。HH:mm(24時間)。決まっている時だけ。", pattern: "^\\d{1,2}:\\d{2}$" },
    endTime: { type: "string", description: "終了時刻。移動なら到着時刻。HH:mm。決まっている時だけ。", pattern: "^\\d{1,2}:\\d{2}$" },
    title: { type: "string", description: "予定の題名。短く。例: 羽田→高松 JAL443、ホテル出発、昼食 讃岐うどん" },
    location: { type: "string", description: "場所の名前(駅・空港・施設)。移動なら出発地。" },
    endLocation: { type: "string", description: "移動の到着地(駅・空港)。移動のときだけ。" },
    type: {
      type: "string",
      enum: ITEM_TYPES,
      description: "transport=移動, lodging=宿泊・チェックイン/アウト, meal=食事, sightseeing=観光・見学, other=起床・準備・休憩など",
    },
    memo: { type: "string", description: "当日必要な短いメモ。予約番号・持ち物など。なければ省く。" },
  },
};

const RESULT_SCHEMA = {
  type: "object",
  required: ["ok", "message"],
  properties: {
    ok: { type: "boolean", description: "うまくいったか" },
    message: { type: "string", description: "ユーザーに伝える案内" },
  },
};

const NO_AUTH = [{ type: "noauth" }];
const OAUTH = [{ type: "oauth2", scopes: ["openid", "profile", "email"] }];

type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  annotations: Record<string, boolean>;
  securitySchemes: { type: string; scopes?: string[] }[];
  _meta: { securitySchemes: { type: string; scopes?: string[] }[] };
};

function tool(definition: Omit<Tool, "_meta">): Tool {
  return { ...definition, _meta: { securitySchemes: definition.securitySchemes } };
}

const LOGIN_NOTE = "LIFE HUB のアカウントにログインして使う(初めての時は、ログインの画面が出る)。";

/** 送信コード版。入力は public/chatgpt/openapi.json と同じ(テストで突き合わせる)。 */
export const SEND_TRIP_PLAN_TOOL = tool({
  name: SEND_TRIP_PLAN,
  title: "旅程を LIFE HUB の受信箱へ送る",
  description:
    "ユーザーが旅程を確かめ、LIFE HUB に送るよう頼んだ時だけ呼ぶ。作った旅程を LIFE HUB の受信箱に届ける(日程にはそのまま入らず、ユーザーが LIFE HUB で確かめてから入れる)。送信コードは、ユーザーが会話で伝えたものを使う。金額は送れない。",
  inputSchema: {
    type: "object",
    required: ["code", "items"],
    properties: {
      code: {
        type: "string",
        description: "ユーザーが伝えた LIFE HUB の送信コード。例: LH-ABCD-EFGH-JKLM-NPQR-STUV。ユーザーから聞いた通りに入れる。",
      },
      tripName: { type: "string", description: "旅行の名前。例: 四国旅行" },
      startDate: { type: "string", description: "旅行の最初の日。YYYY-MM-DD", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      endDate: { type: "string", description: "旅行の最後の日。YYYY-MM-DD", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      items: {
        type: "array",
        description: `日程。1件が1つの予定。1回に${MAX_ITEMS}件まで。`,
        minItems: 1,
        maxItems: MAX_ITEMS,
        items: ITEM_SCHEMA,
      },
    },
  },
  outputSchema: {
    type: "object",
    required: ["ok", "message"],
    properties: {
      ok: { type: "boolean", description: "受信箱に届いたか" },
      received: { type: "integer", description: "届いた件数" },
      skipped: { type: "integer", description: "日付か題名が読めずに除いた件数" },
      message: { type: "string", description: "ユーザーに伝える案内" },
    },
  },
  // 受信箱に置くだけで、日程は変えない。受信箱が20件を超えると古い順に消える以外に、取り消せない変更は無い。
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  securitySchemes: NO_AUTH,
});

export const LIST_TRIPS_TOOL = tool({
  name: LIST_TRIPS,
  title: "LIFE HUB の旅行の一覧",
  description: `ユーザーの LIFE HUB にある旅行(新しい順、50件まで)を返す。旅行に日程を足す前に、どの旅行か(ID)を確かめるために使う。${LOGIN_NOTE}`,
  inputSchema: { type: "object", properties: {} },
  outputSchema: RESULT_SCHEMA,
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  securitySchemes: OAUTH,
});

export const CREATE_TRIP_TOOL = tool({
  name: CREATE_TRIP,
  title: "LIFE HUB に旅行を作る",
  description: `ユーザーの LIFE HUB に、新しい旅行を1つ作る(計画中として)。同じ名前・同じ期間の旅行をもう一度作ろうとしても、二重にはならず、あるものを返す。作ったあと、add_schedule_items で日程を足す。${LOGIN_NOTE}`,
  inputSchema: {
    type: "object",
    required: ["name", "startDate", "endDate"],
    properties: {
      name: { type: "string", description: "旅行の名前。例: 四国旅行" },
      destination: { type: "string", description: "行き先。分からなければ省く(名前が入る)。" },
      startDate: { type: "string", description: "旅行の最初の日。YYYY-MM-DD", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      endDate: { type: "string", description: "旅行の最後の日。YYYY-MM-DD(60日まで)", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      memo: { type: "string", description: "旅行のメモ。なければ省く。" },
    },
  },
  outputSchema: {
    type: "object",
    required: ["ok", "message"],
    properties: { ...RESULT_SCHEMA.properties, tripId: { type: "string", description: "作った(または既にあった)旅行のID" } },
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  securitySchemes: OAUTH,
});

export const ADD_SCHEDULE_ITEMS_TOOL = tool({
  name: ADD_SCHEDULE_ITEMS,
  title: "旅行に日程を足す",
  description: `ユーザーが確かめた旅程を、LIFE HUB の旅行の日程に**足す**(すぐに日程表に出る)。消したり、あるものを書き換えたりはしない。同じ予定をもう一度送っても二重にならない。旅行の期間の外の日付は入らない。金額は送れない。旅行のIDは list_trips か create_trip で得る。${LOGIN_NOTE}`,
  inputSchema: {
    type: "object",
    required: ["tripId", "items"],
    properties: {
      tripId: { type: "string", description: "旅行のID(list_trips か create_trip が返したもの)" },
      items: {
        type: "array",
        description: `日程。1件が1つの予定。1回に${MAX_ITEMS}件まで。`,
        minItems: 1,
        maxItems: MAX_ITEMS,
        items: ITEM_SCHEMA,
      },
    },
  },
  outputSchema: {
    type: "object",
    required: ["ok", "message"],
    properties: {
      ...RESULT_SCHEMA.properties,
      added: { type: "integer", description: "新しく入った件数" },
      alreadyThere: { type: "integer", description: "すでにあって、そのままにした件数" },
      skipped: { type: "integer", description: "日付か題名が読めずに除いた件数" },
      outsidePeriod: { type: "integer", description: "旅行の期間の外で、入れなかった件数" },
    },
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  securitySchemes: OAUTH,
});

export const GET_TRIP_SCHEDULE_TOOL = tool({
  name: GET_TRIP_SCHEDULE,
  title: "旅行の日程を読む",
  description: `LIFE HUB の旅行1つの日程(日付・時刻順、500件まで)を返す。すでにある予定を見て、足りない所だけを足すために使う。${LOGIN_NOTE}`,
  inputSchema: {
    type: "object",
    required: ["tripId"],
    properties: { tripId: { type: "string", description: "旅行のID(list_trips か create_trip が返したもの)" } },
  },
  outputSchema: RESULT_SCHEMA,
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  securitySchemes: OAUTH,
});


const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const GET_EVENTS_TOOL = tool({
  name: GET_EVENTS,
  title: "LIFE HUB の予定を見る",
  description: `ユーザーの LIFE HUB のカレンダーの予定を、期間を指定して返す(読むだけ。追加・変更はできない)。from と to を省くと、今日から14日間。${LOGIN_NOTE}`,
  inputSchema: {
    type: "object",
    properties: {
      from: { type: "string", description: "この日から。YYYY-MM-DD。省くと今日(日本時間)。", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      to: { type: "string", description: "この日まで。YYYY-MM-DD。省くと from の13日後。", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    },
  },
  outputSchema: RESULT_SCHEMA,
  annotations: READ_ONLY,
  securitySchemes: OAUTH,
});

export const GET_TASKS_TOOL = tool({
  name: GET_TASKS,
  title: "LIFE HUB のタスクを見る",
  description: `ユーザーの LIFE HUB のタスク(期限が近い順、200件まで)を返す(読むだけ)。既定では未完了だけ。${LOGIN_NOTE}`,
  inputSchema: {
    type: "object",
    properties: { includeCompleted: { type: "boolean", description: "true なら完了したタスクも含める。既定は false。" } },
  },
  outputSchema: RESULT_SCHEMA,
  annotations: READ_ONLY,
  securitySchemes: OAUTH,
});

export const SEARCH_NOTES_TOOL = tool({
  name: SEARCH_NOTES,
  title: "LIFE HUB のメモを探す",
  description: `ユーザーの LIFE HUB のメモ・リスト(ピン留め→新しい順、30件まで)を返す(読むだけ)。query を入れると、題名と本文にその言葉があるものだけ。${LOGIN_NOTE}`,
  inputSchema: {
    type: "object",
    properties: { query: { type: "string", description: "探す言葉。省くと全部(新しい順)。" } },
  },
  outputSchema: RESULT_SCHEMA,
  annotations: READ_ONLY,
  securitySchemes: OAUTH,
});

export const GET_JOB_APPLICATIONS_TOOL = tool({
  name: GET_JOB_APPLICATIONS,
  title: "LIFE HUB の就活の応募先を見る",
  description: `ユーザーの LIFE HUB の就活タブにある応募先(会社名・段階・次の予定)を返す(読むだけ)。応募する前に、同じ会社に応募済みか・不合格や辞退でないかを確かめるのに使う。${LOGIN_NOTE}`,
  inputSchema: {
    type: "object",
    properties: { company: { type: "string", description: "会社名の一部。省くと全部。" } },
  },
  outputSchema: RESULT_SCHEMA,
  annotations: READ_ONLY,
  securitySchemes: OAUTH,
});

const ADD_ONLY = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const ADD_TASK_TOOL = tool({
  name: ADD_TASK,
  title: "LIFE HUB にタスクを足す",
  description: `ユーザーの LIFE HUB に、タスクを1つ足す(足すだけ。すでにあるタスクの変更・完了・削除はできない)。同じ題名・同じ期限のタスクをもう一度足そうとしても、二重にはならない。${LOGIN_NOTE}`,
  inputSchema: {
    type: "object",
    required: ["title"],
    properties: {
      title: { type: "string", description: "タスクの題名。例: 履歴書を送る" },
      dueDate: { type: "string", description: "期限の日。YYYY-MM-DD。決まっている時だけ。", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      dueTime: { type: "string", description: "期限の時刻。HH:mm(24時間)。dueDate があって、時刻も決まっている時だけ。", pattern: "^\\d{1,2}:\\d{2}$" },
      priority: { type: "string", enum: ["low", "medium", "high"], description: "優先度。省くと medium。" },
      category: { type: "string", description: "分類。省いてよい。" },
    },
  },
  outputSchema: RESULT_SCHEMA,
  annotations: ADD_ONLY,
  securitySchemes: OAUTH,
});

export const ADD_EVENT_TOOL = tool({
  name: ADD_EVENT,
  title: "LIFE HUB に予定を足す",
  description: `ユーザーの LIFE HUB のカレンダーに、予定を1つ足す(足すだけ。すでにある予定の変更・削除はできない)。同じ日付・開始時刻・題名の予定をもう一度足そうとしても、二重にはならない。${LOGIN_NOTE}`,
  inputSchema: {
    type: "object",
    required: ["title", "date"],
    properties: {
      title: { type: "string", description: "予定の題名。例: 面接(株式会社〇〇)" },
      date: { type: "string", description: "予定の日。YYYY-MM-DD(年つき)", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      startTime: { type: "string", description: "開始時刻。HH:mm(24時間)。決まっている時だけ。", pattern: "^\\d{1,2}:\\d{2}$" },
      endTime: { type: "string", description: "終了時刻。HH:mm。決まっている時だけ。", pattern: "^\\d{1,2}:\\d{2}$" },
      allDay: { type: "boolean", description: "終日の予定なら true。時刻は入れない。" },
      location: { type: "string", description: "場所。決まっている時だけ。" },
      memo: { type: "string", description: "メモ。決まっている時だけ。" },
    },
  },
  outputSchema: RESULT_SCHEMA,
  annotations: ADD_ONLY,
  securitySchemes: OAUTH,
});

/** 就活の段階。値はアプリ(src/lib/jobApplications.ts の JOB_STAGES)と同じ。 */
const JOB_STAGES = ["applied", "document", "interview1", "interview2", "final", "offer", "rejected", "declined"];

export const UPDATE_JOB_APPLICATION_TOOL = tool({
  name: UPDATE_JOB_APPLICATION,
  title: "LIFE HUB の就活の応募先を更新する",
  description: `ユーザーの LIFE HUB の就活タブにある応募先1件の、段階・次の予定を変え、メモに1行足す。会社名・職種の変更、メモの書き換え・削除、応募先の削除はできない(メモは足すだけ)。選考の連絡(面接の日程・結果)が届いて、ユーザーが就活タブへの反映を頼んだ時に使う。会社名が複数の応募先に当たった時は、何も変えずに候補を返すので、会社名を正確にしてもう一度呼ぶ。${LOGIN_NOTE}`,
  inputSchema: {
    type: "object",
    required: ["company"],
    properties: {
      company: { type: "string", description: "どの応募先か。会社名(一部でもよい)。例: リベルクラフト" },
      stage: {
        type: "string",
        enum: JOB_STAGES,
        description: "新しい段階。applied=応募済み、document=書類選考、interview1=一次面接、interview2=二次面接、final=最終面接、offer=内定、rejected=不合格(お見送り)、declined=辞退。変えない時は省く。",
      },
      nextDate: { type: "string", description: "次の予定(面接など)の日。YYYY-MM-DD。変えない時は省く。", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      nextTime: { type: "string", description: "次の予定の時刻。HH:mm(24時間)。nextDate と一緒に。", pattern: "^\\d{1,2}:\\d{2}$" },
      clearNext: { type: "boolean", description: "次の予定(日付・時刻)を空にする時は true(結果が出て、次の予定が無くなった時など)。nextDate とは一緒に使えない。" },
      memoAppend: { type: "string", description: "メモの最後に足す1行。いつ・どこから・何が来たかを書く。例: 12/13 18:00 doda 書類選考通過、一次面接の日程調整の依頼" },
    },
  },
  outputSchema: RESULT_SCHEMA,
  // 消さない・メモは足すだけ。段階と次の予定は上書きするが、元に戻せる変更。
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  securitySchemes: OAUTH,
});

/** 1回で足せる応募先の数。 */
export const MAX_JOB_APPLICATIONS = 50;

export const ADD_JOB_APPLICATIONS_TOOL = tool({
  name: ADD_JOB_APPLICATIONS,
  title: "LIFE HUB の就活タブに応募先を足す",
  description: `ユーザーの LIFE HUB の就活タブに、新しい応募先を足す(1回${MAX_JOB_APPLICATIONS}件まで)。応募が終わったあとに使う。同じ会社・同じ職種がすでにあれば足さない。同じ会社の別の職種がある時も、足さずに知らせる(別の応募として足してよい時だけ allowSameCompany を true にする)。すでにある応募先の段階や予定を変える時は update_job_application を使う。1件でも書き方が違うものがあれば、どれも足さない。${LOGIN_NOTE}`,
  inputSchema: {
    type: "object",
    required: ["applications"],
    properties: {
      applications: {
        type: "array",
        minItems: 1,
        maxItems: MAX_JOB_APPLICATIONS,
        items: {
          type: "object",
          required: ["company"],
          properties: {
            company: { type: "string", description: "会社名。例: 株式会社リベルクラフト" },
            role: { type: "string", description: "職種・ポジション。分かる時だけ。" },
            stage: {
              type: "string",
              enum: JOB_STAGES,
              description: "いまの段階。applied=応募済み(省くとこれ)、document=書類選考、interview1=一次面接、interview2=二次面接、final=最終面接、offer=内定、rejected=不合格(お見送り)、declined=辞退",
            },
            appliedOn: { type: "string", description: "応募した日。YYYY-MM-DD。省くと今日。応募からの日数を数える元になる。", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
            nextDate: { type: "string", description: "次の予定(面接など)の日。YYYY-MM-DD。決まっている時だけ。", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
            nextTime: { type: "string", description: "次の予定の時刻。HH:mm(24時間)。nextDate と一緒に。", pattern: "^\\d{1,2}:\\d{2}$" },
            memo: { type: "string", description: "メモ。どこから応募したか・年収・勤務地など。" },
            allowSameCompany: { type: "boolean", description: "同じ会社の別の職種がすでにあっても、別の応募として足す時は true。" },
          },
        },
      },
    },
  },
  outputSchema: RESULT_SCHEMA,
  annotations: ADD_ONLY,
  securitySchemes: OAUTH,
});

export const DELETE_EVENT_TOOL = tool({
  name: DELETE_EVENT,
  title: "LIFE HUB の予定を1件消す",
  description: `ユーザーの LIFE HUB のカレンダーから、予定を1件だけ消す(アプリの「削除」と同じ。まとめて消すことはできない)。ユーザーが「この予定を消して」と頼んだ時だけ使う。日付(date)と題名(title)で1件を指す。題名は一部でよい。同じ日に当たる予定が2件以上ある時は、何も消さずに候補を返すので、題名か開始時刻(startTime)を正確にしてもう一度呼ぶ。${LOGIN_NOTE}`,
  inputSchema: {
    type: "object",
    required: ["title", "date"],
    properties: {
      title: { type: "string", description: "消す予定の題名(一部でもよい)。例: 面接(山田養蜂場" },
      date: { type: "string", description: "その予定の日。YYYY-MM-DD(年つき)", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      startTime: { type: "string", description: "開始時刻。HH:mm(24時間)。同じ日に似た題名が複数ある時の絞り込み用。", pattern: "^\\d{1,2}:\\d{2}$" },
    },
  },
  outputSchema: RESULT_SCHEMA,
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  securitySchemes: OAUTH,
});

export const TOOLS: Tool[] = [
  SEND_TRIP_PLAN_TOOL,
  LIST_TRIPS_TOOL,
  CREATE_TRIP_TOOL,
  ADD_SCHEDULE_ITEMS_TOOL,
  GET_TRIP_SCHEDULE_TOOL,
  GET_EVENTS_TOOL,
  GET_TASKS_TOOL,
  SEARCH_NOTES_TOOL,
  GET_JOB_APPLICATIONS_TOOL,
  ADD_TASK_TOOL,
  ADD_EVENT_TOOL,
  ADD_JOB_APPLICATIONS_TOOL,
  UPDATE_JOB_APPLICATION_TOOL,
  DELETE_EVENT_TOOL,
];

const INSTRUCTIONS =
  "旅程を作り、ユーザーが LIFE HUB への登録を頼んだ時にだけツールを呼ぶ。LIFE HUB に直接作る時は list_trips → (create_trip) → add_schedule_items の順。送信コードを使う時は send_trip_plan。";

type JsonRpcId = string | number | null;
type RpcResponse = Record<string, unknown>;
type ToolResult = Record<string, unknown>;

export interface McpContext {
  /** Authorization ヘッダーの Bearer トークン。無ければ未ログイン。 */
  accessToken?: string;
  /** 公開されている LIFE HUB の URL(末尾の / なし)。 */
  baseUrl: string;
}

function rpcResult(id: JsonRpcId, result: unknown): RpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id: JsonRpcId, code: number, message: string): RpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toolResult(ok: boolean, message: string, details: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): ToolResult {
  return { content: [{ type: "text", text: message }], structuredContent: { ok, message, ...details }, isError: !ok, ...extra };
}

// ===================================================================== ログインの確認

export type VerifyFailure = "missing" | "invalid" | "expired" | "config";
export type VerifyResult = { ok: true; userId: string; clientId: string } | { ok: false; reason: VerifyFailure };

interface Jwk extends Record<string, unknown> {
  kid?: string;
}

const JWKS_TTL_MS = 10 * 60 * 1000;
let jwksCache: { at: number; keys: Jwk[] } | null = null;

/** テスト用。鍵の控えを捨てる。 */
export function resetJwksCache(): void {
  jwksCache = null;
}

async function loadJwks(supabaseUrl: string, force = false): Promise<Jwk[]> {
  if (!force && jwksCache && Date.now() - jwksCache.at < JWKS_TTL_MS) return jwksCache.keys;
  const response = await fetch(`${supabaseUrl}/auth/v1/.well-known/jwks.json`);
  if (!response.ok) throw new Error(`jwks ${response.status}`);
  const data = (await response.json()) as { keys?: Jwk[] };
  jwksCache = { at: Date.now(), keys: Array.isArray(data.keys) ? data.keys : [] };
  return jwksCache.keys;
}

function decodePart(part: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pickKey(keys: Jwk[], kid: unknown): Jwk | undefined {
  return keys.find((candidate) => candidate.kid === kid) ?? (keys.length === 1 && !kid ? keys[0] : undefined);
}

/**
 * ChatGPT が持ってきたアクセストークン(Supabase が出した JWT)を確かめる。
 * 署名(Supabase が公開している鍵 = JWKS)・発行元・期限・ログイン済みのユーザーであること・
 * OAuth で発行されたもの(client_id がある)であることを見る。
 * OAuth を通らない普通のログインのトークンは、ここでは受け付けない(ツールの入り口を OAuth に限るため)。
 */
export async function verifyAccessToken(token: string | undefined, env: Record<string, string | undefined> = process.env): Promise<VerifyResult> {
  if (!token) return { ok: false, reason: "missing" };
  const supabaseUrl = env.VITE_SUPABASE_URL;
  if (!supabaseUrl) return { ok: false, reason: "config" };

  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "invalid" };
  const header = decodePart(parts[0]);
  const payload = decodePart(parts[1]);
  if (!header || !payload) return { ok: false, reason: "invalid" };
  const alg = header.alg;
  if (alg !== "ES256" && alg !== "RS256") return { ok: false, reason: "invalid" };

  let key: Jwk | undefined;
  try {
    key = pickKey(await loadJwks(supabaseUrl), header.kid);
    // 鍵を入れ替えた直後かもしれないので、見つからなければ1回だけ取り直す。
    if (!key) key = pickKey(await loadJwks(supabaseUrl, true), header.kid);
  } catch {
    return { ok: false, reason: "config" };
  }
  if (!key) return { ok: false, reason: "invalid" };

  let signatureOk: boolean;
  try {
    const publicKey = createPublicKey({ key: key as never, format: "jwk" });
    signatureOk = verifySignature(
      "sha256",
      Buffer.from(`${parts[0]}.${parts[1]}`),
      alg === "ES256" ? { key: publicKey, dsaEncoding: "ieee-p1363" } : publicKey,
      Buffer.from(parts[2], "base64url"),
    );
  } catch {
    signatureOk = false;
  }
  if (!signatureOk) return { ok: false, reason: "invalid" };

  const now = Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === "number" ? payload.exp : 0;
  if (exp <= now - 30) return { ok: false, reason: "expired" };
  if (typeof payload.nbf === "number" && payload.nbf > now + 30) return { ok: false, reason: "invalid" };
  if (payload.iss !== `${supabaseUrl}/auth/v1`) return { ok: false, reason: "invalid" };
  if (payload.role !== "authenticated") return { ok: false, reason: "invalid" };
  if (typeof payload.sub !== "string" || !UUID_PATTERN.test(payload.sub)) return { ok: false, reason: "invalid" };
  if (typeof payload.client_id !== "string" || !payload.client_id) return { ok: false, reason: "invalid" };
  return { ok: true, userId: payload.sub, clientId: payload.client_id };
}

/** ログインが必要な時の返事。ChatGPT がこれを見て、LIFE HUB のログイン画面を出す。 */
export function authRequiredResult(baseUrl: string, reason: VerifyFailure): ToolResult {
  if (reason === "config") {
    return toolResult(false, "LIFE HUB 側のログインの設定を確かめられませんでした。しばらくしてからもう一度お試しください。");
  }
  const description = reason === "expired" ? "The access token expired" : reason === "invalid" ? "The access token is invalid" : "No access token was provided";
  const challenge = `Bearer resource_metadata="${resourceMetadataUrl(baseUrl)}", error="invalid_token", error_description="${description}"`;
  return toolResult(false, "LIFE HUB にログインしてから、もう一度お試しください。", {}, { _meta: { "mcp/www_authenticate": [challenge] } });
}

// ===================================================================== Supabase(その人の権限で)

interface RestReply {
  status: number;
  data: unknown;
}

async function rest(
  path: string,
  token: string,
  options: { method?: string; body?: unknown; prefer?: string } = {},
  env: Record<string, string | undefined> = process.env,
): Promise<RestReply> {
  const supabaseUrl = env.VITE_SUPABASE_URL;
  const anonKey = env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return { status: 503, data: null };
  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
      method: options.method ?? "GET",
      headers: {
        apikey: anonKey,
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        accept: "application/json",
        ...(options.prefer ? { prefer: options.prefer } : {}),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    return { status: response.status, data: await response.json().catch(() => null) };
  } catch {
    return { status: 502, data: null };
  }
}

const GENERIC_FAILURE = "LIFE HUB に届けられませんでした。しばらくしてからもう一度お試しください。";

/** Supabase の返事が失敗なら、ツールの失敗に直す。成功なら null。 */
function restFailure(reply: RestReply, baseUrl: string): ToolResult | null {
  if (reply.status >= 200 && reply.status < 300) return null;
  if (reply.status === 401 || reply.status === 403) return authRequiredResult(baseUrl, "invalid");
  if (reply.status === 404) return toolResult(false, "LIFE HUB 側の準備がまだ終わっていません。しばらくしてからもう一度お試しください。");
  return toolResult(false, GENERIC_FAILURE);
}

/** 旅行・予定のIDを、中身から決まる値にする(UUID v5 と同じ作り)。同じ内容は、何度作っても同じID。 */
const ID_NAMESPACE = "6f1b6f0e3f5a4a5e9b1d4c1f7e9a0d11";
export function stableId(name: string): string {
  const hash = createHash("sha1").update(Buffer.from(ID_NAMESPACE, "hex")).update(name, "utf8").digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function shortText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

const DEVICE_ID = "chatgpt";
/** タスク・予定を足すツールの device_id。ChatGPT からも Claude からも使うので、どちらの名前も付けない。 */
const MCP_DEVICE_ID = "mcp";
const MAX_TRIP_DAYS = 60;

interface TripRow {
  id: string;
  name: string;
  destination: string;
  start_date: string;
  end_date: string;
  status: string;
}

interface ScheduleRow {
  date: string;
  start_time: string | null;
  end_time: string | null;
  title: string;
  location: string | null;
  memo: string | null;
  type: string;
}

interface EventRow {
  title: string;
  date: string;
  end_date: string | null;
  start_time: string | null;
  end_time: string | null;
  all_day: boolean | null;
  location: string | null;
  memo: string | null;
  category: string | null;
}

interface TaskRow {
  title: string;
  priority: string;
  due_date: string | null;
  due_time: string | null;
  category: string | null;
  completed: boolean;
}

interface NoteRow {
  title: string;
  body: string | null;
  type: string | null;
  tags: string[] | null;
  pinned: boolean | null;
  updated_at: string;
}

interface JobRow {
  id?: string;
  company_name: string;
  role: string | null;
  stage: string;
  next_date: string | null;
  next_time: string | null;
  memo: string | null;
}

interface Login {
  userId: string;
  token: string;
}

function describeTrip(trip: TripRow): string {
  return `${trip.name}(${trip.start_date}〜${trip.end_date}、ID: ${trip.id})`;
}

async function listTrips(user: Login, ctx: McpContext): Promise<ToolResult> {
  const reply = await rest("trips?deleted_at=is.null&select=id,name,destination,start_date,end_date,status&order=start_date.desc&limit=50", user.token);
  const failure = restFailure(reply, ctx.baseUrl);
  if (failure) return failure;
  const trips = (Array.isArray(reply.data) ? reply.data : []) as TripRow[];
  if (trips.length === 0) return toolResult(true, "LIFE HUB に旅行はまだありません。create_trip で作れます。", { trips: [] });
  const lines = trips.map((trip) => `- ${describeTrip(trip)}`);
  return toolResult(true, `LIFE HUB の旅行(${trips.length}件):\n${lines.join("\n")}`, {
    trips: trips.map((trip) => ({ id: trip.id, name: trip.name, destination: trip.destination, startDate: trip.start_date, endDate: trip.end_date, status: trip.status })),
  });
}

async function createTrip(args: unknown, user: Login, ctx: McpContext): Promise<ToolResult> {
  const value = isObject(args) ? args : {};
  const name = shortText(value.name, 100);
  const startDate = normalizeDate(value.startDate);
  const endDate = normalizeDate(value.endDate);
  if (!name) return toolResult(false, "旅行の名前(name)を入れてください。");
  if (!startDate || !endDate) return toolResult(false, "旅行の最初の日(startDate)と最後の日(endDate)を、YYYY-MM-DD で入れてください。");
  const days = Math.round((Date.parse(endDate) - Date.parse(startDate)) / 86_400_000) + 1;
  if (days < 1) return toolResult(false, "最後の日(endDate)が、最初の日(startDate)より前になっています。");
  if (days > MAX_TRIP_DAYS) return toolResult(false, `旅行の期間は${MAX_TRIP_DAYS}日までです。分けて作ってください。`);

  const id = stableId(`trip|${user.userId}|${name}|${startDate}|${endDate}`);
  const now = new Date().toISOString();
  const row = {
    id,
    user_id: user.userId,
    device_id: DEVICE_ID,
    name,
    destination: shortText(value.destination, 100) ?? name,
    start_date: startDate,
    end_date: endDate,
    memo: shortText(value.memo, 500) ?? null,
    status: "planning",
    created_at: now,
    updated_at: now,
  };
  const reply = await rest("trips?on_conflict=id", user.token, { method: "POST", body: row, prefer: "resolution=ignore-duplicates,return=representation" });
  const failure = restFailure(reply, ctx.baseUrl);
  if (failure) return failure;

  if (Array.isArray(reply.data) && reply.data.length > 0) {
    return toolResult(true, `旅行「${name}」(${startDate}〜${endDate})を作りました。ID: ${id}。続けて add_schedule_items で日程を足せます。`, { tripId: id, created: true });
  }
  // 同じ名前・期間の旅行がすでにある(消されたものかもしれない)。
  const existing = await rest(`trips?id=eq.${id}&select=id,name,start_date,end_date,deleted_at`, user.token);
  const found = Array.isArray(existing.data) ? (existing.data[0] as (TripRow & { deleted_at?: string | null }) | undefined) : undefined;
  if (found && !found.deleted_at) {
    return toolResult(true, `同じ名前・期間の旅行「${name}」がすでにあります。ID: ${id}。そのまま add_schedule_items で日程を足せます。`, { tripId: id, created: false });
  }
  return toolResult(false, `「${name}」(${startDate}〜${endDate})は、以前消された旅行と同じ名前・期間です。別の名前にして作り直してください。`);
}

async function findTrip(tripId: unknown, user: Login, ctx: McpContext): Promise<{ trip: TripRow } | { failure: ToolResult }> {
  if (typeof tripId !== "string" || !UUID_PATTERN.test(tripId)) {
    return { failure: toolResult(false, "旅行のID(tripId)が正しくありません。list_trips か create_trip が返したIDを、そのまま入れてください。") };
  }
  const reply = await rest(`trips?id=eq.${tripId}&deleted_at=is.null&select=id,name,destination,start_date,end_date,status`, user.token);
  const failure = restFailure(reply, ctx.baseUrl);
  if (failure) return { failure };
  const trip = Array.isArray(reply.data) ? (reply.data[0] as TripRow | undefined) : undefined;
  if (!trip) return { failure: toolResult(false, "その旅行が見つかりません。list_trips で、IDをもう一度確かめてください。") };
  return { trip };
}

async function addScheduleItems(args: unknown, user: Login, ctx: McpContext): Promise<ToolResult> {
  const value = isObject(args) ? args : {};
  if (!Array.isArray(value.items) || value.items.length === 0) {
    return toolResult(false, "日程の items が空です。日付と題名のある予定を1件以上入れてください。");
  }
  if (value.items.length > MAX_ITEMS) {
    return toolResult(false, `一度に入れられるのは${MAX_ITEMS}件までです。前半と後半に分けて、2回に分けて入れてください。`);
  }
  const found = await findTrip(value.tripId, user, ctx);
  if ("failure" in found) return found.failure;
  const { trip } = found;

  const { items, skipped } = parseItems(value.items);
  if (items.length === 0) {
    return toolResult(false, "日付(YYYY-MM-DD)と題名が読み取れた予定がありませんでした。date と title を入れてください。");
  }
  const inside = items.filter((item) => item.date >= trip.start_date && item.date <= trip.end_date);
  const outsidePeriod = items.length - inside.length;
  if (inside.length === 0) {
    return toolResult(
      false,
      `どの予定も、この旅行の期間(${trip.start_date}〜${trip.end_date})の外の日付です。日付を確かめてください。期間を変えたい時は、LIFE HUB で旅行の期間を直してからにしてください。`,
    );
  }

  const now = new Date().toISOString();
  const rows = inside.map((item) => ({
    id: stableId(`schedule|${trip.id}|${item.date}|${item.startTime ?? ""}|${item.title}`),
    user_id: user.userId,
    device_id: DEVICE_ID,
    trip_id: trip.id,
    date: item.date,
    start_time: item.startTime ?? null,
    end_time: item.endTime ?? null,
    title: item.title,
    location: item.location ?? null,
    memo: item.memo ?? null,
    type: item.type,
    created_at: now,
    updated_at: now,
  }));
  // 同じ予定(同じ旅行・日付・時刻・題名)がすでにあれば、そのまま(上書きしない・消えていたら戻さない)。
  const reply = await rest("trip_schedule?on_conflict=id", user.token, { method: "POST", body: rows, prefer: "resolution=ignore-duplicates,return=representation" });
  const failure = restFailure(reply, ctx.baseUrl);
  if (failure) return failure;
  const added = Array.isArray(reply.data) ? reply.data.length : 0;
  const alreadyThere = rows.length - added;

  const notes = [
    alreadyThere > 0 ? `すでにあった${alreadyThere}件はそのままにしました` : "",
    outsidePeriod > 0 ? `旅行の期間の外だった${outsidePeriod}件は入れませんでした` : "",
    skipped > 0 ? `日付か題名が読めなかった${skipped}件は除きました` : "",
  ].filter(Boolean);
  const message = `旅行「${trip.name}」の日程に${added}件を足しました${notes.length ? `(${notes.join("、")})` : ""}。LIFE HUB の旅行の「日程」に出ています。`;
  return toolResult(true, message, { tripId: trip.id, added, alreadyThere, skipped, outsidePeriod });
}

async function getTripSchedule(args: unknown, user: Login, ctx: McpContext): Promise<ToolResult> {
  const value = isObject(args) ? args : {};
  const found = await findTrip(value.tripId, user, ctx);
  if ("failure" in found) return found.failure;
  const { trip } = found;
  const reply = await rest(
    `trip_schedule?trip_id=eq.${trip.id}&deleted_at=is.null&select=date,start_time,end_time,title,location,memo,type&order=date.asc,start_time.asc.nullsfirst&limit=500`,
    user.token,
  );
  const failure = restFailure(reply, ctx.baseUrl);
  if (failure) return failure;
  const rows = (Array.isArray(reply.data) ? reply.data : []) as ScheduleRow[];
  const lines = rows.map((row) => `- ${row.date} ${row.start_time ?? "--:--"}${row.end_time ? `〜${row.end_time}` : ""} ${row.title}${row.location ? `(${row.location})` : ""}`);
  const message = rows.length === 0 ? `旅行「${trip.name}」の日程は、まだ空です。` : `旅行「${trip.name}」の日程(${rows.length}件):\n${lines.join("\n")}`;
  return toolResult(true, message, {
    trip: { id: trip.id, name: trip.name, startDate: trip.start_date, endDate: trip.end_date },
    items: rows.map((row) => ({ date: row.date, startTime: row.start_time, endTime: row.end_time, title: row.title, location: row.location, memo: row.memo, type: row.type })),
  });
}

// ---------------------------------------------------------------- 読むだけのツール(予定・タスク・メモ・就活)

/** PostgREST の絞り込みに入れる文字列から、区切りになる文字を外す(, ( ) * と引用符)。 */
function filterText(value: string): string {
  return value.replace(/[,()*"'\\%_]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

function todayInTokyo(now: Date = new Date()): string {
  return new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

const MAX_RANGE_DAYS = 120;

async function getEvents(args: unknown, user: Login, ctx: McpContext): Promise<ToolResult> {
  const value = isObject(args) ? args : {};
  const from = normalizeDate(value.from) ?? todayInTokyo();
  let to = normalizeDate(value.to) ?? addDays(from, 13);
  if (to < from) return toolResult(false, "to は from と同じか、それより後の日にしてください。");
  if (to > addDays(from, MAX_RANGE_DAYS)) to = addDays(from, MAX_RANGE_DAYS);
  // 期間にかかる予定: 始まりが to 以前で、終わり(end_date が無ければ始まりの日)が from 以降。
  const reply = await rest(
    `calendar_events?deleted_at=is.null&date=lte.${to}&or=(end_date.gte.${from},and(end_date.is.null,date.gte.${from}))&select=title,date,end_date,start_time,end_time,all_day,location,memo,category&order=date.asc,start_time.asc.nullsfirst&limit=300`,
    user.token,
  );
  const failure = restFailure(reply, ctx.baseUrl);
  if (failure) return failure;
  const rows = (Array.isArray(reply.data) ? reply.data : []) as EventRow[];
  const lines = rows.map(
    (row) =>
      `- ${row.date}${row.end_date && row.end_date !== row.date ? `〜${row.end_date}` : ""} ${row.all_day ? "終日" : `${row.start_time ?? "--:--"}${row.end_time ? `〜${row.end_time}` : ""}`} ${row.title}${row.location ? `(${row.location})` : ""}`,
  );
  const message = rows.length === 0 ? `${from}〜${to} の予定はありません。` : `${from}〜${to} の予定(${rows.length}件):\n${lines.join("\n")}`;
  return toolResult(true, message, {
    from,
    to,
    events: rows.map((row) => ({ title: row.title, date: row.date, endDate: row.end_date, startTime: row.start_time, endTime: row.end_time, allDay: !!row.all_day, location: row.location, memo: row.memo, category: row.category })),
  });
}

async function getTasks(args: unknown, user: Login, ctx: McpContext): Promise<ToolResult> {
  const value = isObject(args) ? args : {};
  const includeCompleted = value.includeCompleted === true;
  const reply = await rest(
    `tasks?deleted_at=is.null${includeCompleted ? "" : "&completed=eq.false"}&select=title,priority,due_date,due_time,category,completed&order=due_date.asc.nullslast,due_time.asc.nullslast&limit=200`,
    user.token,
  );
  const failure = restFailure(reply, ctx.baseUrl);
  if (failure) return failure;
  const rows = (Array.isArray(reply.data) ? reply.data : []) as TaskRow[];
  const lines = rows.map((row) => `- ${row.completed ? "[済] " : ""}${row.title}(${row.due_date ? `期限 ${row.due_date}${row.due_time ? ` ${row.due_time}` : ""}` : "期限なし"}、優先度 ${row.priority})`);
  const message = rows.length === 0 ? (includeCompleted ? "タスクはありません。" : "未完了のタスクはありません。") : `タスク(${rows.length}件):\n${lines.join("\n")}`;
  return toolResult(true, message, {
    tasks: rows.map((row) => ({ title: row.title, priority: row.priority, dueDate: row.due_date, dueTime: row.due_time, category: row.category, completed: row.completed })),
  });
}

const NOTE_BODY_MAX = 600;

async function searchNotes(args: unknown, user: Login, ctx: McpContext): Promise<ToolResult> {
  const value = isObject(args) ? args : {};
  const query = typeof value.query === "string" ? filterText(value.query) : "";
  const filter = query ? `&or=(title.ilike.*${encodeURIComponent(query)}*,body.ilike.*${encodeURIComponent(query)}*)` : "";
  const reply = await rest(`notes?deleted_at=is.null${filter}&select=title,body,type,tags,pinned,updated_at&order=pinned.desc,updated_at.desc&limit=30`, user.token);
  const failure = restFailure(reply, ctx.baseUrl);
  if (failure) return failure;
  const rows = (Array.isArray(reply.data) ? reply.data : []) as NoteRow[];
  const cut = (text: string) => (text.length > NOTE_BODY_MAX ? `${text.slice(0, NOTE_BODY_MAX)}…` : text);
  const lines = rows.map((row) => `- ${row.pinned ? "📌 " : ""}${row.title}: ${cut(row.body ?? "").replace(/\s+/g, " ")}`);
  const message = rows.length === 0 ? (query ? `「${query}」に合うメモはありません。` : "メモはまだありません。") : `メモ(${rows.length}件):\n${lines.join("\n")}`;
  return toolResult(true, message, {
    notes: rows.map((row) => ({ title: row.title, body: cut(row.body ?? ""), type: row.type, tags: row.tags ?? [], pinned: !!row.pinned, updatedAt: row.updated_at })),
  });
}

const STAGE_LABEL: Record<string, string> = {
  applied: "応募済み",
  document: "書類選考中",
  interview1: "一次面接",
  interview2: "二次面接",
  final: "最終面接",
  offer: "内定",
  rejected: "不合格",
  declined: "辞退",
};

/** 就活の一覧で読む上限(PostgREST の既定の上限と同じ)。以前は 200 で、応募先が 200 件を超えると古いものが黙って抜けた。 */
const JOB_LIST_LIMIT = 1000;

async function getJobApplications(args: unknown, user: Login, ctx: McpContext): Promise<ToolResult> {
  const value = isObject(args) ? args : {};
  const company = typeof value.company === "string" ? filterText(value.company) : "";
  const filter = company ? `&company_name=ilike.*${encodeURIComponent(company)}*` : "";
  const reply = await rest(`job_applications?deleted_at=is.null${filter}&select=company_name,role,stage,next_date,next_time,memo&order=updated_at.desc&limit=${JOB_LIST_LIMIT}`, user.token);
  const failure = restFailure(reply, ctx.baseUrl);
  if (failure) return failure;
  const rows = (Array.isArray(reply.data) ? reply.data : []) as JobRow[];
  const lines = rows.map(
    (row) => `- ${row.company_name}${row.role ? `(${row.role})` : ""}: ${STAGE_LABEL[row.stage] ?? row.stage}${row.next_date ? `、次 ${row.next_date}${row.next_time ? ` ${row.next_time}` : ""}` : ""}`,
  );
  const message = rows.length === 0 ? (company ? `「${company}」の応募先は登録されていません。` : "応募先はまだ登録されていません。") : `応募先(${rows.length}件):\n${lines.join("\n")}`;
  return toolResult(true, message, {
    applications: rows.map((row) => ({ company: row.company_name, role: row.role, stage: row.stage, stageLabel: STAGE_LABEL[row.stage] ?? row.stage, nextDate: row.next_date, nextTime: row.next_time, memo: row.memo })),
  });
}

// ---------------------------------------------------------------- 足すだけのツール(タスク・予定)

/** 足す側の失敗。403 は、トークンは正しいのに DB が書き込みを止めた(SQL 044 が未実行)ので、ログインし直しとは言わない。 */
function addFailure(reply: RestReply, baseUrl: string): ToolResult | null {
  if (reply.status === 403) return toolResult(false, "LIFE HUB 側で、この接続からの書き込みがまだ許可されていません。LIFE HUB の持ち主に、準備(SQL 044)が済んでいるか確かめてもらってください。");
  return restFailure(reply, baseUrl);
}

const PRIORITIES = ["low", "medium", "high"];

async function addTask(args: unknown, user: Login, ctx: McpContext): Promise<ToolResult> {
  const value = isObject(args) ? args : {};
  const title = shortText(value.title, 200);
  if (!title) return toolResult(false, "タスクの題名(title)を入れてください。");
  let dueDate: string | undefined;
  if (value.dueDate !== undefined && value.dueDate !== null && value.dueDate !== "") {
    dueDate = normalizeDate(value.dueDate);
    if (!dueDate) return toolResult(false, "期限(dueDate)は YYYY-MM-DD で入れてください。");
  }
  let dueTime: string | undefined;
  if (value.dueTime !== undefined && value.dueTime !== null && value.dueTime !== "") {
    dueTime = normalizeTime(value.dueTime);
    if (!dueTime) return toolResult(false, "期限の時刻(dueTime)は HH:mm で入れてください。");
    if (!dueDate) return toolResult(false, "期限の時刻(dueTime)を入れる時は、期限の日(dueDate)も入れてください。");
  }
  const priority = value.priority === undefined || value.priority === null || value.priority === "" ? "medium" : value.priority;
  if (typeof priority !== "string" || !PRIORITIES.includes(priority)) return toolResult(false, "優先度(priority)は low・medium・high のどれかにしてください。");
  const category = shortText(value.category, 50);

  const now = new Date().toISOString();
  const row = {
    id: stableId(`task|${user.userId}|${title}|${dueDate ?? ""}`),
    user_id: user.userId,
    device_id: MCP_DEVICE_ID,
    title,
    priority,
    due_date: dueDate ?? null,
    due_time: dueTime ?? null,
    category: category ?? null,
    completed: false,
    repeat: "none",
    created_at: now,
    updated_at: now,
  };
  // 同じタスク(同じ題名・同じ期限)がすでにあれば、そのまま(上書きしない・消えていたら戻さない)。
  const reply = await rest("tasks?on_conflict=id", user.token, { method: "POST", body: [row], prefer: "resolution=ignore-duplicates,return=representation" });
  const failure = addFailure(reply, ctx.baseUrl);
  if (failure) return failure;
  const added = Array.isArray(reply.data) && reply.data.length > 0;
  const label = `「${title}」(${dueDate ? `期限 ${dueDate}${dueTime ? ` ${dueTime}` : ""}` : "期限なし"})`;
  const message = added ? `LIFE HUB のタスクに足しました: ${label}` : `同じタスクがすでにあるので、そのままにしました: ${label}`;
  return toolResult(true, message, { added, task: { title, dueDate: dueDate ?? null, dueTime: dueTime ?? null, priority, category: category ?? null } });
}

async function addEvent(args: unknown, user: Login, ctx: McpContext): Promise<ToolResult> {
  const value = isObject(args) ? args : {};
  const title = shortText(value.title, 200);
  if (!title) return toolResult(false, "予定の題名(title)を入れてください。");
  const date = normalizeDate(value.date);
  if (!date) return toolResult(false, "予定の日(date)を YYYY-MM-DD で入れてください。");
  const allDay = value.allDay === true;
  let startTime: string | undefined;
  let endTime: string | undefined;
  if (!allDay) {
    if (value.startTime !== undefined && value.startTime !== null && value.startTime !== "") {
      startTime = normalizeTime(value.startTime);
      if (!startTime) return toolResult(false, "開始時刻(startTime)は HH:mm で入れてください。");
    }
    if (value.endTime !== undefined && value.endTime !== null && value.endTime !== "") {
      endTime = normalizeTime(value.endTime);
      if (!endTime) return toolResult(false, "終了時刻(endTime)は HH:mm で入れてください。");
    }
  }
  const location = shortText(value.location, 200);
  const memo = shortText(value.memo, 1000);

  const now = new Date().toISOString();
  const row = {
    id: stableId(`event|${user.userId}|${date}|${startTime ?? ""}|${title}`),
    user_id: user.userId,
    device_id: MCP_DEVICE_ID,
    title,
    date,
    start_time: startTime ?? null,
    end_time: endTime ?? null,
    all_day: allDay,
    location: location ?? null,
    memo: memo ?? null,
    created_at: now,
    updated_at: now,
  };
  // 同じ予定(同じ日付・開始時刻・題名)がすでにあれば、そのまま(上書きしない・消えていたら戻さない)。
  const reply = await rest("calendar_events?on_conflict=id", user.token, { method: "POST", body: [row], prefer: "resolution=ignore-duplicates,return=representation" });
  const failure = addFailure(reply, ctx.baseUrl);
  if (failure) return failure;
  const added = Array.isArray(reply.data) && reply.data.length > 0;
  const label = `${date} ${allDay ? "終日" : `${startTime ?? "--:--"}${endTime ? `〜${endTime}` : ""}`} 「${title}」`;
  const message = added ? `LIFE HUB の予定に足しました: ${label}` : `同じ予定がすでにあるので、そのままにしました: ${label}`;
  return toolResult(true, message, { added, event: { title, date, startTime: startTime ?? null, endTime: endTime ?? null, allDay, location: location ?? null, memo: memo ?? null } });
}

// ---------------------------------------------------------------- 予定を1件消すツール

interface EventRow {
  id: string;
  title: string;
  date: string;
  start_time: string | null;
  end_time: string | null;
  all_day: boolean | null;
}

function describeEvent(row: Pick<EventRow, "title" | "date" | "start_time" | "end_time" | "all_day">): string {
  const time = row.all_day ? "終日" : `${(row.start_time ?? "--:--").slice(0, 5)}${row.end_time ? `〜${row.end_time.slice(0, 5)}` : ""}`;
  return `${row.date} ${time} 「${row.title}」`;
}

/** 予定を1件だけ「消した印」(deleted_at)にする。アプリの削除と同じ形なので、同期で全端末から消える。行そのものは消さない。 */
async function deleteEvent(args: unknown, user: Login, ctx: McpContext): Promise<ToolResult> {
  const value = isObject(args) ? args : {};
  const title = shortText(value.title, 200);
  if (!title || !normalizeCompany(title)) return toolResult(false, "消す予定の題名(title)を入れてください。");
  const date = normalizeDate(value.date);
  if (!date) return toolResult(false, "消す予定の日(date)を YYYY-MM-DD で入れてください。");
  let startTime: string | undefined;
  if (value.startTime !== undefined && value.startTime !== null && value.startTime !== "") {
    startTime = normalizeTime(value.startTime);
    if (!startTime) return toolResult(false, "開始時刻(startTime)は HH:mm で入れてください。");
  }

  // その日の予定を読んで、題名(と開始時刻)で絞る。1件に決まらない時は、何も消さずに候補を返す。
  const reply = await rest(`calendar_events?deleted_at=is.null&date=eq.${date}&select=id,title,date,start_time,end_time,all_day&order=start_time.asc.nullsfirst&limit=100`, user.token);
  const failure = restFailure(reply, ctx.baseUrl);
  if (failure) return failure;
  const all = (Array.isArray(reply.data) ? reply.data : []) as EventRow[];
  const word = normalizeCompany(title);
  let rows = all.filter((row) => typeof row.id === "string" && normalizeCompany(String(row.title ?? "")).includes(word));
  if (startTime) rows = rows.filter((row) => (row.start_time ?? "").slice(0, 5) === startTime);
  if (rows.length === 0) return toolResult(false, `${date} に「${title}」に当たる予定はありません。日付と題名を確かめてください。`);
  let target: EventRow | undefined = rows.length === 1 ? rows[0] : undefined;
  if (!target) {
    const exact = rows.filter((row) => normalizeCompany(row.title) === word);
    if (exact.length === 1) target = exact[0];
  }
  if (!target) {
    return toolResult(false, `「${title}」に当たる予定が${rows.length}件あるので、どれも消していません。題名か開始時刻(startTime)を正確にして、もう一度呼んでください。\n${rows.map((row) => `- ${describeEvent(row)}`).join("\n")}`, {
      candidates: rows.map((row) => ({ title: row.title, date: row.date, startTime: row.start_time, endTime: row.end_time })),
    });
  }

  const now = new Date().toISOString();
  // 端末の同期が「自分の変更の跳ね返り」として読み飛ばさないよう、MCP の印に付け替える(updateJobApplication と同じ)。
  const patch = { deleted_at: now, updated_at: now, device_id: MCP_DEVICE_ID };
  const updated = await rest(`calendar_events?id=eq.${encodeURIComponent(target.id)}&deleted_at=is.null`, user.token, { method: "PATCH", body: patch, prefer: "return=representation" });
  // DB が更新を止めた時(SQL 046 が未実行)は、行が1つも返らない(RLS は止めた行を黙って外す)。
  if (updated.status >= 200 && updated.status < 300 && !(Array.isArray(updated.data) && updated.data.length > 0)) {
    return toolResult(false, "LIFE HUB 側で、この接続からの予定の削除がまだ許可されていません。LIFE HUB の持ち主に、準備(SQL 046)が済んでいるか確かめてもらってください。");
  }
  const updateFailure = addFailure(updated, ctx.baseUrl);
  if (updateFailure) return updateFailure;
  return toolResult(true, `LIFE HUB の予定を消しました: ${describeEvent(target)}`, {
    deleted: true,
    event: { title: target.title, date: target.date, startTime: target.start_time ?? null, endTime: target.end_time ?? null },
  });
}

// ---------------------------------------------------------------- 就活の応募先を更新するツール

/** 会社名を見比べるために、表記の揺れ(株式会社・(株)・全角半角・空白)をそろえる。 */
export function normalizeCompany(name: string): string {
  return name
    .normalize("NFKC")
    .replace(/株式会社|有限会社|合同会社|\(株\)|\(有\)|㈱/g, "")
    .replace(/\s+/g, "")
    .toLowerCase();
}

function describeNext(date: string | null | undefined, time: string | null | undefined): string {
  return date ? `${date}${time ? ` ${time}` : ""}` : "なし";
}

async function updateJobApplication(args: unknown, user: Login, ctx: McpContext): Promise<ToolResult> {
  const value = isObject(args) ? args : {};
  const company = shortText(value.company, 100);
  if (!company || !filterText(company)) return toolResult(false, "どの応募先か(company)を、会社名で入れてください。");

  let stage: string | undefined;
  if (value.stage !== undefined && value.stage !== null && value.stage !== "") {
    if (typeof value.stage !== "string" || !JOB_STAGES.includes(value.stage)) return toolResult(false, `段階(stage)は ${JOB_STAGES.join("・")} のどれかにしてください。`);
    stage = value.stage;
  }
  let nextDate: string | undefined;
  if (value.nextDate !== undefined && value.nextDate !== null && value.nextDate !== "") {
    nextDate = normalizeDate(value.nextDate);
    if (!nextDate) return toolResult(false, "次の予定の日(nextDate)は YYYY-MM-DD で入れてください。");
  }
  let nextTime: string | undefined;
  if (value.nextTime !== undefined && value.nextTime !== null && value.nextTime !== "") {
    nextTime = normalizeTime(value.nextTime);
    if (!nextTime) return toolResult(false, "次の予定の時刻(nextTime)は HH:mm で入れてください。");
    if (!nextDate) return toolResult(false, "次の予定の時刻(nextTime)を入れる時は、日(nextDate)も入れてください。");
  }
  const clearNext = value.clearNext === true;
  if (clearNext && nextDate) return toolResult(false, "次の予定を空にする(clearNext)と、次の予定を入れる(nextDate)は、一緒には使えません。");
  const memoAppend = shortText(value.memoAppend, 500);
  if (!stage && !nextDate && !clearNext && !memoAppend) return toolResult(false, "変えること(stage・nextDate・clearNext・memoAppend のどれか)を入れてください。");

  // どの応募先かを決める。1件に決まらない時は、何も変えずに候補を返す(違う会社を書き換えないため)。
  const reply = await rest(
    `job_applications?deleted_at=is.null&company_name=ilike.*${encodeURIComponent(filterText(company))}*&select=id,company_name,role,stage,next_date,next_time,memo&order=updated_at.desc&limit=20`,
    user.token,
  );
  const failure = restFailure(reply, ctx.baseUrl);
  if (failure) return failure;
  const rows = (Array.isArray(reply.data) ? reply.data : []) as JobRow[];
  if (rows.length === 0) return toolResult(false, `「${company}」の応募先は就活タブにありません。会社名を確かめてください。新しい応募先なら add_job_applications で足せます。`);
  let target: JobRow | undefined = rows.length === 1 ? rows[0] : undefined;
  if (!target) {
    const exact = rows.filter((row) => normalizeCompany(row.company_name) === normalizeCompany(company));
    if (exact.length === 1) target = exact[0];
  }
  if (!target || !target.id) {
    const names = rows.map((row) => `- ${row.company_name}${row.role ? `(${row.role})` : ""}: ${STAGE_LABEL[row.stage] ?? row.stage}`);
    return toolResult(false, `「${company}」に当たる応募先が${rows.length}件あるので、どれも変えていません。会社名を正確にして、もう一度呼んでください。\n${names.join("\n")}`, {
      candidates: rows.map((row) => ({ company: row.company_name, role: row.role, stage: row.stage })),
    });
  }

  const patch: Record<string, unknown> = {
    // 端末の同期は、自分の端末の印(device_id)が付いた行を「自分の変更の跳ね返り」として読み飛ばす(src/lib/sync.ts)。
    // 元の行を作った端末にも反映されるよう、MCP の印に付け替える。
    device_id: MCP_DEVICE_ID,
    updated_at: new Date().toISOString(),
  };
  const changes: string[] = [];
  if (stage && stage !== target.stage) {
    patch.stage = stage;
    changes.push(`段階 ${STAGE_LABEL[target.stage] ?? target.stage} → ${STAGE_LABEL[stage]}`);
  }
  if (nextDate) {
    patch.next_date = nextDate;
    patch.next_time = nextTime ?? null;
    changes.push(`次の予定 ${describeNext(target.next_date, target.next_time)} → ${describeNext(nextDate, nextTime)}`);
  } else if (clearNext && (target.next_date || target.next_time)) {
    patch.next_date = null;
    patch.next_time = null;
    changes.push(`次の予定 ${describeNext(target.next_date, target.next_time)} → なし`);
  }
  if (memoAppend) {
    patch.memo = target.memo ? `${target.memo}\n${memoAppend}` : memoAppend;
    changes.push(`メモに足した: ${memoAppend}`);
  }
  if (changes.length === 0) return toolResult(true, `「${target.company_name}」は、もうその内容なので、変えていません。`, { updated: false, company: target.company_name });

  const updated = await rest(`job_applications?id=eq.${encodeURIComponent(target.id)}`, user.token, { method: "PATCH", body: patch, prefer: "return=representation" });
  // DB が更新を止めた時(SQL 045 が未実行)は、行が1つも返らない(RLS は止めた行を黙って外す)。
  if (updated.status >= 200 && updated.status < 300 && !(Array.isArray(updated.data) && updated.data.length > 0)) {
    return toolResult(false, "LIFE HUB 側で、この接続からの就活の応募先の更新がまだ許可されていません。LIFE HUB の持ち主に、準備(SQL 045)が済んでいるか確かめてもらってください。");
  }
  const updateFailure = addFailure(updated, ctx.baseUrl);
  if (updateFailure) return updateFailure;
  return toolResult(true, `「${target.company_name}」を更新しました。\n${changes.map((c) => `- ${c}`).join("\n")}`, {
    updated: true,
    company: target.company_name,
    stage: (patch.stage as string | undefined) ?? target.stage,
    nextDate: "next_date" in patch ? patch.next_date : target.next_date,
    nextTime: "next_time" in patch ? patch.next_time : target.next_time,
  });
}

interface NewJob {
  company: string;
  role?: string;
  stage: string;
  appliedOn?: string;
  nextDate?: string;
  nextTime?: string;
  memo?: string;
  allowSameCompany: boolean;
}

const isBlank = (value: unknown) => value === undefined || value === null || value === "";

/** 1件ぶんの入力を確かめる。違う所があれば、理由の文を返す。 */
function parseNewJob(value: unknown, today: string): NewJob | string {
  if (!isObject(value)) return "応募先の書き方が違います。";
  const company = shortText(value.company, 100);
  if (!company || !normalizeCompany(company)) return "会社名(company)を入れてください。";
  let stage = "applied";
  if (!isBlank(value.stage)) {
    if (typeof value.stage !== "string" || !JOB_STAGES.includes(value.stage)) return `段階(stage)は ${JOB_STAGES.join("・")} のどれかにしてください。`;
    stage = value.stage;
  }
  let appliedOn: string | undefined;
  if (!isBlank(value.appliedOn)) {
    appliedOn = normalizeDate(value.appliedOn);
    if (!appliedOn) return "応募した日(appliedOn)は YYYY-MM-DD で入れてください。";
    if (appliedOn > today) return "応募した日(appliedOn)に、先の日付は入れられません。";
  }
  let nextDate: string | undefined;
  if (!isBlank(value.nextDate)) {
    nextDate = normalizeDate(value.nextDate);
    if (!nextDate) return "次の予定の日(nextDate)は YYYY-MM-DD で入れてください。";
  }
  let nextTime: string | undefined;
  if (!isBlank(value.nextTime)) {
    nextTime = normalizeTime(value.nextTime);
    if (!nextTime) return "次の予定の時刻(nextTime)は HH:mm で入れてください。";
    if (!nextDate) return "次の予定の時刻(nextTime)を入れる時は、日(nextDate)も入れてください。";
  }
  return { company, role: shortText(value.role, 200), stage, appliedOn, nextDate, nextTime, memo: shortText(value.memo, 2000), allowSameCompany: value.allowSameCompany === true };
}

const jobKey = (company: string, role: string | null | undefined) => `${normalizeCompany(company)}|${(role ?? "").replace(/\s+/g, "").toLowerCase()}`;
const jobLabel = (company: string, role: string | null | undefined) => `${company}${role ? `(${role})` : ""}`;

async function addJobApplications(args: unknown, user: Login, ctx: McpContext): Promise<ToolResult> {
  const list = isObject(args) && Array.isArray(args.applications) ? args.applications : [];
  if (list.length === 0) return toolResult(false, "足す応募先(applications)を入れてください。");
  if (list.length > MAX_JOB_APPLICATIONS) return toolResult(false, `1回で足せるのは${MAX_JOB_APPLICATIONS}件までです。分けて呼んでください。`);
  const today = todayInTokyo();
  const jobs: NewJob[] = [];
  const problems: string[] = [];
  list.forEach((value, index) => {
    const parsed = parseNewJob(value, today);
    if (typeof parsed === "string") problems.push(`- ${index + 1}件目: ${parsed}`);
    else jobs.push(parsed);
  });
  if (problems.length > 0) return toolResult(false, `書き方が違うものがあるので、どれも足していません。\n${problems.join("\n")}`);

  // すでにある応募先と見比べる(二重に足さないため)。
  const reply = await rest(`job_applications?deleted_at=is.null&select=company_name,role,stage&order=updated_at.desc&limit=${JOB_LIST_LIMIT}`, user.token);
  const failure = restFailure(reply, ctx.baseUrl);
  if (failure) return failure;
  const known = ((Array.isArray(reply.data) ? reply.data : []) as JobRow[]).map((row) => ({ company: row.company_name, role: row.role, stage: row.stage }));

  const now = new Date().toISOString();
  const rowsToAdd: Record<string, unknown>[] = [];
  const existing: string[] = [];
  const sameCompany: string[] = [];
  for (const job of jobs) {
    const label = jobLabel(job.company, job.role);
    if (known.some((row) => jobKey(row.company, row.role) === jobKey(job.company, job.role))) {
      existing.push(label);
      continue;
    }
    const others = known.filter((row) => normalizeCompany(row.company) === normalizeCompany(job.company));
    if (others.length > 0 && !job.allowSameCompany) {
      sameCompany.push(`${label} … すでにあるもの: ${others.map((row) => `${jobLabel(row.company, row.role)} ${STAGE_LABEL[row.stage] ?? row.stage}`).join("、")}`);
      continue;
    }
    rowsToAdd.push({
      id: stableId(`job|${user.userId}|${jobKey(job.company, job.role)}`),
      user_id: user.userId,
      device_id: MCP_DEVICE_ID,
      company_name: job.company,
      role: job.role ?? null,
      stage: job.stage,
      next_date: job.nextDate ?? null,
      next_time: job.nextTime ?? null,
      memo: job.memo ?? null,
      // アプリは created_at から「応募から何日」を数える(src/lib/jobApplications.ts)。過去の日は、日本時間の正午にする。
      created_at: job.appliedOn && job.appliedOn !== today ? `${job.appliedOn}T03:00:00.000Z` : now,
      updated_at: now,
    });
    known.push({ company: job.company, role: job.role ?? null, stage: job.stage });
  }

  let addedRows: JobRow[] = [];
  if (rowsToAdd.length > 0) {
    const inserted = await rest("job_applications?on_conflict=id", user.token, { method: "POST", body: rowsToAdd, prefer: "resolution=ignore-duplicates,return=representation" });
    // 403 は、トークンは正しいのに DB が止めた(SQL 047 が未実行)。
    if (inserted.status === 403) return toolResult(false, "LIFE HUB 側で、この接続から就活の応募先を足すことがまだ許可されていません。LIFE HUB の持ち主に、準備(SQL 047)が済んでいるか確かめてもらってください。");
    const insertFailure = restFailure(inserted, ctx.baseUrl);
    if (insertFailure) return insertFailure;
    addedRows = (Array.isArray(inserted.data) ? inserted.data : []) as JobRow[];
  }
  const added = addedRows.map((row) => jobLabel(row.company_name, row.role));
  // 送ったのに返ってこなかったもの = 同じ応募先を、前に本人が消している(勝手に戻さない)。
  const removed = rowsToAdd.map((row) => jobLabel(row.company_name as string, row.role as string | null)).filter((label) => !added.includes(label));

  const section = (title: string, items: string[]) => (items.length > 0 ? `\n${title}(${items.length}件):\n${items.map((item) => `- ${item}`).join("\n")}` : "");
  const message =
    `就活タブに${added.length}件足しました。` +
    section("足した応募先", added) +
    section("同じ会社・同じ職種がすでにあるので、足していません", existing) +
    section("同じ会社の別の応募があるので、足していません(別の応募なら allowSameCompany を true に)", sameCompany) +
    section("前に消した応募先なので、戻していません", removed);
  return toolResult(true, message, { added, existing, sameCompany, removed });
}

/** ツール1つを呼ぶ。ログインが要るツールは、トークンを確かめてから、その人の権限で動く。知らないツールは null。 */
export async function callTool(name: string, args: unknown, ctx: McpContext): Promise<ToolResult | null> {
  if (name === SEND_TRIP_PLAN) {
    const reply = await deliverTripPlan(args);
    const { ok, received, skipped, message } = reply.body;
    return toolResult(ok, message, {
      ...(received !== undefined ? { received } : {}),
      ...(skipped !== undefined ? { skipped } : {}),
    });
  }
  if (![LIST_TRIPS, CREATE_TRIP, ADD_SCHEDULE_ITEMS, GET_TRIP_SCHEDULE, GET_EVENTS, GET_TASKS, SEARCH_NOTES, GET_JOB_APPLICATIONS, ADD_TASK, ADD_EVENT, ADD_JOB_APPLICATIONS, UPDATE_JOB_APPLICATION, DELETE_EVENT].includes(name)) return null;

  const verified = await verifyAccessToken(ctx.accessToken);
  if (!verified.ok) return authRequiredResult(ctx.baseUrl, verified.reason);
  const user: Login = { userId: verified.userId, token: ctx.accessToken as string };
  switch (name) {
    case LIST_TRIPS:
      return listTrips(user, ctx);
    case CREATE_TRIP:
      return createTrip(args, user, ctx);
    case ADD_SCHEDULE_ITEMS:
      return addScheduleItems(args, user, ctx);
    case GET_EVENTS:
      return getEvents(args, user, ctx);
    case GET_TASKS:
      return getTasks(args, user, ctx);
    case SEARCH_NOTES:
      return searchNotes(args, user, ctx);
    case GET_JOB_APPLICATIONS:
      return getJobApplications(args, user, ctx);
    case ADD_TASK:
      return addTask(args, user, ctx);
    case ADD_EVENT:
      return addEvent(args, user, ctx);
    case ADD_JOB_APPLICATIONS:
      return addJobApplications(args, user, ctx);
    case UPDATE_JOB_APPLICATION:
      return updateJobApplication(args, user, ctx);
    case DELETE_EVENT:
      return deleteEvent(args, user, ctx);
    default:
      return getTripSchedule(args, user, ctx);
  }
}

// ===================================================================== JSON-RPC

/**
 * JSON-RPC のメッセージ1件を処理する。返事が要らないもの(通知・相手からの返事)は null。
 * ステートレスなので、メッセージの中身とヘッダー(ctx)だけで答えが決まる。
 */
export async function handleMcpMessage(message: unknown, ctx: McpContext = { baseUrl: publicBaseUrl() }): Promise<RpcResponse | null> {
  if (!isObject(message) || message.jsonrpc !== "2.0") {
    return rpcError(null, -32600, "Invalid Request");
  }
  const hasId = "id" in message;
  const id = (hasId ? message.id : null) as JsonRpcId;
  const method = message.method;

  // 相手からの返事(result / error だけで method が無い)は受け取るだけ。
  if (typeof method !== "string") {
    return hasId && ("result" in message || "error" in message) ? null : rpcError(id, -32600, "Invalid Request");
  }

  const params = isObject(message.params) ? message.params : {};

  switch (method) {
    case "initialize": {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(asked) ? asked : SUPPORTED_PROTOCOL_VERSIONS[0];
      return rpcResult(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return hasId ? rpcResult(id, {}) : null;
    case "tools/list":
      return rpcResult(id, { tools: TOOLS });
    case "tools/call": {
      const result = await callTool(String(params.name), params.arguments, ctx);
      if (result === null) return rpcError(id, -32602, `Unknown tool: ${String(params.name)}`);
      return rpcResult(id, result);
    }
    default:
      // 通知(id が無い)は、知らないものでも黙って受ける。
      return hasId ? rpcError(id, -32601, `Method not found: ${method}`) : null;
  }
}

/** POST の本文(1件、または配列)を処理する。返事が1つも無ければ null(→ 202)。 */
export async function handleMcpBody(body: unknown, ctx: McpContext = { baseUrl: publicBaseUrl() }): Promise<RpcResponse | RpcResponse[] | null> {
  if (Array.isArray(body)) {
    if (body.length === 0) return rpcError(null, -32600, "Invalid Request");
    const replies = (await Promise.all(body.map((message) => handleMcpMessage(message, ctx)))).filter(
      (reply): reply is RpcResponse => reply !== null,
    );
    return replies.length > 0 ? replies : null;
  }
  return handleMcpMessage(body, ctx);
}

/** Authorization ヘッダーから Bearer トークンを取り出す。 */
export function bearerToken(header: unknown): string | undefined {
  if (typeof header !== "string") return undefined;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : undefined;
}

export default async (req: VercelRequest, res: VercelResponse) => {
  if (req.method !== "POST") {
    // 通知を流すための GET の待ち受けは持たない(ステートレスのため)。仕様が認める 405。
    res.setHeader("allow", "POST");
    return res.status(405).json(rpcError(null, -32000, "Method not allowed"));
  }

  let body: unknown;
  try {
    body = req.body ?? null;
    if (typeof body === "string") body = JSON.parse(body);
  } catch {
    return res.status(400).json(rpcError(null, -32700, "Parse error"));
  }

  const reply = await handleMcpBody(body, { accessToken: bearerToken(req.headers.authorization), baseUrl: publicBaseUrl() });
  if (reply === null) return res.status(202).end();
  return res.status(200).json(reply);
};
