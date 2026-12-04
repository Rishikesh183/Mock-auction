"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { bidAmount, hardProblem, increment, money, playerById, reserveProblem, teamById, teamStats, type Action } from "@/lib/engine";
import { PhasePill, PlayerTags, TeamBadge, teamVars } from "../ui";
import { Field, LakhsInput, useAdmin } from "./context";

const QUICK_KEYS = "QWERTYUI";

function Picker({ filters, setFilters }: { filters: Filters; setFilters: (f: Filters) => void }) {
  const { s, run } = useAdmin();
  const sets = useMemo(
    () => [...new Set([...s.players].sort((a, b) => (a.sr ?? 1e9) - (b.sr ?? 1e9)).map((p) => p.set).filter(Boolean))],
    [s.players],
  );
  const q = filters.search.trim().toLowerCase();
  const list = s.players
    .filter((p) => (filters.status === "all" ? p.status !== "sold" : p.status === filters.status))
    .filter((p) => !filters.type || (filters.type === "os" ? p.overseas : filters.type === "in" ? !p.overseas : p.keeper))
    .filter((p) => !filters.set || p.set === filters.set)
    .filter((p) => !q || p.name.toLowerCase().includes(q) || p.country.toLowerCase().includes(q) || p.originalTeam.toLowerCase() === q)
    .sort((a, b) => (a.sr ?? 1e9) - (b.sr ?? 1e9) || b.base - a.base || a.name.localeCompare(b.name));
  const canOpen = s.phase === "live" && !s.lot;
  const f = (k: keyof Filters) => (e: { target: { value: string } }) => setFilters({ ...filters, [k]: e.target.value });
  return (
    <section className="panel picker">
      <h2>Pick player <span className="muted small">({list.length})</span></h2>
      <div className="filters">
        <input type="search" placeholder="Search player…" aria-label="Search player" value={filters.search} onChange={f("search")} />
        <select aria-label="Status filter" value={filters.status} onChange={f("status")}>
          <option value="available">Available</option>
          <option value="unsold">Unsold</option>
          <option value="all">All not sold</option>
        </select>
        <select aria-label="Type filter" value={filters.type} onChange={f("type")}>
          <option value="">All types</option>
          <option value="in">Indian</option>
          <option value="os">Overseas</option>
          <option value="wk">Keepers</option>
        </select>
        {sets.length > 0 && (
          <select aria-label="Set filter" value={sets.includes(filters.set) ? filters.set : ""} onChange={f("set")}>
            <option value="">All sets</option>
            {sets.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        )}
      </div>
      <div className="toolbar" style={{ marginBottom: 10 }}>
        <button className="btn sm primary" title="Lowest list number still available (N)" onClick={() => run(nextAction(filters))}>▶ Next in list</button>
        <button className="btn sm" onClick={() => run({ type: "lot.random", pool: "available", set: filters.set || undefined })}>🎲 Random available</button>
        <button className="btn sm" onClick={() => run({ type: "lot.random", pool: "unsold", set: filters.set || undefined })}>🎲 Random unsold</button>
      </div>
      <div className="plist">
        {list.slice(0, 300).map((p) => (
          <button
            key={p.id}
            disabled={!canOpen}
            title={canOpen ? `Put ${p.name} up for auction` : "Close the current player first / start the auction"}
            onClick={() => run({ type: "lot.open", playerId: p.id })}
          >
            <span>
              {p.sr != null && <span className="sr num">#{p.sr}</span>}
              <span className="nm">{p.name}</span>
              <PlayerTags p={p} />
            </span>
            <span className="num">{money(p.base)}</span>
            <span className="st">
              {[p.set, p.country, p.capped, p.originalTeam ? `2026: ${p.originalTeam}` : ""].filter(Boolean).join(" · ")}
              {p.status === "unsold" ? " · unsold" : ""}
            </span>
          </button>
        ))}
        {!list.length && <p className="empty">No players match.</p>}
      </div>
    </section>
  );
}

interface Filters {
  search: string;
  status: "available" | "unsold" | "all";
  type: "" | "in" | "os" | "wk";
  set: string;
}
const nextAction = (f: Filters): Action => ({ type: "lot.open", next: true, pool: f.status === "unsold" ? "unsold" : "available", set: f.set || undefined });

function PhaseBar({ instant, setInstant }: { instant: boolean; setInstant: (v: boolean) => void }) {
  const { s, run, confirm } = useAdmin();
  const p = s.phase;
  return (
    <div className="toolbar">
      <PhasePill phase={p} />
      {p === "setup" && <button className="btn green sm" onClick={() => run({ type: "phase", to: "live" })}>▶ Start auction</button>}
      {p === "live" && <button className="btn sm" onClick={() => run({ type: "phase", to: "paused" })}>⏸ Pause</button>}
      {p === "paused" && <button className="btn green sm" onClick={() => run({ type: "phase", to: "live" })}>▶ Resume</button>}
      {p === "done" && <button className="btn sm" onClick={() => run({ type: "phase", to: "live" })}>Reopen auction</button>}
      {(p === "live" || p === "paused") && (
        <button
          className="btn sm"
          disabled={!!s.lot}
          onClick={async () => (await confirm("Finish auction?", "Mark the auction as completed. You can reopen it later.", "Finish")) && run({ type: "phase", to: "done" })}
        >
          🏁 Finish
        </button>
      )}
      <label className="check small" style={{ marginInlineStart: "auto" }}>
        <input type="checkbox" checked={instant} onChange={(e) => setInstant(e.target.checked)} />
        Tap team = instant bid
      </label>
    </div>
  );
}

function Lot({ selected, setSelected, bid, instant }: { selected: string | null; setSelected: (id: string | null) => void; bid: (o: BidOpts) => void; instant: boolean }) {
  const { s, run, confirm, toast } = useAdmin();
  const [unit, setUnit] = useState<"L" | "Cr">("L");
  const [exact, setExact] = useState("");
  const lot = s.lot;
  if (!lot) {
    const msg =
      s.phase === "setup" ? "Set up teams & players, then press Start auction."
      : s.phase === "live" ? "Press N (or ▶ Next in list) for the next player in auction-list order, or click any player."
      : s.phase === "paused" ? "Auction paused." : "Auction completed.";
    return <p className="empty">{msg}</p>;
  }
  const p = playerById(s, lot.playerId)!;
  const leader = teamById(s, lot.leader);
  const next = bidAmount(s)!;
  const sel = teamById(s, selected);
  const selProblem = sel ? hardProblem(s, sel.id, next) ?? reserveProblem(s, sel.id, next) : null;
  const live = s.phase === "live";
  return (
    <>
      <div className="lothead">
        <div>
          <p className="set-line">{[p.sr != null ? `Lot #${p.sr}` : "", p.set].filter(Boolean).join(" · ")}</p>
          <h2 className="p-name">{p.name}</h2>
          <p className="p-meta small">
            {p.country}
            <PlayerTags p={p} />
            {p.capped && <span className="tag">{p.capped}</span>}
            {p.originalTeam && <span className="tag">2026: {p.originalTeam}</span>}
            <span>· Base <b className="num">{money(p.base)}</b></span>
          </p>
        </div>
        <button
          className="btn sm ghost"
          onClick={async () =>
            (lot.history.length === 0 || (await confirm("Withdraw player?", `${p.name} goes back to the pool and all ${lot.history.length} bids are discarded.`, "Withdraw"))) &&
            run({ type: "lot.withdraw" })
          }
        >
          Withdraw
        </button>
      </div>
      <div className="lotbid">
        <div>
          <p className="bid-label">{lot.bid ? "Current bid" : "No bids — opens at base"}</p>
          <p className="bid-amount num">{money(lot.bid || p.base)}</p>
        </div>
        <div>
          <p className="bid-label">Leader</p>
          <div className="leader">{leader ? <><TeamBadge team={leader} size="lg" /><span>{leader.name}</span></> : <span className="muted">No bids</span>}</div>
        </div>
        <div>
          <p className="bid-label">Next (default)</p>
          <p className="next num">{money(next)}</p>
          <p className="muted small">{lot.bid ? `+${money(increment(s.settings, lot.bid))} (${s.settings.incrementMode})` : ""}</p>
        </div>
      </div>
      <div>
        <p className="bid-label" style={{ marginBlockEnd: "0.5rem" }}>Bidding team</p>
        <div className="teamgrid">
          {s.teams.map((team, i) => {
            const t = teamStats(s, team.id)!;
            const hard = hardProblem(s, t.id, next);
            const soft = hard ? null : reserveProblem(s, t.id, next);
            return (
              <button
                key={t.id}
                className={`${lot.leader === t.id ? "leading" : ""} ${soft ? "warn" : ""}`}
                style={teamVars(t.color)}
                aria-pressed={selected === t.id}
                disabled={!!hard || lot.leader === t.id || !live}
                title={hard ?? soft ?? (lot.leader === t.id ? "Highest bidder" : `Select ${t.name}`)}
                onClick={() => (instant ? bid({ team: t.id }) : setSelected(selected === t.id ? null : t.id))}
              >
                {i < 10 && <kbd className="k">{(i + 1) % 10}</kbd>}
                <span><TeamBadge team={t} /></span>
                <span className="num small">{money(t.remaining)}</span>
                <span className="muted small num">{t.count}/{s.settings.maxSquad} · {t.overseas} OS</span>
                {hard && <span className="why">{hard.replace(`${t.short} `, "")}</span>}
              </button>
            );
          })}
        </div>
      </div>
      <p className="problem" role="status">{sel ? selProblem ?? `${sel.name} selected` : ""}</p>
      <div className="quick">
        <button type="button" className="btn primary lg" disabled={!live} onClick={() => bid({})}>
          {lot.bid ? `Bid ${money(next)}` : `Open at ${money(next)}`} <kbd>Enter</kbd>
        </button>
        {lot.bid > 0 &&
          s.settings.quickIncrements.map((q, i) => (
            <button type="button" key={q} className="btn lg" disabled={!live} title={`Bid ${money(lot.bid + q)}`} onClick={() => bid({ raise: q })}>
              +{money(q).replace("₹", "")} <kbd>{QUICK_KEYS[i]}</kbd>
            </button>
          ))}
      </div>
      <form
        className="custom"
        onSubmit={(e) => {
          e.preventDefault();
          const v = Number(exact);
          const amount = Math.round(unit === "Cr" ? v * 100 : v);
          if (!amount) return toast("Enter an amount.");
          bid({ amount });
          setExact("");
        }}
      >
        <input type="number" min={0} step="any" placeholder="Amount" aria-label="Exact bid amount" value={exact} onChange={(e) => setExact(e.target.value)} />
        <select aria-label="Unit" value={unit} onChange={(e) => setUnit(e.target.value as "L" | "Cr")}>
          <option value="L">Lakh</option>
          <option value="Cr">Crore</option>
        </select>
        <button className="btn">Bid exact amount</button>
      </form>
      <div className="closers">
        <button type="button" className="btn green" disabled={!lot.leader} onClick={() => run({ type: "lot.sold" })}>SOLD{leader ? ` to ${leader.short}` : ""} <kbd>S</kbd></button>
        <button type="button" className="btn red" disabled={!!lot.leader} onClick={() => run({ type: "lot.unsold" })}>UNSOLD <kbd>U</kbd></button>
        <button className="btn" disabled={!lot.history.length} onClick={() => run({ type: "bid.undo" })}>↶ Undo bid <kbd>Z</kbd></button>
        <button className={`btn ${lot.call === "once" ? "primary" : ""}`} onClick={() => run({ type: "call", value: lot.call === "once" ? null : "once" })}>Going once</button>
        <button className={`btn ${lot.call === "twice" ? "primary" : ""}`} onClick={() => run({ type: "call", value: lot.call === "twice" ? null : "twice" })}>Going twice <kbd>G</kbd></button>
      </div>
      <p className="keys">
        Keys: <kbd>1–0</kbd> select team · <kbd>Enter</kbd> default bid · <kbd>Q W E R…</kbd> quick raises · <kbd>G</kbd> going once/twice · <kbd>S</kbd> sold · <kbd>U</kbd> unsold · <kbd>Z</kbd> undo · <kbd>Esc</kbd> clear
      </p>
    </>
  );
}

function SalesAndLog() {
  const { s, run, confirm, form } = useAdmin();
  async function editSale(id: string) {
    const sale = s.sales.find((x) => x.id === id)!;
    const p = playerById(s, sale.playerId);
    const f = await form(`Correct sale: ${p?.name}`, (
      <>
        <Field label="Team">
          <select name="team" defaultValue={sale.team}>
            {s.teams.map((t) => <option key={t.id} value={t.id}>{t.short} — {t.name}</option>)}
          </select>
        </Field>
        <Field label="Price (lakhs)"><LakhsInput name="price" value={sale.price} /></Field>
      </>
    ));
    if (f) await run({ type: "sale.edit", id, team: f.get("team"), price: Number(f.get("price")) }, "Sale updated.");
  }
  return (
    <section className="logcol" style={{ display: "grid", gap: "var(--gap)" }}>
      <div className="panel">
        <h2>Sales</h2>
        <div className="loglist">
          {s.sales.length === 0 && <p className="muted small">No sales yet.</p>}
          {[...s.sales].reverse().slice(0, 40).map((x) => {
            const t = teamById(s, x.team);
            const p = playerById(s, x.playerId);
            return (
              <div key={x.id} className="sale-row">
                <div className="toolbar">
                  {t ? <TeamBadge team={t} /> : "?"}
                  <b>{p?.name ?? x.playerId}</b>
                  <b className="num" style={{ marginInlineStart: "auto" }}>{money(x.price)}</b>
                </div>
                <div className="toolbar">
                  <button className="btn sm ghost" onClick={() => editSale(x.id)}>Edit</button>
                  <button
                    className="btn sm ghost"
                    onClick={async () =>
                      (await confirm("Revert sale?", `${p?.name} returns to the pool and ${money(x.price)} is refunded to ${t?.short}.`, "Revert")) &&
                      run({ type: "sale.revert", id: x.id }, "Sale reverted.")
                    }
                  >
                    Revert
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="panel">
        <h2>Log</h2>
        <div className="loglist">
          {[...s.log].reverse().slice(0, 60).map((l) => (
            <div key={l.id}>
              <time dateTime={new Date(l.at).toISOString()}>{new Date(l.at).toLocaleTimeString()}</time>
              {l.message}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

interface BidOpts {
  team?: string;
  raise?: number;
  amount?: number;
}

export default function Console({ active }: { active: boolean }) {
  const api = useAdmin();
  const { s, run, toast } = api;
  const [selected, setSelected] = useState<string | null>(null);
  const [instant, setInstantState] = useState(false);
  const [filters, setFilters] = useState<Filters>({ search: "", status: "available", type: "", set: "" });
  useEffect(() => setInstantState(localStorage.getItem("mockAuctionInstant") === "1"), []);
  const setInstant = (v: boolean) => {
    setInstantState(v);
    localStorage.setItem("mockAuctionInstant", v ? "1" : "0");
  };
  // Clear a selection that no longer makes sense (team removed, player closed).
  useEffect(() => {
    if (!s.lot || (selected && !teamById(s, selected))) setSelected(null);
  }, [s, selected]);

  async function bid(o: BidOpts) {
    if (!s.lot) return;
    const team = o.team ?? selected;
    if (!team) return toast("Select the bidding team first (click a team or press its number).");
    if (await run({ type: "bid", expect: s.lot.bid, ...o, team })) setSelected(null);
  }

  // Keyboard shortcuts read the latest values through a ref.
  const latest = useRef({ s, selected, instant, filters, bid, run });
  latest.current = { s, selected, instant, filters, bid, run };
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const { s, selected, instant, filters, bid, run } = latest.current;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement;
      if (document.querySelector("dialog[open]") || target.closest("input, select, textarea")) return;
      const k = e.key.toLowerCase();
      const lot = s.lot;
      if (k === "n" && !lot) return void run(nextAction(filters));
      if (!lot) return;
      if (/^[0-9]$/.test(k)) {
        const t = s.teams[k === "0" ? 9 : Number(k) - 1];
        if (!t) return;
        e.preventDefault();
        if (instant) return void bid({ team: t.id });
        return setSelected(selected === t.id ? null : t.id);
      }
      if (k === "escape") return setSelected(null);
      if (k === "enter" && !target.closest("button")) {
        e.preventDefault();
        return void bid({});
      }
      const qi = "qwertyui".indexOf(k);
      if (qi >= 0 && lot.bid && s.settings.quickIncrements[qi]) return void bid({ raise: s.settings.quickIncrements[qi] });
      if (k === "s" && lot.leader) return void run({ type: "lot.sold" });
      if (k === "u" && !lot.leader) return void run({ type: "lot.unsold" });
      if (k === "z" && lot.history.length) return void run({ type: "bid.undo" });
      if (k === "g") return void run({ type: "call", value: lot.call === null ? "once" : lot.call === "once" ? "twice" : null });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active]);

  return (
    <section className={`admin console ${active ? "" : "hidden"}`}>
      <Picker filters={filters} setFilters={setFilters} />
      <section className="panel lotcard">
        <PhaseBar instant={instant} setInstant={setInstant} />
        <div className="lotcard">
          <Lot selected={selected} setSelected={setSelected} bid={bid} instant={instant} />
        </div>
      </section>
      <SalesAndLog />
    </section>
  );
}
