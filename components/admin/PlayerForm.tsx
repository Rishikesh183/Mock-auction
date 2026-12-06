"use client";
import { useState } from "react";
import { money, slug, type Player } from "@/lib/engine";
import { Field, useAdmin } from "./context";

const ROLES = ["Batter", "Bowler", "All-rounder", "Wicketkeeper"];
const STATUS = ["Capped", "Uncapped", "Associate"];
/** Reserve prices used on the official IPL 2027 auction list (lakhs). */
const BASES = [30, 40, 50, 75, 100, 125, 150, 200];

/** Country + Overseas, linked: typing a country other than India ticks Overseas (it can still be changed). */
function CountryField({ country, overseas, countries }: { country: string; overseas: boolean; countries: string[] }) {
  const [os, setOs] = useState(overseas);
  return (
    <>
      <Field label="Country *">
        <input
          type="text" name="country" required maxLength={30} defaultValue={country} list="pf-countries"
          onChange={(e) => setOs(e.target.value.trim() !== "" && e.target.value.trim().toLowerCase() !== "india")}
        />
        <datalist id="pf-countries">{countries.map((c) => <option key={c} value={c} />)}</datalist>
      </Field>
      <label className="check"><input type="checkbox" name="overseas" checked={os} onChange={(e) => setOs(e.target.checked)} />Overseas (counts toward the overseas limit)</label>
    </>
  );
}

function RoleField({ role, keeper }: { role: string; keeper: boolean }) {
  const [wk, setWk] = useState(keeper);
  return (
    <>
      <Field label="Role *">
        <select name="role" required defaultValue={ROLES.includes(role) ? role : ""} onChange={(e) => e.target.value === "Wicketkeeper" && setWk(true)}>
          <option value="" disabled>Pick a role</option>
          {ROLES.map((r) => <option key={r}>{r}</option>)}
        </select>
      </Field>
      <label className="check"><input type="checkbox" name="keeper" checked={wk} onChange={(e) => setWk(e.target.checked)} />Wicketkeeper</label>
    </>
  );
}

/**
 * Add or edit a player. For a new player the form can also put them straight on the block
 * (for requests during the auction). Returns once saved (or cancelled).
 */
export function usePlayerEditor() {
  const { s, run, form } = useAdmin();
  return async function editPlayer(p?: Player) {
    const isNew = !p;
    const nextSr = Math.max(0, ...s.players.map((x) => x.sr ?? 0)) + 1;
    const v = p ?? ({ name: "", country: "India", base: 30, overseas: false, keeper: false, role: "", set: "Requested", originalTeam: "", capped: "", age: undefined, style: "", sr: nextSr } as unknown as Player);
    const countries = [...new Set(s.players.map((x) => x.country))].sort();
    const sets = [...new Set(s.players.map((x) => x.set).filter(Boolean))];
    const bases = BASES.includes(v.base) ? BASES : [...BASES, v.base].sort((a, b) => a - b);
    const canOpen = isNew && s.phase === "live" && !s.lot;
    const f = await form(
      p ? `Edit ${p.name}` : "Add player",
      <>
        <Field label="Name *"><input type="text" name="name" required maxLength={60} defaultValue={v.name} autoFocus autoComplete="off" /></Field>
        <CountryField country={v.country} overseas={v.overseas} countries={countries} />
        <RoleField role={v.role} keeper={v.keeper} />
        <Field label="Status *">
          <select name="capped" required defaultValue={v.capped || ""}>
            <option value="" disabled>Capped / uncapped</option>
            {STATUS.map((x) => <option key={x}>{x}</option>)}
          </select>
        </Field>
        <Field label="Base price *">
          <select name="base" required defaultValue={String(v.base)}>
            {bases.map((b) => <option key={b} value={b}>{money(b)}</option>)}
          </select>
        </Field>
        <Field label="Set / category">
          <input type="text" name="set" maxLength={30} defaultValue={v.set} list="pf-sets" placeholder="Requested, Set 1 · BA1…" />
          <datalist id="pf-sets">{sets.map((x) => <option key={x} value={x} />)}</datalist>
        </Field>
        <Field label="Previous team"><input type="text" name="orig" maxLength={12} defaultValue={v.originalTeam} placeholder="e.g. CSK (optional)" /></Field>
        <Field label="Age"><input type="number" name="age" min={14} max={60} step={1} defaultValue={v.age ?? ""} inputMode="numeric" /></Field>
        <Field label="Playing style"><input type="text" name="style" maxLength={60} defaultValue={v.style} placeholder="RHB · Right-arm fast (optional)" /></Field>
        <Field label="List no."><input type="number" name="sr" min={1} step={1} defaultValue={v.sr ?? nextSr} inputMode="numeric" /></Field>
        {canOpen && <label className="check"><input type="checkbox" name="open" />Put on the block now</label>}
      </>,
      isNew ? "Add player" : "Save",
    );
    if (!f) return;
    const name = String(f.get("name") ?? "").trim();
    const id = p?.id ?? `${slug(name) || "player"}-${Date.now().toString(36).slice(-4)}`;
    const ok = await run(
      {
        type: "player.upsert",
        player: {
          ...(p ?? {}),
          id,
          name,
          country: f.get("country"),
          base: Number(f.get("base")),
          role: f.get("role"),
          capped: f.get("capped"),
          set: f.get("set"),
          originalTeam: String(f.get("orig") ?? "").toUpperCase(),
          age: f.get("age") ? Number(f.get("age")) : undefined,
          style: f.get("style"),
          sr: f.get("sr") ? Number(f.get("sr")) : undefined,
          overseas: f.has("overseas"),
          keeper: f.has("keeper"),
        },
      },
      isNew ? `${name} added to the pool.` : "Player saved.",
    );
    if (ok && f.has("open")) await run({ type: "lot.open", playerId: id });
  };
}
