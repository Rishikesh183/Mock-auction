// Makes each team's shared login and writes it into .env:
//   TEAM_CSK_USERNAME=csk-7k2m
//   TEAM_CSK_PASSWORD_HASH=scrypt:16384:8:1:<salt>:<hash>     (own random salt per team)
// The plain passwords are written only to team-logins.local.txt (git-ignored) for the
// admin to hand out. Nothing secret is printed to the terminal.
//
// Memorable passwords: put a pattern per team in team-password-themes.local.json
// (git-ignored, so the patterns never reach the public repo), e.g.
//   { "XYZ": "xyz!your-own-words#1999_{R}" }      (made-up example)
// {R} becomes 4 random digits each time.
// Teams without a pattern get a fully random password.
//
//   npm run team-logins                     add logins for teams that have none yet
//   npm run team-logins -- --team csk,mi    new passwords for these teams (old ones stop working)
//   npm run team-logins -- --all            new passwords for every team
//   npm run team-logins -- --env .env.local use another env file
//   npm run team-logins -- --plain-in-env   also keep the plain passwords in .env as
//                                           TEAM_<CODE>_PASSWORD='…' (local reference only:
//                                           the app reads just the hash; don't copy these to Vercel).
//                                           Once present, they are kept up to date on later runs.
import { randomInt } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { envTeamLogins, hashPassword, newTeamPassword } from "../lib/session";

const THEMES_PATH = "team-password-themes.local.json";
const themes: Record<string, string> = existsSync(THEMES_PATH) ? JSON.parse(readFileSync(THEMES_PATH, "utf8")) : {};
const tail = () => String(randomInt(0, 10_000)).padStart(4, "0");
function themedPassword(code: string): string {
  const theme = themes[code];
  if (!theme) return newTeamPassword();
  if (!theme.includes("{R}")) console.warn(`${THEMES_PATH}: ${code} has no {R}; adding the random part at the end.`);
  return theme.includes("{R}") ? theme.replace("{R}", tail()) : `${theme}-${tail()}`;
}

const preset = JSON.parse(readFileSync(new URL("../data/preset-ipl-2027.json", import.meta.url), "utf8")) as { teams: { code: string; name: string }[] };
const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const envPath = opt("--env") ?? ".env";
const plainPath = "team-logins.local.txt";
const all = args.includes("--all");
const only = new Set((opt("--team") ?? "").split(",").map((x) => x.trim().toUpperCase()).filter(Boolean));

const key = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "_");
const text = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
const eol = text.includes("\r\n") ? "\r\n" : "\n";
const env: Record<string, string> = {};
for (const line of text.split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
  if (m) env[m[1]] = m[2].trim();
}
const existing = new Map(envTeamLogins(env).map((l) => [l.team, l]));

const randomSuffix = () => Array.from({ length: 4 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[randomInt(31)]).join("");
const plain = new Map<string, string>(); // code → line for the local file
if (existsSync(plainPath))
  for (const line of readFileSync(plainPath, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9]+)\s+username:/.exec(line);
    if (m) plain.set(m[1], line);
  }

const plainInEnv = args.includes("--plain-in-env") || Object.keys(env).some((k) => /^TEAM_[A-Z0-9_]+_PASSWORD$/.test(k));
const block: string[] = [];
const changed: string[] = [];
for (const t of preset.teams) {
  const code = t.code.toUpperCase();
  const id = t.code.toLowerCase();
  const have = existing.get(id);
  const regenerate = !have || all || only.has(code);
  if (!regenerate) {
    block.push(`TEAM_${key(code)}_USERNAME=${have.username}`, `TEAM_${key(code)}_PASSWORD_HASH=${have.hash}`);
    const old = env[`TEAM_${key(code)}_PASSWORD`];
    if (plainInEnv && old) block.push(`TEAM_${key(code)}_PASSWORD=${old}`);
    continue;
  }
  const username = have?.username ?? `${id}-${randomSuffix()}`;
  const password = themedPassword(code);
  block.push(`TEAM_${key(code)}_USERNAME=${username}`, `TEAM_${key(code)}_PASSWORD_HASH=${hashPassword(password)}`);
  if (plainInEnv) {
    // Single quotes: .env then reads # and $ literally instead of as a comment / variable.
    if (password.includes("'")) throw new Error(`${code}: a password with ' cannot be stored in .env`);
    block.push(`TEAM_${key(code)}_PASSWORD='${password}'`);
  }
  plain.set(code, `${code.padEnd(5)} username: ${username.padEnd(12)} password: ${password}    (${t.name})`);
  changed.push(code);
}
for (const c of only) if (!preset.teams.some((t) => t.code.toUpperCase() === c)) console.warn(`Unknown team code: ${c}`);

// Rewrite .env: drop old team-login lines and the old header, append the fresh block.
const HEADER = "# ---- Team logins (npm run team-logins). The app checks *_PASSWORD_HASH (salted scrypt). *_PASSWORD lines, if any, are a local copy only: never put them in Vercel ----";
const OLD_HEADERS = ["# ---- Team logins (npm run team-logins). Salted scrypt hashes; plain passwords are in team-logins.local.txt ----"];
const kept = text
  .split(/\r?\n/)
  .filter((l) => l !== HEADER && !OLD_HEADERS.includes(l) && !/^TEAM_[A-Z0-9_]+_(USERNAME|PASSWORD_HASH|PASSWORD)=/.test(l));
while (kept.length && kept.at(-1) === "") kept.pop();
writeFileSync(envPath, [...kept, "", HEADER, ...block, ""].join(eol));

const order = preset.teams.map((t) => t.code.toUpperCase());
writeFileSync(
  plainPath,
  [
    "# Team logins for the mock auction. PRIVATE: do not commit, do not post in a group chat.",
    "# Send each team only its own line. They log in at <your site>/login.",
    `# Last changed ${new Date().toISOString().slice(0, 10)}: ${changed.join(", ") || "nothing"}`,
    "",
    ...order.filter((c) => plain.has(c)).map((c) => plain.get(c)!),
    "",
  ].join(eol),
);

console.log(changed.length ? `New logins for: ${changed.join(", ")}` : "Every team already has a login (use --team CODE or --all for new passwords).");
console.log(`Hashes written to ${envPath}; plain passwords in ${plainPath}.`);
console.log("Restart the dev server if it does not pick up .env changes, and copy the TEAM_* lines into Vercel → Settings → Environment Variables.");
