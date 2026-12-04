import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";

// Admin login: one username/password from the environment, kept in a signed,
// httpOnly cookie. There is deliberately no default password: without the env
// values, admin login is refused.
export const SESSION_COOKIE = "mock_admin";
const MAX_AGE_SECONDS = 60 * 60 * 12; // 12 hours

function config() {
  const username = process.env.ADMIN_USERNAME?.trim();
  const password = process.env.ADMIN_PASSWORD ?? "";
  const secret = process.env.ADMIN_SESSION_SECRET ?? "";
  if (!username || password.length < 10 || secret.length < 32) return null;
  return { username, password, secret };
}
export const adminConfigured = () => config() !== null;

const sign = (payload: string, secret: string) => createHmac("sha256", secret).update(payload).digest("base64url");
function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function checkCredentials(username: string, password: string): boolean {
  const c = config();
  if (!c) return false;
  // Evaluate both comparisons so timing does not reveal which one failed.
  const u = safeEqual(username, c.username);
  const p = safeEqual(password, c.password);
  return u && p;
}

/** Cookie value: "<expiresAtSeconds>.<signature>" */
export function createSessionValue(): string {
  const c = config();
  if (!c) throw new Error("Admin login is not configured.");
  const payload = `admin.${Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS}`;
  return `${payload}.${sign(payload, c.secret)}`;
}

function validSession(value: string | undefined): boolean {
  const c = config();
  if (!c || !value) return false;
  const i = value.lastIndexOf(".");
  if (i < 0) return false;
  const payload = value.slice(0, i);
  if (!safeEqual(sign(payload, c.secret), value.slice(i + 1))) return false;
  return Number(payload.split(".")[1]) > Date.now() / 1000;
}

export async function isAdmin(): Promise<boolean> {
  return validSession((await cookies()).get(SESSION_COOKIE)?.value);
}

export function sessionCookieOptions(req: NextRequest) {
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
  return { httpOnly: true, sameSite: "strict" as const, secure: proto === "https", path: "/", maxAge: MAX_AGE_SECONDS };
}

/** Blocks cross-site form posts: the request must come from this site. */
export function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // same-origin fetches from older browsers may omit it; cookie is SameSite=strict anyway
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const attempts = new Map<string, { n: number; first: number }>();
export function loginRateLimited(req: NextRequest): boolean {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const now = Date.now();
  const a = attempts.get(ip);
  if (!a || now - a.first > 10 * 60_000) {
    attempts.set(ip, { n: 1, first: now });
    return false;
  }
  a.n += 1;
  return a.n > 10; // 10 tries per 10 minutes per server instance
}

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
