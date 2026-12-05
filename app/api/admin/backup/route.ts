import type { NextRequest } from "next/server";
import { isAdmin, json, sameOrigin } from "@/lib/adminAuth";
import { lastSheetSync, sheetConfigured, syncSheet } from "@/lib/sheets";
import { DbError, loadState } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Backup sheet status (as seen by this server instance). */
export async function GET() {
  if (!(await isAdmin())) return json({ error: "Please log in again." }, 401);
  return json({ configured: sheetConfigured(), last: lastSheetSync() });
}

/** Send the whole auction to the sheet now. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "Bad origin." }, 403);
  if (!(await isAdmin())) return json({ error: "Please log in again." }, 401);
  if (!sheetConfigured()) return json({ error: "Set SHEETS_WEBHOOK_URL and SHEETS_WEBHOOK_SECRET (16+ characters) first, then redeploy." }, 400);
  try {
    await syncSheet(await loadState(), true);
  } catch (e) {
    return json({ error: e instanceof DbError ? e.message : "Could not read the auction." }, 503);
  }
  const last = lastSheetSync();
  return last?.ok ? json({ ok: true, last }) : json({ error: last?.error ?? "Sheet did not answer.", last }, 502);
}
