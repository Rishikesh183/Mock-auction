import { NextResponse, type NextRequest } from "next/server";
import type { Rows } from "@/lib/rows";
import { loadRows } from "@/lib/store";

export const dynamic = "force-dynamic";

// Snapshot of the whole auction for a page's first load. Live changes then come
// from Supabase Realtime. Two layers stop a crowd from flooding the database:
//  - the CDN keeps a copy for 1 s (s-maxage=1), and
//  - inside one server instance, requests that arrive together share one read
//    (a fresh request only joins a read that started at most 150 ms earlier).
let flight: { at: number; rows: Promise<Rows> } | null = null;
let last: { at: number; rows: Rows } | null = null;

function shared(fresh: boolean): Promise<Rows> {
  const now = Date.now();
  if (!fresh && last && now - last.at < 1000) return Promise.resolve(last.rows);
  if (flight && (!fresh || now - flight.at <= 150)) return flight.rows;
  const f = { at: now, rows: loadRows() };
  flight = f;
  f.rows
    .then((rows) => {
      if (!last || f.at >= last.at) last = { at: f.at, rows };
    })
    .catch(() => {})
    .finally(() => {
      if (flight === f) flight = null;
    });
  return f.rows;
}

export async function GET(req: NextRequest) {
  try {
    const fresh = req.nextUrl.searchParams.has("fresh");
    return NextResponse.json(await shared(fresh), {
      headers: { "Cache-Control": fresh ? "no-store" : "public, max-age=0, s-maxage=1, stale-while-revalidate=5" },
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: (e as Error).message }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
