# Handover — IPL 2027 Mock Auction

Read this first in a new session. README.md has the user-facing setup; this file is the context behind it.

## What this is
Website for a **live-streamed mock IPL auction**. Participants call bids on Google Meet; the **admin** enters them at `/admin`. Viewers watch `/` live (`/?obs` = transparent overlay for OBS). Sold players land on `/teams`. After the auction each team makes its squad image on `/my/share` (fixed “Made at Cricmawa Mock Auction” credit that can be hidden, not edited; crew names; WhatsApp / Instagram / X buttons); the admin can download every team's card as one ZIP.
Bidding from the site by participants was **deliberately left out** ("first let's not plan for participants bidding from site").

**Team logins (added 2026-12-05):** each team has up to **4 members**. Admin adds them in Admin → Teams → Team logins; each gets a 6-digit PIN + one-tap invite link (`/login#k=<token>`, token in the fragment so it never hits server logs). Members see `/my` (purse, max bid now, on-the-block verdict, buys, retained) and make the share post for **their own team only** at `/my/share`. `/share` is admin-only (any team). `/teams` stays public (streamed auction). User chose this over email/Supabase Auth.

**Shared team accounts (added 2026-12-05, user request):** one username/password **per team** in the env, like the admin login, kept **alongside** the member PINs. `.env` holds `TEAM_<CODE>_USERNAME` + `TEAM_<CODE>_PASSWORD_HASH` = `scrypt:16384:8:1:<salt>:<hash>` (own random salt per team; colons not `$` because dotenv expands `$`). `npm run team-logins` (scripts/team-logins.ts) generates them. User chose memorable per-team patterns with a random 4-digit tail `{R}` (user asked for digits; plain copies also kept in local `.env` as `TEAM_<CODE>_PASSWORD`, app ignores them, not for Vercel); the patterns live only in git-ignored `team-password-themes.local.json` and must never be committed or quoted in docs. Teams without a pattern get 16 random chars; plain passwords only in git-ignored `team-logins.local.txt`. Already run on the user's local `.env` (all 10 teams); **not yet in Vercel**. Session id `team:<id>`, version = fingerprint of the hash, so a new password ends old sessions. Login: generic "Wrong username or password", dummy scrypt for unknown usernames, 8 tries / username / 10 min plus the per-IP limit.

Repo: https://github.com/Rishikesh183/Mock-auction (branch `main`). Local copy: `C:\Users\RishiPreetham\Downloads\mock-auction`.

## Status (updated 2026-12-05)
- Working end to end against the user's **new, separate Supabase project** (not the auction-tracker one). User confirmed "things are working well".
- UI redone again 2026-12-05 after the user called the first pass "AI slop": now **sports-data tables × broadcast graphics** (flat surfaces, hairline rules, heavy section rules, solid team-colour blocks with a slanted edge, big condensed numbers; gold only for primary action/focus; no gradients, glows, scanlines or emoji). Share card redesigned the same way: team band → purse stats → "Bought at auction" first → retained grid.
- Viewer pages reworked again 2026-12-05 ("still feels sloppy"): Live (`.live-board`) is one broadcast screen. It has a stats ribbon; a stage with the leading team's colour wedge, a big ghost team code and a slanted bid slab in team colour; a bid ladder plus "Just sold" on the side; and purses along the bottom. `/teams` overview is one card per team (coloured slanted head, purse + bar, spent/squad/overseas, top buy) instead of a table. Admin is denser: `html:has(.admin)` font-size 87.5%, 3 columns from 70rem, compact team tiles, one-row sales with ✎/↺ icon buttons. Admin side panel class is `.side-tabs` (not `.side`; `.side .stats` is used elsewhere).
- Team logins live-tested end to end against the user's Supabase (21 checks: anon can't read members/RPC, PIN + wrong-PIN message, invite link, reset logs out, member /share → /my/share, admin /share picker); test members removed afterwards.
- **2026-12-05 batch (user request):** speed (server reuses its last state: admin action ~750 → ~230 ms from India; admin UI applies the engine locally first and queues actions to the server in order, so taps are instant and never dropped), Unsold tab with Revert / All back to pool (`player.status` now logs, new `unsold.toPool`), crew names stored in `team.owner` as "Captain, A, B, C" (new `team.crew` action + `/api/team/crew` for a member's own team), share card re-layout (measures band, reserves footer/crew space, shrinks rows, then "+N more"; tested with a text-overlap checker on 18 layouts), share buttons, ZIP download of all cards (`lib/zip.ts`, no dependency), no scrollbars (`scrollbar-width: none` + scroll shadows on `.scroller`), admin console redesign (one tap = bid, raise chips, pinned Sold/Unsold/Undo bar).
- **Cricmawa follow card (2026-12-05, user request: "copy the card from sunriser/300par's footer"):** ported from 300par `components/Follow/{FollowUs,Footer}.js` + `lib/socialLinks.js` → `components/Follow.tsx`, `lib/socialLinks.ts` (same 5 links + Linktree), logo copied to `public/images/cricmawa_logo.png`. 300par uses Tailwind + Font Awesome from its bundle; here the 7 icons are inlined as SVG paths in `lib/icons.ts` (Font Awesome Free 6.7.2, CC BY 4.0, attribution kept in the file) because the CSP allows no third-party CSS/fonts. Mounted once in `app/layout.tsx` (children wrapped in `.site-main`, body is a flex column so the footer sits at the bottom of short pages). Footer on viewer pages (/teams, /teams/[id], /my, /my/share, /login); **not** on `/` (Live fills the screen, so it gets a "Follow us" pill in the stats row, like 300par's floating button), `/admin`, `/share`, or `?obs`. Card = native `<dialog>` + `showModal()` + `closedby="any"` (Esc / backdrop / ✕ / "Maybe later"), click-outside fallback for Safari, `overscroll-behavior: contain` on dialog + backdrop. Opens on `OPEN_EVENT` (`mock:open-follow`); `PROMPT_EVENT` opens it **once ever** ("Loved this auction?", localStorage `mock:followCardSeen`) when a viewer on Live watches the phase change to `done` (5 s after, so the SOLD stamp shows first; not on a page that loads already done).
- **DB migration 2026-12-05:** no new tables or columns this batch (crew names reuse `mock_teams.owner`). The only change: the `watermark` setting was removed from the engine, so `supabase/schema.sql` now ends with an idempotent `update mock_meta set settings = settings - 'watermark' …`. **Already applied to the live Supabase project** with the `.env` service-role key (revision-guarded, revision stayed 42; all 7 tables checked present). `seed.sql` diff = that key gone from the seed JSON; seed only runs on an empty auction, so nothing else to migrate.
- **User test feedback 2026-12-05:** Instagram is **@cric_mawa_** (`https://www.instagram.com/cric_mawa_/`, fixed in `lib/socialLinks.ts`; 300par's own file still has the old `cricmawa_` handle). The Live heading while paused is now **"Coming soon"** (was "Short break"). **PBKS released Marco Jansen (₹7 Cr)**: the tracker snapshot already had him `released` (not retained) but its PBKS purse (18.6 Cr) didn't include the money, so `RELEASED_REFUND` in `scripts/build-preset-2027.mjs` adds it (the script fails if the source record changes). Preset + seed rebuilt (PBKS 1860 → 2560 lakhs; only change), engine test updated, and **applied to the live DB** through the admin `team.upsert` action (revision 42 → 43, retained/names untouched). He is not on the official auction list, so he is not in the pool.
- Live page height: the grid used `calc(100dvh - 3.6rem)` but the top bar is ~59 px → 3 px page scroll. Now `.site-main:has(> .live-board)` is a flex column and `.live-board { flex: 1 0 auto }`, so it fills whatever is left.
- Tests: `npm test` → 26 passing. Browser checks (puppeteer, fake busy state): 8 console/share checks + 18 follow-card checks pass, no page or console (CSP) errors. `npm run typecheck` clean. `npm run build` passes.
- **Not done yet:** Vercel deploy, check of the Supabase Realtime connection quota before the stream, live Realtime test with two devices (local tests used a REST-only stand-in, so pages fell back to 5 s polling).

## Stack
Next.js 15 (App Router) + React 19 + TypeScript, `@supabase/supabase-js` 2, plain CSS (`app/globals.css`, no Tailwind), Vitest + PGlite (embedded Postgres) for tests. Fonts: Barlow + Barlow Condensed via `next/font` (self-hosted). Modelled on the user's other repo https://github.com/Rishikesh183/auction-tracker (Next + Supabase Realtime).

## How it works
- **Rules engine** `lib/engine.ts` (pure, shared by server and browser). Money is **integer lakhs** (100 L = 1 Cr). `apply(state, action)` returns a new state with `revision + 1` or throws `AuctionError(message, status, code)`.
  - Hard limits: max squad 25, max overseas 8, purse left. Soft limit: reserve of `reservePerSlot × slots to minSquad` → HTTP 422 `code: "reserve"`; admin can force it.
  - Bids carry `expect` (the bid they were made against) → HTTP 409 `code: "stale"` if it moved.
  - Retained players count toward squad and overseas, **not** the purse (`team.purse` = money left for the auction).
  - Slab increments +5/10/20/25 L came from the original cric-games game and are **not verified as official IPL increments**.
- **DB**: 7 tables `mock_meta, mock_lot, mock_teams, mock_players, mock_sales, mock_log, mock_members` (`supabase/schema.sql`). Browser (anon key) = read-only via RLS + grants. All writes go through `POST /api/admin/action` → `lib/store.ts runAction` → `mock_apply(p_expected, p_ops)` (one transaction, revision check, retried 3× on collision). `lib/rows.ts` maps rows↔state and diffs only changed rows.
- **Live updates**: `lib/useAuction.ts` — snapshot from `/api/state` (1 s CDN cache) + Supabase Realtime `postgres_changes`; reloads on missed revision, reconnect or tab focus; polls every 5 s while Realtime is down. Admin shows a local `apply()` result at once (optimistic), queues actions to the server one by one, and takes the server state when the queue is empty; on refusal it drops the guess. Server `runAction` keeps the last state in memory (per instance) and only re-reads when `mock_apply` reports a stale revision or the cached state rejects the action. `incrementalRowsToState` reuses unchanged lists so a bid doesn't rebuild 600 players.
- **Team auth** `lib/teamAuth.ts` + `lib/session.ts` (pure, tested): table `mock_members` (no anon/authenticated grants, RLS on, no policies). PIN and link token stored as HMAC (key = `TEAM_SESSION_SECRET` or derived from `ADMIN_SESSION_SECRET`). `mock_member_login()` does the PIN check + lockout (5 misses → 15 min) in one transaction. Trigger caps 4 members/team; unique name per team; FK cascade on team delete. Cookie `mock_member` = signed `{m, t, v, exp}` (7 days, SameSite=lax for links from WhatsApp); `currentMember()` re-checks `version` in the DB, so "New PIN" logs a member out everywhere. Routes: `/api/team/login|logout`, `/api/me`, `/api/members` (public names), `/api/admin/members`.
- **Admin auth** `lib/adminAuth.ts`: `ADMIN_USERNAME` / `ADMIN_PASSWORD` (≥10 chars) / `ADMIN_SESSION_SECRET` (≥32 chars), HMAC-signed httpOnly SameSite=strict cookie (12 h), same-origin check, 10 tries / 10 min per IP. No default password.
- **Security headers / CSP** in `next.config.ts` (connect-src = Supabase URL + wss). `NEXT_DIST_DIR` env lets a test build use its own folder.

## Files
```
app/            pages (/, /teams, /teams/[id], /my, /my/share, /login, /share, /admin), api routes (incl. team/crew), globals.css, fonts.ts
components/     LiveBoard, TeamsView, TeamParts (band/stat line/buys/retained), MyTeam, TeamLogin, ShareMaker, Follow (Cricmawa card + footer), ui.tsx (TopBar, Stat, badges…), admin/{AdminApp,Console,SetupTabs,Members,context}
lib/            engine (+ maxBid, crewOf), rows, store, useAuction, useViewer, adminAuth, teamAuth, session, shareCard (canvas), shareAll (ZIP of all cards), zip, icons, socialLinks, supabase clients, format, env
public/images/  cricmawa_logo.png (from 300par)
supabase/       schema.sql (run first, re-runnable), seed.sql (generated; only runs on an empty auction)
data/           preset-ipl-2027.json (built), source/auction-list-2027.json, source/tracker-squads.json
scripts/        build-preset-2027.mjs (npm run build:preset), build-seed.ts (npm run build:seed)
tests/          engine.test.ts (rules, maxBid), db.test.ts (schema + seed + grants + members/lockout in PGlite), session.test.ts (tokens, PIN hashing, rate limit)
```

## Data (checked twice)
- Official **TATA IPL 2027 Auction List (3 Dec)** PDF: 282 players, 39 sets; 76 capped, 204 uncapped, 2 associate. Two independent extractions, 0 differences.
- Squads/purses from auction-tracker snapshot (2026-12-03): 182 retained players.
- **Official list wins** on conflict: Himmat Singh is #32 on the list → in the pool, removed from LSG retained.
- Known oddities left as-is: purse+retained totals differ by team (CSK 128 … LSG 130.25 Cr); name spellings differ between sources (Madushanka/Madhushanka, Pravin/Praveen Dubey, …).
- Change data → `npm run build:preset` then `npm run build:seed`, re-run tests.

## Gotchas learned
- **`#` in an unquoted `.env` value starts a comment**: the user's local `ADMIN_PASSWORD` contains `#`, so Next only reads the part before it. Quote such values.
- **New Supabase projects don't auto-grant table access** to `anon`/`service_role` → "permission denied for table mock_meta". schema.sql now has explicit GRANTs; re-running it is the fix.
- Running `next dev` and `next build` in the same folder clobber each other's `.next`. For a side-by-side production test: `NEXT_DIST_DIR=.next-e2e next build` / `next start`, then delete `.next-e2e`.
- `NEXT_PUBLIC_*` values are baked in at build → redeploy on Vercel after changing them.
- Class names are global: a new `.live` grid once hit the red LIVE pill (`.pill.live`). Live grid is `.live-board`; admin side panel is `.side-tabs`.
- The admin console is denser via `html:has(.admin) { font-size: 87.5% }`; media-query `rem` still means 16 px, so breakpoints don't shrink with it.
- Supabase Realtime concurrent-connection quota (free ≈ 200) caps instant updates; beyond it pages poll every 5 s.

## Environment variables (values only on the laptop `.env` / Vercel — never commit)
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only), `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, plus `TEAM_<CODE>_USERNAME` + `TEAM_<CODE>_PASSWORD_HASH` per team. See `.env.example`. **Never** copy the local `TEAM_<CODE>_PASSWORD` plain lines to Vercel. Paste `ADMIN_PASSWORD` into Vercel without the quotes it has in `.env`.

## Next steps
1. Deploy to Vercel with the env vars above; set the Vercel function region to the Supabase project's region (biggest remaining speed win); open `/` on phone + `/admin` on laptop and confirm bids appear instantly ("Live sync" pill green).
2. Check Supabase Realtime quota vs. expected viewers.
3. Send each team its line from `team-logins.local.txt`; add the 20 `TEAM_*` env lines to Vercel. Optionally Admin → Teams → Team logins: per-person PINs (up to 4 per team).
4. Optional ideas not built: participant bidding from the site, light theme, sound on SOLD.
