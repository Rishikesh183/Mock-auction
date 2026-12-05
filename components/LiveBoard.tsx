"use client";
import { useEffect, useRef, useState } from "react";
import {
  contest,
  onHold,
  money,
  playerById,
  teamById,
  teamStats,
  type AuctionEvent,
  type State,
} from "@/lib/engine";
import { onColor } from "@/lib/format";
import { useAuction } from "@/lib/useAuction";
import { FollowButton, PROMPT_EVENT } from "./Follow";
import { Nav, PlayerTags, SetupNotice, teamVars, TopBar } from "./ui";

const leadVars = (color?: string) =>
  color
    ? ({ "--lead": color, "--on-lead": onColor(color) } as React.CSSProperties)
    : undefined;

function Stage({ s, stamp }: { s: State; stamp: AuctionEvent | null }) {
  const lot = s.lot;
  const stampEl = stamp && <Stamp s={s} ev={stamp} />;
  if (!lot) {
    const last = s.sales.at(-1);
    const lastP = last && playerById(s, last.playerId);
    const lastT = last && teamById(s, last.team);
    const head =
      s.phase === "done"
        ? "Auction complete"
        : s.phase === "setup"
          ? "Starting soon"
          : s.phase === "paused"
            ? "Coming soon"
            : "Next player coming up";
    return (
      <section
        className="stage idle"
        aria-label="Player on the block"
        style={leadVars(lastT?.color)}
      >
        <p className="kicker">{s.settings.title}</p>
        <h1 className="p-name">{head}</h1>
        {lastP && lastT && last && (
          <div className="slab">
            <span className="slab-label">Last sold</span>
            <span className="slab-player">{lastP.name}</span>
            <b className="num">{money(last.price)}</b>
            <span className="slab-team">{lastT.short}</span>
          </div>
        )}
        {stampEl}
      </section>
    );
  }
  const p = playerById(s, lot.playerId)!;
  const leader = teamById(s, lot.leader);
  const facts = [
    p.country,
    p.role,
    p.style,
    p.age ? `Age ${p.age}` : "",
    p.capped,
    p.originalTeam ? `IPL 2026: ${p.originalTeam}` : "",
  ].filter(Boolean);
  return (
    <section
      className={`stage ${leader ? "has-lead" : ""}`}
      aria-label="Player on the block"
      style={leadVars(leader?.color)}
    >
      {leader && (
        <span className="ghost-code" aria-hidden="true">
          {leader.short}
        </span>
      )}
      {lot.call && (
        <div className="call" role="status">
          {lot.call === "once" ? "Going once" : "Going twice"}
        </div>
      )}
      <p className="kicker">
        {[p.sr ? `Lot ${p.sr}` : "", p.set].filter(Boolean).join("  ·  ")}
        <PlayerTags p={p} />
      </p>
      <h1 className="p-name">{p.name}</h1>
      <p className="p-facts">{facts.join("  ·  ")}</p>
      <p className="base">
        Base price <b className="num">{money(p.base)}</b>
        {lot.history.length > 0 && (
          <>
            {" "}
            · {lot.history.length} bid{lot.history.length === 1 ? "" : "s"}
          </>
        )}
      </p>
      <div className={`slab ${leader ? "" : "empty"}`}>
        <span className="slab-label">
          {leader ? "Current bid" : "Opening at"}
        </span>
        <b key={lot.bid} className={`num bid ${lot.bid ? "bump" : ""}`}>
          {money(lot.bid || p.base)}
        </b>
        {leader ? (
          <span className="slab-team">
            <span className="code">{leader.short}</span>
            <span className="tname">{leader.name}</span>
          </span>
        ) : (
          <span className="slab-team">
            <span className="tname">Waiting for the first bid</span>
          </span>
        )}
      </div>
      {stampEl}
    </section>
  );
}

function Stamp({ s, ev }: { s: State; ev: AuctionEvent }) {
  const p = playerById(s, ev.playerId);
  const t = teamById(s, ev.team);
  if (!p) return null;
  return (
    <div className={`stamp ${ev.type}`}>
      <div>
        <p className="big">{ev.type === "sold" ? "Sold" : "Unsold"}</p>
        <p className="sub">
          {p.name}
          {t ? ` → ${t.short} · ${money(ev.price)}` : ""}
        </p>
      </div>
    </div>
  );
}

function announcement(s: State, ev: AuctionEvent): string {
  const p = playerById(s, ev.playerId);
  const t = teamById(s, ev.team);
  if (ev.type === "lot" && p) return `${p.name} is up. Base ${money(p.base)}.`;
  if (ev.type === "bid" && t) return `${t.short} bids ${money(ev.amount)}.`;
  if (ev.type === "sold" && p && t)
    return `Sold: ${p.name} to ${t.name} for ${money(ev.price)}.`;
  if (ev.type === "unsold" && p) return `${p.name} unsold.`;
  return "";
}

/** "MI v CSK · Out: RCB": who is contesting the player (two-team rule). */
function ContestLine({ s }: { s: State }) {
  const lot = s.lot!;
  const { leader, challenger } = contest(lot);
  const code = (id: string | null) => teamById(s, id)?.short ?? "";
  if (!leader && !lot.dropped.length) return null;
  return (
    <p className="duel-line">
      {leader && challenger ? <span><b>{code(leader)}</b> v <b>{code(challenger)}</b></span> : leader ? <span><b>{code(leader)}</b> leads</span> : null}
      {lot.dropped.length > 0 && <span>Out: {lot.dropped.map(code).join(", ")}</span>}
    </p>
  );
}

export default function LiveBoard() {
  // The OBS overlay is on the stream: it gets the same instant updates as the admin.
  const [obs] = useState(() => typeof location !== "undefined" && new URLSearchParams(location.search).has("obs"));
  const { state: s, status, error } = useAuction({ priority: obs });
  const seen = useRef<number | null>(null);
  const [stamp, setStamp] = useState<AuctionEvent | null>(null);
  const [said, setSaid] = useState("");

  useEffect(() => {
    // ?obs = transparent background for an OBS browser source
    document.body.classList.toggle(
      "obs",
      new URLSearchParams(location.search).has("obs"),
    );
  }, []);

  const evId = s?.lastEvent?.id;
  useEffect(() => {
    if (!s) return;
    const ev = s.lastEvent;
    if (seen.current !== null && ev && ev.id !== seen.current) {
      if (ev.type === "sold" || ev.type === "unsold") setStamp(ev);
      else if (ev.type === "lot") setStamp(null);
      const msg = announcement(s, ev);
      if (msg) setSaid(msg);
    }
    seen.current = ev?.id ?? 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evId]);

  useEffect(() => {
    if (!stamp) return;
    const t = setTimeout(() => setStamp(null), 4500);
    return () => clearTimeout(t);
  }, [stamp]);

  // Watched the auction finish live: offer the Cricmawa card once (never on a page that loads already done).
  const phase = s?.phase;
  const lastPhase = useRef(phase);
  useEffect(() => {
    if (lastPhase.current && lastPhase.current !== "done" && phase === "done") {
      const t = setTimeout(
        () => window.dispatchEvent(new Event(PROMPT_EVENT)),
        5000,
      );
      lastPhase.current = phase;
      return () => clearTimeout(t);
    }
    lastPhase.current = phase;
  }, [phase]);

  useEffect(() => {
    if (s) document.title = `${s.settings.title} — Live`;
  }, [s?.settings.title]); // eslint-disable-line react-hooks/exhaustive-deps

  const header = (
    <TopBar
      title={s?.settings.title}
      subtitle={s?.settings.subtitle}
      phase={s?.phase}
      status={status}
    >
      <Nav active="/" />
    </TopBar>
  );
  if (!s)
    return (
      <>
        {header}
        <SetupNotice status={status} error={error} />
      </>
    );

  const hist = s.lot ? [...s.lot.history].reverse().slice(0, 10) : [];
  const recent = s.sales.slice(-6).reverse();
  const spent = s.sales.reduce((n, x) => n + x.price, 0);
  const unsold = s.players.filter((p) => p.status === "unsold").length;
  const pool = s.players.filter((p) => p.status === "available").length;
  return (
    <>
      {header}
      <main className="live-board">
        <div className="ribbon-row">
          <dl className="ribbon" aria-label="Auction so far">
            <div>
              <dt>Sold</dt>
              <dd className="num">{s.sales.length}</dd>
            </div>
            <div>
              <dt>Spent</dt>
              <dd className="num">{money(spent)}</dd>
            </div>
            <div>
              <dt>Unsold</dt>
              <dd className="num">{unsold}</dd>
            </div>
            <div>
              <dt>In pool</dt>
              <dd className="num">{pool}</dd>
            </div>
          </dl>
          <FollowButton />
        </div>
        <Stage s={s} stamp={stamp} />
        <aside className="live-side" aria-label="Bids and sales">
          <section aria-labelledby="bids-h">
            <h2 id="bids-h" className="side-h">
              Bids
            </h2>
            {s.lot && <ContestLine s={s} />}
            {hist.length ? (
              <ol className="ladder">
                {hist.map((b, i) => {
                  const t = teamById(s, b.team);
                  const prev = s.lot!.history[s.lot!.history.length - 2 - i];
                  return (
                    <li
                      key={`${b.at}-${i}`}
                      style={t ? teamVars(t.color) : undefined}
                      className={i === 0 ? "top" : ""}
                    >
                      <span className="code">{t?.short ?? "?"}</span>
                      <b className="num">{money(b.amount)}</b>
                      <span className="num up">
                        {prev
                          ? `+${money(b.amount - prev.amount).replace("₹", "")}`
                          : "open"}
                      </span>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="muted small">
                {s.lot ? "No bids yet." : "Bids appear here."}
              </p>
            )}
          </section>
          <section aria-labelledby="sold-h">
            <h2 id="sold-h" className="side-h">
              Just sold
            </h2>
            {recent.length ? (
              <ul className="sold-list">
                {recent.map((x) => {
                  const t = teamById(s, x.team);
                  return (
                    <li key={x.id} style={t ? teamVars(t.color) : undefined}>
                      <span className="code">{t?.short ?? "?"}</span>
                      <span className="pname">
                        {playerById(s, x.playerId)?.name ?? "?"}
                      </span>
                      <b className="num">{money(x.price)}</b>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted small">No sales yet.</p>
            )}
          </section>
        </aside>
        <ul className="purses" aria-label="Team purses">
          {s.teams.map((team) => {
            const t = teamStats(s, team.id)!;
            const leading = s.lot?.leader === t.id;
            return (
              <li
                key={t.id}
                className={leading ? "leading" : ""}
                style={teamVars(t.color)}
              >
                <span className="code">{t.short}</span>
                {leading && <span className="flag">Bidding</span>}
                {/* While a team leads, its bid is on hold: shown off the purse, back if outbid. */}
                <b className="num" title={leading ? `${money(s.lot!.bid)} on hold` : undefined}>{money(t.remaining - onHold(s, t.id))}</b>
                <span className="sq num">
                  {t.count}/{s.settings.maxSquad} · {t.overseas} OS
                </span>
                <span className="fill" aria-hidden="true">
                  <i
                    style={{
                      inlineSize: `${Math.min(100, (t.count / s.settings.maxSquad) * 100)}%`,
                    }}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      </main>
      <div className="sr-only" aria-live="polite">
        {said}
      </div>
    </>
  );
}
