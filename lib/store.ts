import "server-only";
import type { State } from "./engine";
import { rowsToState, type Rows } from "./rows";
import { createStore, DbError, type StoreDb } from "./storeCore";
import { serverSupabase } from "./supabaseServer";

const hint = (message: string) =>
  /permission denied/i.test(message)
    ? "Re-run supabase/schema.sql (it grants table access) and check SUPABASE_SERVICE_ROLE_KEY is the service_role key."
    : /abort|timeout|fetch failed|network|unavailable|ECONN|5\d\d/i.test(message)
      ? "The database is not answering. If it stays down, carry on in the backup sheet."
      : "Did you run supabase/schema.sql?";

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
    if (r.error) throw new DbError(`Database read failed: ${r.error.message}. ${hint(r.error.message)}`);
  }
  return { meta: meta.data, lot: lot.data, teams: teams.data, players: players.data, sales: sales.data, log: log.data } as Rows;
}

export async function loadState(): Promise<State> {
  return rowsToState(await loadRows());
}

const supabaseDb: StoreDb = {
  loadRows,
  async revision() {
    const { data, error } = await serverSupabase().from("mock_meta").select("revision").eq("id", 1).single();
    if (error) throw new DbError(`Database read failed: ${error.message}. ${hint(error.message)}`);
    return data.revision as number;
  },
  async write(expected, ops) {
    const { error } = await serverSupabase().rpc("mock_apply", { p_expected: expected, p_ops: ops });
    if (!error) return "ok";
    if (/stale revision/.test(error.message)) return "stale";
    throw new DbError(`Database write failed: ${error.message}. ${hint(error.message)}`);
  },
};

// One store per server instance (module scope survives between requests on a warm instance).
const store = createStore(supabaseDb);
export const runAction = store.runAction;
export const runShared = store.runShared;
export const peekState = store.peek;
export { DbError };
