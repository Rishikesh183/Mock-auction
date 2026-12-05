import { NextResponse } from "next/server";
import { loadRoster } from "@/lib/teamAuth";

export const dynamic = "force-dynamic";

// Public list of teams and their member names (for the login picker and team pages).
export async function GET() {
  try {
    return NextResponse.json({ teams: await loadRoster() }, { headers: { "Cache-Control": "public, max-age=0, s-maxage=5, stale-while-revalidate=30" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message, teams: [] }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
