// Auction rules. Pure module: runs on the server (authoritative, inside the admin
// API) and in the browser (to preview next bids and disable impossible buttons).
// All money is integer lakhs (100 L = 1 Cr).

export type Phase = "setup" | "live" | "paused" | "done";
export type PlayerStatus = "available" | "sold" | "unsold";

export interface Settings {
  title: string;
  subtitle: string;
  purse: number;
  minSquad: number;
  maxSquad: number;
  maxOverseas: number;
  incrementMode: "slab" | "fixed";
  fixedIncrement: number;
  quickIncrements: number[];
  enforceReserve: boolean;
  reservePerSlot: number;
  /** Team members can bid (next increment only) and drop out from /my. */
  teamBidding: boolean;
  /** Only two teams contest a player at a time; a third joins when one drops out. */
  twoTeamRule: boolean;
  /** A team that dropped out may come back in when the contest has a free place. */
  rejoin: boolean;
  /** How public viewers get updates: "live" (Realtime) or "poll" (every few seconds, saves Realtime quota). */
  viewerUpdates: "live" | "poll";
}

export interface Retained {
  name: string;
  price: number;
  country: string;
  overseas: boolean;
  keeper: boolean;
  traded: boolean;
}

export interface Team {
  id: string;
  short: string;
  name: string;
  color: string;
  owner: string;
  purse: number;
  retained: Retained[];
}

export interface Player {
  id: string;
  sr: number | null;
  name: string;
  country: string;
  role: string;
  overseas: boolean;
  keeper: boolean;
  originalTeam: string;
  set: string;
  base: number;
  capped: string;
  style: string;
  age: number | null;
  status: PlayerStatus;
}

export interface Bid {
  team: string;
  amount: number;
  at: number;
  /** Set when a team member bid from the site: their name. */
  by?: string;
  /** Drop-out list before this bid, when the bid changed it (so undo can put it back). */
  was?: string[];
}

export interface Lot {
  playerId: string;
  bid: number;
  leader: string | null;
  history: Bid[];
  call: "once" | "twice" | null;
  openedAt: number;
  /** Teams that dropped out of this player. */
  dropped: string[];
}

export interface Sale {
  id: string;
  playerId: string;
  team: string;
  price: number;
  at: number;
  bids: number;
}

export interface LogEntry {
  id: string;
  at: number;
  message: string;
}

export interface AuctionEvent {
  id: number;
  type: string;
  at: number;
  playerId?: string;
  team?: string;
  price?: number;
  amount?: number;
  value?: string | null;
  phase?: Phase;
}

export interface State {
  revision: number;
  phase: Phase;
  settings: Settings;
  teams: Team[];
  players: Player[];
  lot: Lot | null;
  sales: Sale[];
  log: LogEntry[];
  lastEvent: AuctionEvent | null;
  /** Set when the database is missing the latest supabase/schema.sql (read side only). */
  outdated?: true;
}

export interface PresetTeam {
  code: string;
  name: string;
  color: string;
  purse?: number;
  retained?: Partial<Retained>[];
}

/** Admin actions accepted by apply(). Fields are validated at runtime. */
export type Action = { type: string; [key: string]: unknown };

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  title: "IPL 2027 Mock Auction",
  subtitle: "Live",
  purse: 12000,
  minSquad: 18,
  maxSquad: 25,
  maxOverseas: 8,
  incrementMode: "slab",
  fixedIncrement: 10,
  quickIncrements: [5, 10, 20, 25, 50, 100],
  enforceReserve: true,
  reservePerSlot: 30,
  teamBidding: true,
  twoTeamRule: true,
  rejoin: false,
  viewerUpdates: "live",
}) as Settings;

/** Team owner field: the team's crew, "Captain, Name, Name, Name" (captain first). */
export const CREW_MAX = 4;
export const CREW_NAME_MAX = 24;
const OWNER_MAX = CREW_MAX * (CREW_NAME_MAX + 2);
export const crewOf = (t: Pick<Team, "owner"> | undefined) =>
  (t?.owner ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, CREW_MAX);

export class AuctionError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 409, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
function fail(cond: unknown, message: string, status?: number, code?: string): void {
  if (cond) throw new AuctionError(message, status, code);
}

export function money(lakhs: number | null | undefined): string {
  if (lakhs == null || !Number.isFinite(lakhs)) return "—";
  const sign = lakhs < 0 ? "-" : "";
  const v = Math.abs(lakhs);
  if (v >= 100) return `${sign}₹${(v / 100).toFixed(2).replace(/\.?0+$/, "")} Cr`;
  return `${sign}₹${v} L`;
}

export const slabIncrement = (bid: number) => (bid < 100 ? 5 : bid < 200 ? 10 : bid < 500 ? 20 : 25);
export const increment = (settings: Settings, bid: number) =>
  settings.incrementMode === "fixed" ? settings.fixedIncrement : slabIncrement(bid);

export const playerById = (state: Pick<State, "players">, id: string | null | undefined) =>
  state.players.find((p) => p.id === id);
export const teamById = (state: Pick<State, "teams">, id: string | null | undefined) =>
  state.teams.find((t) => t.id === id);

/** Amount a bid would be for a given raise (null raise = default increment). */
export function bidAmount(state: State, raise: number | null = null): number | null {
  const lot = state.lot;
  if (!lot) return null;
  if (!lot.bid) return playerById(state, lot.playerId)?.base ?? null;
  return lot.bid + (raise ?? increment(state.settings, lot.bid));
}

export interface SquadEntry {
  id: string;
  playerId: string | null;
  price: number;
  retained: boolean;
  traded: boolean;
  player: Partial<Player> & { name: string; overseas: boolean; keeper: boolean; country: string };
}

export interface TeamStats extends Team {
  squad: SquadEntry[];
  bought: number;
  retainedCount: number;
  spent: number;
  remaining: number;
  count: number;
  overseas: number;
  keepers: number;
}

export function teamStats(state: Pick<State, "teams" | "players" | "sales">, id: string | null | undefined): TeamStats | null {
  const team = teamById(state, id);
  if (!team) return null;
  const bought: SquadEntry[] = state.sales
    .filter((s) => s.team === team.id)
    .map((s) => {
      const p = playerById(state, s.playerId);
      return {
        id: s.id,
        playerId: s.playerId,
        price: s.price,
        retained: false,
        traded: false,
        player: p ?? { name: s.playerId, overseas: false, keeper: false, country: "" },
      };
    });
  // Retained players fill squad slots and overseas places, but were paid for
  // before the auction: `purse` is the money the team brings to the auction.
  const retained: SquadEntry[] = (team.retained ?? []).map((r, i) => ({
    id: `r${i}`,
    playerId: null,
    price: r.price,
    retained: true,
    traded: !!r.traded,
    player: r,
  }));
  const squad = [...bought, ...retained].sort((a, b) => b.price - a.price);
  const spent = bought.reduce((n, s) => n + s.price, 0);
  return {
    ...team,
    squad,
    bought: bought.length,
    retainedCount: retained.length,
    spent,
    remaining: team.purse - spent,
    count: squad.length,
    overseas: squad.filter((s) => s.player.overseas).length,
    keepers: squad.filter((s) => s.player.keeper).length,
  };
}

/** Hard limit that can never be overridden. */
export function hardProblem(state: State, teamId: string, amount: number, playerId = state.lot?.playerId): string | null {
  const t = teamStats(state, teamId);
  if (!t) return "Unknown team.";
  const p = playerById(state, playerId);
  if (t.count >= state.settings.maxSquad) return `${t.short} squad is full (${t.count}).`;
  if (p?.overseas && t.overseas >= state.settings.maxOverseas) return `${t.short} already has ${t.overseas} overseas players.`;
  if (amount > t.remaining) return `${t.short} has only ${money(t.remaining)} left.`;
  return null;
}

/** Soft limit: keep enough purse to complete the minimum squad. Admin may force past it. */
export function reserveProblem(state: State, teamId: string, amount: number): string | null {
  if (!state.settings.enforceReserve) return null;
  const t = teamStats(state, teamId);
  if (!t) return null;
  const slots = Math.max(0, state.settings.minSquad - (t.count + 1));
  const reserve = slots * state.settings.reservePerSlot;
  if (t.remaining - amount < reserve) return `${t.short} must keep ${money(reserve)} for ${slots} more player${slots === 1 ? "" : "s"}.`;
  return null;
}

/**
 * The most a team can bid right now without breaking a rule: purse left minus the
 * reserve it must keep for the slots still needed to reach the minimum squad
 * (when the reserve is enforced). 0 when the squad is full.
 */
export function maxBid(state: Pick<State, "teams" | "players" | "sales" | "settings">, teamId: string): number {
  const t = teamStats(state, teamId);
  if (!t || t.count >= state.settings.maxSquad) return 0;
  if (!state.settings.enforceReserve) return Math.max(0, t.remaining);
  const slots = Math.max(0, state.settings.minSquad - (t.count + 1));
  return Math.max(0, t.remaining - slots * state.settings.reservePerSlot);
}

/** Money a team has on hold: its bid on the player on the block while it leads (lost again if outbid). */
export const onHold = (state: Pick<State, "lot">, teamId: string) => (state.lot?.leader === teamId ? state.lot.bid : 0);

/**
 * How high a team may go on the player on the block, and why. 0 when it can't bid at all
 * (squad full, overseas places full for an overseas player). Otherwise purse left minus
 * the minimum price (reservePerSlot) for every place still needed to reach minSquad after
 * this player: ₹6 Cr with 16 players and minSquad 18 → ₹5.7 Cr; with 15 players → ₹5.4 Cr.
 */
export function bidLimit(state: Pick<State, "teams" | "players" | "sales" | "settings" | "lot">, teamId: string): { max: number; reason: string } {
  const t = teamStats(state, teamId);
  if (!t) return { max: 0, reason: "Unknown team." };
  const set = state.settings;
  if (t.count >= set.maxSquad) return { max: 0, reason: `Squad full (${t.count}/${set.maxSquad}).` };
  const p = playerById(state, state.lot?.playerId);
  if (p?.overseas && t.overseas >= set.maxOverseas) return { max: 0, reason: `Overseas places full (${t.overseas}/${set.maxOverseas}).` };
  const max = maxBid(state, teamId);
  const slots = Math.max(0, set.minSquad - (t.count + 1));
  if (!set.enforceReserve) return { max, reason: "Your whole purse (no reserve rule)." };
  if (!slots)
    return { max, reason: t.count >= set.minSquad ? `Your whole purse: you already have ${t.count} players (minimum ${set.minSquad}).` : `Your whole purse: this player makes ${set.minSquad}.` };
  return { max, reason: `Purse ${money(t.remaining)} minus ${money(slots * set.reservePerSlot)} kept for ${slots} more player${slots === 1 ? "" : "s"} (${money(set.reservePerSlot)} each) to reach ${set.minSquad}.` };
}

/**
 * The two teams contesting the player: the leader, and the latest other bidder that
 * has not dropped out. While both are set, no third team may bid (two-team rule).
 */
export function contest(lot: Lot | null): { leader: string | null; challenger: string | null } {
  if (!lot) return { leader: null, challenger: null };
  const out = new Set(lot.dropped ?? []);
  for (let i = lot.history.length - 1; i >= 0; i--) {
    const t = lot.history[i].team;
    if (t !== lot.leader && !out.has(t)) return { leader: lot.leader, challenger: t };
  }
  return { leader: lot.leader, challenger: null };
}

/** Why a team may not enter the bidding right now (dropped out / two teams already at it), or null. */
export function entryProblem(state: Pick<State, "lot" | "teams" | "settings">, teamId: string): string | null {
  const lot = state.lot;
  if (!lot || lot.leader === teamId) return null;
  const code = (id: string | null) => teamById(state, id)?.short ?? id ?? "";
  if ((lot.dropped ?? []).includes(teamId) && !state.settings.rejoin) return `${code(teamId)} dropped out of this player.`;
  if (!state.settings.twoTeamRule) return null;
  const { leader, challenger } = contest(lot);
  if (leader && challenger && teamId !== challenger) return `${code(leader)} and ${code(challenger)} are bidding. Wait until one drops out.`;
  return null;
}

export function emptyState(): State {
  return {
    revision: 0,
    phase: "setup",
    settings: { ...DEFAULT_SETTINGS },
    teams: [],
    players: [],
    lot: null,
    sales: [],
    log: [],
    lastEvent: null,
  };
}

// ---------- validation helpers ----------
const CONTROL = /[\u0000-\u001f\u007f]/;
function text(value: unknown, label: string, max = 40, required = true): string {
  if (value == null || value === "") {
    fail(required, `${label} is required.`, 400);
    return "";
  }
  fail(typeof value !== "string" || CONTROL.test(value), `${label} is invalid.`, 400);
  const v = (value as string).trim();
  fail(required && !v, `${label} is required.`, 400);
  fail(v.length > max, `${label} must be at most ${max} characters.`, 400);
  return v;
}
function lakhs(v: unknown, label: string, min = 1): number {
  fail(!Number.isSafeInteger(v) || (v as number) < min || (v as number) > 1_000_000, `${label} must be a whole number of lakhs ≥ ${min}.`, 400);
  return v as number;
}
const optNum = (v: unknown, label: string) => (v == null || v === "" ? null : lakhs(v, label, 0));
export const slug = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "x";
function uniqueId(base: string, taken: Set<string>) {
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  return id;
}

export function cleanRetained(r: Partial<Retained>): Retained {
  return {
    name: text(r.name, "Retained player name", 60),
    price: lakhs(r.price, "Retained price", 0),
    country: text(r.country ?? "", "Country", 30, false) || "India",
    overseas: !!r.overseas,
    keeper: !!r.keeper,
    traded: !!r.traded,
  };
}

export function cleanPlayer(p: Record<string, unknown>, existingIds = new Set<string>()): Player {
  const name = text(p.name, "Player name", 60);
  const id =
    typeof p.id === "string" && /^[a-z0-9-]{1,60}$/.test(p.id) && !existingIds.has(p.id) ? p.id : uniqueId(slug(name), existingIds);
  return {
    id,
    sr: optNum(p.sr, "List number"),
    name,
    country: text(p.country ?? "", "Country", 30, false) || "India",
    role: text(p.role ?? "", "Role", 30, false),
    overseas: !!p.overseas,
    keeper: !!p.keeper,
    originalTeam: text(p.originalTeam ?? "", "Previous team", 12, false),
    set: text(p.set ?? "", "Set", 30, false),
    base: lakhs(p.base, "Base price"),
    capped: ["Capped", "Uncapped", "Associate"].includes(p.capped as string) ? (p.capped as string) : "",
    style: text(p.style ?? "", "Playing style", 60, false),
    age: optNum(p.age, "Age"),
    status: "available",
  };
}

export function presetTeams(teams: PresetTeam[], settings: Settings = DEFAULT_SETTINGS): Team[] {
  return teams.map((t) => ({
    id: t.code.toLowerCase(),
    short: t.code,
    name: t.name,
    color: t.color,
    owner: "",
    purse: t.purse ?? settings.purse,
    retained: (t.retained ?? []).map(cleanRetained),
  }));
}

function cleanSettings(input: Record<string, unknown>, current: Settings): Settings {
  const s = { ...current };
  if ("title" in input) s.title = text(input.title, "Auction title", 60);
  if ("subtitle" in input) s.subtitle = text(input.subtitle, "Subtitle", 60, false);
  if ("purse" in input) s.purse = lakhs(input.purse, "Purse");
  if ("minSquad" in input) s.minSquad = lakhs(input.minSquad, "Minimum squad", 0);
  if ("maxSquad" in input) s.maxSquad = lakhs(input.maxSquad, "Maximum squad");
  if ("maxOverseas" in input) s.maxOverseas = lakhs(input.maxOverseas, "Overseas limit", 0);
  if ("incrementMode" in input) {
    fail(!["slab", "fixed"].includes(input.incrementMode as string), "Choose slab or fixed increment.", 400);
    s.incrementMode = input.incrementMode as Settings["incrementMode"];
  }
  if ("fixedIncrement" in input) s.fixedIncrement = lakhs(input.fixedIncrement, "Default increment");
  if ("reservePerSlot" in input) s.reservePerSlot = lakhs(input.reservePerSlot, "Reserve per slot", 0);
  if ("enforceReserve" in input) s.enforceReserve = !!input.enforceReserve;
  if ("teamBidding" in input) s.teamBidding = !!input.teamBidding;
  if ("twoTeamRule" in input) s.twoTeamRule = !!input.twoTeamRule;
  if ("rejoin" in input) s.rejoin = !!input.rejoin;
  if ("viewerUpdates" in input) {
    fail(!["live", "poll"].includes(input.viewerUpdates as string), "Choose live or poll for viewers.", 400);
    s.viewerUpdates = input.viewerUpdates as Settings["viewerUpdates"];
  }
  if ("quickIncrements" in input) {
    const q = input.quickIncrements;
    fail(!Array.isArray(q) || q.length < 1 || q.length > 8, "Use 1–8 quick increments.", 400);
    s.quickIncrements = [...new Set((q as unknown[]).map((v) => lakhs(v, "Quick increment")))].sort((a, b) => a - b);
  }
  fail(s.minSquad > s.maxSquad, "Minimum squad cannot exceed maximum squad.", 400);
  return s;
}

// ---------- actions ----------
/**
 * Apply one admin action. Returns a new state (revision + 1); throws AuctionError on rejection.
 * `rng` is injectable for tests (random player pick).
 */
export function apply(input: State, action: Action, now = Date.now(), rng: () => number = Math.random): State {
  fail(!action || typeof action.type !== "string", "Choose a valid action.", 400);
  const state: State = structuredClone(input);
  const nextRev = input.revision + 1;
  const lot = state.lot;
  let logN = 0;
  const log = (message: string) => {
    state.log.push({ id: `${nextRev}-${logN++}`, at: now, message });
    if (state.log.length > 200) state.log = state.log.slice(-200);
  };
  const event = (type: string, data: Partial<AuctionEvent> = {}) => {
    state.lastEvent = { id: nextRev, type, at: now, ...data };
  };
  const needLot = (): Lot => {
    fail(!lot, "No player is up for auction.");
    return lot as Lot;
  };
  const needNoLot = () => {
    if (lot) fail(true, `Close ${playerById(state, lot.playerId)?.name ?? "the current player"} first (sold, unsold or withdraw).`);
  };
  const a = action as Record<string, any>;
  // Drop-outs live in a column added on 2026-12-05: refuse them until the database has it.
  const needSchema = () => fail(input.outdated, "The database needs the latest supabase/schema.sql for team bidding and drop-outs.", 503, "outdated");

  switch (action.type) {
    case "settings.update": {
      state.settings = cleanSettings(a.settings ?? {}, state.settings);
      break;
    }

    case "teams.loadPreset": {
      fail(state.sales.length || lot, "Teams can only be reloaded before any player is sold. Reset the auction first.");
      fail(!Array.isArray(a.teams) || !a.teams.length, "No preset teams.", 400);
      state.teams = presetTeams(a.teams, state.settings);
      log(`Loaded ${state.teams.length} teams with retained squads.`);
      break;
    }

    case "team.upsert": {
      const t = a.team ?? {};
      const existing = t.id ? teamById(state, t.id) : undefined;
      fail(t.id && !existing, "Team not found.", 404);
      const name = text(t.name, "Team name", 40);
      const short = text(t.short, "Short name", 6).toUpperCase();
      fail(!/^#[0-9a-f]{6}$/i.test(t.color ?? ""), "Pick a team colour.", 400);
      const purse = lakhs(t.purse ?? state.settings.purse, "Purse");
      fail(state.teams.some((o) => o !== existing && o.short === short), `Short name ${short} is already used.`, 400);
      const clean: Omit<Team, "id" | "retained"> & { retained?: Retained[] } = {
        name,
        short,
        color: String(t.color).toLowerCase(),
        owner: text(t.owner ?? "", "Owner", OWNER_MAX, false),
        purse,
      };
      if (Array.isArray(t.retained)) {
        fail(t.retained.length > 30, "At most 30 retained players.", 400);
        clean.retained = t.retained.map(cleanRetained);
      }
      if (existing) {
        const spent = teamStats(state, existing.id)!.spent;
        fail(purse < spent, `Purse cannot be below what ${short} already spent (${money(spent)}).`);
        Object.assign(existing, clean);
      } else {
        fail(state.teams.length >= 20, "At most 20 teams.", 400);
        state.teams.push({ id: uniqueId(slug(short), new Set(state.teams.map((x) => x.id))), retained: [], ...clean });
      }
      break;
    }

    case "team.remove": {
      const t = teamById(state, a.id);
      fail(!t, "Team not found.", 404);
      fail(state.sales.some((s) => s.team === t!.id), `${t!.short} already bought players. Revert those sales first.`);
      fail(lot?.history.some((h) => h.team === t!.id), `${t!.short} is bidding on the current player.`);
      state.teams = state.teams.filter((x) => x !== t);
      break;
    }

    case "player.upsert": {
      const p = a.player ?? {};
      const existing = p.id ? playerById(state, p.id) : undefined;
      if (existing) {
        fail(lot?.playerId === existing.id, "Cannot edit the player currently up for auction.");
        const ids = new Set(state.players.map((x) => x.id));
        ids.delete(existing.id);
        const clean = cleanPlayer({ ...p, id: existing.id }, ids);
        Object.assign(existing, { ...clean, status: existing.status });
      } else {
        // A new player keeps the id the admin picked (so it can go on the block right after),
        // unless it is taken or malformed: then cleanPlayer makes one from the name.
        state.players.push(cleanPlayer(p, new Set(state.players.map((x) => x.id))));
      }
      break;
    }

    case "player.remove": {
      const p = playerById(state, a.id);
      fail(!p, "Player not found.", 404);
      fail(p!.status === "sold", `${p!.name} is sold. Revert the sale first.`);
      fail(lot?.playerId === p!.id, `${p!.name} is up for auction.`);
      state.players = state.players.filter((x) => x !== p);
      break;
    }

    case "players.import": {
      const list = a.players;
      fail(!Array.isArray(list) || !list.length || list.length > 2000, "Import 1–2000 players.", 400);
      if (a.mode === "replace") {
        fail(state.sales.length || lot, "Cannot replace the pool after sales start. Reset the auction first.");
        state.players = [];
      }
      const ids = new Set(state.players.map((x) => x.id));
      const names = new Set(state.players.map((x) => x.name.toLowerCase()));
      let added = 0;
      (list as Record<string, unknown>[]).forEach((raw, i) => {
        let p: Player;
        try {
          p = cleanPlayer(raw, ids);
        } catch (e) {
          throw new AuctionError(`Row ${i + 1}: ${(e as Error).message}`, 400);
        }
        if (names.has(p.name.toLowerCase())) return; // skip duplicates by name
        ids.add(p.id);
        names.add(p.name.toLowerCase());
        state.players.push(p);
        added++;
      });
      log(`Imported ${added} players.`);
      break;
    }

    case "phase": {
      const to = a.to as Phase;
      if (to === "live") {
        fail(!["setup", "paused", "done"].includes(state.phase), "Auction is already live.");
        fail(state.teams.length < 2, "Add at least 2 teams.");
        fail(!state.players.length, "Add players first.");
        log(state.phase === "setup" ? "Auction is LIVE." : "Auction resumed.");
      } else if (to === "paused") {
        fail(state.phase !== "live", "Auction is not live.");
        log("Auction paused.");
      } else if (to === "done") {
        needNoLot();
        fail(state.phase === "setup", "Auction has not started.");
        log("Auction complete.");
      } else fail(true, "Unknown phase.", 400);
      state.phase = to;
      event("phase", { phase: to });
      break;
    }

    case "lot.open":
    case "lot.random": {
      fail(state.phase !== "live", "Start (or resume) the auction first.");
      needNoLot();
      const poolStatus = a.pool === "unsold" ? "unsold" : "available";
      const inPool = (x: Player) => x.status === poolStatus && (!a.set || x.set === a.set);
      let p: Player | undefined;
      if (action.type === "lot.open" && a.next) {
        p = state.players.filter(inPool).sort((x, y) => (x.sr ?? 1e9) - (y.sr ?? 1e9))[0];
        fail(!p, "No players left in this list.");
      } else if (action.type === "lot.open") {
        p = playerById(state, a.playerId);
        fail(!p, "Player not found.", 404);
        fail(p!.status === "sold", `${p!.name} is already sold.`);
      } else {
        const pool = state.players.filter(inPool);
        fail(!pool.length, poolStatus === "unsold" ? "No unsold players left." : "No available players left.");
        p = pool[Math.floor(rng() * pool.length)];
      }
      state.lot = { playerId: p!.id, bid: 0, leader: null, history: [], call: null, openedAt: now, dropped: [] };
      log(`${p!.name} is up — base ${money(p!.base)}.`);
      event("lot", { playerId: p!.id });
      break;
    }

    case "bid": {
      const l = needLot();
      fail(state.phase !== "live", "Auction is paused.");
      const team = teamById(state, a.team);
      fail(!team, "Choose the bidding team.", 400);
      const code = team!.short;
      // Bids from team members (/my): next increment only, no forcing, no jumping the queue.
      const fromTeam = a.by === "team";
      if (fromTeam || a.override) needSchema();
      if (fromTeam) {
        fail(!state.settings.teamBidding, "Bidding from the site is off. Call your bid on the Meet.", 403, "off");
        fail(!Number.isSafeInteger(a.expect), "Refresh the page and try again.", 400);
        // Several teammates pressing at once: the first one counts, the rest are told.
        fail(l.leader === team!.id, `${code} already leads at ${money(l.bid)}.`, 409, "lead");
      }
      fail(a.expect !== undefined && a.expect !== l.bid, `Bid already moved to ${money(l.bid)}. Check and try again.`, 409, "stale");
      fail(l.leader === team!.id, `${code} is already the highest bidder.`);
      l.dropped ??= [];
      const droppedBefore = [...l.dropped];
      const entry = entryProblem(state, team!.id);
      if (entry) {
        // The auctioneer may let a team in: the current challenger then counts as dropped out.
        fail(fromTeam || !a.override, entry, 409, "duel");
        const { challenger } = contest(l);
        if (state.settings.twoTeamRule && challenger && challenger !== team!.id && !l.dropped.includes(challenger)) l.dropped.push(challenger);
      }
      const raise = fromTeam || a.raise == null ? null : lakhs(a.raise, "Raise");
      const amount = !fromTeam && a.amount != null ? lakhs(a.amount, "Bid") : bidAmount(state, raise)!;
      const base = playerById(state, l.playerId)!.base;
      fail(
        l.bid ? amount <= l.bid : amount < base,
        l.bid ? `Bid must be above ${money(l.bid)}.` : `Opening bid must be at least the base ${money(base)}.`,
        400,
      );
      const hard = hardProblem(state, team!.id, amount);
      fail(hard, hard!);
      const soft = reserveProblem(state, team!.id, amount);
      fail(soft && (fromTeam || !a.force), fromTeam && soft ? `${soft} Only the auctioneer can allow it.` : soft!, 422, "reserve");
      l.dropped = l.dropped.filter((t) => t !== team!.id); // back in (rejoin or auctioneer's call)
      const bid: Bid = { team: team!.id, amount, at: now };
      const who = fromTeam ? text(a.who ?? "", "Name", 40, false) : "";
      if (who) bid.by = who;
      if (droppedBefore.join() !== l.dropped.join()) bid.was = droppedBefore;
      l.history.push(bid);
      l.bid = amount;
      l.leader = team!.id;
      l.call = null;
      event("bid", { team: team!.id, amount });
      break;
    }

    case "lot.drop": {
      // A team says it is out for this player (or the auctioneer says so for it).
      const l = needLot();
      needSchema();
      const team = teamById(state, a.team);
      fail(!team, "Choose the team.", 400);
      if (a.by === "team") fail(!state.settings.teamBidding, "Bidding from the site is off. Tell the auctioneer on the Meet.", 403, "off");
      fail(l.leader === team!.id, `${team!.short} leads at ${money(l.bid)}: another team has to outbid it.`, 409, "lead");
      l.dropped ??= [];
      fail(l.dropped.includes(team!.id), `${team!.short} already dropped out.`, 409, "dropped");
      l.dropped.push(team!.id);
      event("drop", { team: team!.id });
      break;
    }

    case "lot.undrop": {
      const l = needLot();
      needSchema();
      fail(a.by === "team", "Only the auctioneer can let a team back in.", 403);
      fail(!(l.dropped ?? []).includes(a.team), "That team has not dropped out.", 400);
      l.dropped = l.dropped.filter((t) => t !== a.team);
      event("undrop", { team: a.team });
      break;
    }

    case "bid.undo": {
      const l = needLot();
      fail(!l.history.length, "No bids to undo.");
      const undone = l.history.pop()!;
      if (undone.was) l.dropped = undone.was;
      const prev = l.history.at(-1);
      l.bid = prev?.amount ?? 0;
      l.leader = prev?.team ?? null;
      l.call = null;
      event("undo");
      break;
    }

    case "call": {
      const l = needLot();
      const value = (a.value ?? null) as Lot["call"];
      fail(![null, "once", "twice"].includes(value), "Invalid call.", 400);
      l.call = value;
      event("call", { value });
      break;
    }

    case "lot.sold": {
      const l = needLot();
      fail(!l.leader, "No bids yet. Mark unsold or withdraw instead.");
      const p = playerById(state, l.playerId)!;
      const hard = hardProblem(state, l.leader!, l.bid);
      fail(hard, hard!);
      const sale: Sale = {
        id: `s${now.toString(36)}${state.sales.length}`,
        playerId: p.id,
        team: l.leader!,
        price: l.bid,
        at: now,
        bids: l.history.length,
      };
      state.sales.push(sale);
      p.status = "sold";
      state.lot = null;
      const t = teamById(state, sale.team)!;
      log(`SOLD: ${p.name} → ${t.short} for ${money(sale.price)}.`);
      event("sold", { playerId: p.id, team: t.id, price: sale.price });
      break;
    }

    case "lot.unsold": {
      const l = needLot();
      fail(l.leader, "There are bids on this player. Undo them first, or sell.");
      const p = playerById(state, l.playerId)!;
      p.status = "unsold";
      state.lot = null;
      log(`UNSOLD: ${p.name}.`);
      event("unsold", { playerId: p.id });
      break;
    }

    case "lot.withdraw": {
      const l = needLot();
      const p = playerById(state, l.playerId);
      state.lot = null;
      log(`${p?.name ?? l.playerId} withdrawn from the block.`);
      event("withdraw", { playerId: l.playerId });
      break;
    }

    case "sale.revert": {
      const sale = state.sales.find((s) => s.id === a.id);
      fail(!sale, "Sale not found.", 404);
      state.sales = state.sales.filter((s) => s !== sale);
      const p = playerById(state, sale!.playerId);
      if (p) p.status = "available";
      log(`Sale reverted: ${p?.name ?? sale!.playerId} back in the pool.`);
      event("revert", { playerId: sale!.playerId });
      break;
    }

    case "sale.edit": {
      const sale = state.sales.find((s) => s.id === a.id);
      fail(!sale, "Sale not found.", 404);
      const team = teamById(state, a.team);
      fail(!team, "Choose a team.", 400);
      const price = lakhs(a.price, "Price");
      const others = { ...state, sales: state.sales.filter((s) => s !== sale) };
      const prob = hardProblem(others, team!.id, price, sale!.playerId);
      fail(prob, prob!);
      sale!.team = team!.id;
      sale!.price = price;
      log(`Sale corrected: ${playerById(state, sale!.playerId)?.name} → ${team!.short} for ${money(price)}.`);
      break;
    }

    case "player.status": {
      const p = playerById(state, a.id);
      fail(!p, "Player not found.", 404);
      fail(!["available", "unsold"].includes(a.status) || p!.status === "sold", "Only available/unsold can be switched.", 400);
      fail(lot?.playerId === p!.id, `${p!.name} is up for auction.`);
      if (p!.status !== a.status) {
        log(a.status === "available" ? `Unsold reverted: ${p!.name} back in the pool.` : `${p!.name} marked unsold.`);
        event(a.status === "available" ? "revert" : "unsold", { playerId: p!.id });
      }
      p!.status = a.status;
      break;
    }

    case "unsold.toPool": {
      const list = state.players.filter((p) => p.status === "unsold");
      fail(!list.length, "No unsold players.");
      for (const p of list) p.status = "available";
      log(`${list.length} unsold player${list.length === 1 ? "" : "s"} back in the pool.`);
      event("revert");
      break;
    }

    case "team.crew": {
      // The names a team shows on its share post: captain first, up to 4 people.
      const t = teamById(state, a.id);
      fail(!t, "Team not found.", 404);
      fail(!Array.isArray(a.names), "Names are invalid.", 400);
      const names = (a.names as unknown[]).map((n, i) => text(n ?? "", `Name ${i + 1}`, CREW_NAME_MAX, false)).filter(Boolean);
      fail(names.length > CREW_MAX, `At most ${CREW_MAX} names.`, 400);
      fail(names.some((n) => n.includes(",")), "Names cannot contain commas.", 400);
      t!.owner = names.join(", ");
      break;
    }

    case "sales.import": {
      // Sales written down by hand while the site was down (backup sheet), replayed in order.
      const rows = a.rows;
      fail(!Array.isArray(rows) || !rows.length || rows.length > 500, "Add 1–500 sales.", 400);
      const norm = (x: string) => x.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
      (rows as Record<string, unknown>[]).forEach((r, i) => {
        const where = `Line ${i + 1}`;
        const name = norm(String(r?.player ?? ""));
        const matches = state.players.filter((p) => norm(p.name) === name);
        fail(!name || !matches.length, `${where}: no player called “${String(r?.player ?? "")}”.`, 400);
        const p = matches.find((x) => x.status !== "sold");
        fail(!p, `${where}: ${matches[0].name} is already sold.`, 400);
        fail(state.lot?.playerId === p!.id, `${where}: ${p!.name} is up for auction now. Close the lot first.`);
        const code = String(r?.team ?? "").trim().toLowerCase();
        const team = state.teams.find((t) => t.short.toLowerCase() === code || t.id === code);
        fail(!team, `${where}: unknown team “${String(r?.team ?? "")}”.`, 400);
        const price = (() => {
          try {
            return lakhs(r?.price, "Price");
          } catch {
            throw new AuctionError(`${where}: price must be a whole number of lakhs.`, 400);
          }
        })();
        const prob = hardProblem(state, team!.id, price, p!.id);
        fail(prob, `${where}: ${prob}`);
        state.sales.push({ id: `s${now.toString(36)}m${i}`, playerId: p!.id, team: team!.id, price, at: now + i, bids: 0 });
        p!.status = "sold";
        log(`Entered by hand: ${p!.name} → ${team!.short} for ${money(price)}.`);
      });
      event("import");
      break;
    }

    case "state.restore": {
      // Put a downloaded backup (State JSON) back: teams, players, sales, settings.
      const b = a.state as Partial<State> | undefined;
      fail(!b || typeof b !== "object" || !Array.isArray(b.teams) || !Array.isArray(b.players) || !Array.isArray(b.sales), "That is not an auction backup file.", 400);
      fail(b!.teams!.length > 20 || b!.players!.length > 2000 || b!.sales!.length > 2000, "The backup is too large.", 400);
      const settings = cleanSettings((b!.settings ?? {}) as unknown as Record<string, unknown>, { ...DEFAULT_SETTINGS });
      const teamIds = new Set<string>();
      const teams: Team[] = b!.teams!.map((t, i) => {
        fail(typeof t?.id !== "string" || !/^[a-z0-9-]{1,40}$/.test(t.id) || teamIds.has(t.id), `Team ${i + 1} has a bad id.`, 400);
        teamIds.add(t.id);
        fail(!/^#[0-9a-f]{6}$/i.test(t.color ?? ""), `Team ${t.id}: bad colour.`, 400);
        fail(!Array.isArray(t.retained) || t.retained.length > 30, `Team ${t.id}: bad retained list.`, 400);
        return {
          id: t.id,
          short: text(t.short, "Short name", 6).toUpperCase(),
          name: text(t.name, "Team name", 40),
          color: t.color.toLowerCase(),
          owner: text(t.owner ?? "", "Owner", OWNER_MAX, false),
          purse: lakhs(t.purse, "Purse"),
          retained: t.retained.map(cleanRetained),
        };
      });
      const ids = new Set<string>();
      const players: Player[] = b!.players!.map((raw) => {
        const p = cleanPlayer(raw as unknown as Record<string, unknown>, ids);
        fail(p.id !== (raw as Player).id, `Player ${p.name}: bad or repeated id.`, 400);
        ids.add(p.id);
        p.status = ["available", "sold", "unsold"].includes((raw as Player).status) ? (raw as Player).status : "available";
        return p;
      });
      const sold = new Set<string>();
      const sales: Sale[] = b!.sales!.map((x, i) => {
        fail(typeof x?.id !== "string" || !/^[a-z0-9-]{1,40}$/i.test(x.id), `Sale ${i + 1}: bad id.`, 400);
        fail(!ids.has(x.playerId) || sold.has(x.playerId), `Sale ${i + 1}: unknown or repeated player.`, 400);
        fail(!teamIds.has(x.team), `Sale ${i + 1}: unknown team.`, 400);
        sold.add(x.playerId);
        return { id: x.id, playerId: x.playerId, team: x.team, price: lakhs(x.price, "Price"), at: Number.isSafeInteger(x.at) ? x.at : now, bids: Number.isSafeInteger(x.bids) ? x.bids : 0 };
      });
      for (const p of players) if (sold.has(p.id)) p.status = "sold";
      else if (p.status === "sold") p.status = "available";
      Object.assign(state, { settings, teams, players, sales, lot: null, log: [] });
      state.phase = b!.phase === "setup" || b!.phase === "done" ? b!.phase : "paused";
      log(`Backup restored (${sales.length} sales). Press Resume to carry on.`);
      event("restore");
      break;
    }

    case "auction.reset": {
      state.sales = [];
      state.lot = null;
      state.phase = "setup";
      for (const p of state.players) p.status = "available";
      state.log = [];
      log("Auction reset.");
      event("reset");
      break;
    }

    default:
      fail(true, "That action is not supported.", 400);
  }
  state.revision = nextRev;
  return state;
}

export interface Preset {
  teams: PresetTeam[];
  players: Record<string, unknown>[];
}

/** A fresh auction in setup phase built from a preset (used by tests and "load preset"). */
export function stateFromPreset(preset: Preset): State {
  const s = emptyState();
  s.teams = presetTeams(preset.teams, s.settings);
  const ids = new Set<string>();
  s.players = preset.players.map((p) => {
    const c = cleanPlayer(p, ids);
    ids.add(c.id);
    return c;
  });
  return s;
}


/**
 * Reads sales typed by hand, one per line: "Player name, TEAM, price".
 * Price: lakhs ("250", "250 L") or crores ("2.5 Cr", "2.5cr"). Tabs work too (pasted from a sheet).
 */
export function parseSalesText(input: string): { player: string; team: string; price: number }[] {
  const out: { player: string; team: string; price: number }[] = [];
  input.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || line.trim().startsWith("#")) return;
    const parts = line.split(/\t|,/).map((x) => x.trim()).filter(Boolean);
    if (parts.length < 3) throw new AuctionError(`Line ${i + 1}: write “Player, TEAM, price”.`, 400);
    const priceText = parts.pop()!.replace(/₹/g, "").toLowerCase();
    const team = parts.pop()!;
    const m = /^(\d+(?:\.\d+)?)\s*(cr|crore|crores|l|lakh|lakhs)?$/.exec(priceText);
    if (!m) throw new AuctionError(`Line ${i + 1}: price “${priceText}” is not like 250 L or 2.5 Cr.`, 400);
    const v = Number(m[1]) * (m[2]?.startsWith("c") ? 100 : 1);
    const whole = Math.round(v);
    if (Math.abs(v - whole) > 1e-6 || whole < 1) throw new AuctionError(`Line ${i + 1}: price must be whole lakhs (₹0.01 Cr steps).`, 400);
    out.push({ player: parts.join(", "), team, price: whole });
  });
  return out;
}
