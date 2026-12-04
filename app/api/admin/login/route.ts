import type { NextRequest } from "next/server";
import { adminConfigured, checkCredentials, createSessionValue, json, loginRateLimited, sameOrigin, SESSION_COOKIE, sessionCookieOptions } from "@/lib/adminAuth";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "Bad origin." }, 403);
  if (!adminConfigured()) return json({ error: "Admin login is not set up. Add ADMIN_USERNAME, ADMIN_PASSWORD and ADMIN_SESSION_SECRET to the environment." }, 503);
  if (loginRateLimited(req)) return json({ error: "Too many attempts. Wait 10 minutes." }, 429);
  const body = await req.json().catch(() => ({}));
  if (typeof body.username !== "string" || typeof body.password !== "string" || !checkCredentials(body.username, body.password))
    return json({ error: "Wrong username or password." }, 401);
  const res = json({ ok: true });
  res.cookies.set(SESSION_COOKIE, createSessionValue(), sessionCookieOptions(req));
  return res;
}
