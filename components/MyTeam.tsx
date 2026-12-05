"use client";
import Link from "next/link";
import { useEffect } from "react";
import { bidAmount, maxBid, money, playerById, teamById, teamStats, type State } from "@/lib/engine";
import { PHASE_LABEL } from "@/lib/format";
import { useAuction } from "@/lib/useAuction";
import { memberNames, useRoster } from "@/lib/useViewer";
import { BoughtTable, RetainedList, TeamBand, TeamStatLine } from "./TeamParts";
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

/** What this team can do about the player on the block right now. */
function OnTheBlock({ s, team }: { s: State; team: string }) {
  const lot = s.lot;
  if (!lot) {
    const label = s.phase === "live" ? "Next player coming up" : PHASE_LABEL[s.phase];
    return (
      <section className="block-now idle" aria-labelledby="otb">
        <h2 id="otb">On the block</h2>
        <p className="muted">{label}. This updates the moment the admin opens a player.</p>
      </section>
    );
  }
  const p = playerById(s, lot.playerId)!;
  const leader = teamById(s, lot.leader);
  const next = bidAmount(s) ?? p.base;
  const t = teamStats(s, team)!;
  const cap = maxBid(s, team);
  let verdict: { tone: string; text: string };
  if (lot.leader === team) verdict = { tone: "lead", text: `You lead at ${money(lot.bid)}.` };
  else if (t.count >= s.settings.maxSquad) verdict = { tone: "no", text: "Your squad is full." };
  else if (p.overseas && t.overseas >= s.settings.maxOverseas) verdict = { tone: "no", text: `You already have ${t.overseas} overseas players, the maximum.` };
  else if (next > t.remaining) verdict = { tone: "no", text: `Next bid ${money(next)} is more than your purse (${money(t.remaining)}).` };
  else if (next > cap) verdict = { tone: "warn", text: `Next bid ${money(next)} is past your max of ${money(cap)}: you must keep money for the rest of your squad. Only the admin can force it.` };
  else verdict = { tone: "ok", text: `Next bid ${money(next)}. You can go up to ${money(cap)}.` };
  return (
    <section className="block-now" aria-labelledby="otb" style={leader ? teamVars(leader.color) : undefined}>
      <h2 id="otb">On the block{lot.call ? ` · going ${lot.call}` : ""}</h2>
      <div className="otb-grid">
        <div>
          <p className="otb-name">{p.name}</p>
          <p className="muted">
            {[p.role, p.country, `Base ${money(p.base)}`].filter(Boolean).join(" · ")}
            <PlayerTags p={{ ...p, role: "" }} />
          </p>
        </div>
        <div className="otb-bid">
          <span>{lot.bid ? "Current bid" : "Opens at"}</span>
          <b className="num">{money(lot.bid || p.base)}</b>
          {leader ? <TeamBadge team={leader} /> : <span className="muted small">No bids yet</span>}
        </div>
      </div>
      <p className={`verdict ${verdict.tone}`} role="status">{verdict.text}</p>
    </section>
  );
}

export default function MyTeam({ me }: { me: Me }) {
  const { state: s, status, error } = useAuction();
  const { roster } = useRoster();
  const t = s ? teamStats(s, me.team) : null;

  useEffect(() => {
    if (t && s) document.title = `${t.short} · My team — ${s.settings.title}`;
  }, [t?.short, s?.settings.title]); // eslint-disable-line react-hooks/exhaustive-deps

  const header = (
    <TopBar title={s?.settings.title} subtitle="My team" phase={s?.phase} status={status}>
      <Nav active="/my" />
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

  const mates = memberNames(roster, t.id);
  return (
    <>
      {header}
      <main className="page my">
        <TeamBand
          t={t}
          members={mates}
          kicker={
            <>
              Logged in as <b>{me.name}</b>
              <button type="button" className="linkish" onClick={logout}>Log out</button>
            </>
          }
        />
        <TeamStatLine s={s} t={t} showMax />
        <OnTheBlock s={s} team={t.id} />
        <div className="my-actions">
          <Link className="btn primary lg" href="/my/share">Make share post</Link>
          <Link className="btn lg" href={`/teams/${encodeURIComponent(t.id)}`}>Public team page</Link>
        </div>
        <BoughtTable s={s} t={t} />
        <RetainedList t={t} />
      </main>
    </>
  );
}
