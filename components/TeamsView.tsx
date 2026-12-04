"use client";
import Link from "next/link";
import { useEffect } from "react";
import { money, playerById, teamById, teamStats, type State } from "@/lib/engine";
import { useAuction } from "@/lib/useAuction";
import { Nav, PlayerTags, SetupNotice, TeamBadge, teamVars, TopBar } from "./ui";

function Overview({ s }: { s: State }) {
  const spent = s.sales.reduce((n, x) => n + x.price, 0);
  const top = [...s.sales].sort((a, b) => b.price - a.price).slice(0, 5);
  const unsold = s.players.filter((p) => p.status === "unsold");
  return (
    <>
      <div className="stats">
        <div><span>Players sold</span><b>{s.sales.length}</b></div>
        <div><span>Total spent</span><b>{money(spent)}</b></div>
        <div><span>Unsold</span><b>{unsold.length}</b></div>
        <div><span>Still in pool</span><b>{s.players.filter((p) => p.status === "available").length}</b></div>
      </div>
      <section className="team-cards" aria-label="Teams">
        {s.teams.map((team) => {
          const t = teamStats(s, team.id)!;
          const pct = Math.min(100, Math.round((t.spent / t.purse) * 100) || 0);
          const best = t.squad.find((x) => !x.retained);
          return (
            <Link key={t.id} className="team-card" href={`/teams/${encodeURIComponent(t.id)}`} style={teamVars(t.color)}>
              <header>
                <h3>{t.name}</h3>
                {t.owner && <span className="owner">{t.owner}</span>}
              </header>
              <div className="body">
                <div className="row">
                  <span className="muted">Purse left</span>
                  <b className="purse num">{money(t.remaining)}</b>
                </div>
                <div className="meter" role="img" aria-label={`${pct}% of auction purse spent`}><i style={{ inlineSize: `${pct}%` }} /></div>
                <div className="row"><span className="muted">Squad</span><span className="num">{t.count}/{s.settings.maxSquad} · {t.overseas} OS · {t.bought} bought</span></div>
                <div className="row"><span className="muted">Top buy</span><span>{best ? `${best.player.name} · ${money(best.price)}` : "—"}</span></div>
              </div>
            </Link>
          );
        })}
      </section>
      <section className="panel">
        <h2>Most expensive</h2>
        {top.length ? (
          <div className="table-wrap" role="region" aria-label="Most expensive players" tabIndex={0}>
            <table>
              <tbody>
                {top.map((x, i) => {
                  const t = teamById(s, x.team);
                  return (
                    <tr key={x.id}>
                      <td className="muted num">{i + 1}</td>
                      <th scope="row">{playerById(s, x.playerId)?.name}</th>
                      <td>{t && <TeamBadge team={t} />}</td>
                      <td className="r num"><b>{money(x.price)}</b></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">No sales yet.</p>
        )}
      </section>
      {unsold.length > 0 && (
        <details className="panel">
          <summary>Unsold players ({unsold.length})</summary>
          <p className="muted" style={{ marginBlockStart: "0.75rem" }}>{unsold.map((p) => p.name).join(", ")}</p>
        </details>
      )}
    </>
  );
}

function Detail({ s, id }: { s: State; id: string }) {
  const t = teamStats(s, id);
  if (!t)
    return (
      <p className="empty">
        Team not found. <Link href="/teams">All teams</Link>
      </p>
    );
  const need = Math.max(0, s.settings.minSquad - t.count);
  return (
    <>
      <p><Link href="/teams" className="back">← All teams</Link></p>
      <section className="team-hero" style={teamVars(t.color)}>
        <div>
          <h1>{t.name}</h1>
          {t.owner && <p>Owner: {t.owner}</p>}
        </div>
        <Link className="btn primary lg" href={`/share?team=${encodeURIComponent(t.id)}`}>Create share post</Link>
      </section>
      <div className="stats">
        <div><span>Purse left</span><b>{money(t.remaining)}</b></div>
        <div><span>Auction spend</span><b>{money(t.spent)}</b></div>
        <div><span>Squad</span><b>{t.count}/{s.settings.maxSquad}</b></div>
        <div><span>Retained / bought</span><b>{t.retainedCount} / {t.bought}</b></div>
        <div><span>Overseas</span><b>{t.overseas}/{s.settings.maxOverseas}</b></div>
        <div><span>Keepers</span><b>{t.keepers}</b></div>
        <div><span>Needs</span><b>{need ? `${need} more` : "✓ Min squad"}</b></div>
      </div>
      <section className="panel">
        <h2 id="squad-title">Squad</h2>
        {t.squad.length ? (
          <div className="table-wrap stack" role="region" aria-labelledby="squad-title" tabIndex={0}>
            <table>
              <thead>
                <tr><th>#</th><th>Player</th><th>How</th><th className="r">Base</th><th className="r">Price</th></tr>
              </thead>
              <tbody>
                {t.squad.map((x, i) => (
                  <tr key={x.id}>
                    <td className="muted num" data-label="No.">{i + 1}</td>
                    <th scope="row">{x.player.name}<PlayerTags p={x.player} /></th>
                    <td data-label="How">{x.retained ? <span className="tag">{x.traded ? "Retained · traded in" : "Retained"}</span> : <span className="tag new">Auction buy</span>}</td>
                    <td className="r num muted" data-label="Base">{x.player.base ? money(x.player.base) : ""}</td>
                    <td className="r num" data-label="Price"><b>{money(x.price)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">No players yet.</p>
        )}
      </section>
    </>
  );
}

export default function TeamsView({ teamId }: { teamId?: string }) {
  const { state: s, status, error } = useAuction();
  const team = s && teamId ? teamById(s, teamId) : undefined;
  useEffect(() => {
    if (s) document.title = team ? `${team.name} — ${s.settings.title}` : `Teams — ${s.settings.title}`;
  }, [s?.settings.title, team?.name]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <TopBar title={s?.settings.title} subtitle="Teams & squads" phase={s?.phase} status={status}>
        <Nav active="/teams" />
      </TopBar>
      <main className="teams-wrap">
        {!s ? <SetupNotice status={status} error={error} /> : teamId ? <Detail s={s} id={teamId} /> : <Overview s={s} />}
      </main>
    </>
  );
}
