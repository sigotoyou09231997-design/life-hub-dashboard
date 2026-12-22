-- LIFE HUB: OAuth で接続した外のアプリ(Claude など)が、就活タブに新しい応募先を「足す」ことを許す(MCP の add_job_applications)。
--
-- 【流すのは本人、または本人の指示で】Supabase の SQL Editor で。043 と 045 を流したあとに。
--
-- 【なぜ要るか】
-- 045 までは、すでにある応募先の段階・次の予定・メモの書き足ししかできず、新しい会社を足せなかった。
-- そのため 2026-12-13 から約100件の応募が就活タブに入らず、件数が止まって見えた(2026-12-22 本人の指摘)。
--
-- 【足せる行の決まり(OAuth のトークン)】
--   device_id は 'mcp'(端末の同期が、自分の変更の跳ね返りと見て読み飛ばさないように)。
--   予定とのつながり(linked_event_id)と、削除の印(deleted_at)は、空のまま。
--   他人の名前では足せない(「user manages own job_applications」の with check が効く)。
-- 【変わらないもの】
--   更新は 045 のとおり(段階・次の予定・メモの書き足しだけ)。削除(delete)はできないまま。
--   メモ(notes)・日記・家計・Gmail の接続情報などは、これまでどおり足せない。
--   アプリ自身のトークン(client_id が無い)は、何も変わらない。
--
-- 【流し直してよい】何度流しても同じ結果。既存のデータには触らない。
-- 【028 / 042 / 043 を流し直すと】就活の表の insert がまた止まる(安全な側)。流し直したら、この SQL をもう一度流す。

drop policy if exists "oauth clients insert as mcp" on public.job_applications;
create policy "oauth clients insert as mcp" on public.job_applications as restrictive for insert to authenticated
  with check (
    (auth.jwt() ->> 'client_id') is null
    or (device_id = 'mcp' and linked_event_id is null and deleted_at is null)
  );

drop policy if exists "oauth clients blocked" on public.job_applications;

-- ===== 確かめ方(読むだけ。流した後に、SQL Editor で) =====
-- 就活の表に残る OAuth 用の制限が「oauth clients cannot delete」と「oauth clients insert as mcp」の2つであること。
--    select policyname, cmd, permissive from pg_policies
--    where schemaname = 'public' and tablename = 'job_applications' and policyname like 'oauth clients%' order by 1;
