-- LIFE HUB: Claude Duet など OAuth で接続した外のアプリが、タスクと予定を「足す」ことだけ許す(add_task / add_event)。
--
-- 【流すのは本人】Supabase の SQL Editor で。043 を流したあとに。
--
-- 【なぜ要るか】
-- 043 は、予定・タスク・メモ・就活の4表で、OAuth のトークンに「読む」ことだけを許した(追加・更新・削除は止まる)。
-- MCP の add_task / add_event(api/mcp.ts)が、tasks と calendar_events に1行足せるように、
-- **この2表だけ insert を許す**。更新と削除は、これまでどおり止まる(消す・書き換えはさせない)。
--
-- 【変わらないもの】
-- notes・job_applications は読むだけのまま。日記・家計・Gmail の接続情報・給与などは 028 のまま、何もできない。
-- tasks・calendar_events も、更新(update)と削除(delete)は OAuth のトークンではできない。
-- 他人の名前では足せない(各表の「user manages own …」ポリシーの with check が効く)。
-- アプリ自身のトークンには client_id が無いので、何も変わらない。
--
-- 【仕組み】
-- 043 が作った "oauth clients blocked"(この2表では restrictive な insert 用)を外すだけ。
-- "oauth clients cannot update" / "oauth clients cannot delete" には触らない。
--
-- 【流しても既存のデータには触らない】ポリシーを1つずつ外すだけ。流し直しても同じ結果。
-- 【028 / 043 を流し直すと】この2表の insert がまた止まる(安全な側)。流し直したら、この SQL をもう一度流す。

drop policy if exists "oauth clients blocked" on public.tasks;
drop policy if exists "oauth clients blocked" on public.calendar_events;

-- ===== 確かめ方(読むだけ。流した後に、SQL Editor で) =====
-- 1) tasks と calendar_events に残る OAuth 用の制限が、update / delete の2つずつ(4行)であること。
--    select tablename, policyname, cmd, permissive from pg_policies
--    where schemaname = 'public' and tablename in ('tasks','calendar_events') and policyname like 'oauth clients%' order by 1, 2;
-- 2) notes と job_applications は、insert の制限(oauth clients blocked)がまだ付いていること(2行)。
--    select tablename, policyname, cmd from pg_policies
--    where schemaname = 'public' and tablename in ('notes','job_applications') and policyname = 'oauth clients blocked' order by 1;
