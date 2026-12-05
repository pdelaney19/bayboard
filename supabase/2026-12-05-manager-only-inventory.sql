-- Run once in Supabase → SQL Editor (already included in schema.sql for new projects).
-- Used car lot records ('inventory') are for managers only: techs' logins can't read or write them.
drop policy if exists records_read on public.records;
create policy records_read on public.records for select to authenticated
  using (shop_id = public.my_shop() and (collection <> 'inventory' or public.is_manager()));
drop policy if exists records_insert on public.records;
create policy records_insert on public.records for insert to authenticated
  with check (shop_id = public.my_shop() and (collection <> 'inventory' or public.is_manager()));
drop policy if exists records_update on public.records;
create policy records_update on public.records for update to authenticated
  using (shop_id = public.my_shop() and (collection <> 'inventory' or public.is_manager()))
  with check (shop_id = public.my_shop() and (collection <> 'inventory' or public.is_manager()));
