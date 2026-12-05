// @ts-nocheck -- ported from the original plain-JS test suite; assertions check the types at runtime.
import { test } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { apply, stateFromPreset, teamStats, bidAmount, money, maxBid, reserveProblem, AuctionError, type State } from "../lib/engine";

const real = JSON.parse(readFileSync(new URL("../data/preset-ipl-2027.json", import.meta.url)));
// Rules tests use empty squads and ₹120 Cr so numbers stay simple.
const preset = { ...real, teams: real.teams.map((t) => ({ ...t, purse: 12000, retained: [] })) };
const fresh = () => apply(stateFromPreset(preset), { type: "phase", to: "live" }, 1);
const rejects = (fn: () => unknown, re: RegExp) => assert.throws(fn, (e: unknown) => e instanceof AuctionError && re.test(e.message));

test("money formatting", () => {
  assert.equal(money(30), "₹30 L");
  assert.equal(money(100), "₹1 Cr");
  assert.equal(money(125), "₹1.25 Cr");
  assert.equal(money(1850), "₹18.5 Cr");
});

test("open, bid with default/quick/exact, sell", () => {
  let s = fresh();
  s = apply(s, { type: "lot.open", playerId: "ben-stokes" }, 2);
  assert.equal(bidAmount(s), 200); // opens at base
  s = apply(s, { type: "bid", team: "mi", expect: 0 }, 3);
  assert.equal(s.lot.bid, 200);
  s = apply(s, { type: "bid", team: "csk" }, 4); // slab: <5 Cr → +20 L
  assert.equal(s.lot.bid, 220);
  s = apply(s, { type: "bid", team: "mi", raise: 100 }, 5);
  assert.equal(s.lot.bid, 320);
  s = apply(s, { type: "bid", team: "rcb", amount: 500 }, 6);
  assert.equal(s.lot.bid, 500);
  s = apply(s, { type: "lot.sold" }, 7);
  assert.equal(s.lot, null);
  const rcb = teamStats(s, "rcb");
  assert.equal(rcb.count, 1);
  assert.equal(rcb.remaining, 12000 - 500);
  assert.equal(s.players.find((p) => p.id === "ben-stokes").status, "sold");
  assert.equal(s.lastEvent.type, "sold");
});

test("rejections: same leader, stale, below current, over purse, closed lot", () => {
  let s = fresh();
  s = apply(s, { type: "lot.open", playerId: "ben-stokes" }, 2);
  s = apply(s, { type: "bid", team: "mi" }, 3);
  rejects(() => apply(s, { type: "bid", team: "mi" }, 4), /already the highest/);
  rejects(() => apply(s, { type: "bid", team: "csk", expect: 0 }, 4), /already moved/);
  rejects(() => apply(s, { type: "bid", team: "csk", amount: 200 }, 4), /above/);
  rejects(() => apply(s, { type: "bid", team: "csk", amount: 99999, force: true }, 4), /only/);
  rejects(() => apply(s, { type: "lot.unsold" }, 4), /bids/);
  rejects(() => apply(s, { type: "lot.open", playerId: "khilan-patel" }, 4), /Close/);
});

test("reserve rule is soft (needs force), squad cap and overseas cap are hard", () => {
  let s = fresh();
  s = apply(s, { type: "settings.update", settings: { minSquad: 5, maxSquad: 6, maxOverseas: 1 } }, 2);
  s = apply(s, { type: "lot.open", playerId: "rahul-tripathi" }, 3);
  // 12000 - 11900 = 100 left; needs 4 more × 30 = 120 → soft block
  assert.throws(() => apply(s, { type: "bid", team: "mi", amount: 11900 }, 4), (e) => e.code === "reserve" && e.status === 422);
  s = apply(s, { type: "bid", team: "mi", amount: 11900, force: true }, 4);
  s = apply(s, { type: "lot.sold" }, 5);
  // overseas cap
  const os = s.players.filter((p) => p.overseas);
  s = apply(s, { type: "lot.open", playerId: os[0].id }, 6);
  s = apply(s, { type: "bid", team: "csk" }, 7);
  s = apply(s, { type: "lot.sold" }, 8);
  s = apply(s, { type: "lot.open", playerId: os[1].id }, 9);
  rejects(() => apply(s, { type: "bid", team: "csk" }, 10), /overseas/);
});

test("undo bid, unsold, withdraw, random, revert and edit sale", () => {
  let s = fresh();
  s = apply(s, { type: "lot.open", playerId: "khilan-patel" }, 2);
  s = apply(s, { type: "bid", team: "mi" }, 3);
  s = apply(s, { type: "bid", team: "csk" }, 4);
  s = apply(s, { type: "bid.undo" }, 5);
  assert.equal(s.lot.leader, "mi");
  s = apply(s, { type: "bid.undo" }, 6);
  assert.equal(s.lot.bid, 0);
  s = apply(s, { type: "lot.unsold" }, 7);
  assert.equal(s.players.find((p) => p.id === "khilan-patel").status, "unsold");
  s = apply(s, { type: "lot.random", pool: "unsold" }, 8, () => 0);
  assert.equal(s.lot.playerId, "khilan-patel");
  s = apply(s, { type: "bid", team: "gt" }, 9);
  s = apply(s, { type: "lot.sold" }, 10);
  const sale = s.sales[0];
  s = apply(s, { type: "sale.edit", id: sale.id, team: "kkr", price: 75 }, 11);
  assert.equal(teamStats(s, "kkr").spent, 75);
  assert.equal(teamStats(s, "gt").count, 0);
  s = apply(s, { type: "sale.revert", id: sale.id }, 12);
  assert.equal(s.sales.length, 0);
  assert.equal(s.players.find((p) => p.id === "khilan-patel").status, "available");
});

test("fixed increment mode and settings validation", () => {
  let s = apply(fresh(), { type: "settings.update", settings: { incrementMode: "fixed", fixedIncrement: 25 } }, 2);
  s = apply(s, { type: "lot.open", playerId: "khilan-patel" }, 3);
  s = apply(s, { type: "bid", team: "mi" }, 4);
  s = apply(s, { type: "bid", team: "csk" }, 5);
  assert.equal(s.lot.bid, 55);
  rejects(() => apply(s, { type: "settings.update", settings: { minSquad: 30, maxSquad: 20 } }, 6), /Minimum squad/);
});

test("teams and players management + CSV-style import", () => {
  let s = stateFromPreset(preset);
  s = apply(s, { type: "team.upsert", team: { name: "Sunriser XI", short: "sxi", color: "#ff6600", owner: "Rishi", purse: 10000 } }, 1);
  const t = s.teams.at(-1);
  assert.equal(t.short, "SXI");
  rejects(() => apply(s, { type: "team.upsert", team: { name: "Dup", short: "SXI", color: "#000000" } }, 2), /already used/);
  s = apply(s, { type: "players.import", mode: "replace", players: [{ name: "A One", base: 50 }, { name: "B Two", country: "England", overseas: true, base: 100 }, { name: "a one", base: 30 }] }, 2);
  assert.equal(s.players.length, 2); // duplicate skipped
  rejects(() => apply(s, { type: "players.import", players: [{ name: "", base: 5 }] }, 3), /Row 1/);
  s = apply(s, { type: "team.remove", id: t.id }, 4);
  assert.equal(s.teams.length, 10);
});

test("retained squads count toward squad size and overseas, not the auction purse", () => {
  let s = apply(stateFromPreset(real), { type: "phase", to: "live" }, 1);
  const rcb = teamStats(s, "rcb");
  assert.equal(rcb.retainedCount, 20);
  assert.equal(rcb.overseas, 7);
  assert.equal(rcb.remaining, 1415);
  assert.equal(rcb.spent, 0);
  const os = s.players.filter((p) => p.overseas && p.base <= 100);
  s = apply(s, { type: "lot.open", playerId: os[0].id }, 2);
  s = apply(s, { type: "bid", team: "rcb" }, 3);
  s = apply(s, { type: "lot.sold" }, 4);
  assert.equal(teamStats(s, "rcb").overseas, 8);
  s = apply(s, { type: "lot.open", playerId: os[1].id }, 5);
  assert.throws(() => apply(s, { type: "bid", team: "rcb" }, 6), /overseas/);
  // GT: 22 retained, max 25 → 3 more
  assert.equal(teamStats(s, "gt").count, 22);
  // retained players survive a reset
  s = apply(s, { type: "auction.reset" }, 7);
  assert.equal(teamStats(s, "rcb").retainedCount, 20);
});

test("2027 preset matches the verified auction list and tracker purses", () => {
  const list = JSON.parse(readFileSync(new URL("../data/source/auction-list-2027.json", import.meta.url))).players;
  const tracker = JSON.parse(readFileSync(new URL("../data/source/tracker-squads.json", import.meta.url)));
  assert.equal(list.length, 282);
  assert.equal(real.players.length, 282);
  list.forEach((src, i) => {
    const p = real.players[i];
    assert.equal(p.sr, i + 1);
    assert.equal(p.name, src.name);
    assert.equal(p.base, src.reserve, src.name);
    assert.equal(p.country, src.country);
    assert.equal(p.overseas, src.country !== "India", src.name);
    assert.equal(p.keeper, src.specialism === "WICKETKEEPER", src.name);
    assert.equal(p.capped, src.status);
    assert.equal(p.originalTeam, src.team2026 ?? "");
  });
  assert.equal(new Set(real.players.map((p) => p.id)).size, 282, "unique ids");
  for (const t of real.teams) {
    const tr = tracker.teams.find((x) => x.team_code === t.code);
    // PBKS released Marco Jansen (₹7 Cr) after the tracker snapshot: purse 18.6 → 25.6 Cr.
    const refund = t.code === "PBKS" ? 700 : 0;
    assert.equal(t.purse, Math.round(tr.purse * 100) + refund, t.code);
    const want = tracker.players.filter((p) => p.team === t.code && p.status === "retained" && p.name !== "Himmat Singh");
    assert.deepEqual(t.retained.map((r) => r.name).sort(), want.map((p) => p.name).sort(), t.code);
  }
  // Every loaded player passes the engine's own validation.
  const s = stateFromPreset(real);
  assert.equal(s.players.length, 282);
  assert.equal(s.players.find((p) => p.id === "himmat-singh")?.originalTeam, "LSG");
});

test("reset keeps teams/players, clears sales", () => {
  let s = fresh();
  s = apply(s, { type: "lot.open", playerId: "khilan-patel" }, 2);
  s = apply(s, { type: "bid", team: "mi" }, 3);
  s = apply(s, { type: "lot.sold" }, 4);
  s = apply(s, { type: "auction.reset" }, 5);
  assert.equal(s.sales.length, 0);
  assert.equal(s.phase, "setup");
  assert.ok(s.players.every((p) => p.status === "available"));
  assert.ok(s.revision > 0);
});

test("maxBid: purse left minus reserve for the open slots, 0 when the squad is full", () => {
  let s = fresh();
  // empty squad, ₹120 Cr, min 18 → after this buy 17 slots × 30 L must stay in reserve
  assert.equal(maxBid(s, "mi"), 12000 - 17 * 30);
  // maxBid is exactly the edge of the reserve rule
  assert.equal(reserveProblem(s, "mi", maxBid(s, "mi")), null);
  assert.ok(reserveProblem(s, "mi", maxBid(s, "mi") + 5));
  s = apply(s, { type: "settings.update", settings: { enforceReserve: false } }, 2);
  assert.equal(maxBid(s, "mi"), 12000);
  const full = { ...s, teams: s.teams.map((t) => (t.id === "mi" ? { ...t, retained: Array.from({ length: 25 }, (_, i) => ({ name: `P${i}`, price: 30, country: "India", overseas: false, keeper: false, traded: false })) } : t)) };
  assert.equal(maxBid(full, "mi"), 0);
  assert.equal(maxBid(s, "nope"), 0);
});

test("unsold players can go back to the pool, one or all", () => {
  let s = fresh();
  for (const id of ["ben-stokes", "rachin-ravindra"]) {
    s = apply(s, { type: "lot.open", playerId: id }, 2);
    s = apply(s, { type: "lot.unsold" }, 3);
  }
  s = apply(s, { type: "player.status", id: "ben-stokes", status: "available" }, 4);
  assert.equal(s.players.find((p) => p.id === "ben-stokes").status, "available");
  assert.match(s.log.at(-1).message, /Unsold reverted: Ben Stokes/);
  s = apply(s, { type: "unsold.toPool" }, 5);
  assert.equal(s.players.filter((p) => p.status === "unsold").length, 0);
  rejects(() => apply(s, { type: "unsold.toPool" }, 6), /No unsold/);
});

test("team crew names: captain first, at most 4, no commas", async () => {
  const { crewOf } = await import("../lib/engine");
  let s = fresh();
  s = apply(s, { type: "team.crew", id: "csk", names: [" Rishi ", "Ankit", "", "Sai"] }, 2);
  assert.equal(s.teams.find((t) => t.id === "csk").owner, "Rishi, Ankit, Sai");
  assert.deepEqual(crewOf(s.teams.find((t) => t.id === "csk")), ["Rishi", "Ankit", "Sai"]);
  rejects(() => apply(s, { type: "team.crew", id: "csk", names: ["a", "b", "c", "d", "e"] }, 3), /At most 4/);
  rejects(() => apply(s, { type: "team.crew", id: "csk", names: ["a,b"] }, 3), /commas/);
  rejects(() => apply(s, { type: "team.crew", id: "csk", names: ["x".repeat(25)] }, 3), /at most 24/);
  rejects(() => apply(s, { type: "team.crew", id: "nope", names: [] }, 3), /Team not found/);
});

test("zip: valid stored archive (CRC and offsets)", async () => {
  const { zip, crc32 } = await import("../lib/zip");
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926); // standard check value
  const a = new TextEncoder().encode("hello");
  const out = zip([{ name: "a.txt", data: a }, { name: "b.txt", data: new Uint8Array([1, 2, 3]) }]);
  const v = new DataView(out.buffer);
  assert.equal(v.getUint32(0, true), 0x04034b50);
  const end = out.length - 22;
  assert.equal(v.getUint32(end, true), 0x06054b50);
  assert.equal(v.getUint16(end + 10, true), 2); // two files
  const cdOffset = v.getUint32(end + 16, true);
  assert.equal(v.getUint32(cdOffset, true), 0x02014b50);
});

test("incremental state: unchanged lists are reused between updates", async () => {
  const { incrementalRowsToState } = await import("../lib/rows");
  const toState = incrementalRowsToState();
  const rows = {
    meta: { id: 1, revision: 1, phase: "live", settings: null, last_event: null },
    lot: { id: 1, rev: 1, player_id: null, bid: 0, leader: null, history: [], call: null, opened_at: null },
    teams: [{ id: "t", rev: 1, sort: 0, short: "T", name: "T", color: "#ffffff", owner: "", purse: 100, retained: [] }],
    players: [{ id: "p", rev: 1, sort: 0, sr: 1, name: "P", country: "", role: "", overseas: false, keeper: false, original_team: "", set_label: "", base: 20, capped: "", style: "", age: null, status: "available" }],
    sales: [],
    log: [],
  };
  const a = toState(rows);
  const b = toState({ ...rows, meta: { ...rows.meta, revision: 2 }, lot: { ...rows.lot, rev: 2, player_id: "p" } });
  assert.equal(b.players, a.players); // same array: React can skip the player list
  assert.equal(b.teams, a.teams);
  assert.notEqual(b.lot, a.lot);
  assert.equal(b.lot.playerId, "p");
});
