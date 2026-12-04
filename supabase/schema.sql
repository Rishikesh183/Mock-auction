-- Mock Auction schema. Run once in the Supabase SQL editor of the NEW mock-auction project.
-- Safe to re-run.
--
-- Security model (same idea as auction-tracker's lock-public-writes.sql):
--   * Everyone (anon key in the browser) can only READ these tables.
--   * All writes go through the admin API routes, which call mock_apply() with the
--     service role key. mock_apply() runs every change of one admin action in a
--     single transaction and rejects it if another action got in first (revision check).
--   * Viewers get live updates from Supabase Realtime (postgres_changes): only the
--     rows that changed are sent, e.g. one mock_lot row per bid.

create table if not exists mock_meta (
  id int primary key default 1 check (id = 1),
  revision int not null default 0,
  phase text not null default 'setup' check (phase in ('setup', 'live', 'paused', 'done')),
  settings jsonb not null default '{}'::jsonb,
  last_event jsonb,
  updated_at timestamptz not null default now()
);
insert into mock_meta (id) values (1) on conflict (id) do nothing;

-- The player currently on the block (one row; player_id null = nobody up).
create table if not exists mock_lot (
  id int primary key default 1 check (id = 1),
  rev int not null default 0,
  player_id text,
  bid int not null default 0,              -- lakhs
  leader text,                              -- mock_teams.id
  history jsonb not null default '[]'::jsonb, -- [{team, amount, at}]
  call text check (call in ('once', 'twice')),
  opened_at bigint
);
insert into mock_lot (id) values (1) on conflict (id) do nothing;

create table if not exists mock_teams (
  id text primary key,
  rev int not null default 0,
  sort int not null default 0,
  short text not null,
  name text not null,
  color text not null,
  owner text not null default '',
  purse int not null,                       -- lakhs available for the auction
  retained jsonb not null default '[]'::jsonb -- [{name, price, country, overseas, keeper, traded}]
);

create table if not exists mock_players (
  id text primary key,
  rev int not null default 0,
  sort int not null default 0,
  sr int,                                   -- official auction list number
  name text not null,
  country text not null default 'India',
  role text not null default '',
  overseas boolean not null default false,
  keeper boolean not null default false,
  original_team text not null default '',
  set_label text not null default '',
  base int not null,                        -- lakhs
  capped text not null default '',
  style text not null default '',
  age int,
  status text not null default 'available' check (status in ('available', 'sold', 'unsold'))
);

create table if not exists mock_sales (
  id text primary key,
  rev int not null default 0,
  player_id text not null,
  team_id text not null,
  price int not null,                       -- lakhs
  at bigint not null,
  bids int not null default 0
);

create table if not exists mock_log (
  id text primary key,
  rev int not null default 0,
  at bigint not null,
  message text not null
);

create index if not exists idx_mock_players_sort on mock_players(sort);
create index if not exists idx_mock_sales_team on mock_sales(team_id);
create index if not exists idx_mock_log_at on mock_log(at);

-- ---------- one transaction per admin action ----------
create or replace function mock_apply(p_expected int, p_ops jsonb)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rev int;
  v_next int;
begin
  select revision into v_rev from mock_meta where id = 1 for update;
  if v_rev is distinct from p_expected then
    raise exception 'mock_apply: stale revision % (expected %)', v_rev, p_expected using errcode = '40001';
  end if;
  v_next := (p_ops -> 'meta' ->> 'revision')::int;
  if v_next is distinct from v_rev + 1 then
    raise exception 'mock_apply: new revision must be %', v_rev + 1 using errcode = '22023';
  end if;

  delete from mock_teams where id in (select jsonb_array_elements_text(coalesce(p_ops -> 'teams_delete', '[]')));
  insert into mock_teams select * from jsonb_populate_recordset(null::mock_teams, coalesce(p_ops -> 'teams_upsert', '[]'))
  on conflict (id) do update set rev = excluded.rev, sort = excluded.sort, short = excluded.short, name = excluded.name,
    color = excluded.color, owner = excluded.owner, purse = excluded.purse, retained = excluded.retained;

  delete from mock_players where id in (select jsonb_array_elements_text(coalesce(p_ops -> 'players_delete', '[]')));
  insert into mock_players select * from jsonb_populate_recordset(null::mock_players, coalesce(p_ops -> 'players_upsert', '[]'))
  on conflict (id) do update set rev = excluded.rev, sort = excluded.sort, sr = excluded.sr, name = excluded.name,
    country = excluded.country, role = excluded.role, overseas = excluded.overseas, keeper = excluded.keeper,
    original_team = excluded.original_team, set_label = excluded.set_label, base = excluded.base,
    capped = excluded.capped, style = excluded.style, age = excluded.age, status = excluded.status;

  delete from mock_sales where id in (select jsonb_array_elements_text(coalesce(p_ops -> 'sales_delete', '[]')));
  insert into mock_sales select * from jsonb_populate_recordset(null::mock_sales, coalesce(p_ops -> 'sales_upsert', '[]'))
  on conflict (id) do update set rev = excluded.rev, player_id = excluded.player_id, team_id = excluded.team_id,
    price = excluded.price, at = excluded.at, bids = excluded.bids;

  delete from mock_log where id in (select jsonb_array_elements_text(coalesce(p_ops -> 'log_delete', '[]')));
  insert into mock_log select * from jsonb_populate_recordset(null::mock_log, coalesce(p_ops -> 'log_upsert', '[]'))
  on conflict (id) do nothing;

  if p_ops ? 'lot' then
    update mock_lot l set rev = n.rev, player_id = n.player_id, bid = n.bid, leader = n.leader,
      history = n.history, call = n.call, opened_at = n.opened_at
    from jsonb_populate_record(null::mock_lot, p_ops -> 'lot') n
    where l.id = 1;
  end if;

  update mock_meta set
    revision = v_next,
    phase = p_ops -> 'meta' ->> 'phase',
    settings = p_ops -> 'meta' -> 'settings',
    last_event = p_ops -> 'meta' -> 'last_event',
    updated_at = now()
  where id = 1;
  return v_next;
end;
$$;

-- ---------- access: public read, no public writes ----------
alter table mock_meta enable row level security;
alter table mock_lot enable row level security;
alter table mock_teams enable row level security;
alter table mock_players enable row level security;
alter table mock_sales enable row level security;
alter table mock_log enable row level security;

drop policy if exists "public read" on mock_meta;
create policy "public read" on mock_meta for select using (true);
drop policy if exists "public read" on mock_lot;
create policy "public read" on mock_lot for select using (true);
drop policy if exists "public read" on mock_teams;
create policy "public read" on mock_teams for select using (true);
drop policy if exists "public read" on mock_players;
create policy "public read" on mock_players for select using (true);
drop policy if exists "public read" on mock_sales;
create policy "public read" on mock_sales for select using (true);
drop policy if exists "public read" on mock_log;
create policy "public read" on mock_log for select using (true);

revoke execute on function mock_apply(int, jsonb) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    -- Newer Supabase projects do not grant table access to the API roles automatically,
    -- so grant exactly what is needed: browsers (anon) read, the server (service_role) reads and writes.
    grant usage on schema public to anon, authenticated, service_role;
    revoke insert, update, delete, truncate on mock_meta, mock_lot, mock_teams, mock_players, mock_sales, mock_log from anon, authenticated;
    grant select on mock_meta, mock_lot, mock_teams, mock_players, mock_sales, mock_log to anon, authenticated;
    grant select, insert, update, delete on mock_meta, mock_lot, mock_teams, mock_players, mock_sales, mock_log to service_role;
    revoke execute on function mock_apply(int, jsonb) from anon, authenticated;
    grant execute on function mock_apply(int, jsonb) to service_role;
  end if;
end $$;

-- ---------- realtime ----------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['mock_meta', 'mock_lot', 'mock_teams', 'mock_players', 'mock_sales', 'mock_log'] loop
      begin
        execute format('alter publication supabase_realtime add table %I', t);
      exception when duplicate_object then null;
      end;
    end loop;
  end if;
end $$;
