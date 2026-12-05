import { after, type NextRequest } from "next/server";
import { clientIp, json, sameOrigin } from "@/lib/adminAuth";
import { AuctionError, type Action } from "@/lib/engine";
import { takeToken } from "@/lib/session";
import { syncSheet } from "@/lib/sheets";
import { DbError, peekState, runShared } from "@/lib/store";
import { currentMember } from "@/lib/teamAuth";

export const dynamic = "force-dynamic";

const tooFast = (wait: number) =>
  json({ error: `Too many taps. Wait ${wait} s.`, code: "rate" }, 429);

/**
 * A logged-in team member bids the next increment or drops out, for their own team
 * only (the team comes from the session, never from the request body).
 * Body: { op: "bid", expect: <current bid in lakhs on screen> } or { op: "drop" }.
 *
 * Several teammates pressing at once: identical requests in one server instance share
 * one write (runShared); across instances the database revision check and the rules
 * ("already leads", `expect`) make sure only the first counts. The rest get 200 with
 * an `info` line, not an error.
 */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "Bad origin." }, 403);
  const member = await currentMember();
  if (!member) return json({ error: "Please log in again.", code: "auth" }, 401);
  // Per instance: a double tap is fine, a held key or a script is not. Per person (login +
  // network, since a team's shared login is used on up to 4 phones), per team, per network.
  const ip = clientIp(req);
  const wait = takeToken(`bid-m:${member.id}:${ip}`, 4, 2) || takeToken(`bid-t:${member.team}`, 12, 6) || takeToken(`bid-ip:${ip}`, 20, 10);
  if (wait) return tooFast(wait);
  const body = await req.json().catch(() => null);
  if (peekState()?.outdated) return json({ error: "Team bidding needs a database update (supabase/schema.sql). Call your bid on the Meet.", code: "outdated" }, 503);

  let action: Action;
  let key: string;
  if (body?.op === "bid") {
    if (!Number.isSafeInteger(body.expect) || body.expect < 0 || body.expect > 1_000_000) return json({ error: "Refresh the page and try again." }, 400);
    action = { type: "bid", team: member.team, expect: body.expect, by: "team", who: member.name.slice(0, 40) };
    key = `${member.team}:bid:${body.expect}`;
  } else if (body?.op === "drop") {
    action = { type: "lot.drop", team: member.team, by: "team" };
    key = `${member.team}:drop`;
  } else {
    return json({ error: "Choose bid or drop." }, 400);
  }

  try {
    const s = await runShared(key, action);
    after(() => syncSheet(s));
    return json({ ok: true, revision: s.revision, bid: s.lot?.bid ?? 0, leader: s.lot?.leader ?? null });
  } catch (e) {
    if (e instanceof AuctionError) {
      // A teammate got there first: that is a success for this team.
      if (e.code === "lead" || e.code === "dropped") return json({ ok: true, info: e.message });
      return json({ error: e.message, code: e.code }, e.status);
    }
    if (e instanceof DbError) {
      console.error(e.message);
      return json({ error: "The auction database is not answering. Call your bid on the Meet.", code: "db" }, 503);
    }
    console.error(e);
    return json({ error: "Server error. Call your bid on the Meet." }, 500);
  }
}
