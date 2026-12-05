"use client";
// Pieces shared by the public team page and the member's "My team" page.
import type { ReactNode } from "react";
import { maxBid, money, playerById, type State, type TeamStats } from "@/lib/engine";
import { PlayerTags, Stat, teamVars } from "./ui";

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Solid team-colour block with the name, members and purse left. */
export function TeamBand({ t, members, kicker, children }: { t: TeamStats; members: string[]; kicker?: ReactNode; children?: ReactNode }) {
  return (
    <section className="team-band" style={teamVars(t.color)} aria-labelledby="team-name">
      <div className="band-main">
        {kicker && <p className="band-kicker">{kicker}</p>}
        <h1 id="team-name">{t.name}</h1>
        {members.length > 0 && <p className="band-members">{members.join(" · ")}</p>}
        {children}
      </div>
      <div className="band-purse">
        <span>Purse left</span>
        <b className="num">{money(t.remaining)}</b>
        <span className="num">of {money(t.purse)}</span>
      </div>
    </section>
  );
}

export function TeamStatLine({ s, t, showMax }: { s: State; t: TeamStats; showMax?: boolean }) {
  const set = s.settings;
  const need = Math.max(0, set.minSquad - t.count);
  const slots = Math.max(0, set.minSquad - (t.count + 1)); // still to fill after the next buy
  const keep = set.enforceReserve && slots ? `keeps ${money(slots * set.reservePerSlot)} for ${slots} more player${slots === 1 ? "" : "s"}` : undefined;
  return (
    <dl className="statline">
      {showMax && <Stat big label="Max bid now" value={money(maxBid(s, t.id))} sub={keep} />}
      <Stat label="Spent at auction" value={money(t.spent)} sub={`${t.bought} bought`} />
      <Stat label="Squad" value={`${t.count}/${set.maxSquad}`} sub={need ? `${need} more to reach ${set.minSquad}` : "Minimum reached"} />
      <Stat label="Overseas" value={`${t.overseas}/${set.maxOverseas}`} sub={`${Math.max(0, set.maxOverseas - t.overseas)} places left`} />
      <Stat label="Keepers" value={t.keepers} />
    </dl>
  );
}

export function BoughtTable({ s, t }: { s: State; t: TeamStats }) {
  const bought = s.sales
    .filter((x) => x.team === t.id)
    .map((x) => ({ sale: x, player: playerById(s, x.playerId) }))
    .sort((a, b) => b.sale.price - a.sale.price);
  const roles = bought.reduce<Record<string, number>>((n, x) => {
    const r = x.player?.role || "Other";
    n[r] = (n[r] ?? 0) + 1;
    return n;
  }, {});
  return (
    <section aria-labelledby="buys">
      <header className="sec-head">
        <h2 id="buys">Bought at auction</h2>
        <span className="num">{bought.length} players · {money(t.spent)}</span>
      </header>
      {bought.length ? (
        <>
          <div className="table-wrap stack" role="region" aria-labelledby="buys" tabIndex={0}>
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Player</th><th scope="col">Role</th><th scope="col" className="r">Base</th><th scope="col" className="r">Price</th>
                  <th scope="col" className="r">Over base</th><th scope="col" className="r">Bids</th><th scope="col" className="r">Time</th>
                </tr>
              </thead>
              <tbody>
                {bought.map(({ sale, player }) => {
                  const base = player?.base ?? 0;
                  const over = base ? Math.round(((sale.price - base) / base) * 100) : null;
                  return (
                    <tr key={sale.id}>
                      <th scope="row">{player?.name ?? sale.playerId}{player && <PlayerTags p={{ ...player, role: "" }} />}</th>
                      <td data-label="Role">{player?.role}</td>
                      <td className="r num muted" data-label="Base">{base ? money(base) : ""}</td>
                      <td className="r num price" data-label="Price">{money(sale.price)}</td>
                      <td className="r num" data-label="Over base">{over == null ? "" : over === 0 ? "at base" : `+${over}%`}</td>
                      <td className="r num" data-label="Bids">{sale.bids}</td>
                      <td className="r num muted" data-label="Time">{time(sale.at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="role-mix">
            {Object.entries(roles).map(([r, n]) => (
              <span key={r}><b className="num">{n}</b> {r}{n === 1 ? "" : "s"}</span>
            ))}
          </p>
        </>
      ) : (
        <p className="muted">No buys yet. They show up here the moment the hammer falls.</p>
      )}
    </section>
  );
}

export function RetainedList({ t }: { t: TeamStats }) {
  const kept = t.squad.filter((x) => x.retained);
  return (
    <section aria-labelledby="kept">
      <header className="sec-head">
        <h2 id="kept">Retained</h2>
        <span className="num">{kept.length} players</span>
      </header>
      {kept.length ? (
        <ul className="name-grid">
          {kept.map((x) => (
            <li key={x.id}>
              <span>
                {x.player.name}
                <PlayerTags p={x.player} />
                {x.traded && <span className="tags"><span className="tag">Traded in</span></span>}
              </span>
              <span className="num muted">{money(x.price)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No retained players.</p>
      )}
    </section>
  );
}
