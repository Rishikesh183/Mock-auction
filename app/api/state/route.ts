import { NextResponse, type NextRequest } from "next/server";
import { loadRows } from "@/lib/store";

export const dynamic = "force-dynamic";

// Snapshot of the whole auction for a page's first load. Live changes then come
// from Supabase Realtime. A 1-second CDN cache absorbs a spike of viewers opening
// the page at once (the client re-fetches with ?fresh=1 if it detects a gap).
export async function GET(req: NextRequest) {
  try {
    const fresh = req.nextUrl.searchParams.has("fresh");
    return NextResponse.json(await loadRows(), {
      headers: { "Cache-Control": fresh ? "no-store" : "public, max-age=0, s-maxage=1, stale-while-revalidate=5" },
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: (e as Error).message }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
