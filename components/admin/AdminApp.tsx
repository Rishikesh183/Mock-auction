"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apply, type Action, type State } from "@/lib/engine";
import { useAuction } from "@/lib/useAuction";
import { SetupNotice, TopBar } from "../ui";
import Console from "./Console";
import { AdminCtx, Field, useDialog, useToast, type AdminApi } from "./context";
import { PlayersTab, SettingsTab, TeamsTab } from "./SetupTabs";
import { useLocalBackup } from "./Backup";

/** Actions whose result the browser cannot work out itself (random pick, server-side preset). */
const SERVER_ONLY = new Set(["lot.random", "players.loadPreset", "teams.loadPreset"]);

const TABS = [
  ["console", "Auction"],
  ["teams", "Teams"],
  ["players", "Players"],
  ["settings", "Settings & links"],
] as const;
type Tab = (typeof TABS)[number][0];

/** Tablist with arrow-key navigation (roving tabindex; selection follows focus). */
function Tabs({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const select = (i: number) => {
    const next = TABS[(i + TABS.length) % TABS.length][0];
    setTab(next);
    const btn = list.current?.querySelector<HTMLButtonElement>(`#tab-${next}`);
    btn?.focus();
    btn?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  return (
    <div ref={list} className="tabs" role="tablist" aria-label="Admin sections">
      {TABS.map(([id, label], i) => (
        <button
          key={id}
          id={`tab-${id}`}
          type="button"
          role="tab"
          aria-selected={tab === id}
          tabIndex={tab === id ? 0 : -1}
          onClick={() => setTab(id)}
          onKeyDown={(e) => {
            const k = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
            if (k === undefined) return;
            e.preventDefault();
            e.stopPropagation();
            select(k);
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Login({ onDone, configured }: { onDone: () => void; configured: boolean }) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="panel login"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const f = new FormData(e.currentTarget);
        const res = await fetch("/api/admin/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: f.get("username"), password: f.get("password") }),
        });
        setBusy(false);
        if (res.ok) onDone();
        else setErr((await res.json().catch(() => ({}))).error ?? "Login failed.");
      }}
    >
      <h1>Auction admin</h1>
      <p className="muted">Log in to run the auction. Viewers don't need an account.</p>
      {!configured && (
        <p className="problem">Admin login is not set up yet. Add ADMIN_USERNAME, ADMIN_PASSWORD (10+ characters) and ADMIN_SESSION_SECRET (32+ characters) to the environment, then restart.</p>
      )}
      <Field label="Username"><input name="username" required autoComplete="username" autoFocus /></Field>
      <Field label="Password"><input name="password" type="password" required autoComplete="current-password" /></Field>
      <p className="problem" role="alert">{err}</p>
      <button className="btn primary" disabled={busy}>{busy ? "Checking…" : "Log in"}</button>
    </form>
  );
}

function Console_({ state, adopt, onLogout, status }: { state: State; adopt: (s: State | null) => void; onLogout: () => void; status: ReturnType<typeof useAuction>["status"] }) {
  const [tab, setTab] = useState<Tab>("console");
  useLocalBackup(state);
  const { toast, el: toastEl } = useToast();
  const dialog = useDialog();
  // Latest state on screen, including local guesses not yet confirmed by the server.
  const view = useRef(state);
  view.current = state;
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);

  const confirm = useCallback(
    async (title: string, message: string, okLabel = "Confirm") =>
      !!(await dialog.open(title, <p className="muted" style={{ whiteSpace: "pre-line" }}>{message}</p>, okLabel, true)),
    [dialog],
  );

  /**
   * Runs an action at once on screen, then on the server.
   * The rules engine is the same code the server runs, so the local result is a very
   * good guess: show it immediately, send the action, then take the server's state.
   * Actions go to the server one at a time in order, so fast taps are never dropped.
   * If the server refuses, the guess is dropped and the live state shows again.
   */
  const run = useCallback(
    function run(input: Action, okMsg?: string): Promise<boolean> {
      const base = view.current;
      // A bid is judged against the price on screen right now (fast repeated taps).
      const action = input.type === "bid" && "expect" in input ? { ...input, expect: base.lot?.bid ?? 0 } : input;
      let guess: State | null = null;
      if (!SERVER_ONLY.has(action.type)) {
        try {
          guess = apply(base, action, Date.now());
        } catch {
          guess = null; // let the server give the real answer (and message)
        }
      }
      if (guess) {
        view.current = guess;
        adopt(guess);
      }
      pending.current++;
      let reserveWarning = "";
      const job = queue.current.then(async (): Promise<boolean> => {
        let res: Response;
        let body: any;
        try {
          res = await fetch("/api/admin/action", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action }),
          });
          body = await res.json().catch(() => ({ error: "Bad server response." }));
        } catch {
          pending.current--;
          if (guess) adopt(null);
          toast("Network error. Check your connection and try again.");
          return false;
        }
        pending.current--;
        if (res.status === 401) {
          onLogout();
          return false;
        }
        if (!res.ok) {
          if (guess) adopt(null);
          if (body.code === "reserve" && action.type === "bid") {
            reserveWarning = body.error; // asked below, after this job leaves the queue
            return false;
          }
          toast(body.error ?? "Request failed.");
          return false;
        }
        // Later actions are already showing their own guesses: don't step back to this one.
        if (pending.current === 0) adopt(body as State);
        if (okMsg) toast(okMsg, true);
        return true;
      });
      queue.current = job.catch(() => false);
      return job.then(async (ok) => {
        if (!reserveWarning) return ok;
        return (await confirm("Purse reserve warning", `${reserveWarning}

Place this bid anyway?`, "Force bid")) && run({ ...action, force: true }, okMsg);
      });
    },
    [adopt, confirm, onLogout, toast],
  );

  const api: AdminApi = useMemo(
    () => ({ s: state, run, confirm, form: (t, b, ok) => dialog.open(t, b, ok), toast }),
    [state, run, confirm, dialog, toast],
  );

  useEffect(() => {
    document.title = `Admin — ${state.settings.title}`;
  }, [state.settings.title]);

  return (
    <AdminCtx.Provider value={api}>
      <TopBar title={state.settings.title} subtitle="Admin console" phase={state.phase} status={status}>
        <nav className="nav" aria-label="Open public pages">
          <a href="/" target="_blank" rel="noreferrer">Live ↗</a>
          <a href="/teams" target="_blank" rel="noreferrer">Teams ↗</a>
        </nav>
      </TopBar>
      {state.outdated && (
        <p className="banner-warn" role="alert">
          The database needs the latest supabase/schema.sql (team bidding, drop-outs, faster live updates). Open the Supabase SQL editor, paste the file, Run. Safe to re-run.
        </p>
      )}
      <Tabs tab={tab} setTab={setTab} />
      {/* The console stays mounted so its filters and selection survive tab switches. */}
      <div role="tabpanel" id="panel-console" aria-labelledby="tab-console" hidden={tab !== "console"}>
        <Console active={tab === "console"} />
      </div>
      {tab !== "console" && (
        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="admin">
          {tab === "teams" && <TeamsTab />}
          {tab === "players" && <PlayersTab />}
          {tab === "settings" && <SettingsTab onLogout={onLogout} />}
        </div>
      )}
      {dialog.el}
      {toastEl}
    </AdminCtx.Provider>
  );
}

export default function AdminApp() {
  const [session, setSession] = useState<{ admin: boolean; configured: boolean } | null>(null);
  const { state, status, error, adopt } = useAuction(true);

  const check = useCallback(async () => {
    const r = await fetch("/api/admin/session", { cache: "no-store" }).then((x) => x.json()).catch(() => ({ admin: false, configured: true }));
    setSession(r);
  }, []);
  useEffect(() => void check(), [check]);

  const logout = useCallback(async () => {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => {});
    setSession((s) => ({ configured: s?.configured ?? true, admin: false }));
  }, []);

  if (!session) return <p className="empty">Loading…</p>;
  if (!session.admin) return <Login configured={session.configured} onDone={check} />;
  if (!state) return <SetupNotice status={status} error={error} />;
  return <Console_ state={state} adopt={adopt} onLogout={logout} status={status} />;
}
