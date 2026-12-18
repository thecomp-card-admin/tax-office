-- Comp slate apps: accounts + sync (Tax Office, Blue Team Arcade, later slate apps).
-- Run once in the Supabase SQL Editor of the existing `habit-app` project. Safe to re-run.
-- Does NOT touch Habits' `records` table. No secrets in this file.
--
-- Model: one row per (user, app, store, id). `u` is the app's edit stamp (ms, or a value the app
-- defines for that store, e.g. an Arcade card's last-review time). Newest `u` wins; ties go to the
-- higher device id. Deletes are tombstones (deleted = true), never real deletes.
-- Row Level Security: a signed-in user reads and writes only their own rows; a user listed in
-- slate_grants (e.g. the DeskHub Pi user) may READ the owner's rows for that app. Nothing for anon.

create table if not exists public.slate_records (
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  app        text        not null check (app ~ '^[a-z][a-z0-9-]{1,31}$'),
  store      text        not null check (store ~ '^[a-z][a-z0-9_-]{0,23}$'),
  id         text        not null check (char_length(id) between 1 and 128),
  data       jsonb,
  deleted    boolean     not null default false,
  u          bigint      not null,
  device     text        not null default '' check (char_length(device) <= 64),
  app_ver    text        not null default '' check (char_length(app_ver) <= 32),
  seq        bigint      not null default 0,
  synced_at  timestamptz not null default now(),
  primary key (user_id, app, store, id),
  constraint slate_records_data_size check (data is null or pg_column_size(data) <= 16384)
);

create sequence if not exists public.slate_seq;
create index if not exists slate_records_pull on public.slate_records (user_id, app, synced_at, seq);

create or replace function public.slate_stamp() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.seq := nextval('public.slate_seq');
  new.synced_at := now();
  return new;
end $$;

drop trigger if exists slate_records_stamp on public.slate_records;
create trigger slate_records_stamp before insert or update on public.slate_records
  for each row execute function public.slate_stamp();

create table if not exists public.slate_grants (
  owner      uuid        not null references auth.users(id) on delete cascade,
  grantee    uuid        not null references auth.users(id) on delete cascade,
  app        text        not null check (app ~ '^[a-z][a-z0-9-]{1,31}$'),
  created_at timestamptz not null default now(),
  primary key (owner, grantee, app)
);

alter table public.slate_records enable row level security;
alter table public.slate_grants  enable row level security;

drop policy if exists slate_records_select on public.slate_records;
create policy slate_records_select on public.slate_records for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.slate_grants g
               where g.owner = slate_records.user_id and g.grantee = (select auth.uid()) and g.app = slate_records.app)
  );

drop policy if exists slate_records_insert on public.slate_records;
create policy slate_records_insert on public.slate_records for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists slate_records_update on public.slate_records;
create policy slate_records_update on public.slate_records for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Grants are managed by the owner in the SQL Editor (see the bottom of this file); signed-in users can only read theirs.
drop policy if exists slate_grants_select on public.slate_grants;
create policy slate_grants_select on public.slate_grants for select to authenticated
  using (owner = (select auth.uid()) or grantee = (select auth.uid()));

revoke all on public.slate_records from public, anon;
revoke all on public.slate_grants  from public, anon;
revoke all on sequence public.slate_seq from public, anon;
-- Supabase's default privileges give anon/authenticated ALL on new tables; take back what isn't used.
revoke delete, truncate, references, trigger on public.slate_records from authenticated;
revoke insert, update, delete, truncate, references, trigger on public.slate_grants from authenticated;
grant select, insert, update on public.slate_records to authenticated;
grant select on public.slate_grants to authenticated;
grant usage on sequence public.slate_seq to authenticated;

-- push_slate(app, rows): upsert a batch for the signed-in user. A row is written only if it is
-- newer (u, then device). Returns { saved, refused: [the cloud's copy of each row it kept] }.
-- rows: [{ store, id, data, deleted, u, device, app_ver }], at most 500.
create or replace function public.push_slate(p_app text, p_rows jsonb) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  me uuid := auth.uid();
  r jsonb;
  n int := 0;
  hit int;
  refused jsonb := '[]'::jsonb;
  cur record;
begin
  if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'rows must be an array' using errcode = '22023'; end if;
  if jsonb_array_length(p_rows) > 500 then raise exception 'too many rows (max 500)' using errcode = '22023'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    insert into public.slate_records as t (user_id, app, store, id, data, deleted, u, device, app_ver)
    values (me, p_app, r->>'store', r->>'id',
            case when coalesce((r->>'deleted')::boolean, false) then null else r->'data' end,
            coalesce((r->>'deleted')::boolean, false), (r->>'u')::bigint,
            coalesce(r->>'device', ''), coalesce(r->>'app_ver', ''))
    on conflict (user_id, app, store, id) do update
      set data = excluded.data, deleted = excluded.deleted, u = excluded.u,
          device = excluded.device, app_ver = excluded.app_ver
      where excluded.u > t.u or (excluded.u = t.u and excluded.device > t.device);
    get diagnostics hit = row_count;
    if hit > 0 then
      n := n + 1;
    else
      select store, id, data, deleted, u, device into cur from public.slate_records
        where user_id = me and app = p_app and store = r->>'store' and id = r->>'id';
      refused := refused || jsonb_build_array(jsonb_build_object(
        'store', cur.store, 'id', cur.id, 'data', cur.data, 'deleted', cur.deleted, 'u', cur.u, 'device', cur.device));
    end if;
  end loop;
  return jsonb_build_object('saved', n, 'refused', refused);
end $$;

revoke all on function public.push_slate(text, jsonb) from public, anon;
grant execute on function public.push_slate(text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- One-time grant for the DeskHub Pi user (run after creating the `deskhub` user in Auth > Users).
-- Replace the two emails, then run just these lines. Read-only: the Pi never writes.
--
-- insert into public.slate_grants (owner, grantee, app)
-- select o.id, g.id, a.app
-- from auth.users o, auth.users g, (values ('tax-office'), ('blue-team-arcade')) a(app)
-- where o.email = 'YOUR-EMAIL' and g.email = 'DESKHUB-USER-EMAIL'
-- on conflict do nothing;
