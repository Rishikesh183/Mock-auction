"use client";
import { useState } from "react";
import { money, teamById, teamStats, type Player, type Team } from "@/lib/engine";
import { PlayerTags, TeamBadge } from "../ui";
import { Field, LakhsInput, useAdmin } from "./context";
import { MembersPanel } from "./Members";

// ====================== TEAMS ======================
const retainedText = (t?: Team) =>
  (t?.retained ?? [])
    .map((r) => [r.name, String(r.price / 100), [r.overseas && "OS", r.keeper && "WK", r.traded && "T"].filter(Boolean).join(" ")].filter(Boolean).join(" | "))
    .join("\n");

function parseRetained(text: string) {
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((line, i) => {
      const [name, price, flags = ""] = line.split("|").map((x) => x.trim());
      const lakhs = Math.round(parseFloat(price) * 100);
      if (!name || !Number.isFinite(lakhs)) throw new Error(`Retained line ${i + 1}: use "Name | price in Cr | flags".`);
      const fl = flags.toUpperCase().split(/\s+/);
      return { name, price: lakhs, overseas: fl.includes("OS"), keeper: fl.includes("WK"), traded: fl.includes("T"), country: fl.includes("OS") ? "Overseas" : "India" };
    });
}

export function TeamsTab() {
  const { s, run, confirm, form, toast } = useAdmin();
  async function editTeam(team?: Team) {
    const t = team ?? { name: "", short: "", color: "#f2c46d", owner: "", purse: s.settings.purse };
    const f = await form(team ? `Edit ${team.short}` : "Add team", (
      <>
        <Field label="Team name"><input type="text" name="name" required maxLength={40} defaultValue={t.name} autoFocus /></Field>
        <Field label="Short code (e.g. MI)"><input type="text" name="short" required maxLength={6} defaultValue={t.short} /></Field>
        <Field label="Owner / participant"><input type="text" name="owner" maxLength={40} defaultValue={t.owner} placeholder="Participant name" /></Field>
        <Field label="Colour"><input type="color" name="color" defaultValue={t.color} /></Field>
        <Field label="Purse for the auction (lakhs, 3245 = ₹32.45 Cr)"><LakhsInput name="purse" value={t.purse} /></Field>
        <Field label="Retained players (count toward squad size & overseas, not the purse)">
          <textarea name="retained" rows={8} defaultValue={retainedText(team)} placeholder={"One per line: Name | price in Cr | OS WK T\nRuturaj Gaikwad | 18\nNoor Ahmad | 10 | OS"} />
        </Field>
      </>
    ));
    if (!f) return;
    let retained;
    try {
      retained = parseRetained(String(f.get("retained") ?? ""));
    } catch (e) {
      return toast((e as Error).message);
    }
    await run(
      { type: "team.upsert", team: { id: team?.id, name: f.get("name"), short: f.get("short"), owner: f.get("owner"), color: f.get("color"), purse: Number(f.get("purse")), retained } },
      "Team saved.",
    );
  }
  return (
    <div className="section">
      <div className="section-head">
        <div>
          <h2 id="teams-title">{s.teams.length} teams</h2>
          <p className="muted small">Number keys 1–0 on the Auction tab select teams in this order.</p>
        </div>
        <div className="toolbar">
        <button
          className="btn"
          onClick={async () =>
            (await confirm("Reload IPL 2027 teams?", "Replaces all teams with the 10 franchises, their retained squads and purses from the preset. Owners you typed are cleared. Only works before any sale.", "Reload")) &&
            run({ type: "teams.loadPreset" }, "Teams reloaded.")
          }
        >
          Reload IPL 2027 teams
        </button>
        <button className="btn primary" onClick={() => editTeam()}>+ Add team</button>
        </div>
      </div>
      <div className="panel">
        <div className="table-wrap stack" role="region" aria-labelledby="teams-title" tabIndex={0}>
        <table>
          <thead>
            <tr>
              {["#", "Team", "Owner", "Auction purse", "Spent", "Left", "Retained", "Bought", "Squad", "OS", ""].map((x, i) => (
                <th key={i} className={i >= 3 && i <= 9 ? "r" : ""}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.teams.map((team, i) => {
              const t = teamStats(s, team.id)!;
              return (
                <tr key={t.id}>
                  <td className="muted" data-label="Key">{i < 10 ? (i + 1) % 10 : ""}</td>
                  <th scope="row"><TeamBadge team={t} /> {t.name}</th>
                  <td data-label="Owner">{t.owner || <span className="muted">—</span>}</td>
                  <td className="r num" data-label="Auction purse">{money(t.purse)}</td>
                  <td className="r num" data-label="Spent">{money(t.spent)}</td>
                  <td className="r num" data-label="Left"><b>{money(t.remaining)}</b></td>
                  <td className="r num" data-label="Retained">{t.retainedCount}</td>
                  <td className="r num" data-label="Bought">{t.bought}</td>
                  <td className="r num" data-label="Squad">{t.count}/{s.settings.maxSquad}</td>
                  <td className="r num" data-label="Overseas">{t.overseas}/{s.settings.maxOverseas}</td>
                  <td className="r">
                    <button className="btn sm ghost" onClick={() => editTeam(team)}>Edit</button>
                    <button
                      className="btn sm ghost"
                      onClick={async () => (await confirm(`Remove ${t.short}?`, "Only possible before the team buys anyone.", "Remove")) && run({ type: "team.remove", id: t.id })}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
      <p className="muted small">Purse = money left for the auction, in lakhs. Retained players fill squad and overseas slots.</p>
      <MembersPanel />
    </div>
  );
}

// ====================== PLAYERS ======================
export function parseCsv(text: string) {
  const rows: string[][] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells: string[] = [];
    let cur = "";
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        if (c === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === "," || c === "\t") {
        cells.push(cur.trim());
        cur = "";
      } else cur += c;
    }
    cells.push(cur.trim());
    rows.push(cells);
  }
  if (rows.length && /^name$/i.test(rows[0][0])) rows.shift();
  const yes = (v?: string) => /^(y|yes|true|1|os|wk)$/i.test(v ?? "");
  return rows.map(([name, country, base, overseas, keeper, role, set]) => {
    const b = String(base ?? "").trim().toLowerCase();
    const lakhs = b.endsWith("cr") ? Math.round(parseFloat(b) * 100) : Math.round(parseFloat(b));
    return {
      name,
      country: country || "India",
      base: Number.isFinite(lakhs) ? lakhs : NaN,
      overseas: overseas ? yes(overseas) : !!country && !/^india$/i.test(country),
      keeper: yes(keeper),
      role: role ?? "",
      set: set ?? "",
    };
  });
}

export function PlayersTab() {
  const { s, run, confirm, form, toast } = useAdmin();
  const [search, setSearch] = useState("");
  const [csv, setCsv] = useState("");
  const [mode, setMode] = useState<"append" | "replace">("append");

  async function editPlayer(p?: Player) {
    const v = p ?? { name: "", country: "India", base: 30, overseas: false, keeper: false, role: "", set: "", originalTeam: "" };
    const f = await form(p ? `Edit ${p.name}` : "Add player", (
      <>
        <Field label="Name"><input type="text" name="name" required maxLength={60} defaultValue={v.name} autoFocus /></Field>
        <Field label="Country"><input type="text" name="country" maxLength={30} defaultValue={v.country} /></Field>
        <Field label="Base price (lakhs)"><LakhsInput name="base" value={v.base} /></Field>
        <Field label="Role"><input type="text" name="role" maxLength={30} defaultValue={v.role} placeholder="Batter / Bowler / All-rounder…" /></Field>
        <Field label="Set / category"><input type="text" name="set" maxLength={30} defaultValue={v.set} placeholder="Marquee, Set 1…" /></Field>
        <Field label="Previous team"><input type="text" name="orig" maxLength={12} defaultValue={v.originalTeam} placeholder="Previous team (optional)" /></Field>
        <label className="check"><input type="checkbox" name="overseas" defaultChecked={v.overseas} />Overseas</label>
        <label className="check"><input type="checkbox" name="keeper" defaultChecked={v.keeper} />Wicketkeeper</label>
      </>
    ));
    if (!f) return;
    await run(
      {
        type: "player.upsert",
        player: {
          ...(p ?? {}),
          id: p?.id,
          name: f.get("name"),
          country: f.get("country"),
          base: Number(f.get("base")),
          role: f.get("role"),
          set: f.get("set"),
          originalTeam: f.get("orig"),
          overseas: f.has("overseas"),
          keeper: f.has("keeper"),
        },
      },
      "Player saved.",
    );
  }

  const q = search.trim().toLowerCase();
  const list = s.players
    .filter((p) => !q || p.name.toLowerCase().includes(q) || p.country.toLowerCase().includes(q) || p.status === q || p.set.toLowerCase().includes(q) || p.originalTeam.toLowerCase() === q)
    .sort((a, b) => (a.sr ?? 1e9) - (b.sr ?? 1e9));
  const counts = { available: 0, sold: 0, unsold: 0 };
  for (const p of s.players) counts[p.status]++;

  return (
    <div className="section">
      <div className="section-head">
        <div>
          <h2 id="players-title">Player pool</h2>
          <p className="muted small">{s.players.length} total · {counts.available} available · {counts.sold} sold · {counts.unsold} unsold</p>
        </div>
        <button className="btn primary" onClick={() => editPlayer()}>+ Add player</button>
      </div>
      <details className="panel">
        <summary>Import players (CSV or preset)</summary>
        <div style={{ display: "grid", gap: "0.75rem", marginBlockStart: "1rem" }}>
          <p className="muted small">Paste CSV / spreadsheet rows: name, country, base (lakhs, or e.g. 1.5cr), overseas y/n, keeper y/n, role, set. Overseas defaults to yes when country is not India. Duplicate names are skipped.</p>
          <textarea value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={"name,country,base,overseas,keeper,role,set\nVirat Kohli,India,200,n,n,Batter,Marquee\nJos Buttler,England,200,y,y,WK-Batter,Marquee"} />
          <div className="toolbar">
            <select aria-label="Import mode" value={mode} onChange={(e) => setMode(e.target.value as "append" | "replace")}>
              <option value="append">Add to pool</option>
              <option value="replace">Replace pool</option>
            </select>
            <button
              className="btn primary"
              onClick={async () => {
                const players = parseCsv(csv);
                if (!players.length) return toast("Paste at least one row.");
                if (await run({ type: "players.import", mode, players }, "Imported.")) setCsv("");
              }}
            >
              Import CSV
            </button>
            <button className="btn" onClick={() => run({ type: "players.loadPreset", mode }, "IPL preset loaded.")}>Load official IPL 2027 auction list (282)</button>
          </div>
        </div>
      </details>
      <div className="panel" style={{ display: "grid", gap: "0.75rem" }}>
        <input type="search" placeholder="Search name, country, set, status or 2026 team…" aria-label="Search players" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="table-wrap stack" role="region" aria-labelledby="players-title" tabIndex={0}>
        <table>
          <thead>
            <tr>
              {["#", "Player", "Country", "Set", "2026", "Base", "Status", ""].map((x, i) => (
                <th key={i} className={i === 5 ? "r" : ""}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.slice(0, 400).map((p) => {
              const sale = p.status === "sold" ? s.sales.find((x) => x.playerId === p.id) : undefined;
              const t = sale && teamById(s, sale.team);
              return (
                <tr key={p.id}>
                  <td className="muted num" data-label="List no.">{p.sr ?? ""}</td>
                  <th scope="row">
                    {p.name}
                    <PlayerTags p={p} />
                    {p.capped && p.capped !== "Capped" && <span className="tag">{p.capped}</span>}
                  </th>
                  <td data-label="Country">{p.country}</td>
                  <td className="muted" data-label="Set">{p.set}</td>
                  <td className="muted" data-label="IPL 2026">{p.originalTeam}</td>
                  <td className="r num" data-label="Base">{money(p.base)}</td>
                  <td data-label="Status">{sale ? <>{t && <TeamBadge team={t} />} {money(sale.price)}</> : p.status}</td>
                  <td className="r">
                    {p.status !== "sold" && <button className="btn sm ghost" onClick={() => editPlayer(p)}>Edit</button>}
                    {p.status === "unsold" && <button className="btn sm ghost" onClick={() => run({ type: "player.status", id: p.id, status: "available" })}>Back to pool</button>}
                    {p.status !== "sold" && (
                      <button
                        className="btn sm ghost"
                        onClick={async () => (await confirm(`Remove ${p.name}?`, "Removes the player from the pool.", "Remove")) && run({ type: "player.remove", id: p.id })}
                      >
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}

// ====================== SETTINGS ======================
export function SettingsTab({ onLogout }: { onLogout: () => void }) {
  const { s, run, confirm, toast } = useAdmin();
  const st = s.settings;
  const origin = typeof location === "undefined" ? "" : location.origin;
  const link = (path: string, label: string, note?: string) => (
    <div>
      <a href={path} target="_blank" rel="noreferrer">{label}</a> <code className="muted small">{origin + path}</code>
      {note && <p className="muted small">{note}</p>}
    </div>
  );
  return (
    <div className="section">
      <form
        key={JSON.stringify(st)}
        className="panel"
        style={{ display: "grid", gap: 16 }}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const n = (k: string) => Number(f.get(k));
          void run(
            {
              type: "settings.update",
              settings: {
                title: f.get("title"), subtitle: f.get("subtitle"), watermark: f.get("watermark"),
                purse: n("purse"), minSquad: n("minSquad"), maxSquad: n("maxSquad"), maxOverseas: n("maxOverseas"),
                incrementMode: f.get("incrementMode"), fixedIncrement: n("fixedIncrement"),
                quickIncrements: String(f.get("quick")).split(/[,\s]+/).filter(Boolean).map(Number),
                enforceReserve: f.has("enforceReserve"), reservePerSlot: n("reservePerSlot"),
              },
            },
            "Settings saved.",
          );
        }}
      >
        <h2>Auction settings</h2>
        <div className="form-grid">
          <Field label="Auction title"><input type="text" name="title" maxLength={60} required defaultValue={st.title} /></Field>
          <Field label="Subtitle (shown under title)"><input type="text" name="subtitle" maxLength={60} defaultValue={st.subtitle} /></Field>
          <Field label="Share-post watermark"><input type="text" name="watermark" maxLength={60} defaultValue={st.watermark} placeholder="@yourchannel · Mock Auction" /></Field>
          <Field label="Default purse (lakhs)"><input type="number" name="purse" min={1} step={1} defaultValue={st.purse} /></Field>
          <Field label="Min squad"><input type="number" name="minSquad" min={0} defaultValue={st.minSquad} /></Field>
          <Field label="Max squad"><input type="number" name="maxSquad" min={1} defaultValue={st.maxSquad} /></Field>
          <Field label="Max overseas"><input type="number" name="maxOverseas" min={0} defaultValue={st.maxOverseas} /></Field>
          <Field label="Default increment">
            <select name="incrementMode" defaultValue={st.incrementMode}>
              <option value="slab">Slab: +5 L (&lt;1 Cr), +10 L (&lt;2 Cr), +20 L (&lt;5 Cr), +25 L</option>
              <option value="fixed">Fixed increment</option>
            </select>
          </Field>
          <Field label="Fixed increment (lakhs)"><input type="number" name="fixedIncrement" min={1} defaultValue={st.fixedIncrement} /></Field>
          <Field label="Quick buttons (lakhs, comma separated)"><input type="text" name="quick" defaultValue={st.quickIncrements.join(", ")} /></Field>
          <Field label="Reserve per empty slot (lakhs)"><input type="number" name="reservePerSlot" min={0} defaultValue={st.reservePerSlot} /></Field>
          <label className="check"><input type="checkbox" name="enforceReserve" defaultChecked={st.enforceReserve} />Warn when a bid leaves too little purse to reach min squad</label>
        </div>
        <div className="toolbar">
          <button className="btn primary">Save settings</button>
          <button
            type="button"
            className="btn"
            onClick={async (e) => {
              const purse = Number(new FormData(e.currentTarget.form!).get("purse"));
              if (!(await confirm("Apply purse to all teams?", `Set every team's purse to ${money(purse)}.`, "Apply"))) return;
              for (const t of s.teams) if (!(await run({ type: "team.upsert", team: { ...t, purse } }))) return;
              toast("Purses updated.", true);
            }}
          >
            Apply purse to all teams
          </button>
        </div>
      </form>
      <div className="panel" style={{ display: "grid", gap: 10 }}>
        <h2>Links to share</h2>
        {link("/", "Live board", "Share with viewers / capture in your stream.")}
        {link("/?obs", "OBS overlay", "Transparent background, no sidebar. Add as a Browser Source (1920×1080).")}
        {link("/teams", "Teams dashboard")}
        {link("/login", "Team login", "Team members log in here (or with their invite link) to see My team and make their own share post.")}
        {link("/share", "Share posts (admin)", "Make the squad post for any team, e.g. for the stream.")}
      </div>
      <div className="panel" style={{ display: "grid", gap: 10 }}>
        <h2>Export & danger zone</h2>
        <div className="toolbar">
          <a className="btn" href="/api/export">Download results CSV</a>
          <a className="btn" href="/api/export?format=json">Download full backup JSON</a>
          <button
            className="btn red"
            onClick={async () =>
              (await confirm("Reset auction?", "Deletes ALL sales and bids and puts every player back in the pool. Teams, players and settings are kept. Download a backup first.", "Reset everything")) &&
              run({ type: "auction.reset" }, "Auction reset.")
            }
          >
            Reset auction
          </button>
          <button className="btn ghost" onClick={onLogout}>Log out</button>
        </div>
      </div>
    </div>
  );
}
