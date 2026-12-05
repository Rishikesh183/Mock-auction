// Runs auction actions against a database. No Next.js or Supabase imports, so tests
// can drive it with an embedded Postgres and several "server instances" at once.
import { AuctionError, apply, type Action, type State } from "./engine";
import { rowsToState, stateToOps, type Ops, type Rows } from "./rows";

export interface StoreDb {
  /** Every auction row. */
  loadRows(): Promise<Rows>;
  /** Only mock_meta.revision: one tiny query. */
  revision(): Promise<number>;
  /** mock_apply(): "stale" when another write got in first; throws on any other error. */
  write(expected: number, ops: Ops): Promise<"ok" | "stale">;
}

/** The database did not answer (down, timed out, misconfigured). Routes report 503. */
export class DbError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One store per server instance. On Vercel several instances can run at once, each
 * with its own copy; the database's revision check (mock_apply) keeps them honest.
 *
 * - Actions in one instance run one at a time (a queue), so a burst of bids never
 *   collides with itself and each sees the result of the one before.
 * - The instance keeps the last state it read or wrote, so most actions cost one
 *   database call (the write). If the cached state refuses an action, one tiny query
 *   checks whether the cache is current before the refusal is trusted.
 * - If another instance wrote first, mock_apply says "stale": re-read and re-apply.
 *   Bids carry `expect`, so a bid made against an old price is refused by the rules,
 *   never applied twice.
 */
export function createStore(db: StoreDb, opts: { now?: () => number; attempts?: number } = {}) {
  const now = opts.now ?? Date.now;
  const attempts = opts.attempts ?? 5;
  let cached: State | null = null;
  let tail: Promise<unknown> = Promise.resolve();
  const shared = new Map<string, Promise<State>>();
  let revFlight: Promise<number> | null = null;
  const stats = { actions: 0, writes: 0, staleWrites: 0, reads: 0, revisionChecks: 0 };

  async function read(): Promise<State> {
    stats.reads++;
    try {
      return rowsToState(await db.loadRows());
    } catch (e) {
      throw e instanceof DbError ? e : new DbError((e as Error).message);
    }
  }

  /** mock_meta.revision; callers at the same moment share one query. */
  function revision(): Promise<number> {
    stats.revisionChecks++;
    revFlight ??= db
      .revision()
      .catch((e) => {
        throw e instanceof DbError ? e : new DbError((e as Error).message);
      })
      .finally(() => (revFlight = null));
    return revFlight;
  }

  /**
   * Most presses in a burst are refused (a teammate was first, the price moved, the other
   * pair is bidding). Judge those outside the queue, so they never delay the one bid that
   * counts: refuse when the cached state refuses AND the database is still at that revision.
   * Returns null when the action must go through the queue.
   */
  async function quickRefusal(action: Action): Promise<AuctionError | null> {
    const base = cached;
    if (!base) return null;
    try {
      apply(base, action, now());
      return null; // would succeed: needs a real write
    } catch (e) {
      if (!(e instanceof AuctionError)) return null;
      if ((await revision()) === base.revision) return e;
      if (cached === base) cached = null; // proven behind: the queue reads fresh rows
      return null;
    }
  }

  async function exec(action: Action): Promise<State> {
    stats.actions++;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const fromCache = cached !== null;
      const before = cached ?? (cached = await read());
      let after: State;
      try {
        after = apply(before, action, now());
      } catch (e) {
        if (!(e instanceof AuctionError) || !fromCache) throw e;
        // Refused by the cached state. Trust that only if nobody else has written since.
        if ((await revision()) === before.revision) throw e;
        cached = null;
        continue;
      }
      stats.writes++;
      let result: "ok" | "stale";
      try {
        result = await db.write(before.revision, stateToOps(before, after));
      } catch (e) {
        cached = null; // unknown outcome: read again next time
        throw e instanceof DbError ? e : new DbError((e as Error).message);
      }
      if (result === "ok") {
        cached = after;
        return after;
      }
      stats.staleWrites++;
      cached = null;
      await sleep(Math.random() * 15 * (attempt + 1)); // spread out instances that collided
    }
    throw new AuctionError("The auction is busy (several changes at once). Try again.", 409, "busy");
  }

  /** Runs one action after the ones already queued in this instance. */
  async function runAction(action: Action): Promise<State> {
    const refused = await quickRefusal(action);
    if (refused) throw refused;
    const job = tail.then(() => exec(action));
    tail = job.catch(() => {});
    return job;
  }

  /**
   * Like runAction, but identical requests (same key) that arrive while one is in
   * flight share its result: four teammates pressing "Bid" at once make one write.
   */
  function runShared(key: string, action: Action): Promise<State> {
    const hit = shared.get(key);
    if (hit) return hit;
    const job = runAction(action).finally(() => shared.delete(key));
    shared.set(key, job);
    return job;
  }

  return {
    runAction,
    runShared,
    /** The state this instance last saw (may be behind other instances). */
    peek: () => cached,
    forget: () => void (cached = null),
    stats,
  };
}
