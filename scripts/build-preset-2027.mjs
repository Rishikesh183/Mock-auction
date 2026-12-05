// Builds data/preset-ipl-2027.json from:
//   data/source/auction-list-2027.json  (official auction list, extracted from the PDF)
//   data/source/tracker-squads.json     (retained squads + purses from auction-tracker)
// Run: node scripts/build-preset-2027.mjs
// To refresh the tracker data first:
//   curl -o tracker.json https://auction-tracker-ten.vercel.app/api/squads  (then convert, see README)
import fs from "node:fs";

const root = new URL("..", import.meta.url);
const read = (p) => JSON.parse(fs.readFileSync(new URL(p, root), "utf8"));
const list = read("data/source/auction-list-2027.json").players;
const tracker = read("data/source/tracker-squads.json");
const TEAMS = [
  ["CSK", "Chennai Super Kings", "#f9cd05"],
  ["MI", "Mumbai Indians", "#004ba0"],
  ["KKR", "Kolkata Knight Riders", "#3a225d"],
  ["SRH", "Sunrisers Hyderabad", "#f26522"],
  ["GT", "Gujarat Titans", "#1b2133"],
  ["RR", "Rajasthan Royals", "#ea1a85"],
  ["PBKS", "Punjab Kings", "#dd1f2d"],
  ["LSG", "Lucknow Super Giants", "#5aa0e6"],
  ["RCB", "Royal Challengers Bengaluru", "#c8102e"],
  ["DC", "Delhi Capitals", "#1f5fd1"],
].map(([code, name, color]) => ({ code, name, color }));

const key = (n) => n.toLowerCase().normalize("NFKD").replace(/[^a-z]/g, "");
const slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const title = (s) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
const ROLE = { BATTER: "Batter", "ALL-ROUNDER": "All-rounder", WICKETKEEPER: "Wicketkeeper", BOWLER: "Bowler" };

const inAuction = new Map(list.map((p) => [key(p.name), p]));
const notes = [];

const players = list.map((p) => ({
  id: slug(p.name),
  sr: p.sr,
  name: p.name,
  country: p.country,
  overseas: p.country !== "India",
  keeper: p.specialism === "WICKETKEEPER",
  role: ROLE[p.specialism],
  capped: p.status,
  style: [p.bat, p.bowl && title(p.bowl).replace(/^(Right|Left) Arm/, "$1-arm")].filter(Boolean).join(" · "),
  age: p.age,
  originalTeam: p.team2026 ?? "",
  set: `Set ${p.setNo} · ${p.set}`,
  base: p.reserve,
}));

// Players released after the tracker snapshot was taken: the snapshot already marks them
// "released" (so they are not retained) but its purse does not include their money yet.
// PBKS released Marco Jansen (₹7 Cr) — user, 2026-12-05. PBKS: 18.6 → 25.6 Cr.
const RELEASED_REFUND = { PBKS: [{ name: "Marco Jansen", cr: 7 }] };

const teams = TEAMS.map((t) => {
  let purse = tracker.teams.find((x) => x.team_code === t.code)?.purse;
  if (purse == null) throw new Error(`No purse for ${t.code}`);
  for (const r of RELEASED_REFUND[t.code] ?? []) {
    const p = tracker.players.find((x) => x.team === t.code && key(x.name) === key(r.name));
    if (!p || p.status !== "released" || Number(p.price) !== r.cr) throw new Error(`Check the refund for ${r.name} (${t.code})`);
    purse = Number(purse) + r.cr;
    notes.push(`${r.name} released by ${t.code}: ₹${r.cr} Cr added to the purse.`);
  }
  const retained = tracker.players
    .filter((p) => p.team === t.code && p.status === "retained")
    .filter((p) => {
      const a = inAuction.get(key(p.name));
      if (a) notes.push(`${p.name} (${t.code}) is retained in the tracker but is #${a.sr} on the official auction list: kept in the auction pool, left out of ${t.code}'s retained squad.`);
      return !a;
    })
    .map((p) => ({ name: p.name, price: Math.round(Number(p.price) * 100), country: p.country ?? "India", overseas: !!p.country, keeper: !!p.wk, traded: p.via === "trade" }));
  return { code: t.code, name: t.name, color: t.color, purse: Math.round(Number(purse) * 100), retained };
});

const out = {
  season: 2027,
  note: "Auction pool = official TATA IPL 2027 auction list (3 Dec 2026), reserve prices in lakhs. Teams = retained squads and purse left from auction-tracker.",
  trackerFetchedAt: tracker.fetchedAt,
  notes,
  teams,
  players,
};
fs.writeFileSync(new URL("data/preset-ipl-2027.json", root), JSON.stringify(out, null, 1));
console.log(`players ${players.length}, teams ${teams.length}, retained ${teams.reduce((n, t) => n + t.retained.length, 0)}`);
for (const t of teams) console.log(`  ${t.code.padEnd(4)} purse ₹${(t.purse / 100).toFixed(2)} Cr  retained ${t.retained.length} (OS ${t.retained.filter((r) => r.overseas).length})`);
notes.forEach((n) => console.log("NOTE:", n));
