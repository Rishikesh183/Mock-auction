// What the backup Google Sheet receives after each important change. Pure, so it is
// tested; lib/sheets.ts sends it. The sheet is the plan B: if the database goes down,
// the auctioneer carries on in the sheet (purses update by formula) and later types
// the hand-written sales back in (Admin → Settings → Backup → Import sales).
import { money, playerById, teamById, teamStats, type State } from "./engine";

/** Actions that change too little (or too often) to be worth a sheet update. */
export const NO_SYNC_EVENTS = new Set(["bid", "undo", "call", "drop", "undrop"]);

export function sheetPayload(s: State) {
  const lot = s.lot;
  const lp = lot ? playerById(s, lot.playerId) : undefined;
  return {
    revision: s.revision,
    at: new Date().toISOString(),
    title: s.settings.title,
    phase: s.phase,
    lot: lot && lp ? { player: lp.name, base: lp.base, bid: lot.bid, leader: teamById(s, lot.leader)?.short ?? "" } : null,
    teams: s.teams.map((t) => {
      const st = teamStats(s, t.id)!;
      return {
        team: t.short,
        name: t.name,
        purse: t.purse,
        retainedCount: st.retainedCount,
        retainedOverseas: t.retained.filter((r) => r.overseas).length,
        spent: st.spent,
        left: st.remaining,
        squad: st.count,
        overseas: st.overseas,
      };
    }),
    sales: s.sales.map((x, i) => {
      const p = playerById(s, x.playerId);
      return {
        n: i + 1,
        at: new Date(x.at).toISOString(),
        player: p?.name ?? x.playerId,
        team: teamById(s, x.team)?.short ?? x.team,
        price: x.price,
        priceText: money(x.price),
        overseas: p?.overseas ? "Y" : "",
      };
    }),
    players: s.players.map((p) => {
      const sale = p.status === "sold" ? s.sales.find((x) => x.playerId === p.id) : undefined;
      return {
        sr: p.sr ?? "",
        name: p.name,
        country: p.country,
        role: p.role,
        base: p.base,
        overseas: p.overseas ? "Y" : "",
        set: p.set,
        status: p.status,
        team: sale ? (teamById(s, sale.team)?.short ?? "") : "",
        price: sale?.price ?? "",
      };
    }),
  };
}
