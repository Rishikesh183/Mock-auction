"use client";
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { display } from "@/app/fonts";
import { bidAmount, hardProblem, maxBid, money, playerById, reserveProblem, teamById, teamStats, type Action, type Player } from "@/lib/engine";
import { downloadAllCards } from "@/lib/shareAll";
import { PhasePill, PlayerTags, TeamBadge, teamVars } from "../ui";
import { Field, LakhsInput, useAdmin } from "./context";

const RAISE_KEYS = "QWERTY";

// ---------------- players (left) ----------------
interface Filters {
  search: string;
  status: "available" | "unsold" | "all";
  type: "" | "in" | "os" | "wk";
  set: string;
}
const nextAction = (f: Filters): Action => ({ type: "lot.open", next: true, pool: f.status === "unsold" ? "unsold" : "available", set: f.set || undefined });

const PlayerRow = memo(function PlayerRow({ p, canOpen, onOpen }: { p: Player; canOpen: boolean; onOpen: (id: string) => void }) {
  return (
    <li>
      <button
        type="button"
        disabled={!canOpen}
        title={canOpen ? `Put ${p.name} up for auction` : "Close the current player first / start the auction"}
        onClick={() => onOpen(p.id)}
      >
        <span className="sr num">{p.sr ?? ""}</span>
        <span className="nm">{p.name}</span>
        <PlayerTags p={p} />
        <span className="num base">{money(p.base)}</span>
        <span className="st">{[p.set, p.country, p.originalTeam ? `2026 ${p.originalTeam}` : ""].filter(Boolean).join(" · ")}</span>
      </button>
    </li>
  );
});

function Players({ filters, setFilters, search }: { filters: Filters; setFilters: (f: Filters) => void; search: React.RefObject<HTMLInputElement | null> }) {
  const { s, run } = useAdmin();
  const players = s.players;
  const sets = useMemo(
    () => [...new Set([...players].sort((a, b) => (a.sr ?? 1e9) - (b.sr ?? 1e9)).map((p) => p.set).filter(Boolean))],
    [players],
  );
  const counts = useMemo(() => {
    let available = 0, unsold = 0;
    for (const p of players) p.status === "available" ? available++ : p.status === "unsold" ? unsold++ : 0;
    return { available, unsold };
  }, [players]);
  // Typing stays smooth: the list filters a moment later, without blocking keystrokes.
  const q = useDeferredValue(filters.search.trim().toLowerCase());
  const list = useMemo(
    () =>
      players
        .filter((p) => (filters.status === "all" ? p.status !== "sold" : p.status === filters.status))
        .filter((p) => !filters.type || (filters.type === "os" ? p.overseas : filters.type === "in" ? !p.overseas : p.keeper))
        .filter((p) => !filters.set || p.set === filters.set)
        .filter((p) => !q || p.name.toLowerCase().includes(q) || p.country.toLowerCase().includes(q) || p.originalTeam.toLowerCase() === q || String(p.sr) === q)
        .sort((a, b) => (a.sr ?? 1e9) - (b.sr ?? 1e9) || b.base - a.base || a.name.localeCompare(b.name)),
    [players, filters.status, filters.type, filters.set, q],
  );
  const canOpen = s.phase === "live" && !s.lot;
  const open = useMemo(() => (id: string) => void run({ type: "lot.open", playerId: id }), [run]);
  const f = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters({ ...filters, [k]: v });
  return (
    <section className="panel players" aria-labelledby="players-title">
      <div className="panel-head">
        <h2 id="players-title">Players</h2>
        <span className="muted small num">{list.length} shown</span>
      </div>
      <input
        ref={search}
        type="search"
        placeholder="Search name, country, list no.  ( / )"
        aria-label="Search players"
        value={filters.search}
        onChange={(e) => f("search", e.target.value)}
        onKeyDown={(e) => {
          // Enter puts the first match up for auction.
          if (e.key === "Enter" && list[0] && canOpen) {
            e.preventDefault();
            open(list[0].id);
            f("search", "");
          }
        }}
      />
      <div className="seg" role="radiogroup" aria-label="Which players">
        {([["available", `Available ${counts.available}`], ["unsold", `Unsold ${counts.unsold}`], ["all", "All"]] as const).map(([v, label]) => (
          <label key={v}>
            <input type="radio" name="pstatus" checked={filters.status === v} onChange={() => f("status", v)} />
            {label}
          </label>
        ))}
      </div>
      <div className="chips">
        <div className="seg small" role="radiogroup" aria-label="Player type">
          {([["", "All"], ["in", "Indian"], ["os", "Overseas"], ["wk", "WK"]] as const).map(([v, label]) => (
            <label key={v}>
              <input type="radio" name="ptype" checked={filters.type === v} onChange={() => f("type", v)} />
              {label}
            </label>
          ))}
        </div>
        {sets.length > 0 && (
          <select aria-label="Set" value={sets.includes(filters.set) ? filters.set : ""} onChange={(e) => f("set", e.target.value)}>
            <option value="">All sets</option>
            {sets.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        )}
      </div>
      <ul className="plist scroller">
        {list.slice(0, 400).map((p) => <PlayerRow key={p.id} p={p} canOpen={canOpen} onOpen={open} />)}
        {!list.length && <li className="empty">No players match.</li>}
      </ul>
    </section>
  );
}

// ---------------- phase strip ----------------
function PhaseBar() {
  const { s, run, confirm, toast } = useAdmin();
  const p = s.phase;
  const [busy, setBusy] = useState(false);
  return (
    <div className="phasebar">
      <PhasePill phase={p} />
      {p === "setup" && <button className="btn green sm" onClick={() => run({ type: "phase", to: "live" })}>▶ Start auction</button>}
      {p === "live" && <button className="btn sm" onClick={() => run({ type: "phase", to: "paused" })}>⏸ Pause</button>}
      {p === "paused" && <button className="btn green sm" onClick={() => run({ type: "phase", to: "live" })}>▶ Resume</button>}
      {p === "done" && <button className="btn sm" onClick={() => run({ type: "phase", to: "live" })}>Reopen auction</button>}
      {(p === "live" || p === "paused") && (
        <button
          className="btn sm ghost"
          disabled={!!s.lot}
          title={s.lot ? "Close the current player first" : "Finish the auction"}
          onClick={async () => (await confirm("Finish auction?", "Mark the auction as completed. You can reopen it later.", "Finish")) && run({ type: "phase", to: "done" })}
        >
          🏁 Finish
        </button>
      )}
      <button
        className={`btn sm ${p === "done" ? "primary" : "ghost"} push`}
        disabled={busy || !s.teams.length}
        title="One ZIP with every team's squad post"
        onClick={async () => {
          setBusy(true);
          try {
            const font = display.style.fontFamily;
            const n = await downloadAllCards(s, { format: "post", theme: "team", headline: "MY SQUAD", prices: true, stats: true, credit: true, crewAt: "top", font });
            toast(`Downloaded ${n} team cards.`, true);
          } catch (e) {
            toast(`Could not make the cards: ${(e as Error).message}`);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Making cards…" : "⬇ All team cards"}
      </button>
    </div>
  );
}

// ---------------- the player on the block (centre) ----------------
type Raise = { kind: "next" } | { kind: "plus"; by: number } | { kind: "exact"; amount: number };

function Idle({ filters }: { filters: Filters }) {
  const { s, run } = useAdmin();
  const live = s.phase === "live";
  const next = useMemo(
    () => s.players.filter((p) => p.status === (filters.status === "unsold" ? "unsold" : "available") && (!filters.set || p.set === filters.set)).sort((a, b) => (a.sr ?? 1e9) - (b.sr ?? 1e9))[0],
    [s.players, filters.status, filters.set],
  );
  const unsold = s.players.filter((p) => p.status === "unsold").length;
  return (
    <div className="idle">
      <p className="muted">
        {s.phase === "setup" ? "Set up teams and players, then press Start auction." : s.phase === "paused" ? "Auction paused." : s.phase === "done" ? "Auction complete. Download every team's card with “All team cards”." : "Who's next?"}
      </p>
      {live && (
        <>
          <button className="btn primary xl" disabled={!next} onClick={() => run(nextAction(filters))}>
            <span>▶ Next in list <kbd>N</kbd></span>
            <small>{next ? `${next.sr != null ? `#${next.sr} ` : ""}${next.name} · ${money(next.base)}` : "No players left in this list"}</small>
          </button>
          <div className="row2">
            <button className="btn lg" onClick={() => run({ type: "lot.random", pool: "available", set: filters.set || undefined })}>🎲 Random available</button>
            <button className="btn lg" disabled={!unsold} onClick={() => run({ type: "lot.random", pool: "unsold", set: filters.set || undefined })}>🎲 Random unsold ({unsold})</button>
          </div>
          <p className="muted small">Or pick a player on the left (search + Enter).</p>
        </>
      )}
    </div>
  );
}

function Block({ raise, setRaise, bid }: { raise: Raise; setRaise: (r: Raise) => void; bid: (team: string) => void }) {
  const { s, run, confirm } = useAdmin();
  const [exact, setExact] = useState("");
  const [unit, setUnit] = useState<"L" | "Cr">("L");
  const lot = s.lot!;
  const p = playerById(s, lot.playerId)!;
  const leader = teamById(s, lot.leader);
  const live = s.phase === "live";
  const amountFor = (r: Raise) => (r.kind === "exact" ? r.amount : bidAmount(s, r.kind === "plus" && lot.bid ? r.by : null)!);
  const next = amountFor(raise);
  const raises: Raise[] = [{ kind: "next" }, ...(lot.bid ? s.settings.quickIncrements.slice(0, RAISE_KEYS.length).map((by) => ({ kind: "plus" as const, by })) : [])];
  const same = (a: Raise, b: Raise) => a.kind === b.kind && (a.kind !== "plus" || (b.kind === "plus" && a.by === b.by));

  return (
    <div className="block">
      <header className="lothead">
        <div>
          <p className="set-line">{[p.sr != null ? `Lot #${p.sr}` : "", p.set, p.country, p.capped, p.originalTeam ? `2026: ${p.originalTeam}` : ""].filter(Boolean).join(" · ")}</p>
          <h2 className="p-name">{p.name} <PlayerTags p={p} /></h2>
        </div>
      </header>

      <div className="bidline">
        <div className="amount">
          <p className="bid-label">{lot.bid ? "Current bid" : `Base · no bids yet`}</p>
          <p className="bid-amount num">{money(lot.bid || p.base)}</p>
        </div>
        <div className="leader">
          {leader ? <><TeamBadge team={leader} size="lg" /><span>{leader.name}</span></> : <span className="muted">No bids yet</span>}
          {lot.call && <span className={`call ${lot.call}`}>Going {lot.call}</span>}
        </div>
      </div>

      <div className="raise">
        <p className="bid-label" id="raise-label">Next bid <b className="num">{money(next)}</b> <span className="muted">· then tap the team</span></p>
        <div className="raise-row">
        <div className="seg big" role="radiogroup" aria-labelledby="raise-label">
          {raises.map((r, i) => (
            <label key={i}>
              <input type="radio" name="raise" checked={same(raise, r)} onChange={() => setRaise(r)} />
              {r.kind === "next" ? (lot.bid ? `+${money(amountFor(r) - lot.bid).replace("₹", "")}` : "Base") : `+${money(r.kind === "plus" ? r.by : 0).replace("₹", "")}`}
              {i > 0 && <kbd>{RAISE_KEYS[i - 1]}</kbd>}
            </label>
          ))}
        </div>
          <form
            className={`exact ${raise.kind === "exact" ? "on" : ""}`}
            onSubmit={(e) => {
              e.preventDefault();
              const v = Number(exact);
              if (!v) return;
              setRaise({ kind: "exact", amount: Math.round(unit === "Cr" ? v * 100 : v) });
            }}
          >
            <input type="number" min={0} step="any" placeholder="Exact" aria-label="Exact bid amount" value={exact} onChange={(e) => setExact(e.target.value)} />
            <select aria-label="Unit" value={unit} onChange={(e) => setUnit(e.target.value as "L" | "Cr")}>
              <option value="L">L</option>
              <option value="Cr">Cr</option>
            </select>
            <button className="btn sm">Set</button>
          </form>
        </div>
      </div>

      <div className="teamgrid" role="group" aria-label="Bid for team">
        {s.teams.map((team, i) => {
          const t = teamStats(s, team.id)!;
          const hard = hardProblem(s, t.id, next);
          const soft = hard ? null : reserveProblem(s, t.id, next);
          const lead = lot.leader === t.id;
          return (
            <button
              key={t.id}
              type="button"
              className={`${lead ? "leading" : ""} ${soft ? "warn" : ""}`}
              style={teamVars(t.color)}
              disabled={!!hard || lead || !live}
              title={hard ?? soft ?? (lead ? "Highest bidder" : `${t.name} bids ${money(next)}`)}
              onClick={() => bid(t.id)}
            >
              <span className="code">{t.short}</span>
              {i < 10 && <kbd className="k">{(i + 1) % 10}</kbd>}
              <span className="num purse">{money(t.remaining)}</span>
              <span className="muted small num meta">max {money(maxBid(s, t.id)).replace("₹", "")} · {t.count}/{s.settings.maxSquad} · {t.overseas} OS</span>
              {lead ? <span className="why lead">Leading</span> : hard ? <span className="why">{hard.replace(`${t.short} `, "")}</span> : soft ? <span className="why soft">Reserve warning</span> : null}
            </button>
          );
        })}
      </div>

      <div className="closers">
        <button type="button" className="btn green" disabled={!lot.leader} onClick={() => run({ type: "lot.sold" })}>SOLD{leader ? ` to ${leader.short} · ${money(lot.bid)}` : ""} <kbd>S</kbd></button>
        <button type="button" className="btn red" disabled={!!lot.leader} onClick={() => run({ type: "lot.unsold" })}>UNSOLD <kbd>U</kbd></button>
        <button type="button" className="btn" disabled={!lot.history.length} onClick={() => run({ type: "bid.undo" })}>↶ Undo bid <kbd>Z</kbd></button>
        <button type="button" className={`btn ${lot.call ? "primary" : ""}`} onClick={() => run({ type: "call", value: lot.call === null ? "once" : lot.call === "once" ? "twice" : null })}>
          {lot.call === "once" ? "Going twice" : lot.call === "twice" ? "Clear call" : "Going once"} <kbd>G</kbd>
        </button>
        <button
          type="button"
          className="btn ghost"
          title="Back to the pool, bids discarded"
          onClick={async () =>
            (lot.history.length === 0 || (await confirm("Withdraw player?", `${p.name} goes back to the pool and all ${lot.history.length} bids are discarded.`, "Withdraw"))) &&
            run({ type: "lot.withdraw" })
          }
        >
          Withdraw
        </button>
      </div>
    </div>
  );
}

// ---------------- sales / unsold / log (right) ----------------
function SideTabs() {
  const { s, run, confirm, form } = useAdmin();
  const [tab, setTab] = useState<"sales" | "unsold" | "log">("sales");
  const unsold = useMemo(() => s.players.filter((p) => p.status === "unsold").sort((a, b) => (a.sr ?? 1e9) - (b.sr ?? 1e9)), [s.players]);
  const canOpen = s.phase === "live" && !s.lot;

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

  const tabs = [["sales", `Sales ${s.sales.length}`], ["unsold", `Unsold ${unsold.length}`], ["log", "Log"]] as const;
  return (
    <section className="panel side-tabs" aria-label="Sales, unsold players and log">
      <div className="seg" role="tablist" aria-label="Show">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === "sales" && (
        <ul className="loglist scroller" role="tabpanel">
          {s.sales.length === 0 && <li className="muted small">No sales yet.</li>}
          {[...s.sales].reverse().slice(0, 60).map((x) => {
            const t = teamById(s, x.team);
            const p = playerById(s, x.playerId);
            return (
              <li key={x.id} className="item">
                <div className="line">
                  {t ? <TeamBadge team={t} /> : "?"}
                  <b className="grow">{p?.name ?? x.playerId}</b>
                  <b className="num">{money(x.price)}</b>
                </div>
                <div className="acts">
                  <button className="btn sm ghost icon" aria-label={`Edit sale of ${p?.name ?? "player"}`} title="Edit sale" onClick={() => editSale(x.id)}>✎</button>
                  <button
                    className="btn sm ghost icon"
                    aria-label={`Revert sale of ${p?.name ?? "player"}`}
                    title="Revert sale"
                    onClick={async () =>
                      (await confirm("Revert sale?", `${p?.name} returns to the pool and ${money(x.price)} is refunded to ${t?.short}.`, "Revert")) &&
                      run({ type: "sale.revert", id: x.id }, "Sale reverted.")
                    }
                  >
                    ↺
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {tab === "unsold" && (
        <>
          {unsold.length > 1 && (
            <button
              className="btn sm"
              onClick={async () =>
                (await confirm("All unsold back to the pool?", `${unsold.length} unsold players become available again, e.g. for a second round.`, "Move all")) &&
                run({ type: "unsold.toPool" }, "Unsold players are back in the pool.")
              }
            >
              ↺ All {unsold.length} back to pool
            </button>
          )}
          <ul className="loglist scroller" role="tabpanel">
            {unsold.length === 0 && <li className="muted small">No unsold players.</li>}
            {unsold.map((p) => (
              <li key={p.id} className="item">
                <div className="line">
                  <b className="grow">{p.sr != null && <span className="sr num">#{p.sr} </span>}{p.name}</b>
                  <span className="num">{money(p.base)}</span>
                </div>
                <div className="acts">
                  <button className="btn sm ghost" disabled={!canOpen} title={canOpen ? "" : "Close the current player first"} onClick={() => run({ type: "lot.open", playerId: p.id })}>
                    Put up now
                  </button>
                  <button
                    className="btn sm ghost"
                    onClick={async () =>
                      (await confirm("Revert unsold?", `${p.name} goes back to the available pool.`, "Revert")) &&
                      run({ type: "player.status", id: p.id, status: "available" }, `${p.name} is back in the pool.`)
                    }
                  >
                    Revert
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {tab === "log" && (
        <ul className="loglist scroller log" role="tabpanel">
          {[...s.log].reverse().slice(0, 80).map((l) => (
            <li key={l.id}>
              <time dateTime={new Date(l.at).toISOString()}>{new Date(l.at).toLocaleTimeString()}</time>
              {l.message}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------- console ----------------
export default function Console({ active }: { active: boolean }) {
  const { s, run } = useAdmin();
  const [filters, setFilters] = useState<Filters>({ search: "", status: "available", type: "", set: "" });
  const [raise, setRaise] = useState<Raise>({ kind: "next" });
  const search = useRef<HTMLInputElement>(null);

  // A new player, or any bid, puts the raise back to the normal increment.
  const lotKey = s.lot ? `${s.lot.playerId}:${s.lot.history.length}` : "";
  useEffect(() => setRaise({ kind: "next" }), [lotKey]);

  function bid(team: string) {
    if (!s.lot) return;
    const r = raise;
    const action: Action =
      r.kind === "exact" ? { type: "bid", team, amount: r.amount, expect: s.lot.bid }
      : r.kind === "plus" && s.lot.bid ? { type: "bid", team, raise: r.by, expect: s.lot.bid }
      : { type: "bid", team, expect: s.lot.bid };
    void run(action);
  }

  // Keyboard shortcuts read the latest values through a ref.
  const latest = useRef({ s, filters, bid, run, raise });
  latest.current = { s, filters, bid, run, raise };
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const { s, filters, bid, run } = latest.current;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement;
      if (document.querySelector("dialog[open]") || target.closest("input, select, textarea")) return;
      const k = e.key.toLowerCase();
      if (k === "/") {
        e.preventDefault();
        search.current?.focus();
        return;
      }
      const lot = s.lot;
      if (k === "n" && !lot && s.phase === "live") return void run(nextAction(filters));
      if (!lot) return;
      if (/^[0-9]$/.test(k)) {
        const t = s.teams[k === "0" ? 9 : Number(k) - 1];
        if (!t) return;
        e.preventDefault();
        return bid(t.id);
      }
      if (k === "escape") return setRaise({ kind: "next" });
      const ri = RAISE_KEYS.toLowerCase().indexOf(k);
      if (ri >= 0 && lot.bid && s.settings.quickIncrements[ri]) return setRaise({ kind: "plus", by: s.settings.quickIncrements[ri] });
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
      <Players filters={filters} setFilters={setFilters} search={search} />
      <section className="panel centre" aria-label="Player on the block">
        <PhaseBar />
        {s.lot ? <Block raise={raise} setRaise={setRaise} bid={bid} /> : <Idle filters={filters} />}
        <p className="keys">
          <kbd>N</kbd> next · <kbd>/</kbd> search · <kbd>1–0</kbd> team bids · <kbd>Q W E R T Y</kbd> raise · <kbd>S</kbd> sold · <kbd>U</kbd> unsold · <kbd>Z</kbd> undo · <kbd>G</kbd> going · <kbd>Esc</kbd> normal raise
        </p>
      </section>
      <SideTabs />
    </section>
  );
}

