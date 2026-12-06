"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { bidAmount, bidLimit, contest, entryProblem, hardProblem, money, onHold, playerById, teamById, teamStats, type AuctionEvent, type State, type TeamStats } from "@/lib/engine";
import { PHASE_LABEL } from "@/lib/format";
import { useAuction } from "@/lib/useAuction";
import { Hammer, SoundToggle, useHammer } from "./Hammer";
import { BoughtTable, RetainedList } from "./TeamParts";
import { Nav, PlayerTags, SetupNotice, TeamBadge, teamVars, TopBar } from "./ui";

export interface Me {
  id: string;
  name: string;
  team: string;
}

async function logout() {
  await fetch("/api/team/logout", { method: "POST" }).catch(() => {});
  location.assign("/login");
}

/** Slim team bar: who you are, purse (minus what is on hold while you lead), squad, overseas. */
function TeamStrip({ s, t, me }: { s: State; t: TeamStats; me: Me }) {
  const set = s.settings;
  const hold = onHold(s, t.id);
  const need = Math.max(0, set.minSquad - t.count);
  return (
    <section className="my-strip" style={teamVars(t.color)} aria-label="Your team">
      <div className="who">
        <span className="code">{t.short}</span>
        <div>
          <b>{t.name}</b>
          <span className="small">
            {me.name} · <button type="button" className="linkish" onClick={logout}>Log out</button>
          </span>
        </div>
      </div>
      <dl>
        <div className={hold ? "held" : ""}>
          <dt>Purse left</dt>
          <dd className="num big">{money(t.remaining - hold)}</dd>
          <dd className="sub">{hold ? `${money(hold)} on hold · back to ${money(t.remaining)} if outbid` : `of ${money(t.purse)}`}</dd>
        </div>
        <div>
          <dt>Squad</dt>
          <dd className="num">{t.count}/{set.maxSquad}</dd>
          <dd className="sub">{need ? `${need} more to reach ${set.minSquad}` : "Minimum reached"}</dd>
        </div>
        <div>
          <dt>Overseas</dt>
          <dd className="num">{t.overseas}/{set.maxOverseas}</dd>
          <dd className="sub">{Math.max(0, set.maxOverseas - t.overseas)} left</dd>
        </div>
      </dl>
    </section>
  );
}

/** The player on the block and this team's bid controls: the main thing on the page. */
function BidConsole({ s, team, stamp }: { s: State; team: string; stamp: AuctionEvent | null }) {
  const lot = s.lot;
  const hammer = stamp && <Hammer s={s} ev={stamp} mine={team} />;
  if (!lot) {
    return (
      <section className="bid-console idle" aria-labelledby="otb">
        <h2 id="otb" className="kicker">On the block</h2>
        <p className="idle-line">{s.phase === "live" ? "Next player coming up…" : PHASE_LABEL[s.phase]}</p>
        <p className="muted small">This updates the moment the auctioneer opens a player.</p>
        {hammer}
      </section>
    );
  }
  const p = playerById(s, lot.playerId)!;
  const leader = teamById(s, lot.leader);
  const { leader: l, challenger } = contest(lot);
  const code = (id: string | null) => teamById(s, id)?.short ?? "";
  const contestText = l && challenger ? `${code(l)} v ${code(challenger)}` : l ? (s.settings.twoTeamRule ? `${code(l)} leads · one place open` : `${code(l)} leads`) : "No bids yet · opens at base";
  return (
    <section className="bid-console" aria-labelledby="otb" style={leader ? teamVars(leader.color) : undefined}>
      <div className="lot-info">
        <h2 id="otb" className="kicker">On the block{p.sr != null ? ` · Lot ${p.sr}` : ""}{p.set ? ` · ${p.set}` : ""}</h2>
        <p className="otb-name">{p.name}</p>
        <p className="muted">
          {[p.role, p.country, `Base ${money(p.base)}`].filter(Boolean).join(" · ")} <PlayerTags p={{ ...p, role: "" }} />
        </p>
      </div>
      <div className="price">
        <span>{lot.bid ? "Current bid" : "Opens at"}</span>
        <b className="num">{money(lot.bid || p.base)}</b>
        <span className="who-leads">
          {leader ? <TeamBadge team={leader} /> : <span className="muted small">No bids yet</span>}
          {lot.call && <span className="call-tag">Going {lot.call}</span>}
        </span>
      </div>
      <p className="contest">
        <span>{contestText}</span>
        {lot.history.at(-1)?.by && <span className="muted small">last bid by {lot.history.at(-1)!.by}</span>}
        {lot.dropped.length > 0 && <span className="muted small">Out: {lot.dropped.map(code).join(", ")}</span>}
      </p>
      <BidPanel s={s} team={team} />
      {hammer}
    </section>
  );
}

type Note = { tone: "ok" | "no" | "warn" | "lead"; text: string };

/**
 * Bid the next increment or drop out, for this team only. One request at a time; after a
 * bid the button waits until the page shows it (so nobody bids against their own team).
 */
function BidPanel({ s, team }: { s: State; team: string }) {
  const lot = s.lot!;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [waitRev, setWaitRev] = useState(0);
  const [armDrop, setArmDrop] = useState(false);
  const inFlight = useRef(false);

  // New player: clear the last message.
  useEffect(() => {
    setNote(null);
    setArmDrop(false);
  }, [lot.playerId]);
  // A message about an older price goes away when the price moves.
  useEffect(() => setNote((n) => (n?.tone === "lead" ? n : null)), [lot.bid]);
  // Never wait for the page forever (e.g. if live updates are slow).
  useEffect(() => {
    if (!waitRev) return;
    const t = setTimeout(() => setWaitRev(0), 3000);
    return () => clearTimeout(t);
  }, [waitRev]);
  useEffect(() => {
    if (!armDrop) return;
    const t = setTimeout(() => setArmDrop(false), 4000);
    return () => clearTimeout(t);
  }, [armDrop]);

  const p = playerById(s, lot.playerId)!;
  const next = bidAmount(s) ?? p.base;
  const t = teamStats(s, team)!;
  const limit = bidLimit(s, team);
  const leading = lot.leader === team;
  const dropped = lot.dropped.includes(team);
  const live = s.phase === "live";
  const on = s.settings.teamBidding;
  const syncing = waitRev > s.revision;
  const blocker = !live
    ? "Auction is paused."
    : leading
      ? null
      : limit.max === 0
        ? `You can't bid: ${limit.reason.replace(/\.$/, "")}.`
        : entryProblem(s, team) ?? hardProblem(s, team, next) ?? (next > limit.max ? `${money(next)} is over your max of ${money(limit.max)}.` : null);
  const canBid = on && live && !leading && !blocker && !busy && !syncing;
  const canDrop = on && !leading && !dropped && !busy;

  async function send(op: "bid" | "drop") {
    if (inFlight.current) return; // one request at a time, whatever the fingers do
    inFlight.current = true;
    setBusy(true);
    try {
      const res = await fetch("/api/team/bid", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(op === "bid" ? { op, expect: lot.bid } : { op }),
      });
      const body = await res.json().catch(() => ({ error: "Bad server response." }));
      if (res.status === 401) return location.assign("/login");
      if (!res.ok) return setNote({ tone: res.status === 429 || body.code === "stale" ? "warn" : "no", text: body.error ?? "Bid failed." });
      if (body.info) setNote({ tone: "lead", text: body.info });
      else setNote(op === "bid" ? { tone: "lead", text: `Bid in: ${money(body.bid)}.` } : { tone: "warn", text: "You dropped out of this player." });
      if (body.revision) setWaitRev(body.revision);
    } catch {
      setNote({ tone: "no", text: "Network error. Call your bid on the Meet." });
    } finally {
      inFlight.current = false;
      setBusy(false);
      setArmDrop(false);
    }
  }

  const status: Note = note ?? (leading
    ? { tone: "lead", text: `You lead at ${money(lot.bid)}. Purse if you win: ${money(t.remaining - lot.bid)}.` }
    : !on
      ? { tone: "warn", text: "Bidding from the site is off right now: call your bid on the Meet." }
      : blocker
        ? { tone: "no", text: blocker }
        : { tone: "ok", text: `Purse if you win at ${money(next)}: ${money(t.remaining - next)}.` });
  return (
    <div className="bid-panel">
      {on && (
        <div className="bid-actions">
          <button type="button" className={`btn primary bid-btn ${leading ? "leading" : ""}`} disabled={!canBid} onClick={() => send("bid")} aria-describedby="bid-why">
            {busy ? "Sending…" : leading ? `You lead · ${money(lot.bid)}` : `Bid ${money(next)}`}
          </button>
          <button type="button" className={`btn drop-btn ${armDrop ? "red" : ""}`} disabled={!canDrop} onClick={() => (armDrop ? send("drop") : setArmDrop(true))}>
            {dropped ? "Dropped out" : armDrop ? "Tap again: drop out" : "Drop out"}
          </button>
        </div>
      )}
      <p id="bid-why" className={`verdict ${status.tone}`} role="status">{status.text}</p>
      <p className="limit">
        <span>Your max on this player</span> <b className="num">{limit.max ? money(limit.max) : "—"}</b>
        <span className="muted small">{limit.reason}</span>
      </p>
    </div>
  );
}

export default function MyTeam({ me }: { me: Me }) {
  const { state: s, status, error } = useAuction({ priority: true });
  const stamp = useHammer(s);
  const t = s ? teamStats(s, me.team) : null;

  useEffect(() => {
    if (t && s) document.title = `${t.short} · My team — ${s.settings.title}`;
  }, [t?.short, s?.settings.title]); // eslint-disable-line react-hooks/exhaustive-deps

  const header = (
    <TopBar title={s?.settings.title} subtitle="My team" phase={s?.phase} status={status}>
      <Nav active="/my" />
      <SoundToggle />
    </TopBar>
  );
  if (!s) return <>{header}<SetupNotice status={status} error={error} /></>;
  if (!t)
    return (
      <>
        {header}
        <main className="page">
          <p className="empty">Your team is no longer in this auction. <button type="button" className="btn sm" onClick={logout}>Log out</button></p>
        </main>
      </>
    );

  return (
    <>
      {header}
      <main className="page my my-bid">
        <TeamStrip s={s} t={t} me={me} />
        <BidConsole s={s} team={t.id} stamp={stamp} />
        <div className="my-actions">
          <Link className="btn primary" href="/my/share">Make share post</Link>
          <Link className="btn" href={`/teams/${encodeURIComponent(t.id)}`}>Public team page</Link>
        </div>
        <BoughtTable s={s} t={t} />
        <RetainedList t={t} />
      </main>
    </>
  );
}
