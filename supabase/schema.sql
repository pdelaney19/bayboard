-- BayBoard cloud database (Supabase / Postgres)
-- Run this whole file once in Supabase: SQL Editor → New query → paste → Run.
-- Safe to run again (it skips anything that already exists).

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- One row per shop. Staff join a shop with its join code.
create table if not exists public.shops (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  join_code text not null unique default upper(substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 8)),
  created_at timestamptz not null default now()
);

-- Which login belongs to which shop, and whether they are a manager or a tech.
create table if not exists public.members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null default '',
  email text,
  role text not null default 'tech' check (role in ('manager', 'tech')),
  created_at timestamptz not null default now()
);

-- Everything else (customers, vehicles, repair orders, inspections, leads, warranties,
-- labor guide, appointments, scans, price book, settings) is stored as JSON documents.
-- Rows are never hard-deleted; deleted = true syncs the deletion to every device.
create table if not exists public.records (
  shop_id uuid not null references public.shops(id) on delete cascade,
  collection text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  deleted boolean not null default false,
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid,
  primary key (shop_id, collection, id)
);

create index if not exists records_sync_idx on public.records (shop_id, updated_at);
-- Two devices can't create the same RO number.
create unique index if not exists records_ro_number_idx
  on public.records (shop_id, (data->>'number')) where collection = 'ros' and not deleted;
-- Fast lookup of customer approval links.
create index if not exists records_public_token_idx
  on public.records ((data->>'publicToken')) where collection = 'ros';

-- Server clock decides sync order.
create or replace function public.touch_record() returns trigger
language plpgsql as $$
begin
  new.updated_at := clock_timestamp();
  new.updated_by := auth.uid();
  return new;
end $$;

drop trigger if exists records_touch on public.records;
create trigger records_touch before insert or update on public.records
  for each row execute function public.touch_record();

-- ---------------------------------------------------------------------------
-- Access rules: each login only ever sees its own shop's data.
-- ---------------------------------------------------------------------------

create or replace function public.my_shop() returns uuid
language sql stable security definer set search_path = public as $$
  select shop_id from public.members where user_id = auth.uid()
$$;

create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where user_id = auth.uid() and role = 'manager')
$$;

alter table public.shops enable row level security;
alter table public.members enable row level security;
alter table public.records enable row level security;

drop policy if exists shops_read on public.shops;
create policy shops_read on public.shops for select to authenticated using (id = public.my_shop());
drop policy if exists shops_update on public.shops;
create policy shops_update on public.shops for update to authenticated
  using (id = public.my_shop() and public.is_manager()) with check (id = public.my_shop());

drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated using (shop_id = public.my_shop());
drop policy if exists members_update on public.members;
create policy members_update on public.members for update to authenticated
  using (shop_id = public.my_shop() and public.is_manager()) with check (shop_id = public.my_shop());
drop policy if exists members_delete on public.members;
create policy members_delete on public.members for delete to authenticated
  using (shop_id = public.my_shop() and public.is_manager() and user_id <> auth.uid());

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
-- (No delete policy on purpose: records are soft-deleted so every device hears about it.)

-- ---------------------------------------------------------------------------
-- Creating and joining a shop
-- ---------------------------------------------------------------------------

create or replace function public.create_shop(p_shop_name text, p_your_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_shop uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then raise exception 'This login already belongs to a shop'; end if;
  if coalesce(trim(p_shop_name), '') = '' then raise exception 'Shop name is required'; end if;
  insert into shops (name) values (trim(p_shop_name)) returning id into v_shop;
  insert into members (user_id, shop_id, name, email, role)
    values (auth.uid(), v_shop, coalesce(trim(p_your_name), ''), (select email from auth.users where id = auth.uid()), 'manager');
  return v_shop;
end $$;

create or replace function public.join_shop(p_code text, p_your_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_shop uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then raise exception 'This login already belongs to a shop'; end if;
  select id into v_shop from shops where join_code = upper(trim(p_code));
  if v_shop is null then raise exception 'That shop code was not found'; end if;
  insert into members (user_id, shop_id, name, email, role)
    values (auth.uid(), v_shop, coalesce(trim(p_your_name), ''), (select email from auth.users where id = auth.uid()), 'tech');
  return v_shop;
end $$;

create or replace function public.new_join_code() returns text
language plpgsql security definer set search_path = public as $$
declare v_code text := upper(substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 8));
begin
  if not public.is_manager() then raise exception 'Only a manager can change the shop code'; end if;
  update shops set join_code = v_code where id = public.my_shop();
  return v_code;
end $$;

-- ---------------------------------------------------------------------------
-- Customer approval links (no login needed – the long random token is the key)
-- ---------------------------------------------------------------------------

create or replace function public.public_estimate(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare rec public.records; v_settings jsonb; v_customer jsonb; v_vehicle jsonb; v_jobs jsonb;
begin
  if coalesce(length(p_token), 0) < 20 then return null; end if;
  select * into rec from records where collection = 'ros' and data->>'publicToken' = p_token and not deleted;
  if not found then return null; end if;
  if (rec.data->>'publicTokenExpires') is not null and (rec.data->>'publicTokenExpires')::timestamptz < now() then
    return jsonb_build_object('expired', true);
  end if;
  select data into v_settings from records where shop_id = rec.shop_id and collection = 'meta' and id = 'settings';
  select jsonb_build_object('firstName', data->>'firstName', 'lastName', data->>'lastName', 'company', data->>'company')
    into v_customer from records where shop_id = rec.shop_id and collection = 'customers' and id = rec.data->>'customerId';
  select jsonb_build_object('year', data->>'year', 'make', data->>'make', 'model', data->>'model', 'trim', data->>'trim', 'mileage', data->>'mileage')
    into v_vehicle from records where shop_id = rec.shop_id and collection = 'vehicles' and id = rec.data->>'vehicleId';
  -- Never send the shop's part costs, suppliers, quotes or time logs to the customer.
  select coalesce(jsonb_agg(
      (j - 'quotes' - 'timeLogs')
      || jsonb_build_object('parts', coalesce((select jsonb_agg(p - 'cost' - 'supplier' - 'availability' - 'eta' - 'orderedAt')
                                              from jsonb_array_elements(coalesce(j->'parts', '[]'::jsonb)) p), '[]'::jsonb))
      order by ord), '[]'::jsonb)
    into v_jobs from jsonb_array_elements(coalesce(rec.data->'jobs', '[]'::jsonb)) with ordinality t(j, ord);
  return jsonb_build_object(
    'ro', jsonb_build_object('number', rec.data->'number', 'status', rec.data->'status', 'concern', rec.data->'concern',
          'jobs', v_jobs, 'fees', coalesce(rec.data->'fees', '[]'::jsonb), 'discount', rec.data->'discount',
          'noSupplies', rec.data->'noSupplies', 'taxExempt', rec.data->'taxExempt'),
    'customer', v_customer,
    'vehicle', v_vehicle,
    'settings', jsonb_build_object(
      'shopName', v_settings->'shopName', 'phone', v_settings->'phone', 'address', v_settings->'address',
      'taxRate', v_settings->'taxRate', 'taxLabor', v_settings->'taxLabor',
      'shopSuppliesPct', v_settings->'shopSuppliesPct', 'shopSuppliesMax', v_settings->'shopSuppliesMax'));
end $$;

create or replace function public.public_approve(p_token text, p_decisions jsonb, p_name text, p_signature text, p_total numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  rec public.records; v_now timestamptz := now(); v_jobs jsonb; v_approved jsonb; v_declined jsonb;
  v_auth jsonb; v_status text; v_any_pending boolean; v_any_approved boolean;
begin
  if coalesce(trim(p_name), '') = '' then raise exception 'Please enter your name'; end if;
  if coalesce(length(p_token), 0) < 20 then raise exception 'This link is not valid'; end if;
  select * into rec from records where collection = 'ros' and data->>'publicToken' = p_token and not deleted for update;
  if not found then raise exception 'This link is no longer valid. Please contact the shop.'; end if;
  if (rec.data->>'publicTokenExpires') is not null and (rec.data->>'publicTokenExpires')::timestamptz < v_now then
    raise exception 'This link has expired. Please contact the shop.';
  end if;
  if rec.data->>'status' in ('invoiced', 'paid') then raise exception 'This repair order is already closed.'; end if;

  -- Only lines still waiting for a decision can be changed from the link.
  select coalesce(jsonb_agg(
      case when j->>'approval' = 'pending' and p_decisions->>(j->>'id') in ('approved', 'declined')
        then j || jsonb_build_object('approval', p_decisions->>(j->>'id'), 'approvalAt', v_now, 'approvalMethod', 'online', 'approvalBy', trim(p_name))
        else j end order by ord), '[]'::jsonb)
    into v_jobs from jsonb_array_elements(coalesce(rec.data->'jobs', '[]'::jsonb)) with ordinality t(j, ord);

  select coalesce(jsonb_agg(j->>'id'), '[]'::jsonb) into v_approved
    from jsonb_array_elements(coalesce(rec.data->'jobs', '[]'::jsonb)) j
    where j->>'approval' = 'pending' and p_decisions->>(j->>'id') = 'approved';
  select coalesce(jsonb_agg(j->>'id'), '[]'::jsonb) into v_declined
    from jsonb_array_elements(coalesce(rec.data->'jobs', '[]'::jsonb)) j
    where j->>'approval' = 'pending' and p_decisions->>(j->>'id') = 'declined';
  if jsonb_array_length(v_approved) + jsonb_array_length(v_declined) = 0 then
    raise exception 'There is nothing waiting for your approval on this estimate.';
  end if;
  if jsonb_array_length(v_approved) > 0 and coalesce(length(p_signature), 0) < 100 then
    raise exception 'Please sign to authorize the approved work.';
  end if;

  v_auth := jsonb_build_object(
    'id', gen_random_uuid()::text, 'date', v_now, 'method', 'online', 'name', trim(p_name),
    'notes', 'Approved by the customer from the estimate link', 'signatureId', '', 'signatureData', p_signature,
    'approvedIds', v_approved, 'declinedIds', v_declined, 'approvedTotal', p_total, 'recordedBy', '');

  select bool_or(j->>'approval' = 'pending'), bool_or(j->>'approval' = 'approved')
    into v_any_pending, v_any_approved from jsonb_array_elements(v_jobs) j;
  v_status := rec.data->>'status';
  if v_status in ('estimate', 'waiting_approval') then
    v_status := case when v_any_pending then 'waiting_approval' when v_any_approved then 'approved' else v_status end;
  end if;

  update records set data = rec.data || jsonb_build_object(
      'jobs', v_jobs, 'status', v_status, 'updatedAt', v_now,
      'authorizations', coalesce(rec.data->'authorizations', '[]'::jsonb) || jsonb_build_array(v_auth))
    where shop_id = rec.shop_id and collection = 'ros' and id = rec.id;

  return jsonb_build_object('approved', jsonb_array_length(v_approved), 'declined', jsonb_array_length(v_declined));
end $$;

-- Who may call what (functions are callable by everyone unless revoked).
revoke all on function public.create_shop(text, text) from public, anon;
revoke all on function public.join_shop(text, text) from public, anon;
revoke all on function public.new_join_code() from public, anon;
grant execute on function public.create_shop(text, text) to authenticated;
grant execute on function public.join_shop(text, text) to authenticated;
grant execute on function public.new_join_code() to authenticated;
grant execute on function public.public_estimate(text) to anon, authenticated;
grant execute on function public.public_approve(text, jsonb, text, text, numeric) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Photo / signature / scan-report file storage (private, per shop folder)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public) values ('files', 'files', false) on conflict (id) do nothing;

drop policy if exists "bayboard files read" on storage.objects;
create policy "bayboard files read" on storage.objects for select to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = public.my_shop()::text);
drop policy if exists "bayboard files insert" on storage.objects;
create policy "bayboard files insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and (storage.foldername(name))[1] = public.my_shop()::text);
drop policy if exists "bayboard files update" on storage.objects;
create policy "bayboard files update" on storage.objects for update to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = public.my_shop()::text);

-- ---------------------------------------------------------------------------
-- Live updates to every device
-- ---------------------------------------------------------------------------
do $$ begin
  alter publication supabase_realtime add table public.records;
exception when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- Scan inbox: the BayBoard Scan Bridge on the shop PC drops scan-tool reports in here
-- using the shop's private scan key (no login on the PC). Every device sees them live
-- and files them onto the vehicle's repair order by VIN.
-- ---------------------------------------------------------------------------
alter table public.shops add column if not exists inbox_key text not null default encode(extensions.gen_random_bytes(18), 'hex');

create or replace function public.inbox_add(p_key text, p_file_name text, p_data text, p_source text default 'bridge')
returns text language plpgsql security definer set search_path = public as $$
declare v_shop uuid; v_id text := gen_random_uuid()::text; v_now timestamptz := now();
begin
  if coalesce(length(p_key), 0) < 20 then raise exception 'Invalid scan key'; end if;
  select id into v_shop from shops where inbox_key = p_key;
  if v_shop is null then raise exception 'Invalid scan key'; end if;
  if coalesce(length(p_data), 0) > 15000000 then raise exception 'File is too large (15 MB max)'; end if;
  if p_data not like 'data:%;base64,%' then raise exception 'File must be sent as a base64 data URL'; end if;
  insert into records (shop_id, collection, id, data) values (v_shop, 'scanInbox', v_id, jsonb_build_object(
    'id', v_id, 'fileName', left(coalesce(p_file_name, 'scan.pdf'), 200), 'dataUrl', p_data, 'status', 'new',
    'source', left(coalesce(p_source, 'bridge'), 20), 'receivedAt', v_now, 'createdAt', v_now, 'updatedAt', v_now));
  return v_id;
end $$;

create or replace function public.new_inbox_key() returns text
language plpgsql security definer set search_path = public as $$
declare v_key text := encode(extensions.gen_random_bytes(18), 'hex');
begin
  if not public.is_manager() then raise exception 'Only a manager can change the scan key'; end if;
  update shops set inbox_key = v_key where id = public.my_shop();
  return v_key;
end $$;

revoke all on function public.inbox_add(text, text, text, text) from public;
grant execute on function public.inbox_add(text, text, text, text) to anon, authenticated;
revoke all on function public.new_inbox_key() from public, anon;
grant execute on function public.new_inbox_key() to authenticated;

-- ---------------------------------------------------------------------------
-- Table permissions for signed-in users. (Newer Supabase projects don't grant these
-- automatically.) The row-level rules above still limit everyone to their own shop.
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, update on public.shops to authenticated;
grant select, update, delete on public.members to authenticated;
grant select, insert, update on public.records to authenticated;
