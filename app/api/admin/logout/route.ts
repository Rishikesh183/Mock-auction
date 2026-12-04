import type { NextRequest } from "next/server";
import { json, sameOrigin, SESSION_COOKIE, sessionCookieOptions } from "@/lib/adminAuth";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "Bad origin." }, 403);
  const res = json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions(req), maxAge: 0 });
  return res;
}
