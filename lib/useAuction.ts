"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import type { State } from "./engine";
import { applyOps, incrementalRowsToState, type MetaRow, type Ops, type Rows } from "./rows";
import { browserSupabase } from "./supabaseClient";

export type LiveStatus = "connecting" | "live" | "polling" | "reconnecting" | "unconfigured" | "error";

type Table = "mock_meta" | "mock_lot" | "mock_teams" | "mock_players" | "mock_sales" | "mock_log";
const KEY: Record<Table, keyof Rows> = {
  mock_meta: "meta", mock_lot: "lot", mock_teams: "teams", mock_players: "players", mock_sales: "sales", mock_log: "log",
};
const revOf = (row: any) => Number(row?.revision ?? row?.rev ?? 0);
/** Private Broadcast topic mock_apply() publishes to (supabase/schema.sql). */
export const TOPIC = "mock-auction";

interface Change {
  kind: "change";
  table: Table;
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: any;
  old: any;
}
interface OpsMsg {
  kind: "ops";
  rev: number;
  ops?: Ops;
  reload?: boolean;
}
type Pending = Change | OpsMsg;

/** Applies one postgres_changes row. Ignores changes older than what we already have. */
function applyChange(rows: Rows, c: Change): Rows {
  const key = KEY[c.table];
  if (key === "meta" || key === "lot") {
    if (c.eventType === "DELETE" || revOf(c.new) < revOf(rows[key])) return rows;
    return { ...rows, [key]: c.new };
  }
  const list = rows[key] as any[];
  if (c.eventType === "DELETE") return { ...rows, [key]: list.filter((r) => r.id !== c.old?.id) };
  const i = list.findIndex((r) => r.id === c.new.id);
  if (i >= 0 && revOf(list[i]) > revOf(c.new)) return rows;
  const next = [...list];
  if (i >= 0) next[i] = c.new;
  else next.push(c.new);
  return { ...rows, [key]: next };
}

/** Events that only change the lot and meta rows (plus a log line). */
const LOT_ONLY = new Set(["bid", "undo", "call", "drop", "undrop", "lot", "withdraw", "phase"]);
const jitter = (ms: number) => ms * (0.8 + Math.random() * 0.4);

export interface AuctionOptions {
  /** Admin console: also follow the log table. */
  withLog?: boolean;
  /**
   * Admin, team members, OBS: always use Realtime and poll fast if it is down.
   * Public viewers follow the admin's "viewer updates" setting (live or poll), which
   * keeps Realtime connections and messages for the people who need them.
   */
  priority?: boolean;
}

/**
 * Live auction state for any page.
 * - Realtime Broadcast: one message per action with the changed rows (topic `mock-auction`).
 *   If the private channel is refused (database not updated), postgres_changes instead.
 * - A light check of mock_meta.revision straight from Supabase (no Vercel request):
 *   every few seconds when polling, and every 10–15 s as a safety net when live.
 *   A newer revision fetches only what changed (the lot row for a bid), or a snapshot.
 * - A skipped revision (missed message) reloads the snapshot.
 */
export function useAuction(options: AuctionOptions | boolean = {}) {
  const { withLog = false, priority = false } = typeof options === "boolean" ? { withLog: options, priority: options } : options;
  const [rows, setRows] = useState<Rows | null>(null);
  const [override, setOverride] = useState<State | null>(null);
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const [error, setError] = useState<string | null>(null);
  /** "broadcast" first; "changes" once the private channel was refused or proved silent. */
  const [transport, setTransport] = useState<"broadcast" | "changes">("broadcast");
  const rowsRef = useRef<Rows | null>(null);
  const pending = useRef<Pending[]>([]);
  const loading = useRef(false);
  const rerun = useRef<boolean | null>(null); // a load requested while one was running (true = fresh)

  const commit = useCallback((next: Rows) => {
    rowsRef.current = next;
    setRows(next);
  }, []);

  const replay = useCallback((start: Rows): Rows => {
    let next = start;
    for (const p of pending.current.splice(0)) {
      if (p.kind === "change") next = applyChange(next, p);
      else if (p.ops && p.rev === revOf(next.meta) + 1) next = applyOps(next, p.ops);
    }
    return next;
  }, []);

  const loadSnapshot = useCallback(
    async (fresh: boolean) => {
      if (loading.current) {
        rerun.current = (rerun.current ?? false) || fresh;
        return;
      }
      loading.current = true;
      try {
        const res = await fetch(`/api/state${fresh ? "?fresh=1" : ""}`, { cache: "no-store" });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? "Could not load the auction.");
        let next = body as Rows;
        const cur = rowsRef.current;
        // A cached snapshot can be older than what we already show: keep the newer one.
        if (cur && revOf(cur.meta) > revOf(next.meta)) next = cur;
        commit(replay(next));
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        loading.current = false;
        const again = rerun.current;
        rerun.current = null;
        if (again !== null) void loadSnapshot(again);
      }
    },
    [commit, replay],
  );

  /** Bring rows up to `meta` (read straight from Supabase), fetching as little as possible. */
  const catchUp = useCallback(
    async (sb: SupabaseClient, meta: Pick<MetaRow, "revision" | "last_event">) => {
      const cur = rowsRef.current;
      if (!cur) return loadSnapshot(priority);
      const have = revOf(cur.meta);
      if (meta.revision <= have || loading.current) return;
      const ev = meta.last_event?.type ?? "";
      if (meta.revision === have + 1 && (LOT_ONLY.has(ev) || ((ev === "sold" || ev === "unsold") && !withLog))) {
        const r = meta.revision;
        const [m, lot, players, sales] = await Promise.all([
          sb.from("mock_meta").select("*").eq("id", 1).single(),
          sb.from("mock_lot").select("*").eq("id", 1).single(),
          LOT_ONLY.has(ev) ? null : sb.from("mock_players").select("*").eq("rev", r),
          LOT_ONLY.has(ev) ? null : sb.from("mock_sales").select("*").eq("rev", r),
        ]);
        const now = rowsRef.current!;
        if (m.error || lot.error || players?.error || sales?.error || revOf(now.meta) !== have) return; // try again next tick
        const merge = <T extends { id: string }>(list: T[], add: T[] | null | undefined) => {
          if (!add?.length) return list;
          const map = new Map(list.map((x) => [x.id, x]));
          for (const x of add) map.set(x.id, x);
          return [...map.values()];
        };
        if (revOf(m.data) !== r) return loadSnapshot(priority); // moved on again meanwhile
        commit({ ...now, meta: m.data, lot: lot.data, players: merge(now.players, players?.data), sales: merge(now.sales, sales?.data) });
        return;
      }
      return loadSnapshot(priority);
    },
    [commit, loadSnapshot, priority, withLog],
  );

  // Viewers follow the admin's setting; until the first snapshot we don't know it.
  const viewerMode = (rows?.meta.settings as { viewerUpdates?: string } | null)?.viewerUpdates === "poll" ? "poll" : "live";
  const mode: "live" | "poll" | null = priority ? "live" : rows ? viewerMode : null;

  useEffect(() => {
    const sb = browserSupabase();
    if (!sb) {
      setStatus("unconfigured");
      return;
    }
    // Paint right away from the (CDN-cached) snapshot.
    if (!rowsRef.current) void loadSnapshot(false);
    if (mode === null) return;

    let channel: RealtimeChannel | null = null;
    let joined = false;
    let misses = 0;
    const lastHeard = { rev: 0 };

    const onOps = (msg: OpsMsg) => {
      lastHeard.rev = Math.max(lastHeard.rev, msg.rev);
      const cur = rowsRef.current;
      if (!cur || loading.current) return void pending.current.push(msg);
      const have = revOf(cur.meta);
      if (msg.rev <= have) return;
      if (msg.reload || !msg.ops || msg.rev > have + 1) {
        pending.current.push(msg);
        return void loadSnapshot(true);
      }
      commit(applyOps(cur, msg.ops));
    };

    if (mode === "live") {
      if (transport === "broadcast") {
        channel = sb
          .channel(TOPIC, { config: { private: true, broadcast: { self: false } } })
          .on("broadcast", { event: "ops" }, ({ payload }) => onOps({ kind: "ops", ...(payload as Omit<OpsMsg, "kind">) }));
      } else {
        channel = sb.channel(`auction_${Math.random().toString(36).slice(2, 10)}`);
        const tables: Table[] = ["mock_meta", "mock_lot", "mock_teams", "mock_players", "mock_sales", ...(withLog ? (["mock_log"] as Table[]) : [])];
        for (const table of tables) {
          channel = channel.on("postgres_changes", { event: "*", schema: "public", table }, (p: any) => {
            const change: Change = { kind: "change", table, eventType: p.eventType, new: p.new, old: p.old };
            if (table === "mock_meta") lastHeard.rev = Math.max(lastHeard.rev, revOf(p.new));
            const cur = rowsRef.current;
            if (!cur || loading.current) return void pending.current.push(change);
            if (table === "mock_meta" && revOf(change.new) > revOf(cur.meta) + 1) {
              pending.current.push(change);
              return void loadSnapshot(true);
            }
            commit(applyChange(cur, change));
          });
        }
      }
      channel.subscribe((s, err) => {
        if (s === "SUBSCRIBED") {
          joined = true;
          setStatus("live");
          // Priority pages take a fresh copy once subscribed; viewers use the CDN copy
          // (hundreds of fresh reads at once would all hit the database).
          void loadSnapshot(priority);
        } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") {
          joined = false;
          // Private channel refused: the database has not run the latest schema.sql. Fall back.
          if (transport === "broadcast" && err && /unauthori|permission|denied|not allowed/i.test(err.message)) setTransport("changes");
          else setStatus("reconnecting");
        }
      });
    } else {
      setStatus("polling");
    }

    // Light revision check straight from Supabase. Fast while polling, slow as a safety net.
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const every = () => (mode === "poll" ? (priority ? 1500 : 4000) : joined ? (priority ? 10_000 : 15_000) : priority ? 1500 : 5000);
    const tick = async () => {
      if (stop) return;
      if (document.visibilityState === "visible") {
        const { data, error: e } = await sb.from("mock_meta").select("revision, last_event").eq("id", 1).single();
        if (!e && data && rowsRef.current && data.revision > revOf(rowsRef.current.meta)) {
          // Live but the message never came (Broadcast not sent by the database?): after two
          // such misses, listen to row changes instead.
          if (mode === "live" && joined && transport === "broadcast" && lastHeard.rev < data.revision) {
            const r = data.revision;
            setTimeout(() => {
              if (!stop && lastHeard.rev < r && ++misses >= 2) setTransport("changes");
            }, 2500);
          }
          await catchUp(sb, data);
        }
      }
      if (!stop) timer = setTimeout(tick, jitter(every()));
    };
    timer = setTimeout(tick, jitter(every()));
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(timer);
      void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      if (channel) void sb.removeChannel(channel);
    };
  }, [commit, loadSnapshot, catchUp, withLog, priority, mode, transport]);

  const [toState] = useState(incrementalRowsToState);
  const derived = useMemo(() => (rows ? toState(rows) : null), [rows, toState]);
  // An admin action's response can be newer than the last Realtime message: show it right away.
  const state = override && (!derived || override.revision > derived.revision) ? override : derived;

  return { state, status, error, adopt: setOverride, derived, reload: () => loadSnapshot(true) };
}
