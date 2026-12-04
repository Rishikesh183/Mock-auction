import "server-only";
import { AuctionError, apply, type Action, type State } from "./engine";
import { rowsToState, stateToOps, type Rows } from "./rows";
import { serverSupabase } from "./supabaseServer";

/** Reads every auction row (one query per table, run in parallel). */
export async function loadRows(): Promise<Rows> {
  const db = serverSupabase();
  const [meta, lot, teams, players, sales, log] = await Promise.all([
    db.from("mock_meta").select("*").eq("id", 1).single(),
    db.from("mock_lot").select("*").eq("id", 1).single(),
    db.from("mock_teams").select("*").limit(1000),
    db.from("mock_players").select("*").limit(5000),
    db.from("mock_sales").select("*").limit(5000),
    db.from("mock_log").select("*").limit(1000),
  ]);
  for (const r of [meta, lot, teams, players, sales, log]) {
    if (r.error) {
      const hint = /permission denied/i.test(r.error.message)
        ? "Re-run supabase/schema.sql (it grants table access) and check SUPABASE_SERVICE_ROLE_KEY is the service_role key."
        : "Did you run supabase/schema.sql?";
      throw new Error(`Database read failed: ${r.error.message}. ${hint}`);
    }
  }
  return { meta: meta.data, lot: lot.data, teams: teams.data, players: players.data, sales: sales.data, log: log.data } as Rows;
}

export async function loadState(): Promise<State> {
  return rowsToState(await loadRows());
}

/**
 * Runs one admin action: read → apply rules → write only the changed rows in one
 * transaction (mock_apply). If another admin action committed first, re-read and
 * re-apply; bids carry `expect`, so a bid made against an outdated price is rejected
 * by the rules rather than silently applied twice.
 */
export async function runAction(action: Action): Promise<State> {
  const db = serverSupabase();
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = await loadState();
    const after = apply(before, action, Date.now());
    const { error } = await db.rpc("mock_apply", { p_expected: before.revision, p_ops: stateToOps(before, after) });
    if (!error) return after;
    if (!/stale revision/.test(error.message)) throw new Error(`Database write failed: ${error.message}`);
  }
  throw new AuctionError("The auction is busy (several changes at once). Try again.", 409);
}
