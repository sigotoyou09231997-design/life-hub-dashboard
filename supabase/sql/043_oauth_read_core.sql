-- LIFE HUB: Claude Duet など OAuth で接続した外のアプリに、予定・タスク・メモ・就活の応募先を「読む」ことだけ許す。
--
-- 【なぜ要るか】
-- 028 は、旅行・日程以外の全部の表で、OAuth のトークン(client_id が付く)に何もさせない(読むことも)。
-- 外のアプリ(Claude Duet)から「明日の予定は?」「応募済みの会社は?」と聞けるように、次の4つの表だけ、
-- **読む(select)ことを許す**。書く(追加・更新・削除)は、これまでどおり DB の側で止まる。
--   calendar_events(予定) / tasks(タスク) / notes(メモ・リスト) / job_applications(就活の応募先)
--
-- 【許さないもの(028 のまま・この SQL でも触らない)】
-- 日記・家計(transactions・fixed_costs・subscription_details・salaries ほか)・Gmail の接続情報(gmail_server_accounts)・
-- メールの状態・フィードバック・端末の購読など、上の4つ以外の全部の表。
--
-- 【仕組み】
-- 028 の "oauth clients blocked" は restrictive な「for all」(読む・書くを全部止める)。この4つの表だけ、
-- それを作り直し、insert だけを止める同名のポリシーにする(名前を残すのは、migrations.test.ts の
-- 「RLS のある表には、OAuth の制限が付いている」確認と合わせるため)。更新と削除は別のポリシーで止める。
-- select には制限が付かないので、本人の行だけ読める(各表の「user manages own …」ポリシーはそのまま効く)。
-- アプリ自身のトークンには client_id が無いので、何も変わらない。
--
-- 【流しても既存のデータには触らない】ポリシーを作り直すだけ。流し直しても同じ結果。
-- 【028 を流し直すと】この4つの表がまた読めなくなる(安全な側)。流し直したら、この SQL をもう一度流す。
-- 【あとから表を足すとき】読ませたい表を、下の配列に足してもう一度流す(家計などを読ませる時もここ)。

do $$
declare
  t text;
begin
  foreach t in array array['calendar_events', 'tasks', 'notes', 'job_applications']
  loop
    execute format('drop policy if exists "oauth clients blocked" on public.%I', t);
    execute format(
      'create policy "oauth clients blocked" on public.%I as restrictive for insert to authenticated '
      'with check ((auth.jwt() ->> ''client_id'') is null)',
      t
    );
    execute format('drop policy if exists "oauth clients cannot update" on public.%I', t);
    execute format(
      'create policy "oauth clients cannot update" on public.%I as restrictive for update to authenticated '
      'using ((auth.jwt() ->> ''client_id'') is null) with check ((auth.jwt() ->> ''client_id'') is null)',
      t
    );
    execute format('drop policy if exists "oauth clients cannot delete" on public.%I', t);
    execute format(
      'create policy "oauth clients cannot delete" on public.%I as restrictive for delete to authenticated '
      'using ((auth.jwt() ->> ''client_id'') is null)',
      t
    );
  end loop;
end
$$;

-- ===== 確かめ方(読むだけ。流した後に、SQL Editor で) =====
-- 1) 4つの表に、insert / update / delete の制限が付いていること(12行が正しい)。
--    select tablename, policyname, cmd, permissive from pg_policies
--    where schemaname = 'public' and tablename in ('calendar_events','tasks','notes','job_applications')
--      and policyname like 'oauth clients%' order by 1, 2;
-- 2) OAuth のトークンの真似をして、予定は読めて、日記は読めないこと。**1つずつ**流す。
--    begin;
--      set local role authenticated;
--      select set_config('request.jwt.claims', '{"sub":"<自分のuser_id>","role":"authenticated","client_id":"test"}', true);
--      select count(*) from public.calendar_events;   -- 自分の予定の数
--    rollback;
--    begin;
--      set local role authenticated;
--      select set_config('request.jwt.claims', '{"sub":"<自分のuser_id>","role":"authenticated","client_id":"test"}', true);
--      select count(*) from public.diary_entries;     -- 0 が正しい
--    rollback;
