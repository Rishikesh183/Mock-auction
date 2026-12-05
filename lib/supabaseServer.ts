import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "./env";

/** No database call may hang a request (and the per-instance action queue) for long. */
const DB_TIMEOUT_MS = 8000;
const timedFetch: typeof fetch = (input, init) => {
  const timeout = AbortSignal.timeout(DB_TIMEOUT_MS);
  return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
};

// Server client with the service role key: bypasses RLS. Only used in API routes.
let client: SupabaseClient | null = null;
export function serverSupabase(): SupabaseClient {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SUPABASE_URL || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  // No automatic retries (supabase-js retries GETs on 503 for up to 7 s): during an
  // outage a request should fail fast with a clear message, not stall the action queue.
  client ??= createClient(SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: timedFetch },
    db: { retry: false },
  });
  return client;
}
