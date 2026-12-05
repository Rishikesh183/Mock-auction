import type { NextRequest } from "next/server";
import { json, sameOrigin } from "@/lib/adminAuth";
import { AuctionError } from "@/lib/engine";
import { rateLimited } from "@/lib/session";
import { DbError, runAction } from "@/lib/store";
import { currentMember } from "@/lib/teamAuth";

export const dynamic = "force-dynamic";

// A logged-in team member sets the names shown on their team's share post
// (captain first, up to 4). Only ever their own team: the team comes from the session.
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "Bad origin." }, 403);
  const member = await currentMember();
  if (!member) return json({ error: "Please log in again." }, 401);
  if (rateLimited(member.team, "team-crew", 30)) return json({ error: "Too many changes. Wait a few minutes." }, 429);
  const body = await req.json().catch(() => ({}));
  if (!Array.isArray(body.names)) return json({ error: "Send the names." }, 400);
  try {
    await runAction({ type: "team.crew", id: member.team, names: body.names });
    return json({ ok: true });
  } catch (e) {
    if (e instanceof AuctionError) return json({ error: e.message }, e.status);
    if (e instanceof DbError) return json({ error: "The database is not answering. Try again in a minute." }, 503);
    console.error(e);
    return json({ error: "Could not save the names. Try again." }, 500);
  }
}
