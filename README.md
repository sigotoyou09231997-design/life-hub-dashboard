<p align="center"><img src="docs/logo.svg" alt="LIFE HUB" width="96" height="96"></p>

# LIFE HUB — くらしを、ひとつに。

予定・お金・メモ・旅行・ふりかえりを1つにまとめた個人向け PWA。

[![CI](https://github.com/sigotoyou09231997-design/life-hub-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/sigotoyou09231997-design/life-hub-dashboard/actions/workflows/ci.yml)
![React 18](https://img.shields.io/badge/React-18-149eca)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6)
![PWA](https://img.shields.io/badge/PWA-offline--first-00796d)

**▶ デモ（ログイン不要・見本データ）: https://life-hub-dashboard.vercel.app/demo**
　本番: https://life-hub-dashboard.vercel.app/

デモは見本のデータだけで動き、書き込みはその端末のブラウザの中（IndexedDB）に閉じています。サーバーへの同期や AI の呼び出しは行いません。

![LIFE HUB のホーム（PC とスマホ）](docs/screenshots/hero.webp)

## スクリーンショット

すべて `/demo` の見本データで撮影しています。画像は `node scripts/readme-shots.mjs` で、撮影から端末の枠・影の合成まで作り直せます。

| ホーム | 予定・タスク | お金管理 | サブスク |
|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/phone-home.webp" width="220" alt="ホーム"> | <img src="docs/screenshots/phone-schedule.webp" width="220" alt="予定・タスク"> | <img src="docs/screenshots/phone-money.webp" width="220" alt="お金管理のサマリー"> | <img src="docs/screenshots/phone-subscriptions.webp" width="220" alt="サブスク一覧"> |
| **メモ・リスト** | **旅行の日程** | **ふりかえり** | |
| <img src="docs/screenshots/phone-notes.webp" width="220" alt="メモ・リスト"> | <img src="docs/screenshots/phone-trip.webp" width="220" alt="旅行の詳細"> | <img src="docs/screenshots/phone-review.webp" width="220" alt="週ごとのふりかえり"> | |

<details>
<summary>PC 幅（1440px）の画面</summary>

| お金管理 | 旅行の詳細 |
|:---:|:---:|
| <img src="docs/screenshots/pc-money.webp" alt="お金管理（PC）"> | <img src="docs/screenshots/pc-trip.webp" alt="旅行の詳細（PC）"> |
| **予定・タスク** | **ホーム** |
| <img src="docs/screenshots/pc-schedule.webp" alt="予定・タスク（PC）"> | <img src="docs/screenshots/pc-home.webp" alt="ホーム（PC）"> |

</details>

## できること

**ホーム**
- 今月あと使えるお金・使うペース・給料日までの日数を最初に表示。いつもの支出は1回押すだけで記録（元に戻せる）
- 今日の予定とやることを、時刻の順に1つの一覧で。やることは丸を押す・右へ払うと完了
- 「気になること」（未処理のメール・予算を超えそうなカテゴリ・近い引き落としなど、当てはまる物だけ）と、次の旅行の準備の進み具合

**予定・タスク**
- 今日 / カレンダー / 一覧の3つの見方、複数日にまたがる予定、くり返し、優先度
- Google カレンダーとの取り込み・書き出し、祝日表示

**お金管理**
- 給料日起点の「今期」で集計（使えるお金・積み上がりのグラフ・カテゴリ予算・貯金目標）
- 固定費とサブスクを別々に管理（月額/年額の換算、請求カレンダー、分析）
- レシート写真の読み取り（AI）、給与明細 PDF・PayPay などの CSV 取り込み

**メモ・リスト / 日記**
- メモ・チェックリスト・買い物リスト、タグと検索、メモからタスク・予定を作成

**旅行**
- 日程・ルート（地図）・費用・持ち物・日記・書類をまとめた旅のしおり
- 日ごとの天気予報、参加者ごとの割り勘、閲覧用の共有リンク、別アカウントとの共同編集
- 文章や写真から日程を読み取り（AI）、ChatGPT から旅程を送る MCP サーバー（OAuth）

**Gmail**
- 受信一覧、メールから予定・支出の候補を作成、返事の要らないメールの自動既読、返信の下書き（AI）

**全体**
- PC とスマホの同期、オフラインでも動作、⌘K / Ctrl+K の横断検索、使わない機能を隠す設定、取り消しできる削除

## 技術スタック

| 領域 | 使っているもの |
|---|---|
| フロントエンド | React 18, TypeScript 5, Vite 6, React Router 6, Tailwind CSS 3 |
| UI | Radix UI, shadcn/ui の構成, lucide-react, Motion |
| ローカルデータ | Dexie 4（IndexedDB）, dexie-react-hooks |
| 同期・認証 | Supabase（Postgres + Row Level Security, Realtime, Auth） |
| サーバー関数 | Vercel Functions（`api/`, Node.js） |
| PWA | vite-plugin-pwa（Workbox） |
| 外部 API | Anthropic API（読み取り・提案）, Google（Gmail / Calendar / Maps）, Open-Meteo（天気） |
| テスト・品質 | Vitest, Testing Library, jsdom, Playwright + axe-core, ESLint（typescript-eslint・react-hooks）, Storybook 10, PGlite（SQL のテスト） |

## アーキテクチャ

画面は **ローカルの IndexedDB だけを読み書き** し、同期はその裏で動きます。通信が切れていても使え、戻った時に追いつきます。

```mermaid
flowchart LR
  subgraph Client["ブラウザ / PWA"]
    UI["React UI"] <--> Dexie[("IndexedDB<br/>(Dexie)")]
    Dexie -- "変更フック" --> Queue["syncQueue"]
  end
  Queue -- "upsert / 論理削除" --> PG[("Supabase Postgres<br/>(RLS)")]
  PG -- "Realtime" --> Dexie
  PG -- "差分の取り込み<br/>(server_updated_at)" --> Dexie
  UI -- "Bearer トークン" --> API["Vercel Functions<br/>api/"]
  API --> AI["Anthropic API"]
  API --> Maps["Google Maps API"]
  GPT["ChatGPT"] -- "MCP + OAuth" --> API
```

- **書き込み**: Dexie の `creating` / `updating` / `deleting` フックで変更を `syncQueue` に積み、オンラインになったら Supabase へ送ります。削除は `deleted_at` を立てる論理削除です。
- **読み込み**: サーバー側で振る `server_updated_at` をカーソルにして差分だけを取り込みます（端末の時計に依存しない）。Realtime で即時に反映し、接続が切れて戻った時は少し重ねて取り直します。
- **衝突**: `updatedAt` による last-write-wins。自分の端末から出た変更の跳ね返りは `deviceId` で見分けます。
- **権限**: 36 の表すべてに Row Level Security。`api/` のサーバー関数は service role キーを持たず、ユーザーのトークン（または公開鍵）で Supabase を呼ぶので、RLS がそのまま効きます。

## 設計・品質で工夫したこと

- **テスト 3,400 件以上**: Vitest で 305 ファイル・3,448 件（2026-12-17 時点）。同期・お金の計算・日付・旅行のルートなどのロジックから、画面の描画、SQL（PGlite で実際に流す）まで。
- **同期の失敗を局所化**: 1件がサーバーに弾かれてもキュー全体を止めず、その行に印を付けて他を送り続けます。通信切れ・トークン切れの時だけ止めて、あとでまとめて再送します。
- **本番の列チェック**: アプリが送る列が本番の DB に揃っているかをビルド前に確かめ（`scripts/check-prod-schema.mjs`）、マイグレーションの流し忘れのままデプロイされるのを防ぎます。
- **アクセシビリティ**: `/demo` の主な20状態（16画面＋入力のシートを開いた4状態）を PC 幅（1440px）とスマホ幅（390px）で開き、axe-core（WCAG 2.2 A/AA ＋ best-practice）にかけるテスト（`e2e/axe-demo.mjs`）を CI で毎回実行しています。違反は 0 件で、1件でも出れば CI が落ちます。部品単位でも axe-core を Vitest から実行しています。
- **デザインシステム**: 白地＋青緑の差し色。見た目の決まりは全画面で同じです。①影は2種類だけ（置いてある板 `--shadow-rest`／浮いた物 `--shadow-lift`）。②押して何かをするボタンは、影ではなく「下の厚み」を持つキーで、押すと厚みのぶん沈む。③見る所を選ぶ物（タブ・絞り込みの札）は厚みを付けず、選んだ物だけ青緑で塗る。④文字を打つ所は、薄い面＋細い縁の溝（厚みなし）で、選んでいる間は内側に青緑の線。⑤グラデーションは使わない。⑥キーボードで選んだ印は、全画面で同じ青緑の線。色・文字の大きさ・角丸・影の値はデザイントークンとして `src/styles/base/tokens.css` の1か所にまとめ、`--ink` `--surface` `--selected` のように役目の名前で読みます。共通部品は Storybook で確認できます（Button から順に追加中）。
- **CSS の構成**: 入口は `src/styles/main.css` の1枚。ファイルは役目ごと（`base/` `foundation/` `components/` `pages/` `look/` `refinements/`）に分け、強さはカスケードレイヤー `@layer reset, defaults, app` で宣言しています（Tailwind の preflight < トークンと要素の既定 < ユーティリティと部品・画面）。`!important` は 283 → 196（残りは勝ち負けに要る物と、確かめられない物）。
- **見た目を変えない整理の確かめ方**: 3つの道具で前後を比べます。`scripts/visual-diff.mjs` は時計と乱数を固定した `/demo` の77枚（PC 1440px・スマホ 390px。シートやフォームを開いた状態も含む）を画素単位で、`scripts/style-diff.mjs` は全要素の計算後のスタイルを、乗せた時・押した時・キーボードで選んだ時と「視差効果を減らす」設定まで、`scripts/cascade-audit.mjs` は要素・性質ごとに「どの宣言が勝つか」を計算して比べます。cascade-audit は、外しても勝ち負けが変わらない `!important` を見つけて外す時にも使っています。
- **デモモード**: `/demo` は別の IndexedDB と別のログイン枠を使い、Supabase を無効化して起動します。本物のデータ・セッション・同期には触れず、AI の窓口も画面側で止めます。
- **AI の窓口を保護**: 料金のかかる AI の読み取り・下書き・提案の4つのサーバー関数は、ログイン中のユーザーのトークンを検証してから動きます（未ログインは 401）。

## はじめかた

Node.js 24 を使っています。

```bash
npm ci
cp .env.example .env   # 必要なキーを入れる（空のままでも、同期なしのローカル版として起動できます）
npm run dev            # http://localhost:5173
```

環境変数（名前のみ。説明は `.env.example`）:

| 使う所 | 変数 |
|---|---|
| ブラウザ（ビルド時に埋め込み） | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_GOOGLE_CLIENT_ID`, `VITE_VAPID_PUBLIC_KEY` |
| サーバー関数のみ | `ANTHROPIC_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_MAPS_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `PUBLIC_BASE_URL`（任意） |

データベースの定義は `supabase/sql/` に番号順で置いてあります。

## テスト

```bash
npx tsc --noEmit        # 型チェック
npm test                # 全テスト（Vitest）
npm run test:changed    # main から変えた所に関係するテストだけ
npm run lint            # 型チェック＋ESLint
npm run build && npm run test:a11y   # /demo を axe-core で調べる（Playwright の Chromium が必要）
npm run storybook       # 部品のカタログ（http://localhost:6006）
```

GitHub Actions（`.github/workflows/ci.yml`）が、`main` への push と pull request ごとに型チェック・ESLint・全テスト・本番用ビルド・`/demo` のアクセシビリティ検査（axe-core）を実行します。秘密の値は使いません。

## ディレクトリ構成

```
.
├── api/                Vercel Functions（AI の読み取り、地図、MCP サーバーなど。テストは api/__tests__）
├── src/
│   ├── pages/          画面（ホーム、予定、旅行、Gmail、設定 …）
│   ├── components/     画面ごとの部品と共通 UI（components/ui）
│   ├── lib/            ロジック（sync.ts、お金・日付・旅行の計算、デモモード …）
│   ├── db/             Dexie のスキーマ
│   ├── hooks/          React フック
│   └── styles/         CSS（入口は main.css。base / foundation / components / pages / look / refinements）
├── supabase/sql/       テーブル・RLS の定義（番号順）
├── scripts/            開発用ツール（画面の確認、本番の列チェック、リリース）
└── docs/screenshots/   この README の画像
```

---

## English summary

**LIFE HUB** is a personal life-management PWA that brings schedules, tasks, money, notes, trips and weekly reviews into one app. The UI is Japanese.

- **Live demo (no sign-in, sample data):** https://life-hub-dashboard.vercel.app/demo
- **Stack:** React 18 + TypeScript + Vite + Tailwind CSS, Dexie (IndexedDB), Supabase (Postgres with RLS, Realtime, Auth), Vercel Functions, vite-plugin-pwa.
- **Offline-first sync:** the UI reads and writes only IndexedDB. Dexie hooks enqueue changes, which are pushed to Supabase when online. Pulls are incremental on a server-assigned `server_updated_at` cursor, Realtime applies remote changes live, and conflicts resolve last-write-wins on `updatedAt`.
- **Quality:** 3,400+ Vitest tests, ESLint (typescript-eslint, react-hooks), an axe-core check of 16 `/demo` screens at desktop and phone widths that runs in CI with zero violations, CSS organised by role with cascade layers (`@layer reset, defaults, app`) and verified pixel/computed-style/cascade diff tooling, Storybook, a pre-build check that production has every column the app syncs, and CI on every push and pull request.
- **Demo mode:** `/demo` boots against a separate IndexedDB with Supabase disabled, so visitors never touch real data.
