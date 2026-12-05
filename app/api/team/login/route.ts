import type { NextRequest } from "next/server";
import { json, loginRateLimited, sameOrigin } from "@/lib/adminAuth";
import { hashLink, hashPin, rateLimited, validPin, verifyDummy, verifyPassword } from "@/lib/session";
import { serverSupabase } from "@/lib/supabaseServer";
import { createMemberSession, MEMBER_COOKIE, memberCookieOptions, TEAM_ACCOUNT_PREFIX, teamLogins, teamSecret } from "@/lib/teamAuth";

export const dynamic = "force-dynamic";

const minutesUntil = (iso: string) => Math.max(1, Math.ceil((new Date(iso).getTime() - Date.now()) / 60_000));

// Body: { username, password } (the team's shared login from the environment),
// { member, pin } (a member's own PIN) or { token } (invite link).
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "Bad origin." }, 403);
  const secret = teamSecret();
  if (!secret) return json({ error: "Team login is not set up. Add ADMIN_SESSION_SECRET (or TEAM_SESSION_SECRET) to the environment." }, 503);
  if (loginRateLimited(req, "team")) return json({ error: "Too many attempts from this network. Wait 10 minutes." }, 429);
  const body = await req.json().catch(() => ({}));
  const db = () => serverSupabase();
  let member: { id: string; team: string; version: number | string };

  if (typeof body.username === "string" && typeof body.password === "string") {
    const username = body.username.trim().toLowerCase();
    if (!username || username.length > 60 || body.password.length > 200) return json({ error: "Wrong username or password." }, 401);
    // Per-username limit on top of the per-network one (per server instance).
    if (rateLimited(username, "team-user", 8)) return json({ error: "Too many tries for this username. Wait 10 minutes." }, 429);
    const login = teamLogins().find((l) => l.username === username);
    if (!login) {
      verifyDummy(body.password); // same work as a real check: no hint whether the username exists
      return json({ error: "Wrong username or password." }, 401);
    }
    if (!verifyPassword(body.password, login.hash)) return json({ error: "Wrong username or password." }, 401);
    member = { id: TEAM_ACCOUNT_PREFIX + login.team, team: login.team, version: login.fingerprint };
  } else if (typeof body.token === "string" && body.token.length >= 20 && body.token.length <= 100) {
    const { data, error } = await db().from("mock_members").select("id, team_id, version").eq("link_hash", hashLink(secret, body.token)).maybeSingle();
    if (error) return json({ error: "Login failed. Try again." }, 500);
    if (!data) return json({ error: "This invite link is no longer valid. Ask the admin for a new one, or log in with your PIN." }, 401);
    member = { id: data.id, team: data.team_id, version: data.version };
  } else if (typeof body.member === "string" && body.member.length <= 40 && validPin(body.pin)) {
    const { data, error } = await db().rpc("mock_member_login", { p_id: body.member, p_pin_hash: hashPin(secret, body.member, body.pin) });
    if (error) return json({ error: "Login failed. Try again." }, 500);
    if (!data?.ok) {
      if (data?.reason === "locked") return json({ error: `Too many wrong PINs. Try again in ${minutesUntil(data.until)} min, or ask the admin to reset your PIN.` }, 429);
      if (data?.reason === "wrong") return json({ error: `Wrong PIN. ${data.left} ${data.left === 1 ? "try" : "tries"} left before a 15-minute lock.` }, 401);
      return json({ error: "Pick your name again: that member no longer exists." }, 401);
    }
    member = { id: body.member, team: data.team, version: data.version };
  } else {
    return json({ error: "Pick your name and enter your 6-digit PIN." }, 400);
  }

  const res = json({ ok: true, team: member.team });
  res.cookies.set(MEMBER_COOKIE, createMemberSession(member), memberCookieOptions(req));
  return res;
}
