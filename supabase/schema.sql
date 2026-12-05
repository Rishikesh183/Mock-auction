-- Mock Auction schema. Run once in the Supabase SQL editor of the NEW mock-auction project.
-- Safe to re-run.
--
-- Security model (same idea as auction-tracker's lock-public-writes.sql):
--   * Everyone (anon key in the browser) can only READ these tables.
--   * All writes go through the admin API routes, which call mock_apply() with the
--     service role key. mock_apply() runs every change of one admin action in a
--     single transaction and rejects it if another action got in first (revision check).
--   * mock_members (team logins: PIN and invite-link hashes) is server-only: no
--     anon/authenticated access at all.
--   * Live updates: mock_apply() broadcasts each action's changed rows as ONE Realtime
--     Broadcast message on the private topic 'mock-auction' (read-only for browsers:
--     there is a select policy and no insert policy, so nobody can fake a bid).
--     Broadcast scales better than postgres_changes, which runs an RLS check per
--     subscriber per changed row and sends one message per row. Pages fall back to
--     postgres_changes if the private channel is refused, and to polling if Realtime is down.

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
-- 2026-12-05 (team bidding, two-team rule): teams that dropped out of the current player.
alter table mock_lot add column if not exists dropped jsonb not null default '[]'::jsonb;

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
  v_msg jsonb;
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
      history = n.history, call = n.call, opened_at = n.opened_at, dropped = coalesce(n.dropped, '[]'::jsonb)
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

  -- One Broadcast message per action with the changed rows (sent when the transaction
  -- commits). Too big for one message (bulk import): tell pages to reload instead.
  -- Never let a Realtime problem undo the auction write: pages catch up by polling.
  v_msg := jsonb_build_object('rev', v_next, 'ops', p_ops);
  if octet_length(v_msg::text) > 200000 then
    v_msg := jsonb_build_object('rev', v_next, 'reload', true);
  end if;
  begin
    perform realtime.send(v_msg, 'ops', 'mock-auction', true);
  exception when others then
    null;
  end;
  return v_next;
end;
$$;

-- ---------- team members (private: only the server can read or write) ----------
-- Up to 4 people per team log in to see "My team" and make their team's share post.
-- PINs and invite-link tokens are stored only as HMAC hashes (keyed with a server secret).
-- Bumping `version` logs that member out everywhere.
create table if not exists mock_members (
  id text primary key,
  team_id text not null references mock_teams(id) on delete cascade,
  name text not null,
  pin_hash text not null,
  link_hash text not null unique,
  version int not null default 1,
  failed int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_mock_members_team on mock_members(team_id);
create unique index if not exists idx_mock_members_name on mock_members(team_id, lower(name));

create or replace function mock_members_limit()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext('mock_members:' || new.team_id));
  if (select count(*) from mock_members where team_id = new.team_id) >= 4 then
    raise exception 'mock_members: team % already has 4 members', new.team_id using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists mock_members_limit on mock_members;
create trigger mock_members_limit before insert on mock_members for each row execute function mock_members_limit();

-- PIN check with lockout, in one transaction: 5 wrong PINs lock the member for 15 minutes.
create or replace function mock_member_login(p_id text, p_pin_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  m mock_members%rowtype;
  v_failed int;
begin
  select * into m from mock_members where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'unknown');
  end if;
  if m.locked_until is not null and m.locked_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'until', m.locked_until);
  end if;
  if m.pin_hash = p_pin_hash then
    update mock_members set failed = 0, locked_until = null where id = p_id;
    return jsonb_build_object('ok', true, 'team', m.team_id, 'name', m.name, 'version', m.version);
  end if;
  v_failed := m.failed + 1;
  if v_failed >= 5 then
    update mock_members set failed = 0, locked_until = now() + interval '15 minutes' where id = p_id;
    return jsonb_build_object('ok', false, 'reason', 'locked', 'until', now() + interval '15 minutes');
  end if;
  update mock_members set failed = v_failed, locked_until = null where id = p_id;
  return jsonb_build_object('ok', false, 'reason', 'wrong', 'left', 5 - v_failed);
end;
$$;

-- ---------- access: public read, no public writes ----------
alter table mock_members enable row level security; -- no policies: anon/authenticated see nothing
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
revoke execute on function mock_member_login(text, text) from public;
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
    -- Members (PIN hashes) are server-only. Older projects auto-grant new tables to anon: revoke explicitly.
    revoke all on mock_members from anon, authenticated;
    grant select, insert, update, delete on mock_members to service_role;
    revoke execute on function mock_member_login(text, text) from anon, authenticated;
    grant execute on function mock_member_login(text, text) to service_role;
  end if;
end $$;

-- ---------- realtime ----------
-- Private Broadcast topic 'mock-auction': anyone may listen (the data is public anyway),
-- nobody may send (no insert policy), so only mock_apply() can publish auction updates.
do $$
begin
  if to_regclass('realtime.messages') is not null then
    drop policy if exists "mock auction listen" on realtime.messages;
    create policy "mock auction listen" on realtime.messages for select to anon, authenticated
      using (realtime.topic() = 'mock-auction' and realtime.messages.extension = 'broadcast');
  end if;
end $$;

-- postgres_changes stays on as the fallback when the private channel is refused.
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

-- 2026-12-05: the "watermark" setting was removed (the share card now has a fixed,
-- removable "Made at Cricmawa Mock Auction" credit). Drop the stale key. Idempotent.
update mock_meta set settings = settings - 'watermark' where settings ? 'watermark';
