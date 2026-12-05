import { after, type NextRequest } from "next/server";
import { isAdmin, json, sameOrigin } from "@/lib/adminAuth";
import { AuctionError, type Action } from "@/lib/engine";
import { syncSheet } from "@/lib/sheets";
import { DbError, runAction } from "@/lib/store";
import preset from "@/data/preset-ipl-2027.json";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "Bad origin." }, 403);
  if (!(await isAdmin())) return json({ error: "Please log in again." }, 401);
  const body = await req.json().catch(() => null);
  let action = body?.action as Action | undefined;
  if (!action || typeof action.type !== "string") return json({ error: "Choose a valid action." }, 400);
  // The preset is loaded on the server, so the browser never has to upload it.
  if (action.type === "players.loadPreset") action = { type: "players.import", mode: action.mode, players: preset.players };
  else if (action.type === "teams.loadPreset") action = { type: "teams.loadPreset", teams: preset.teams };
  try {
    const s = await runAction(action);
    after(() => syncSheet(s));
    return json(s);
  } catch (e) {
    if (e instanceof AuctionError) return json({ error: e.message, code: e.code }, e.status);
    if (e instanceof DbError) {
      console.error(e.message);
      return json({ error: `${e.message}`, code: "db" }, 503);
    }
    console.error(e);
    return json({ error: (e as Error).message || "Server error." }, 500);
  }
}
