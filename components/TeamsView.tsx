"use client";
import Link from "next/link";
import { useEffect } from "react";
import { money, playerById, teamById, teamStats, type State } from "@/lib/engine";
import { onColor } from "@/lib/format";
import { useAuction } from "@/lib/useAuction";
import { memberNames, useRoster, useViewer, type Roster } from "@/lib/useViewer";
import { BoughtTable, RetainedList, TeamBand, TeamStatLine } from "./TeamParts";
import { Nav, SetupNotice, Stat, TeamBadge, TopBar } from "./ui";

function Overview({ s, roster }: { s: State; roster: Roster | null }) {
  const spent = s.sales.reduce((n, x) => n + x.price, 0);
  const top = [...s.sales].sort((a, b) => b.price - a.price).slice(0, 10);
  const unsold = s.players.filter((p) => p.status === "unsold");
  const teams = s.teams.map((team) => teamStats(s, team.id)!);
  const maxPurse = Math.max(1, ...teams.map((t) => t.purse));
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
          <span>Purse left after retentions and buys</span>
        </header>
        <div className="table-wrap stack" role="region" aria-labelledby="purses" tabIndex={0}>
          <table className="data standings">
            <thead>
              <tr>
                <th scope="col">Team</th>
                <th scope="col" className="r">Purse left</th>
                <th scope="col" className="r">Spent</th>
                <th scope="col" className="r">Squad</th>
                <th scope="col" className="r">OS</th>
                <th scope="col">Top buy</th>
              </tr>
            </thead>
            <tbody>
              {teams.map((t) => {
                const best = t.squad.find((x) => !x.retained);
                const members = memberNames(roster, t.id);
                return (
                  <tr key={t.id} style={{ "--c": t.color, "--on-c": onColor(t.color) } as React.CSSProperties}>
                    <th scope="row">
                      <Link className="team-cell" href={`/teams/${encodeURIComponent(t.id)}`}>
                        <span className="code">{t.short}</span>
                        <span>
                          <span className="tname">{t.name}</span>
                          {(members.length > 0 || t.owner) && <span className="tmembers">{members.length ? members.join(", ") : t.owner}</span>}
                        </span>
                      </Link>
                    </th>
                    <td className="r" data-label="Purse left">
                      <b className="num purse">{money(t.remaining)}</b>
                      <span className="bar" aria-hidden="true"><i style={{ inlineSize: `${Math.max(0, (t.remaining / maxPurse) * 100)}%` }} /></span>
                    </td>
                    <td className="r num" data-label="Spent">{money(t.spent)}</td>
                    <td className="r num" data-label="Squad">{t.count}/{s.settings.maxSquad}</td>
                    <td className="r num" data-label="OS">{t.overseas}/{s.settings.maxOverseas}</td>
                    <td data-label="Top buy">{best ? <>{best.player.name} <span className="num muted">{money(best.price)}</span></> : <span className="muted">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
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
                <li key={x.id}>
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
  const members = memberNames(roster, t.id);
  return (
    <>
      <p><Link href="/teams" className="back">← All teams</Link></p>
      <TeamBand t={t} members={members.length ? members : t.owner ? [t.owner] : []}>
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
