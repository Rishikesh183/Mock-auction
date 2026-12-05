import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { envTeamLogins, hmac, readToken, signToken, type MemberToken } from "./session";
import { serverSupabase } from "./supabaseServer";

// Team-member login. Each team has up to 4 members; each member logs in with a
// 6-digit PIN or a one-tap invite link the admin sends them. The session is a
// signed httpOnly cookie that names the member, team and member version.
export const MEMBER_COOKIE = "mock_member";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

/**
 * Key for member cookies and PIN/link hashes. TEAM_SESSION_SECRET if set, else
 * derived from ADMIN_SESSION_SECRET (so no extra setup is needed). Changing it
 * logs everyone out and makes every PIN and invite link invalid.
 */
export function teamSecret(): string | null {
  const own = process.env.TEAM_SESSION_SECRET ?? "";
  if (own.length >= 32) return own;
  const admin = process.env.ADMIN_SESSION_SECRET ?? "";
  return admin.length >= 32 ? hmac(admin, "mock-auction team sessions v1") : null;
}

export interface Member {
  id: string;
  name: string;
  team: string;
}

/** The teams' shared logins from the environment (TEAM_<CODE>_USERNAME / _PASSWORD_HASH). */
export const teamLogins = () => envTeamLogins(process.env);
export const TEAM_ACCOUNT_PREFIX = "team:";

export function createMemberSession(m: { id: string; team: string; version: number | string }): string {
  const secret = teamSecret();
  if (!secret) throw new Error("Team login is not configured.");
  return signToken({ m: m.id, t: m.team, v: m.version, exp: Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS }, secret);
}

export function memberCookieOptions(req: NextRequest) {
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
  // lax (not strict): the invite link is opened from WhatsApp and similar apps.
  return { httpOnly: true, sameSite: "lax" as const, secure: proto === "https", path: "/", maxAge: MAX_AGE_SECONDS };
}

/** The logged-in member, checked against the database (so a PIN reset or removal logs them out). */
export const currentMember = cache(async (): Promise<Member | null> => {
  const secret = teamSecret();
  if (!secret) return null;
  const tok = readToken<MemberToken>((await cookies()).get(MEMBER_COOKIE)?.value, secret);
  if (!tok || typeof tok.m !== "string") return null;
  if (tok.m.startsWith(TEAM_ACCOUNT_PREFIX)) {
    // Shared team login: valid while that team's env login exists with the same password.
    const login = teamLogins().find((l) => l.team === tok.t);
    if (!login || tok.m !== TEAM_ACCOUNT_PREFIX + login.team || tok.v !== login.fingerprint) return null;
    return { id: tok.m, name: `${login.team.toUpperCase()} team account`, team: login.team };
  }
  // Bids come fast: remember a confirmed member for a few seconds instead of asking the
  // database on every tap. A PIN reset or removal still logs them out within MEMBER_TTL_MS.
  const hit = memberCache.get(tok.m);
  if (hit && Date.now() - hit.at < MEMBER_TTL_MS && hit.version === tok.v && hit.member.team === tok.t) return hit.member;
  const { data, error } = await serverSupabase().from("mock_members").select("id, name, team_id, version").eq("id", tok.m).maybeSingle();
  if (error) {
    console.error("member lookup failed:", error.message);
    return null;
  }
  if (!data || data.version !== tok.v || data.team_id !== tok.t) {
    memberCache.delete(tok.m);
    return null;
  }
  const member = { id: data.id, name: data.name, team: data.team_id };
  if (memberCache.size > 1000) memberCache.clear();
  memberCache.set(tok.m, { member, version: data.version, at: Date.now() });
  return member;
});

const MEMBER_TTL_MS = 10_000;
const memberCache = new Map<string, { member: Member; version: number | string; at: number }>();
/** Call after a PIN reset or removal so this instance forgets the member at once. */
export const forgetMember = (id: string) => void memberCache.delete(id);

export interface RosterTeam {
  id: string;
  short: string;
  name: string;
  color: string;
  members: { id: string; name: string }[];
}

/** Public roster: teams with their member names (no secrets). */
export async function loadRoster(): Promise<RosterTeam[]> {
  const db = serverSupabase();
  const [teams, members] = await Promise.all([
    db.from("mock_teams").select("id, short, name, color, sort").order("sort").limit(100),
    db.from("mock_members").select("id, name, team_id, created_at").order("created_at").limit(1000),
  ]);
  if (teams.error) throw new Error(teams.error.message);
  if (members.error)
    throw new Error(/does not exist|schema cache/i.test(members.error.message) ? "Team logins need the latest supabase/schema.sql. Re-run it in the Supabase SQL editor." : members.error.message);
  return (teams.data ?? []).map((t) => ({
    id: t.id,
    short: t.short,
    name: t.name,
    color: t.color,
    members: (members.data ?? []).filter((m) => m.team_id === t.id).map((m) => ({ id: m.id, name: m.name })),
  }));
}
