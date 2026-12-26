-- Run once in the Supabase SQL editor: shared Top Ranking.
create table if not exists public.jasco_ranking (position int primary key, product_id bigint not null);
alter table public.jasco_ranking enable row level security;
grant select on public.jasco_ranking to anon, authenticated;
grant insert, delete on public.jasco_ranking to authenticated;
drop policy if exists "Public reads ranking" on public.jasco_ranking;
create policy "Public reads ranking" on public.jasco_ranking for select to anon, authenticated using (true);
drop policy if exists "Admins manage ranking" on public.jasco_ranking;
create policy "Admins manage ranking" on public.jasco_ranking for all to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
