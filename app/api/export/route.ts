import { type NextRequest, NextResponse } from "next/server";
import { money, teamStats } from "@/lib/engine";
import { loadState } from "@/lib/store";

export const dynamic = "force-dynamic";

function csvCell(v: unknown) {
  const s = String(v ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // no spreadsheet formulas
  return `"${safe.replace(/"/g, '""')}"`;
}

// Results download: /api/export?format=csv (default) or ?format=json
export async function GET(req: NextRequest) {
  const state = await loadState();
  if (req.nextUrl.searchParams.get("format") === "json") {
    return new NextResponse(JSON.stringify(state), {
      headers: { "Content-Type": "application/json", "Content-Disposition": 'attachment; filename="auction-backup.json"', "Cache-Control": "no-store" },
    });
  }
  const rows: unknown[][] = [["Team", "Player", "How", "Country", "Overseas", "Keeper", "Role", "Base (L)", "Price (L)", "Price"]];
  for (const t of state.teams) {
    for (const s of teamStats(state, t.id)!.squad)
      rows.push([t.short, s.player.name, s.retained ? (s.traded ? "Retained (traded in)" : "Retained") : "Auction", s.player.country, s.player.overseas ? "Y" : "", s.player.keeper ? "Y" : "", s.player.role ?? "", s.player.base ?? "", s.price, money(s.price)]);
  }
  for (const p of state.players.filter((p) => p.status === "unsold"))
    rows.push(["UNSOLD", p.name, "", p.country, p.overseas ? "Y" : "", p.keeper ? "Y" : "", p.role, p.base, "", ""]);
  return new NextResponse("﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="auction-results.csv"', "Cache-Control": "no-store" },
  });
}
