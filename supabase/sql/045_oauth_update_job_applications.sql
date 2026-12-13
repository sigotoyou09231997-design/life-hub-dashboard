-- LIFE HUB: OAuth で接続した外のアプリ(Claude など)が、就活の応募先の「段階・次の予定・メモへの書き足し」だけを
-- 変えられるようにする(MCP の update_job_application。api/mcp.ts)。
--
-- 【流すのは本人】Supabase の SQL Editor で。043 と 044 を流したあとに。
--
-- 【なぜ要るか】
-- 選考の連絡(面接の日程・結果)が届いた時に、会話の中の Claude が就活タブを直せるようにするため。
-- これまでは、本番のデータベースへの合鍵で直接 SQL を流して書き換えていた(何でも変えられてしまう)。
-- この SQL のあとは、OAuth のトークンで、就活の表の、決まった列だけを変えられる。
--
-- 【変えてよいもの(OAuth のトークン)】
--   stage(段階)・next_date / next_time(次の予定)・memo(**最後に足すだけ**。前の文は消せない・書き換えられない)
--   device_id は 'mcp' に付け替えるだけ(端末の同期が、自分の変更の跳ね返りと見て読み飛ばさないように。src/lib/sync.ts)
--   updated_at / server_updated_at(同期の時刻)
-- 【変えられないもの】会社名・職種・予定とのつながり・作った時刻・削除の印(deleted_at)・持ち主。消した応募先には触れない。
-- 【変わらないもの】
--   就活の表は、OAuth では足す(insert)・削除(delete)はできないまま(043 の制限が残る)。
--   予定・タスク・メモの更新は、これまでどおりできない。日記・家計・Gmail の接続情報・給与などは 028 のまま、何もできない。
--   他人の応募先は変えられない(「user manages own job_applications」の using / with check が効く)。
--   アプリ自身のトークン(client_id が無い)は、何も変わらない。
--
-- 【仕組み】
-- 043 が就活の表に付けた "oauth clients cannot update" を外し、代わりに、更新の前に列を確かめる仕組み(トリガー)を付ける。
-- OAuth のトークンからの更新で、変えてはいけない列が変わっていたら、更新ごと止める(エラーになり、行は変わらない)。
--
-- 【流し直してよい】何度流しても同じ結果。既存のデータには触らない。
-- 【028 / 043 を流し直すと】就活の表の更新がまた止まる(安全な側)。流し直したら、この SQL をもう一度流す。

create or replace function public.job_applications_oauth_update_guard()
returns trigger
language plpgsql
as $$
begin
  -- アプリ自身のログイン(client_id が無い)は、何も確かめない。
  if (auth.jwt() ->> 'client_id') is null then
    return new;
  end if;

  if old.deleted_at is not null
    or new.deleted_at is distinct from old.deleted_at
    or new.id is distinct from old.id
    or new.user_id is distinct from old.user_id
    or new.company_name is distinct from old.company_name
    or new.role is distinct from old.role
    or new.linked_event_id is distinct from old.linked_event_id
    or new.created_at is distinct from old.created_at
    or (new.device_id is distinct from old.device_id and new.device_id <> 'mcp')
  then
    raise exception '接続したアプリが変えられるのは、就活の応募先の段階・次の予定・メモへの書き足しだけです';
  end if;

  -- メモは、最後に足すことだけ許す(前の文を消したり、書き換えたりはできない)。
  if old.memo is not null and old.memo <> ''
    and (new.memo is null or left(new.memo, length(old.memo)) <> old.memo)
  then
    raise exception '接続したアプリは、就活の応募先のメモに書き足すことしかできません';
  end if;

  return new;
end
$$;

drop trigger if exists job_applications_oauth_update_guard on public.job_applications;
create trigger job_applications_oauth_update_guard
  before update on public.job_applications
  for each row execute function public.job_applications_oauth_update_guard();

drop policy if exists "oauth clients cannot update" on public.job_applications;

-- ===== 確かめ方(読むだけ。流した後に、SQL Editor で) =====
-- 1) 就活の表に残る OAuth 用の制限が、insert と delete の2つであること。
--    select policyname, cmd from pg_policies
--    where schemaname = 'public' and tablename = 'job_applications' and policyname like 'oauth clients%' order by 1;
-- 2) 更新の前に確かめる仕組みが付いていること(1行)。
--    select tgname from pg_trigger where tgrelid = 'public.job_applications'::regclass and tgname = 'job_applications_oauth_update_guard';
