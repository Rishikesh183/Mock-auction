// Runs supabase/schema.sql in an embedded Postgres (PGlite) and checks that every
// admin action, written through mock_apply(), reads back as exactly the state the
// rules engine produced. Also checks the revision guard against concurrent writes.
import { test, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { apply, type Action, type State, teamStats } from "../lib/engine";
import { rowsToState, stateToOps, type Rows } from "../lib/rows";

const schema = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
const preset = JSON.parse(readFileSync(new URL("../data/preset-ipl-2027.json", import.meta.url), "utf8"));
let db: PGlite;

async function load(): Promise<State> {
  const q = async (sql: string) => (await db.query<any>(sql)).rows;
  const rows: Rows = {
    meta: (await q("select * from mock_meta where id = 1"))[0],
    lot: (await q("select * from mock_lot where id = 1"))[0],
    teams: await q("select * from mock_teams"),
    players: await q("select * from mock_players"),
    sales: await q("select * from mock_sales"),
    log: await q("select * from mock_log"),
  };
  return rowsToState(rows);
}
async function commit(before: State, action: Action, now: number) {
  const after = apply(before, action, now, () => 0);
  await db.query("select mock_apply($1, $2::jsonb)", [before.revision, JSON.stringify(stateToOps(before, after))]);
  return after;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(schema);
  await db.exec(schema); // re-running the script must be safe
});

test("every action round-trips through mock_apply exactly", async () => {
  const steps: Action[] = [
    { type: "teams.loadPreset", teams: preset.teams },
    { type: "players.import", mode: "replace", players: preset.players },
    { type: "settings.update", settings: { title: "Test Auction", watermark: "@me" } },
    { type: "team.upsert", team: { id: "mi", name: "Mumbai Indians", short: "MI", color: "#004ba0", owner: "Rishi", purse: 3260 } },
    { type: "phase", to: "live" },
    { type: "lot.open", next: true },
    { type: "bid", team: "mi", expect: 0 },
    { type: "bid", team: "csk", raise: 10 },
    { type: "bid.undo" },
    { type: "bid", team: "lsg" },
    { type: "call", value: "once" },
    { type: "lot.sold" },
    { type: "lot.open", next: true },
    { type: "lot.unsold" },
    { type: "lot.random", pool: "unsold" },
    { type: "bid", team: "rr" },
    { type: "lot.sold" },
    { type: "player.upsert", player: { name: "New Guy", country: "India", base: 30 } },
    { type: "player.remove", id: "new-guy" },
  ];
  let s = await load();
  let now = 1_800_000_000_000;
  for (const step of steps) {
    s = await commit(s, step, now++);
    const back = await load();
    expect(back, `after ${step.type}`).toEqual(s);
  }
  // corrections
  const [first] = s.sales;
  s = await commit(s, { type: "sale.edit", id: first.id, team: "kkr", price: 250 }, now++);
  expect(await load()).toEqual(s);
  expect(teamStats(s, "kkr")!.spent).toBe(250);
  s = await commit(s, { type: "sale.revert", id: first.id }, now++);
  expect(await load()).toEqual(s);
  s = await commit(s, { type: "auction.reset" }, now++);
  const back = await load();
  expect(back).toEqual(s);
  expect(back.sales).toHaveLength(0);
  expect(back.players).toHaveLength(282);
  expect(back.teams.find((t) => t.id === "rcb")!.retained).toHaveLength(20);
});

test("a write based on an old revision is rejected (two admins at once)", async () => {
  const s = await load();
  const a = apply(s, { type: "phase", to: "live" }, 1);
  const b = apply(s, { type: "settings.update", settings: { subtitle: "x" } }, 1);
  await db.query("select mock_apply($1, $2::jsonb)", [s.revision, JSON.stringify(stateToOps(s, a))]);
  await expect(db.query("select mock_apply($1, $2::jsonb)", [s.revision, JSON.stringify(stateToOps(s, b))])).rejects.toThrow(/stale revision/);
  expect((await load()).phase).toBe("live");
});

test("only changed rows are written for a bid", async () => {
  let s = await load();
  s = await commit(s, { type: "lot.open", next: true }, 5);
  const after = apply(s, { type: "bid", team: "dc" }, 6);
  const ops = stateToOps(s, after);
  expect(ops.lot?.leader).toBe("dc");
  expect(ops.players_upsert).toHaveLength(0);
  expect(ops.teams_upsert).toHaveLength(0);
  expect(ops.sales_upsert).toHaveLength(0);
  expect(JSON.stringify(ops).length).toBeLessThan(2000);
});

test("seed.sql loads the verified preset into a fresh database, once", async () => {
  const { stateFromPreset } = await import("../lib/engine");
  const fresh = new PGlite();
  await fresh.exec(schema);
  const seed = readFileSync(new URL("../supabase/seed.sql", import.meta.url), "utf8");
  await fresh.exec(seed);
  await fresh.exec(seed); // second run must be a no-op
  const prev = db;
  db = fresh;
  try {
    const s = await load();
    const want = stateFromPreset(preset);
    expect(s.revision).toBe(1);
    expect(s.teams).toEqual(want.teams);
    expect(s.players).toEqual(want.players);
    expect(s.players).toHaveLength(282);
    expect(s.teams.reduce((n, t) => n + t.retained.length, 0)).toBe(182);
  } finally {
    db = prev;
  }
});

test("grants: anon reads only, service_role reads and writes (new Supabase projects grant nothing by default)", async () => {
  const pg = new PGlite();
  await pg.exec("create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;");
  await pg.exec(schema);
  const as = async (role: string, sql: string) => {
    await pg.exec(`set role ${role}`);
    try {
      await pg.query(sql);
      return "ok";
    } catch (e) {
      return (e as Error).message;
    } finally {
      await pg.exec("reset role");
    }
  };
  for (const t of ["mock_meta", "mock_lot", "mock_teams", "mock_players", "mock_sales", "mock_log"]) {
    expect(await as("anon", `select * from ${t}`)).toBe("ok");
    expect(await as("service_role", `select * from ${t}`)).toBe("ok");
  }
  expect(await as("anon", "update mock_meta set phase = 'live'")).toMatch(/permission denied/);
  // members hold PIN hashes: server only
  expect(await as("anon", "select * from mock_members")).toMatch(/permission denied/);
  expect(await as("authenticated", "select * from mock_members")).toMatch(/permission denied/);
  expect(await as("anon", "select mock_member_login('x', 'y')")).toMatch(/permission denied/);
  expect(await as("service_role", "select * from mock_members")).toBe("ok");
  expect(await as("service_role", "select mock_member_login('x', 'y')")).toBe("ok");
  expect(await as("anon", `select mock_apply(0, '{}'::jsonb)`)).toMatch(/permission denied/);
  const ops = stateToOps(await load(), { ...(await load()), revision: 1 });
  // service_role may call mock_apply (fails only on our own revision check here, not on permissions)
  expect(await as("service_role", `select mock_apply(0, '${JSON.stringify(ops)}'::jsonb)`)).not.toMatch(/permission denied/);
});

test("members: at most 4 per team, unique names, PIN lockout after 5 misses, removed with their team", async () => {
  const pg = new PGlite();
  await pg.exec(schema);
  await pg.exec(`insert into mock_teams (id, short, name, color, purse) values ('csk', 'CSK', 'Chennai', '#ff0', 100), ('mi', 'MI', 'Mumbai', '#00f', 100)`);
  const add = (id: string, team: string, name: string) =>
    pg.query("insert into mock_members (id, team_id, name, pin_hash, link_hash) values ($1, $2, $3, $4, $5)", [id, team, name, `pin-${id}`, `link-${id}`]);
  for (const n of ["a", "b", "c", "d"]) await add(n, "csk", n.toUpperCase());
  await expect(add("e", "csk", "E")).rejects.toThrow(/already has 4 members/);
  await add("e", "mi", "E");
  await expect(add("f", "mi", "e")).rejects.toThrow(/duplicate|unique/);
  await expect(add("g", "nope", "G")).rejects.toThrow(/foreign key/);

  const login = async (id: string, hash: string) => (await pg.query<{ r: any }>("select mock_member_login($1, $2) as r", [id, hash])).rows[0].r;
  expect(await login("a", "pin-a")).toMatchObject({ ok: true, team: "csk", name: "A", version: 1 });
  expect(await login("zz", "pin-a")).toMatchObject({ ok: false, reason: "unknown" });
  expect(await login("a", "pin-b")).toMatchObject({ ok: false, reason: "wrong", left: 4 });
  expect(await login("a", "pin-b")).toMatchObject({ ok: false, reason: "wrong", left: 3 });
  // a correct PIN resets the counter
  expect(await login("a", "pin-a")).toMatchObject({ ok: true });
  for (let left = 4; left >= 1; left--) expect(await login("a", "bad")).toMatchObject({ reason: "wrong", left });
  expect(await login("a", "bad")).toMatchObject({ ok: false, reason: "locked" });
  // locked: even the right PIN is refused until the lock ends
  expect(await login("a", "pin-a")).toMatchObject({ ok: false, reason: "locked" });
  await pg.exec("update mock_members set locked_until = now() - interval '1 second' where id = 'a'");
  expect(await login("a", "pin-a")).toMatchObject({ ok: true });

  await pg.exec("delete from mock_teams where id = 'csk'");
  expect((await pg.query("select id from mock_members")).rows).toEqual([{ id: "e" }]);
});
