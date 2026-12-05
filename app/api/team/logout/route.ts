import type { NextRequest } from "next/server";
import { json, sameOrigin } from "@/lib/adminAuth";
import { MEMBER_COOKIE, memberCookieOptions } from "@/lib/teamAuth";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "Bad origin." }, 403);
  const res = json({ ok: true });
  res.cookies.set(MEMBER_COOKIE, "", { ...memberCookieOptions(req), maxAge: 0 });
  return res;
}
