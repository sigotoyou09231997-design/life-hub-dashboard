-- LIFE HUB: OAuth で接続した外のアプリ(Claude など)が、予定を「1件ずつ、消した印を付ける」ことだけ許す(MCP の delete_event。api/mcp.ts)。
--
-- 【流すのは本人】Supabase の SQL Editor で。043 と 044 を流したあとに。
--
-- 【なぜ要るか】
-- 面接が流れた時などに、会話の中の Claude が LIFE HUB の予定を片づけられるようにするため。
-- 今までは足すだけ(044)だったので、間違えて足した予定・中止になった予定は、本人が画面から消すしかなかった。
--
-- 【変えてよいもの(OAuth のトークン)】
--   deleted_at を「空 → 時刻」にすること(アプリの「削除」と同じ印。同期で全端末から消える)
--   updated_at / server_updated_at(同期の時刻)・device_id を 'mcp' に付け替えること(同期が跳ね返りと見て読み飛ばさないように)
-- 【変えられないもの】題名・日付・時刻・場所・メモなど、ほかの列はすべて。消した予定を戻すこと(deleted_at を空に戻す)。
--   行そのものを消す(delete)ことも、OAuth のトークンでは今までどおりできない(043 の制限が残る)。
-- 【変わらないもの】
--   タスク・メモ・就活の更新は、これまでどおり(タスク・メモはできない。就活は045の範囲だけ)。
--   日記・家計・Gmail の接続情報・給与などは 028 のまま、何もできない。
--   他人の予定は変えられない(「user manages own calendar_events」の using / with check が効く)。
--   アプリ自身のトークン(client_id が無い)は、何も変わらない。
--
-- 【仕組み】
-- 043 が予定の表に付けた "oauth clients cannot update" を外し、代わりに、更新の前に列を確かめる仕組み(トリガー)を付ける。
-- OAuth のトークンからの更新で、変えてはいけない列が変わっていたら、更新ごと止める(エラーになり、行は変わらない)。
--
-- 【流し直してよい】何度流しても同じ結果。既存のデータには触らない。
-- 【028 / 043 を流し直すと】予定の表の更新がまた止まる(安全な側)。流し直したら、この SQL をもう一度流す。

create or replace function public.calendar_events_oauth_update_guard()
returns trigger
language plpgsql
as $$
begin
  -- アプリ自身のログイン(client_id が無い)は、何も確かめない。
  if (auth.jwt() ->> 'client_id') is null then
    return new;
  end if;

  -- すでに消した予定は触らせない。消す(空 → 時刻)以外の deleted_at の変更も止める。
  if old.deleted_at is not null
    or new.deleted_at is null
    or (new.device_id is distinct from old.device_id and new.device_id <> 'mcp')
  then
    raise exception '接続したアプリが予定にできるのは、1件ずつ消すことだけです';
  end if;

  -- 消す印・同期の時刻・端末の印のほかは、1列も変えさせない。
  if (to_jsonb(new) - 'deleted_at' - 'updated_at' - 'server_updated_at' - 'device_id')
     is distinct from
     (to_jsonb(old) - 'deleted_at' - 'updated_at' - 'server_updated_at' - 'device_id')
  then
    raise exception '接続したアプリが予定にできるのは、1件ずつ消すことだけです';
  end if;

  return new;
end
$$;

drop trigger if exists calendar_events_oauth_update_guard on public.calendar_events;
create trigger calendar_events_oauth_update_guard
  before update on public.calendar_events
  for each row execute function public.calendar_events_oauth_update_guard();

drop policy if exists "oauth clients cannot update" on public.calendar_events;

-- ===== 確かめ方(読むだけ。流した後に、SQL Editor で) =====
-- 1) 予定の表に残る OAuth 用の制限が、delete の1つだけであること(insert は 044 で外れ、update はこの SQL で外れた)。
--    select policyname, cmd from pg_policies
--    where schemaname = 'public' and tablename = 'calendar_events' and policyname like 'oauth clients%' order by 1;
-- 2) 更新の前に確かめる仕組みが付いていること(1行)。
--    select tgname from pg_trigger where tgrelid = 'public.calendar_events'::regclass and tgname = 'calendar_events_oauth_update_guard';
