"use client";
import { useEffect, useState } from "react";
import { apply, AuctionError, parseSalesText, type State } from "@/lib/engine";
import { useAdmin } from "./context";

const LOCAL_KEY = "mock:adminBackup";

/** Keeps the latest state the admin has seen in this browser, so a backup works even with the database down. */
export function useLocalBackup(s: State) {
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify({ savedAt: Date.now(), state: s }));
      } catch {
        /* storage full or blocked: the download button still works */
      }
    }, 800);
    return () => clearTimeout(t);
  }, [s]);
}

function download(name: string, text: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");

/** Team bidding switches and how viewers get updates. Each switch saves at once. */
export function BiddingPanel() {
  const { s, run } = useAdmin();
  const st = s.settings;
  const set = (settings: Partial<State["settings"]>, msg: string) => void run({ type: "settings.update", settings }, msg);
  return (
    <div className="panel" style={{ display: "grid", gap: 12 }}>
      <h2>Team bidding & live updates</h2>
      <label className="check">
        <input type="checkbox" checked={st.teamBidding} onChange={(e) => set({ teamBidding: e.target.checked }, e.target.checked ? "Teams can bid from My team." : "Bidding from the site is off.")} />
        Team members can bid (next increment) and drop out from their My team page
      </label>
      <label className="check">
        <input type="checkbox" checked={st.twoTeamRule} onChange={(e) => set({ twoTeamRule: e.target.checked }, "Saved.")} />
        Two-team rule: only two teams contest a player; a third joins when one drops out (you can still let a team in)
      </label>
      <label className="check">
        <input type="checkbox" checked={st.rejoin} onChange={(e) => set({ rejoin: e.target.checked }, "Saved.")} />
        A team that dropped out may come back in when a place opens
      </label>
      <fieldset className="seg" style={{ justifySelf: "start" }}>
        <legend className="muted small">Public viewers get updates</legend>
        {([["live", "Live (Realtime)"], ["poll", "Every 4 s (saves Realtime quota)"]] as const).map(([v, label]) => (
          <label key={v}>
            <input type="radio" name="viewerUpdates" checked={st.viewerUpdates === v} onChange={() => set({ viewerUpdates: v }, v === "poll" ? "Viewers now refresh every few seconds." : "Viewers are live again.")} />
            {label}
          </label>
        ))}
      </fieldset>
      <p className="muted small">
        Free Supabase allows 200 live connections and about 100 Realtime messages a second; every update goes to every live page.
        Admin, team members and the OBS overlay always stay live. Switch viewers to “every 4 s” when many people watch the site.
      </p>
    </div>
  );
}

/** Plan B: Google Sheet status, browser backup, restore, and sales typed by hand. */
export function BackupPanel() {
  const { s, run, confirm, toast } = useAdmin();
  const [sheet, setSheet] = useState<{ configured: boolean; last: { ok: boolean; at: string; revision: number; error?: string } | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<string>("");

  useEffect(() => {
    fetch("/api/admin/backup", { cache: "no-store" }).then((r) => r.json()).then(setSheet).catch(() => setSheet(null));
  }, []);

  const local = (() => {
    try {
      const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(LOCAL_KEY);
      return raw ? (JSON.parse(raw) as { savedAt: number; state: State }) : null;
    } catch {
      return null;
    }
  })();

  function check(input: string) {
    setText(input);
    if (!input.trim()) return setPreview("");
    try {
      const rows = parseSalesText(input);
      const after = apply(s, { type: "sales.import", rows });
      const added = after.sales.length - s.sales.length;
      setPreview(`✓ ${added} sale${added === 1 ? "" : "s"} look fine.`);
    } catch (e) {
      setPreview(e instanceof AuctionError ? `✗ ${e.message}` : "✗ Could not read that.");
    }
  }

  return (
    <div className="panel backup-box">
      <h2>Backup (plan B if the database fails)</h2>
      <p className="muted small">
        Google Sheet: {sheet == null ? "checking…" : sheet.configured ? (sheet.last ? (sheet.last.ok ? `last update ${new Date(sheet.last.at).toLocaleTimeString()} (revision ${sheet.last.revision}, this server)` : `last update FAILED: ${sheet.last.error}`) : "connected; no update from this server yet") : "not set up (see scripts/sheets-backup.gs and README)"}.
        Every sale, unsold and lot change is sent there. If the database goes down, carry on in the sheet: purses update by formula.
      </p>
      <div className="toolbar">
        <button
          className="btn"
          disabled={busy || !sheet?.configured}
          onClick={async () => {
            setBusy(true);
            const r = await fetch("/api/admin/backup", { method: "POST" }).then((x) => x.json()).catch(() => ({ error: "Network error." }));
            setBusy(false);
            if (r.last) setSheet((x) => (x ? { ...x, last: r.last } : x));
            toast(r.ok ? "Sheet updated." : r.error ?? "Sheet update failed.", !!r.ok);
          }}
        >
          {busy ? "Sending…" : "Send to sheet now"}
        </button>
        <button className="btn" onClick={() => download(`auction-backup-${stamp()}.json`, JSON.stringify(s), "application/json")} title="From this browser: works even when the database is down">
          ⬇ Backup from this browser (JSON)
        </button>
        {local && (
          <button className="btn ghost" onClick={() => download(`auction-backup-saved-${stamp()}.json`, JSON.stringify(local.state), "application/json")}>
            ⬇ Last auto-saved copy ({new Date(local.savedAt).toLocaleTimeString()}, rev {local.state.revision})
          </button>
        )}
      </div>

      <h3>Import sales typed by hand</h3>
      <p className="muted small">After an outage: paste the sales you wrote in the sheet, one per line: <code>Player, TEAM, price</code> (price in lakhs, or like 2.5 Cr). Tabs from a sheet work too.</p>
      <textarea aria-label="Sales typed by hand" value={text} onChange={(e) => check(e.target.value)} placeholder={"Ben Stokes, CSK, 2.4 Cr\nKhilan Patel\tMI\t30"} />
      {preview && <p className={`small ${preview.startsWith("✓") ? "" : "problem"}`} role="status">{preview}</p>}
      <div className="toolbar">
        <button
          className="btn primary"
          disabled={!preview.startsWith("✓")}
          onClick={async () => {
            if (await run({ type: "sales.import", rows: parseSalesText(text) }, "Sales imported.")) {
              setText("");
              setPreview("");
            }
          }}
        >
          Import sales
        </button>
      </div>

      <h3>Restore a backup file</h3>
      <p className="muted small">Replaces teams, players, sales and settings with the file (e.g. into a new Supabase project after running schema.sql). The auction is paused afterwards.</p>
      <input
        type="file"
        accept="application/json,.json"
        aria-label="Backup file"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          let backup: State;
          try {
            backup = JSON.parse(await file.text());
          } catch {
            return toast("That file is not JSON.");
          }
          if (!(await confirm("Restore this backup?", `${backup.sales?.length ?? 0} sales, ${backup.teams?.length ?? 0} teams, ${backup.players?.length ?? 0} players (revision ${backup.revision ?? "?"}). Everything now in the auction is replaced.`, "Restore")))
            return;
          await run({ type: "state.restore", state: backup }, "Backup restored. Press Resume to carry on.");
        }}
      />
    </div>
  );
}
