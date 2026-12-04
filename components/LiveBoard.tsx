"use client";
import { useEffect, useRef, useState } from "react";
import { money, playerById, teamById, teamStats, type AuctionEvent, type State } from "@/lib/engine";
import { initials } from "@/lib/format";
import { useAuction } from "@/lib/useAuction";
import { Nav, PlayerTags, SetupNotice, TeamBadge, teamVars, TopBar } from "./ui";

function Stage({ s, stamp }: { s: State; stamp: AuctionEvent | null }) {
  const lot = s.lot;
  const stampEl = stamp && <Stamp s={s} ev={stamp} />;
  if (!lot) {
    const last = s.sales.at(-1);
    const lastP = last && playerById(s, last.playerId);
    const lastT = last && teamById(s, last.team);
    const head = s.phase === "done" ? "Auction complete" : s.phase === "setup" ? "Starting soon" : s.phase === "paused" ? "Short break" : "Next player coming up";
    return (
      <section className="stage" aria-label="Player on the block">
        <div className="waiting">
          <span className="set-line">{s.settings.title}</span>
          <b>{head}</b>
          {lastP && lastT && (
            <p>
              Last sold: <strong>{lastP.name}</strong> → <TeamBadge team={lastT} /> for <strong className="num">{money(last.price)}</strong>
            </p>
          )}
        </div>
        {stampEl}
      </section>
    );
  }
  const p = playerById(s, lot.playerId)!;
  const leader = teamById(s, lot.leader);
  const facts = [p.style, p.age ? `Age ${p.age}` : "", p.originalTeam ? `IPL 2026: ${p.originalTeam}` : "", `Base ${money(p.base)}`].filter(Boolean);
  return (
    <section className="stage" aria-label="Player on the block" style={leader ? ({ "--lead": leader.color } as React.CSSProperties) : undefined}>
      {lot.call && <div className="call" role="status">{lot.call === "once" ? "Going once" : "Going twice"}</div>}
      <div className="stage-grid">
        <div className="monogram" aria-hidden="true">{initials(p.name)}</div>
        <div>
          <p className="set-line">{[p.sr ? `Lot #${p.sr}` : "", p.set].filter(Boolean).join(" · ")}</p>
          <h1 className="p-name">{p.name}</h1>
          <p className="p-meta">
            {p.country}
            <PlayerTags p={p} />
            {p.capped && <span className="tag">{p.capped}</span>}
          </p>
          <p className="p-facts">{facts.join("  ·  ")}</p>
          <div className="bid-block">
            <p className="bid-label">{lot.bid ? "Current bid" : "Base price"}</p>
            <p key={lot.bid} className={`bid-amount num ${lot.bid ? "bump" : ""}`}>{money(lot.bid || p.base)}</p>
            <div className="leader">
              {leader ? (
                <>
                  <TeamBadge team={leader} size="lg" />
                  <span>{leader.name}</span>
                </>
              ) : (
                <span className="muted">Waiting for the first bid</span>
              )}
            </div>
          </div>
        </div>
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
  if (ev.type === "sold" && p && t) return `Sold: ${p.name} to ${t.name} for ${money(ev.price)}.`;
  if (ev.type === "unsold" && p) return `${p.name} unsold.`;
  return "";
}

export default function LiveBoard() {
  const { state: s, status, error } = useAuction();
  const seen = useRef<number | null>(null);
  const [stamp, setStamp] = useState<AuctionEvent | null>(null);
  const [said, setSaid] = useState("");

  useEffect(() => {
    // ?obs = transparent background for an OBS browser source
    document.body.classList.toggle("obs", new URLSearchParams(location.search).has("obs"));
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

  useEffect(() => {
    if (s) document.title = `${s.settings.title} — Live`;
  }, [s?.settings.title]); // eslint-disable-line react-hooks/exhaustive-deps

  const header = (
    <TopBar title={s?.settings.title} subtitle={s?.settings.subtitle} phase={s?.phase} status={status}>
      <Nav active="/" />
    </TopBar>
  );
  if (!s) return <>{header}<SetupNotice status={status} error={error} /></>;

  const hist = s.lot ? [...s.lot.history].reverse().slice(0, 12) : [];
  const recent = s.sales.slice(-8).reverse();
  const spent = s.sales.reduce((n, x) => n + x.price, 0);
  return (
    <>
      {header}
      <main className="board">
        <Stage s={s} stamp={stamp} />
        <aside className="side" aria-label="Auction details">
          <section className="panel">
            <h2>Bids</h2>
            {hist.length ? (
              <ol className="history">
                {hist.map((b, i) => {
                  const t = teamById(s, b.team);
                  return (
                    <li key={`${b.at}-${i}`}>
                      {t ? <TeamBadge team={t} /> : "?"}
                      <span className="num">{money(b.amount)}</span>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="muted small">{s.lot ? "No bids yet." : "Bids appear here."}</p>
            )}
          </section>
          <section className="panel">
            <h2>Recently sold</h2>
            {recent.length ? (
              <ul className="sales-list">
                {recent.map((x) => {
                  const t = teamById(s, x.team);
                  return (
                    <li key={x.id}>
                      {t ? <TeamBadge team={t} /> : <span />}
                      <span>{playerById(s, x.playerId)?.name ?? "?"}</span>
                      <b className="num">{money(x.price)}</b>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted small">No sales yet.</p>
            )}
          </section>
          <section className="panel">
            <h2>Auction</h2>
            <div className="stats">
              <div><span>Sold</span><b>{s.sales.length}</b></div>
              <div><span>Spent</span><b>{money(spent)}</b></div>
              <div><span>In pool</span><b>{s.players.filter((p) => p.status === "available").length}</b></div>
            </div>
          </section>
        </aside>
        <ul className="strip" aria-label="Team purses">
          {s.teams.map((team) => {
            const t = teamStats(s, team.id)!;
            const leading = s.lot?.leader === t.id;
            return (
              <li key={t.id} className={leading ? "leading" : ""} style={teamVars(t.color)}>
                <div className="who">
                  <TeamBadge team={t} />
                  {leading ? <span className="flag">▲ Leading</span> : <span>{t.count} players</span>}
                </div>
                <b>{money(t.remaining)}</b>
              </li>
            );
          })}
        </ul>
      </main>
      <div className="sr-only" aria-live="polite">{said}</div>
    </>
  );
}
