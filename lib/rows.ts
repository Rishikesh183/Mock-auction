// Mapping between database rows (snake_case, one table per collection) and the
// in-memory auction State used by the rules engine and the UI.
import { DEFAULT_SETTINGS, type AuctionEvent, type Lot, type Phase, type Player, type Sale, type State, type Team, type LogEntry, type Retained, type Bid } from "./engine";

export interface MetaRow {
  id: number;
  revision: number;
  phase: Phase;
  settings: Record<string, unknown> | null;
  last_event: AuctionEvent | null;
}
export interface LotRow {
  id: number;
  rev: number;
  player_id: string | null;
  bid: number;
  leader: string | null;
  history: Bid[];
  call: "once" | "twice" | null;
  opened_at: number | string | null;
  /** Added 2026-12-05 (team bidding). Missing on a database that has not re-run schema.sql. */
  dropped?: string[];
}
export interface TeamRow {
  id: string;
  rev: number;
  sort: number;
  short: string;
  name: string;
  color: string;
  owner: string;
  purse: number;
  retained: Retained[];
}
export interface PlayerRow {
  id: string;
  rev: number;
  sort: number;
  sr: number | null;
  name: string;
  country: string;
  role: string;
  overseas: boolean;
  keeper: boolean;
  original_team: string;
  set_label: string;
  base: number;
  capped: string;
  style: string;
  age: number | null;
  status: Player["status"];
}
export interface SaleRow {
  id: string;
  rev: number;
  player_id: string;
  team_id: string;
  price: number;
  at: number | string;
  bids: number;
}
export interface LogRow {
  id: string;
  rev: number;
  at: number | string;
  message: string;
}

export interface Rows {
  meta: MetaRow;
  lot: LotRow;
  teams: TeamRow[];
  players: PlayerRow[];
  sales: SaleRow[];
  log: LogRow[];
}

// bigint columns come back from PostgREST as numbers, from some drivers as strings.
const num = (v: number | string | null) => (v == null ? null : Number(v));

export const teamFromRow = (r: TeamRow): Team => ({
  id: r.id, short: r.short, name: r.name, color: r.color, owner: r.owner, purse: r.purse, retained: r.retained ?? [],
});
export const playerFromRow = (r: PlayerRow): Player => ({
  id: r.id, sr: r.sr, name: r.name, country: r.country, role: r.role, overseas: r.overseas, keeper: r.keeper,
  originalTeam: r.original_team, set: r.set_label, base: r.base, capped: r.capped, style: r.style, age: r.age, status: r.status,
});
export const saleFromRow = (r: SaleRow): Sale => ({
  id: r.id, playerId: r.player_id, team: r.team_id, price: r.price, at: num(r.at)!, bids: r.bids,
});
export const logFromRow = (r: LogRow): LogEntry => ({ id: r.id, at: num(r.at)!, message: r.message });
export const lotFromRow = (r: LotRow | null): Lot | null =>
  r?.player_id
    ? { playerId: r.player_id, bid: r.bid, leader: r.leader, history: r.history ?? [], call: r.call, openedAt: num(r.opened_at) ?? 0, dropped: r.dropped ?? [] }
    : null;

const bySort = <T extends { sort: number; id: string }>(a: T, b: T) => a.sort - b.sort || a.id.localeCompare(b.id);
const byAt = <T extends { at: number | string; id: string }>(a: T, b: T) => Number(a.at) - Number(b.at) || a.id.localeCompare(b.id);

/** True when the database lacks the latest schema.sql (no mock_lot.dropped column). */
export const rowsOutdated = (rows: Rows) => !!rows.lot && !("dropped" in rows.lot);

export function rowsToState(rows: Rows): State {
  const state: State = {
    revision: rows.meta.revision,
    phase: rows.meta.phase,
    settings: { ...DEFAULT_SETTINGS, ...(rows.meta.settings ?? {}) },
    lastEvent: rows.meta.last_event,
    lot: lotFromRow(rows.lot),
    teams: [...rows.teams].sort(bySort).map(teamFromRow),
    players: [...rows.players].sort(bySort).map(playerFromRow),
    sales: [...rows.sales].sort(byAt).map(saleFromRow),
    log: [...rows.log].sort(byAt).map(logFromRow),
  };
  if (rowsOutdated(rows)) state.outdated = true;
  return state;
}

/**
 * rowsToState for a live page: a Realtime change replaces one row list (one bid only
 * touches the lot row), so lists that did not change keep their converted copy. That
 * keeps a bid from re-sorting 600 players and lets React skip unchanged parts.
 */
export function incrementalRowsToState() {
  const memo = new Map<unknown, unknown>();
  let last = new Map<unknown, unknown>();
  const reuse = <R, T>(rowsList: R, convert: (r: R) => T): T => {
    const hit = last.get(rowsList) as T | undefined;
    const out = hit ?? convert(rowsList);
    memo.set(rowsList, out);
    return out;
  };
  return (rows: Rows): State => {
    memo.clear();
    const state: State = {
      revision: rows.meta.revision,
      phase: rows.meta.phase,
      settings: reuse(rows.meta.settings, (st) => ({ ...DEFAULT_SETTINGS, ...(st ?? {}) })),
      lastEvent: rows.meta.last_event,
      lot: reuse(rows.lot, lotFromRow),
      teams: reuse(rows.teams, (l) => [...l].sort(bySort).map(teamFromRow)),
      players: reuse(rows.players, (l) => [...l].sort(bySort).map(playerFromRow)),
      sales: reuse(rows.sales, (l) => [...l].sort(byAt).map(saleFromRow)),
      log: reuse(rows.log, (l) => [...l].sort(byAt).map(logFromRow)),
    };
    if (rowsOutdated(rows)) state.outdated = true;
    last = new Map(memo);
    return state;
  };
}

const teamRow = (t: Team, sort: number, rev: number): TeamRow => ({
  id: t.id, rev, sort, short: t.short, name: t.name, color: t.color, owner: t.owner, purse: t.purse, retained: t.retained,
});
const playerRow = (p: Player, sort: number, rev: number): PlayerRow => ({
  id: p.id, rev, sort, sr: p.sr, name: p.name, country: p.country, role: p.role, overseas: p.overseas, keeper: p.keeper,
  original_team: p.originalTeam, set_label: p.set, base: p.base, capped: p.capped, style: p.style, age: p.age, status: p.status,
});
const saleRow = (s: Sale, rev: number): SaleRow => ({
  id: s.id, rev, player_id: s.playerId, team_id: s.team, price: s.price, at: s.at, bids: s.bids,
});
const logRow = (l: LogEntry, rev: number): LogRow => ({ id: l.id, rev, at: l.at, message: l.message });
export const lotRow = (lot: Lot | null, rev: number): LotRow => ({
  id: 1, rev,
  player_id: lot?.playerId ?? null,
  bid: lot?.bid ?? 0,
  leader: lot?.leader ?? null,
  history: lot?.history ?? [],
  call: lot?.call ?? null,
  opened_at: lot?.openedAt ?? null,
  dropped: lot?.dropped ?? [],
});

/** Changes to send to mock_apply(): only rows that differ between `before` and `after`. */
export interface Ops {
  meta: { revision: number; phase: Phase; settings: State["settings"]; last_event: AuctionEvent | null };
  lot?: LotRow;
  teams_upsert: TeamRow[];
  teams_delete: string[];
  players_upsert: PlayerRow[];
  players_delete: string[];
  sales_upsert: SaleRow[];
  sales_delete: string[];
  log_upsert: LogRow[];
  log_delete: string[];
}

function diff<T extends { id: string }, R>(before: T[], after: T[], toRow: (x: T, i: number) => R, sortMatters: boolean) {
  const old = new Map(before.map((x, i) => [x.id, { x, i }]));
  const upsert: R[] = [];
  after.forEach((x, i) => {
    const o = old.get(x.id);
    if (!o || JSON.stringify(o.x) !== JSON.stringify(x) || (sortMatters && o.i !== i)) upsert.push(toRow(x, i));
  });
  const keep = new Set(after.map((x) => x.id));
  const del = before.filter((x) => !keep.has(x.id)).map((x) => x.id);
  return { upsert, del };
}

export function stateToOps(before: State, after: State): Ops {
  const rev = after.revision;
  const teams = diff(before.teams, after.teams, (t, i) => teamRow(t, i, rev), true);
  const players = diff(before.players, after.players, (p, i) => playerRow(p, i, rev), true);
  const sales = diff(before.sales, after.sales, (s) => saleRow(s, rev), false);
  const log = diff(before.log, after.log, (l) => logRow(l, rev), false);
  const ops: Ops = {
    meta: { revision: rev, phase: after.phase, settings: after.settings, last_event: after.lastEvent },
    teams_upsert: teams.upsert, teams_delete: teams.del,
    players_upsert: players.upsert, players_delete: players.del,
    sales_upsert: sales.upsert, sales_delete: sales.del,
    log_upsert: log.upsert, log_delete: log.del,
  };
  if (JSON.stringify(before.lot) !== JSON.stringify(after.lot)) ops.lot = lotRow(after.lot, rev);
  return ops;
}

/** Applies one action's changed rows (the Broadcast message mock_apply() sends). */
export function applyOps(rows: Rows, ops: Ops): Rows {
  const next: Rows = {
    ...rows,
    meta: { ...rows.meta, revision: ops.meta.revision, phase: ops.meta.phase, settings: ops.meta.settings as unknown as MetaRow["settings"], last_event: ops.meta.last_event },
  };
  if (ops.lot) next.lot = ops.lot;
  const lists = [
    ["teams", ops.teams_upsert, ops.teams_delete],
    ["players", ops.players_upsert, ops.players_delete],
    ["sales", ops.sales_upsert, ops.sales_delete],
    ["log", ops.log_upsert, ops.log_delete],
  ] as const;
  for (const [key, up, del] of lists) {
    if (!up?.length && !del?.length) continue;
    const map = new Map((rows[key] as { id: string }[]).map((r) => [r.id, r]));
    for (const id of del ?? []) map.delete(id);
    for (const r of up ?? []) map.set(r.id, r);
    (next as unknown as Record<string, unknown>)[key] = [...map.values()];
  }
  return next;
}

