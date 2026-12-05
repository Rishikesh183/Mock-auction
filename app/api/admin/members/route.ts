import type { NextRequest } from "next/server";
import { isAdmin, json, sameOrigin } from "@/lib/adminAuth";
import { hashLink, hashPin, MAX_MEMBERS, newLinkToken, newMemberId, newPin } from "@/lib/session";
import { serverSupabase } from "@/lib/supabaseServer";
import { teamLogins, teamSecret, forgetMember } from "@/lib/teamAuth";

export const dynamic = "force-dynamic";

const CONTROL = /[\u0000-\u001f\u007f]/;
const dbError = (message: string) =>
  json({ error: /does not exist|schema cache/i.test(message) ? "Re-run supabase/schema.sql in the Supabase SQL editor (it adds the mock_members table)." : `Database error: ${message}` }, 500);

async function list() {
  const { data, error } = await serverSupabase()
    .from("mock_members")
    .select("id, team_id, name, locked_until, created_at")
    .order("created_at")
    .limit(1000);
  if (error) return dbError(error.message);
  return json({
    // Teams with a shared username/password in the environment (usernames only; never hashes).
    accounts: teamLogins().map((l) => ({ team: l.team, username: l.username })),
    members: (data ?? []).map((m) => ({
      id: m.id,
      team: m.team_id,
      name: m.name,
      locked: !!m.locked_until && new Date(m.locked_until).getTime() > Date.now(),
    })),
  });
}

export async function GET() {
  if (!(await isAdmin())) return json({ error: "Please log in again." }, 401);
  return list();
}

/**
 * { op: "add", team, name }  → new member + PIN + invite token (shown once)
 * { op: "reset", id }        → new PIN + token, logs the member out everywhere, clears a lock
 * { op: "remove", id }
 */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "Bad origin." }, 403);
  if (!(await isAdmin())) return json({ error: "Please log in again." }, 401);
  const secret = teamSecret();
  if (!secret) return json({ error: "Set ADMIN_SESSION_SECRET (32+ characters) first." }, 503);
  const body = await req.json().catch(() => ({}));
  const db = serverSupabase();

  if (body.op === "add") {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 30 || CONTROL.test(name)) return json({ error: "Name must be 1–30 characters." }, 400);
    if (typeof body.team !== "string") return json({ error: "Choose a team." }, 400);
    const { count, error: cErr } = await db.from("mock_members").select("id", { count: "exact", head: true }).eq("team_id", body.team);
    if (cErr) return dbError(cErr.message);
    if ((count ?? 0) >= MAX_MEMBERS) return json({ error: `A team can have at most ${MAX_MEMBERS} members.` }, 409);
    const id = newMemberId();
    const pin = newPin();
    const token = newLinkToken();
    const { error } = await db.from("mock_members").insert({ id, team_id: body.team, name, pin_hash: hashPin(secret, id, pin), link_hash: hashLink(secret, token) });
    if (error) {
      if (/idx_mock_members_name|duplicate/i.test(error.message)) return json({ error: `${name} is already in this team.` }, 409);
      if (/already has 4 members/.test(error.message)) return json({ error: `A team can have at most ${MAX_MEMBERS} members.` }, 409);
      if (/foreign key/i.test(error.message)) return json({ error: "That team does not exist." }, 400);
      return dbError(error.message);
    }
    return json({ member: { id, team: body.team, name }, pin, token });
  }

  if (body.op === "reset" && typeof body.id === "string") {
    const { data: m, error: rErr } = await db.from("mock_members").select("id, team_id, name, version").eq("id", body.id).maybeSingle();
    if (rErr) return dbError(rErr.message);
    if (!m) return json({ error: "Member not found." }, 404);
    const pin = newPin();
    const token = newLinkToken();
    const { error } = await db
      .from("mock_members")
      .update({ pin_hash: hashPin(secret, m.id, pin), link_hash: hashLink(secret, token), version: m.version + 1, failed: 0, locked_until: null })
      .eq("id", m.id);
    if (error) return dbError(error.message);
    forgetMember(m.id);
    return json({ member: { id: m.id, team: m.team_id, name: m.name }, pin, token });
  }

  if (body.op === "remove" && typeof body.id === "string") {
    const { error } = await db.from("mock_members").delete().eq("id", body.id);
    if (error) return dbError(error.message);
    forgetMember(body.id);
    return list();
  }

  return json({ error: "Unknown request." }, 400);
}
