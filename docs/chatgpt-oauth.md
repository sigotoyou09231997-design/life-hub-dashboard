# ChatGPT から LIFE HUB にログインして、旅行・日程を直接作る(tabiori と同じ形)

友人が見た tabiori(ChatGPT のプラグイン一覧にある公開のプラグイン)と同じ体験を、LIFE HUB で作るための仕組みの控え。
個人用の「送信コード版」([chatgpt-plugin.md](chatgpt-plugin.md))とは別のもので、同じ MCP サーバー(`/api/mcp`)に同居している。

## 仕組み

```
ChatGPT ──(1) 接続したい──▶ Supabase の OAuth サーバー ──(2) 同意画面へ──▶ LIFE HUB /oauth/consent
   ▲                                                                              │ 本人が「許可する」
   └────────(4) アクセストークン(JWT)◀──(3) 認可コード◀──────────────────────────┘
ChatGPT ──(5) ツールを呼ぶ + トークン──▶ /api/mcp ──(6) その人の権限で──▶ Supabase(trips・trip_schedule)
                                                                              │ 同期が自動で拾う
                                                                              ▼ アプリの旅行に出る
```

- ログイン・同意の受け渡し・トークンの発行は **Supabase Auth の OAuth 2.1 サーバー**(動的クライアント登録 DCR 対応)。
- `/api/mcp` は、渡されたトークンを **JWKS(ES256)で検証**し(署名・期限・発行元・`client_id` つき=OAuth 由来)、
  **その人のトークンのまま** PostgREST を呼ぶ。強い鍵は持たず、行レベルの制限がそのまま効く。
- ChatGPT がログインの場所を知る道: `/.well-known/oauth-protected-resource`(`api/oauthProtectedResource.ts`)と、
  ツールが未ログインで返す `_meta["mcp/www_authenticate"]`。

## ツール(直接書く系は、足すだけ)

| ツール | できること |
|---|---|
| `list_trips` | 旅行の一覧(50件) |
| `create_trip` | 旅行を作る(同じ名前・期間は二重にならない。消した旅行と同じなら、別の名前を案内) |
| `add_schedule_items` | 日程を**足す**(旅行の期間の外は入れない・1回200件まで・金額は無し) |
| `get_trip_schedule` | 日程を読む(500件まで) |

**読むだけのツール(2026-12-12、Claude Duet 用に追加。SQL 043)**:
`get_events`(予定・期間指定)/ `get_tasks`(タスク)/ `search_notes`(メモ)/ `get_job_applications`(就活の応募先)。
読む表は `supabase/sql/043_oauth_read_core.sql` の配列で決まる(4表。**書くことは DB が止める**。日記・家計・Gmail の接続情報・給与は 028 のまま読めない)。
**足すツール(2026-12-12。SQL 044)**: `add_task` / `add_event`。tasks と calendar_events の**足す(insert)だけ**を、OAuth のトークンに許す(044 は本人が SQL Editor で流す)。
ID は中身から決まる値(同じ題名・期限、または同じ日付・時刻・題名は二重にならず、消したものは戻らない)。notes・就活は読むだけのまま。流す前は「準備(SQL 044)が済んでいるか確かめて」と返る。
**就活の応募先を更新するツール(2026-12-13。SQL 045)**: `update_job_application`。会社名で応募先を1件に決め(複数に当たれば何も変えず候補を返す)、
段階・次の予定(入れる/空にする)を変え、メモの最後に1行足す。DB 側のトリガー(045)が、OAuth のトークンからの更新では会社名・職種・削除の印などを変えさせず、メモも足すことしか許さない。
就活の表への追加・削除は、これまでどおりできない。device_id は `mcp` に付け替える(元の行を作った端末が、自分の変更の跳ね返りと見て読み飛ばさないように)。流す前は「準備(SQL 045)が済んでいるか確かめて」と返る。
043 を本番で流すまでは、この4つのツールは「空」を返す(エラーにはならない)。家計などを読ませるなら、043 の配列に表を足してもう一度流す。
同意画面の戻り先(`src/lib/oauthConsent.ts` の `TRUSTED_REDIRECT_HOSTS`)は ChatGPT 用の2つだけ — Claude Duet から接続する時は、戻り先のドメインを確かめて足す。

守り: 削除しない/既存の行を上書きしない(`ON CONFLICT DO NOTHING`)。予定のIDは(旅行・日付・時刻・題名)から決まる値で、
二重送信で増えず、本人が消した予定は戻らない。`send_trip_plan`(送信コード版)は、これまでどおり認証なしで使える。

## 安全の考え方(重要)

Supabase のトークンは、そのままだと**その人の権限をまるごと**持つ。MCP サーバーが旅行のツールしか呼ばなくても、
トークン自体は日記・家計・Gmail の接続情報まで読み書きできてしまう。そこで:

1. **`supabase/sql/028_oauth_client_limits.sql`**(DB の側): OAuth のトークン(`client_id` が付く)は、旅行・日程以外の
   RLS がある全部の表で何もできず、旅行・日程も読む・足すだけ。アプリ自身のログインには `client_id` が無いので影響なし。
   本物の Postgres(PGlite)で `supabase/__tests__/migrations.test.ts` が確かめている。
2. **同意画面**(`/oauth/consent`): 接続するアカウント・戻り先のドメイン・できることを出す。戻り先が chatgpt.com / openai.com
   でなければ警告を出して許可できない(クライアントは名前を自由に付けて登録できるため)。
3. **接続を外す**: アカウント画面の「接続しているアプリ」(`auth.oauth.listGrants / revokeGrant`)。外すとトークンも無効。

## 設定(済み・やり直す時)

Supabase ダッシュボード → Authentication → OAuth Server:
- Enable the Supabase OAuth Server: **オン**
- Authorization Path: `/oauth/consent`(Site URL の末尾の `/` と重なって `//oauth/consent` になるが、Vercel が `/` 1つに転送し、アプリも両方受ける)
- Allow Dynamic OAuth Apps: **オン**(ChatGPT が自分で登録できるように)

**028 の SQL は、自分以外の誰かが接続する前に必ず流す**(流す前は、接続したトークンが旅行以外にも届く)。

## ChatGPT から接続する(自分で試す・友人が使う)

ChatGPT →「プラグイン」→「追加」→「カスタム MCP サーバーを作成」:
- 名前: LIFE HUB 旅行プランナー / URL: `https://life-hub-dashboard.vercel.app/api/mcp`
- 認証: **OAuth**(または、送信コード版も同じ接続で使うなら「OAuth または認証なし」)
- 作成して「接続する」→ LIFE HUB の同意画面が開く → 許可 → ChatGPT に戻る。

個人(Plus)でもこの手順で自分用に使える。**誰でも一覧から入れられる形(tabiori のように)にするには、公開ディレクトリへの提出が要る。**

## 公開ディレクトリへ提出する時に要るもの(未着手)

OpenAI の提出手順(developers.openai.com/plugins/deploy/submission)の要件:
- 組織(または個人)の本人確認。提出できるのは組織のオーナー、または Apps Management Write の権限を持つ人。
- プライバシーポリシー・サポート・利用規約の URL(`public/chatgpt/privacy.html` は**送信コード版の説明**のまま。
  旅行・日程の読み書きとアカウントの接続に合わせて書き直す必要がある)。
- MCP サーバーのドメイン確認(指定の場所にトークンを置く)。
- 正例5件・負例3件のテストケース、動作を見せる動画。
- 審査(自動チェック → MCP 接続の確認 → 人の審査 → 承認後に公開を選ぶ)。
審査にかかる日数は不明。**年末の旅行に間に合う保証は無い**ので、それまでは、友人にカスタム接続で使ってもらう。

## 直す時の注意

- サーバー関数は `api/` だけ(以前あった Netlify 版 `netlify/functions/` は 2026-11-30 に消した)。
  `api/mcp.ts` と `api/oauthProtectedResource.ts` のテストは `api/__tests__/mcp.test.ts`。
- 相対 import には `.js` を付ける(拡張子が無いと、Vercel 上で関数ごと落ちる)。
- RLS のある表を足したら、その SQL に `oauth clients blocked` の制限も足す(足し忘れは `migrations.test.ts` が止める)。
- 公開URLは既定で `https://life-hub-dashboard.vercel.app`。独自ドメインにしたら、環境変数 `PUBLIC_BASE_URL` を設定する
  (OAuth の `resource` がずれると、ChatGPT のログインが失敗する)。
