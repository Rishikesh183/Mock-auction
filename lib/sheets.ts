import "server-only";
import type { State } from "./engine";
import { NO_SYNC_EVENTS, sheetPayload } from "./sheetPayload";

// Sends the auction to the backup Google Sheet (an Apps Script web app, see
// scripts/sheets-backup.gs). Runs after the response is sent (next/server `after`),
// so it never slows a bid. Several changes in a row collapse into one send of the
// latest state; the script also ignores anything older than what it already has.
const url = () => process.env.SHEETS_WEBHOOK_URL?.trim() ?? "";
const secret = () => process.env.SHEETS_WEBHOOK_SECRET ?? "";
// https only, except a local test receiver.
export const sheetConfigured = () => /^(https:\/\/|http:\/\/127\.0\.0\.1[:/])/.test(url()) && secret().length >= 16;

export interface SyncResult {
  ok: boolean;
  at: string;
  revision: number;
  error?: string;
}
let last: SyncResult | null = null;
export const lastSheetSync = () => last;

let latest: State | null = null;
let running: Promise<void> | null = null;

async function send(state: State): Promise<void> {
  const at = new Date().toISOString();
  try {
    const res = await fetch(url(), {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" }, // Apps Script reads the raw body
      body: JSON.stringify({ secret: secret(), ...sheetPayload(state) }),
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    let body: { ok?: boolean; error?: string } = {};
    try {
      body = JSON.parse(text);
    } catch {
      body = { error: `Unexpected reply (${res.status}). Is the web app deployed for “Anyone”?` };
    }
    last = body.ok ? { ok: true, at, revision: state.revision } : { ok: false, at, revision: state.revision, error: body.error ?? `HTTP ${res.status}` };
  } catch (e) {
    last = { ok: false, at, revision: state.revision, error: (e as Error).message };
  }
  if (!last.ok) console.error("sheet backup failed:", last.error);
}

/** Queue the latest state for the sheet. Returns when this instance has nothing left to send. */
export function syncSheet(state: State, force = false): Promise<void> {
  if (!sheetConfigured()) return Promise.resolve();
  if (!force && state.lastEvent && NO_SYNC_EVENTS.has(state.lastEvent.type)) return Promise.resolve();
  if (!latest || state.revision >= latest.revision) latest = state;
  running ??= (async () => {
    try {
      while (latest) {
        const s = latest;
        latest = null;
        await send(s);
      }
    } finally {
      running = null;
    }
  })();
  return running;
}
