// Signed tokens and secret hashing shared by admin and team-member logins.
// Pure Node crypto (no Next.js imports), so tests can use it directly.
import { createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";

export const hmac = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest("base64url");

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** "<base64url(JSON payload)>.<signature>". The payload must carry `exp` (seconds). */
export function signToken(payload: Record<string, unknown> & { exp: number }, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${hmac(secret, body)}`;
}

/** Returns the payload if the signature is valid and it has not expired, else null. */
export function readToken<T extends { exp: number }>(value: string | undefined, secret: string, now = Date.now()): T | null {
  if (!value) return null;
  const i = value.indexOf(".");
  if (i < 1 || value.indexOf(".", i + 1) >= 0) return null;
  const body = value.slice(0, i);
  if (!safeEqual(hmac(secret, body), value.slice(i + 1))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
    return typeof p?.exp === "number" && p.exp > now / 1000 ? p : null;
  } catch {
    return null;
  }
}

// ---------- team members ----------
export const MAX_MEMBERS = 4;
export const newMemberId = () => randomBytes(9).toString("base64url");
/** 6-digit PIN, typed by hand on the login page. Guessing is limited by the lockout. */
export const newPin = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
/** Long random token for the one-tap invite link. */
export const newLinkToken = () => randomBytes(24).toString("base64url");
export const hashPin = (secret: string, memberId: string, pin: string) => hmac(secret, `pin:${memberId}:${pin}`);
export const hashLink = (secret: string, token: string) => hmac(secret, `link:${token}`);
export const validPin = (pin: unknown): pin is string => typeof pin === "string" && /^\d{6}$/.test(pin);

/** Member session cookie payload. */
export interface MemberToken {
  m: string; // member id, or "team:<id>" for the team's shared env login
  t: string; // team id
  v: number | string; // member version (bumped on PIN reset), or the env login's fingerprint
  exp: number;
}

// ---------- team logins from the environment ----------
// Each team has one shared login: TEAM_<CODE>_USERNAME and TEAM_<CODE>_PASSWORD_HASH.
// The hash is scrypt with its own random salt per team, stored as
//   scrypt:<N>:<r>:<p>:<salt base64url>:<hash base64url>
// (colons, not "$": dotenv would try to expand "$..." as a variable).
const SCRYPT = { N: 16384, r: 8, p: 1, len: 32 };

export function hashPassword(password: string, salt: Buffer = randomBytes(16)): string {
  const hash = scryptSync(password.normalize("NFKC"), salt, SCRYPT.len, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt:${SCRYPT.N}:${SCRYPT.r}:${SCRYPT.p}:${salt.toString("base64url")}:${hash.toString("base64url")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  const salt = Buffer.from(parts[4], "base64url");
  const want = Buffer.from(parts[5], "base64url");
  // Refuse silly parameters (memory blow-up or trivially weak) rather than trusting the env blindly.
  if (![N, r, p].every(Number.isSafeInteger) || N < 1024 || N > 1 << 20 || (N & (N - 1)) !== 0 || r < 1 || r > 32 || p < 1 || p > 16 || salt.length < 8 || want.length < 16) return false;
  const got = scryptSync(password.normalize("NFKC"), salt, want.length, { N, r, p, maxmem: 256 * N * r + 1024 * 1024 });
  return timingSafeEqual(got, want);
}

/** Burns the same time as a real check, so an unknown username is not faster to reject. */
const DUMMY_HASH = hashPassword("not-a-real-password", Buffer.alloc(16, 7));
export const verifyDummy = (password: string) => void verifyPassword(password, DUMMY_HASH);

export interface EnvTeamLogin {
  team: string; // team id (lower case)
  username: string;
  hash: string;
  /** Changes when the password changes: old sessions stop working. */
  fingerprint: string;
}

/** Reads TEAM_<CODE>_USERNAME / TEAM_<CODE>_PASSWORD_HASH pairs. Incomplete pairs are ignored. */
export function envTeamLogins(env: Record<string, string | undefined>): EnvTeamLogin[] {
  const out: EnvTeamLogin[] = [];
  for (const [key, value] of Object.entries(env)) {
    const m = /^TEAM_([A-Z0-9_]+)_USERNAME$/.exec(key);
    if (!m || !value?.trim()) continue;
    const hash = env[`TEAM_${m[1]}_PASSWORD_HASH`]?.trim();
    if (!hash?.startsWith("scrypt:")) continue;
    out.push({ team: m[1].toLowerCase().replace(/_/g, "-"), username: value.trim().toLowerCase(), hash, fingerprint: hmac("team-login", hash).slice(0, 12) });
  }
  return out;
}

/** Random password from letters and digits (no look-alikes, no characters .env treats specially), in groups of 4. */
export function newTeamPassword(groups = 4): string {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  return Array.from({ length: groups }, () => Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join("")).join("-");
}

/** Fixed-window rate limiter per IP and bucket (per server instance). */
const attempts = new Map<string, { n: number; first: number }>();
export function rateLimited(ip: string, bucket: string, max = 10, windowMs = 10 * 60_000, now = Date.now()): boolean {
  const key = `${bucket}:${ip}`;
  const a = attempts.get(key);
  if (!a || now - a.first > windowMs) {
    attempts.set(key, { n: 1, first: now });
    return false;
  }
  a.n += 1;
  return a.n > max;
}

/**
 * Token bucket per key (per server instance): `capacity` requests at once, refilled at
 * `perSecond`. Returns 0 when allowed, else the seconds to wait. Used for bids, where
 * a short burst (a nervous double tap) is fine but a held-down key or a script is not.
 */
const buckets = new Map<string, { tokens: number; at: number }>();
export function takeToken(key: string, capacity: number, perSecond: number, now = Date.now()): number {
  let b = buckets.get(key);
  if (!b) {
    if (buckets.size > 20_000) buckets.clear(); // memory guard against key spraying
    b = { tokens: capacity, at: now };
    buckets.set(key, b);
  }
  b.tokens = Math.min(capacity, b.tokens + ((now - b.at) / 1000) * perSecond);
  b.at = now;
  if (b.tokens >= 1) {
    b.tokens -= 1;
    return 0;
  }
  return Math.ceil((1 - b.tokens) / perSecond);
}
