"use client";
import Link from "next/link";
import { useEffect } from "react";
import { money, onHold, playerById, teamById, teamStats, type State } from "@/lib/engine";
import { onColor } from "@/lib/format";
import { useAuction } from "@/lib/useAuction";
import { teamPeople, useRoster, useViewer, type Roster } from "@/lib/useViewer";
import { BoughtTable, RetainedList, TeamBand, TeamStatLine } from "./TeamParts";
import { Nav, SetupNotice, Stat, TeamBadge, TopBar } from "./ui";

function Overview({ s, roster }: { s: State; roster: Roster | null }) {
  const spent = s.sales.reduce((n, x) => n + x.price, 0);
  const top = [...s.sales].sort((a, b) => b.price - a.price).slice(0, 10);
  const unsold = s.players.filter((p) => p.status === "unsold");
  const teams = s.teams.map((team) => teamStats(s, team.id)!);
  return (
    <>
      <dl className="statline">
        <Stat label="Players sold" value={s.sales.length} />
        <Stat label="Total spent" value={money(spent)} />
        <Stat label="Unsold" value={unsold.length} />
        <Stat label="Still in pool" value={s.players.filter((p) => p.status === "available").length} />
      </dl>

      <section aria-labelledby="purses">
        <header className="sec-head">
          <h2 id="purses">Teams</h2>
          <span>Purse left after retentions and buys · tap a team for its squad</span>
        </header>
        <ul className="tcards">
          {teams.map((t) => {
            const best = t.squad.find((x) => !x.retained);
            const members = teamPeople(t, roster);
            const used = t.purse ? Math.min(100, (t.spent / t.purse) * 100) : 0;
            return (
              <li key={t.id} style={{ "--c": t.color, "--on-c": onColor(t.color) } as React.CSSProperties}>
                <Link className="tcard" href={`/teams/${encodeURIComponent(t.id)}`}>
                  <span className="tcard-head">
                    <span className="code">{t.short}</span>
                    <span className="tname">{t.name}</span>
                  </span>
                  {members.length > 0 && <span className="tmembers">{members.join(", ")}</span>}
                  <span className="tcard-purse">
                    <span className="lbl">Purse left</span>
                    <b className="num">{money(t.remaining - onHold(s, t.id))}</b>
                    <span className="bar" aria-hidden="true"><i style={{ inlineSize: `${used}%` }} /></span>
                  </span>
                  <span className="tcard-stats">
                    <span><span className="lbl">Spent</span><b className="num">{money(t.spent)}</b></span>
                    <span><span className="lbl">Squad</span><b className="num">{t.count}/{s.settings.maxSquad}</b></span>
                    <span><span className="lbl">Overseas</span><b className="num">{t.overseas}/{s.settings.maxOverseas}</b></span>
                  </span>
                  <span className="tcard-top">
                    {best ? <>Top buy <b>{best.player.name}</b> <span className="num">{money(best.price)}</span></> : <span className="muted">No buys yet</span>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="top">
        <header className="sec-head">
          <h2 id="top">Most expensive buys</h2>
        </header>
        {top.length ? (
          <ol className="ranked">
            {top.map((x) => {
              const t = teamById(s, x.team);
              return (
                <li key={x.id} style={t ? ({ "--c": t.color } as React.CSSProperties) : undefined}>
                  <span className="pname">{playerById(s, x.playerId)?.name}</span>
                  {t && <TeamBadge team={t} />}
                  <b className="num">{money(x.price)}</b>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="muted">No sales yet.</p>
        )}
      </section>

      {unsold.length > 0 && (
        <details className="fold">
          <summary>Unsold players ({unsold.length})</summary>
          <p className="muted">{unsold.map((p) => p.name).join(", ")}</p>
        </details>
      )}
    </>
  );
}

function Detail({ s, id, roster }: { s: State; id: string; roster: Roster | null }) {
  const viewer = useViewer();
  const t = teamStats(s, id);
  if (!t)
    return (
      <p className="empty">
        Team not found. <Link href="/teams">All teams</Link>
      </p>
    );
  const mine = viewer?.member?.team === t.id;
  const share = mine ? "/my/share" : viewer?.admin ? `/share?team=${encodeURIComponent(t.id)}` : null;
  const members = teamPeople(t, roster);
  return (
    <>
      <p><Link href="/teams" className="back">← All teams</Link></p>
      <TeamBand t={t} members={members}>
        {share && <Link className="btn band-btn" href={share}>Make share post</Link>}
      </TeamBand>
      <TeamStatLine s={s} t={t} />
      <BoughtTable s={s} t={t} />
      <RetainedList t={t} />
    </>
  );
}

export default function TeamsView({ teamId }: { teamId?: string }) {
  const { state: s, status, error } = useAuction();
  const { roster } = useRoster();
  const team = s && teamId ? teamById(s, teamId) : undefined;
  useEffect(() => {
    if (s) document.title = team ? `${team.name} — ${s.settings.title}` : `Teams — ${s.settings.title}`;
  }, [s?.settings.title, team?.name]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <TopBar title={s?.settings.title} subtitle="Teams & squads" phase={s?.phase} status={status}>
        <Nav active="/teams" />
      </TopBar>
      <main className="page">
        {!s ? <SetupNotice status={status} error={error} /> : teamId ? <Detail s={s} id={teamId} roster={roster} /> : <Overview s={s} roster={roster} />}
      </main>
    </>
  );
}
