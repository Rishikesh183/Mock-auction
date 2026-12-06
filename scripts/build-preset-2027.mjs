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

// Official IPL retention list (iplt20.com, "TATA IPL 2027 Player Retentions Announced",
// 18 Nov 2026) wins over the tracker. Checked 2026-12-06:
// - Players the tracker marks "released" but the official list retains.
//   LSG: Arshin Kulkarni (official LSG 18 players).
//   (Marco Jansen was on PBKS's official list but has since retired — user, 2026-12-06: he stays
//   out of the squad and his ₹7 Cr goes back into the purse, see PURSE_OVERRIDE.)
const OFFICIAL_RETAINED = { LSG: ["Arshin Kulkarni"] };
// - Official spellings for retained players (tracker name → iplt20.com name).
const OFFICIAL_NAME = {
  "Aquib Dar": "Auqib Dar", "Lungi Ngidi": "Lungisani Ngidi", "Gurnoor Brar": "Gurnoor Singh Brar",
  "Arshad Khan": "Mohd. Arshad Khan", "Ravi Sai Kishore": "R. Sai Kishore", "Varun Chakravarthy": "Varun Chakaravarthy",
  "Raj Bawa": "Raj Angad Bawa", "Vijaykumar Vyshak": "Vyshak Vijaykumar", "Mohammad Shami": "Mohammed Shami",
  "Vaibhav Suryavanshi": "Vaibhav Sooryavanshi", "Rasikh Salam": "Rasikh Dar", "R Smaran": "Smaran Ravichandran",
};
// Purse changes after the retention list. MI: ₹32.60 → ₹30.25 Cr (iplt20.com/auction; revised
// under the IPL trade rules after Hardik Pandya's move to PBKS) — user confirmed 2026-12-06.
// PBKS: ₹18.60 Cr + ₹7 Cr for Marco Jansen (retired) = ₹25.60 Cr — user, 2026-12-06.
const PURSE_OVERRIDE = { MI: 30.25, PBKS: 25.6 };
// Official squad size and purse per team (same article): the build fails if the data drifts.
const OFFICIAL = { CSK: [19, 2805], DC: [16, 3950], GT: [22, 875], KKR: [17, 4165], LSG: [18, 4745], MI: [16, 3025], PBKS: [18, 2560], RCB: [20, 1415], RR: [19, 2705], SRH: [18, 4015] };

const teams = TEAMS.map((t) => {
  let purse = tracker.teams.find((x) => x.team_code === t.code)?.purse;
  if (purse == null) throw new Error(`No purse for ${t.code}`);
  if (PURSE_OVERRIDE[t.code] != null) {
    notes.push(`${t.code} purse revised from ₹${purse} Cr to ₹${PURSE_OVERRIDE[t.code]} Cr (PURSE_OVERRIDE: MI after the Hardik trade, PBKS + Jansen refund).`);
    purse = PURSE_OVERRIDE[t.code];
  }
  const keep = new Set((OFFICIAL_RETAINED[t.code] ?? []).map(key));
  for (const n of keep) {
    const p = tracker.players.find((x) => x.team === t.code && key(x.name) === n);
    if (!p || p.status !== "released") throw new Error(`Check ${n} (${t.code}): expected "released" in the tracker`);
    notes.push(`${p.name} (${t.code}) is "released" in the tracker but retained on the official IPL list: kept in ${t.code}'s squad.`);
  }
  const retained = tracker.players
    .filter((p) => p.team === t.code && (p.status === "retained" || keep.has(key(p.name))))
    .filter((p) => {
      const a = inAuction.get(key(p.name));
      if (a) notes.push(`${p.name} (${t.code}) is retained in the tracker but is #${a.sr} on the official auction list: kept in the auction pool, left out of ${t.code}'s retained squad.`);
      return !a;
    })
    .map((p) => ({ name: OFFICIAL_NAME[p.name] ?? p.name, price: Math.round(Number(p.price) * 100), country: p.country ?? "India", overseas: !!p.country, keeper: !!p.wk, traded: p.via === "trade" }));
  const [n, lakh] = OFFICIAL[t.code];
  if (retained.length !== n || Math.round(Number(purse) * 100) !== lakh)
    throw new Error(`${t.code}: ${retained.length} retained / ₹${purse} Cr, official ${n} / ₹${lakh / 100} Cr`);
  return { code: t.code, name: t.name, color: t.color, purse: Math.round(Number(purse) * 100), retained };
});

const out = {
  season: 2027,
  note: "Auction pool = official TATA IPL 2027 auction list (3 Dec 2026), reserve prices in lakhs. Teams = retained squads and purse left from auction-tracker, checked against the official IPL retention list (18 Nov 2026).",
  trackerFetchedAt: tracker.fetchedAt,
  notes,
  teams,
  players,
};
fs.writeFileSync(new URL("data/preset-ipl-2027.json", root), JSON.stringify(out, null, 1));
console.log(`players ${players.length}, teams ${teams.length}, retained ${teams.reduce((n, t) => n + t.retained.length, 0)}`);
for (const t of teams) console.log(`  ${t.code.padEnd(4)} purse ₹${(t.purse / 100).toFixed(2)} Cr  retained ${t.retained.length} (OS ${t.retained.filter((r) => r.overseas).length})`);
notes.forEach((n) => console.log("NOTE:", n));
