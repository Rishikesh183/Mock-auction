// Signed member/admin tokens, PIN and invite-link hashing, rate limiting.
import { test, expect } from "vitest";
import { envTeamLogins, hashLink, hashPassword, hashPin, newLinkToken, newMemberId, newPin, newTeamPassword, rateLimited, readToken, signToken, validPin, verifyPassword } from "../lib/session";

const SECRET = "x".repeat(40);

test("tokens: round-trip, tamper, wrong secret, expiry", () => {
  const exp = Math.floor(Date.now() / 1000) + 60;
  const tok = signToken({ m: "abc", t: "csk", v: 2, exp }, SECRET);
  expect(readToken(tok, SECRET)).toEqual({ m: "abc", t: "csk", v: 2, exp });
  expect(readToken(tok, "y".repeat(40))).toBeNull();
  const [body, sig] = tok.split(".");
  const forged = Buffer.from(JSON.stringify({ m: "abc", t: "mi", v: 2, exp })).toString("base64url");
  expect(readToken(`${forged}.${sig}`, SECRET)).toBeNull();
  expect(readToken(`${body}.${sig}x`, SECRET)).toBeNull();
  expect(readToken(`${body}.${sig}.more`, SECRET)).toBeNull();
  expect(readToken(tok, SECRET, (exp + 1) * 1000)).toBeNull();
  expect(readToken(undefined, SECRET)).toBeNull();
  expect(readToken("garbage", SECRET)).toBeNull();
});

test("PINs and invite tokens", () => {
  for (let i = 0; i < 200; i++) expect(validPin(newPin())).toBe(true);
  expect(validPin("12345")).toBe(false);
  expect(validPin("12345a")).toBe(false);
  expect(validPin(123456)).toBe(false);
  const id = newMemberId();
  expect(id).toMatch(/^[\w-]{12}$/);
  // the PIN hash depends on the member, so equal PINs do not give equal hashes
  expect(hashPin(SECRET, id, "123456")).not.toBe(hashPin(SECRET, newMemberId(), "123456"));
  expect(hashPin(SECRET, id, "123456")).toBe(hashPin(SECRET, id, "123456"));
  expect(hashPin(SECRET, id, "123456")).not.toBe(hashPin("z".repeat(40), id, "123456"));
  const t = newLinkToken();
  expect(t.length).toBeGreaterThanOrEqual(32);
  expect(hashLink(SECRET, t)).not.toBe(hashLink(SECRET, newLinkToken()));
});

test("rate limiter: per IP and bucket, window resets", () => {
  const now = 1_000_000;
  for (let i = 0; i < 10; i++) expect(rateLimited("1.2.3.4", "t", 10, 600_000, now)).toBe(false);
  expect(rateLimited("1.2.3.4", "t", 10, 600_000, now)).toBe(true);
  expect(rateLimited("1.2.3.4", "other", 10, 600_000, now)).toBe(false);
  expect(rateLimited("5.6.7.8", "t", 10, 600_000, now)).toBe(false);
  expect(rateLimited("1.2.3.4", "t", 10, 600_000, now + 600_001)).toBe(false);
});

test("team passwords: random, no .env-special characters, salted scrypt per team", () => {
  const pws = new Set(Array.from({ length: 50 }, () => newTeamPassword()));
  expect(pws.size).toBe(50);
  for (const pw of pws) expect(pw).toMatch(/^[A-HJ-NP-Za-km-z2-9]{4}(-[A-HJ-NP-Za-km-z2-9]{4}){3}$/);

  const pw = newTeamPassword();
  const a = hashPassword(pw);
  const b = hashPassword(pw);
  expect(a).toMatch(/^scrypt:16384:8:1:[\w-]{22}:[\w-]{43}$/);
  expect(a).not.toBe(b); // same password, different salt → different hash
  expect(a).not.toContain("$"); // dotenv would expand it
  expect(verifyPassword(pw, a)).toBe(true);
  expect(verifyPassword(pw, b)).toBe(true);
  expect(verifyPassword(pw + "x", a)).toBe(false);
  expect(verifyPassword(pw.toLowerCase(), a)).toBe(false);
  // malformed or weakened hashes are refused, not trusted
  expect(verifyPassword(pw, a.replace("scrypt:16384", "scrypt:2"))).toBe(false);
  expect(verifyPassword(pw, "plain-text")).toBe(false);
  expect(verifyPassword(pw, a.split(":").slice(0, 5).join(":"))).toBe(false);
});

test("team logins are read from TEAM_<CODE>_USERNAME / _PASSWORD_HASH pairs", () => {
  const h1 = hashPassword("one-pass-word");
  const h2 = hashPassword("two-pass-word");
  const logins = envTeamLogins({
    TEAM_CSK_USERNAME: " CSK-ab12 ",
    TEAM_CSK_PASSWORD_HASH: h1,
    TEAM_MI_USERNAME: "mi-x9",
    TEAM_MI_PASSWORD_HASH: h2,
    TEAM_RR_USERNAME: "rr-only", // no hash → ignored
    TEAM_GT_PASSWORD_HASH: h1, // no username → ignored
    TEAM_DC_USERNAME: "dc",
    TEAM_DC_PASSWORD_HASH: "plain", // not a hash → ignored
    ADMIN_USERNAME: "admin",
  });
  expect(logins.map((l) => [l.team, l.username])).toEqual([["csk", "csk-ab12"], ["mi", "mi-x9"]]);
  // the fingerprint changes with the password, so old sessions stop working
  expect(logins[0].fingerprint).not.toBe(envTeamLogins({ TEAM_CSK_USERNAME: "csk-ab12", TEAM_CSK_PASSWORD_HASH: hashPassword("one-pass-word") })[0].fingerprint);
});
