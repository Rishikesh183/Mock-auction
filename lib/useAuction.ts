"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { State } from "./engine";
import { incrementalRowsToState, type Rows } from "./rows";
import { browserSupabase } from "./supabaseClient";

export type LiveStatus = "connecting" | "live" | "reconnecting" | "unconfigured" | "error";

type Table = "mock_meta" | "mock_lot" | "mock_teams" | "mock_players" | "mock_sales" | "mock_log";
const KEY: Record<Table, keyof Rows> = {
  mock_meta: "meta", mock_lot: "lot", mock_teams: "teams", mock_players: "players", mock_sales: "sales", mock_log: "log",
};
const revOf = (row: any) => Number(row?.revision ?? row?.rev ?? 0);

interface Change {
  table: Table;
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: any;
  old: any;
}

/** Applies one Realtime change to the row set. Ignores changes older than what we already have. */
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

/**
 * Live auction state for any page.
 * 1. Subscribe to Realtime (only changed rows arrive, e.g. one mock_lot row per bid).
 * 2. Once subscribed, load a snapshot from /api/state and replay any changes that
 *    arrived meanwhile.
 * 3. If a revision is skipped (missed message) or the connection drops, reload the snapshot.
 */
export function useAuction(withLog = false) {
  const [rows, setRows] = useState<Rows | null>(null);
  const [override, setOverride] = useState<State | null>(null);
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const [error, setError] = useState<string | null>(null);
  const rowsRef = useRef<Rows | null>(null);
  const pending = useRef<Change[]>([]);
  const loading = useRef(false);
  const rerun = useRef<boolean | null>(null); // a load requested while one was running (true = fresh)

  const commit = useCallback((next: Rows) => {
    rowsRef.current = next;
    setRows(next);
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
        for (const c of pending.current.splice(0)) next = applyChange(next, c);
        commit(next);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [commit],
  );

  useEffect(() => {
    const sb = browserSupabase();
    if (!sb) {
      setStatus("unconfigured");
      return;
    }
    let channel: RealtimeChannel = sb.channel(`auction_${Math.random().toString(36).slice(2, 10)}`);
    const tables: Table[] = ["mock_meta", "mock_lot", "mock_teams", "mock_players", "mock_sales", ...(withLog ? (["mock_log"] as Table[]) : [])];
    for (const table of tables) {
      channel = channel.on("postgres_changes", { event: "*", schema: "public", table }, (p: any) => {
        const change: Change = { table, eventType: p.eventType, new: p.new, old: p.old };
        const cur = rowsRef.current;
        if (!cur || loading.current) {
          pending.current.push(change);
          return;
        }
        if (table === "mock_meta" && revOf(change.new) > revOf(cur.meta) + 1) {
          // Skipped a revision: some change was missed. Take a fresh snapshot.
          pending.current.push(change);
          void loadSnapshot(true);
          return;
        }
        commit(applyChange(cur, change));
      });
    }
    // Paint right away from the (CDN-cached) snapshot; don't wait for Realtime.
    void loadSnapshot(false);
    channel.subscribe((s) => {
      if (s === "SUBSCRIBED") {
        setStatus("live");
        // Fresh copy once subscribed: nothing between it and the live stream is lost.
        void loadSnapshot(true);
      } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") {
        setStatus("reconnecting");
      }
    });
    // While disconnected, poll so the page never sits on stale data.
    const poll = setInterval(() => {
      if (document.visibilityState === "visible" && channelState() !== "joined") void loadSnapshot(true);
    }, 5000);
    const channelState = () => (channel as any).state as string;
    const onVisible = () => document.visibilityState === "visible" && void loadSnapshot(true);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      void sb.removeChannel(channel);
    };
  }, [commit, loadSnapshot, withLog]);

  const [toState] = useState(incrementalRowsToState);
  const derived = useMemo(() => (rows ? toState(rows) : null), [rows, toState]);
  // An admin action's response can be newer than the last Realtime message: show it right away.
  const state = override && (!derived || override.revision > derived.revision) ? override : derived;

  return { state, status, error, adopt: setOverride, derived, reload: () => loadSnapshot(true) };
}
