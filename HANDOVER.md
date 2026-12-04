# Handover — IPL 2027 Mock Auction

Read this first in a new session. README.md has the user-facing setup; this file is the context behind it.

## What this is
Website for a **live-streamed mock IPL auction**. Participants call bids on Google Meet; the **admin** enters them at `/admin`. Viewers watch `/` live (`/?obs` = transparent overlay for OBS). Sold players land on `/teams`. After the auction each participant makes a squad image on `/share` (watermark can be switched off).
Bidding from the site by participants was **deliberately left out** ("first let's not plan for participants bidding from site").

Repo: https://github.com/Rishikesh183/Mock-auction (branch `main`). Local copy: `C:\Users\RishiPreetham\Downloads\mock-auction`.

## Status (2026-12-04)
- Working end to end against the user's **new, separate Supabase project** (not the auction-tracker one). User confirmed "things are working well".
- Full UI redesign done ("broadcast studio" dark theme) using Chrome's modern-web-guidance skill.
- Tests: `npm test` → 15 passing. `npm run typecheck` clean. `npm run build` passes.
- **Not done yet:** Vercel deploy, check of the Supabase Realtime connection quota before the stream, live Realtime test with two devices (local tests used a REST-only stand-in, so pages fell back to 5 s polling).

## Stack
Next.js 15 (App Router) + React 19 + TypeScript, `@supabase/supabase-js` 2, plain CSS (`app/globals.css`, no Tailwind), Vitest + PGlite (embedded Postgres) for tests. Fonts: Barlow + Barlow Condensed via `next/font` (self-hosted). Modelled on the user's other repo https://github.com/Rishikesh183/auction-tracker (Next + Supabase Realtime).

## How it works
- **Rules engine** `lib/engine.ts` (pure, shared by server and browser). Money is **integer lakhs** (100 L = 1 Cr). `apply(state, action)` returns a new state with `revision + 1` or throws `AuctionError(message, status, code)`.
  - Hard limits: max squad 25, max overseas 8, purse left. Soft limit: reserve of `reservePerSlot × slots to minSquad` → HTTP 422 `code: "reserve"`; admin can force it.
  - Bids carry `expect` (the bid they were made against) → HTTP 409 `code: "stale"` if it moved.
  - Retained players count toward squad and overseas, **not** the purse (`team.purse` = money left for the auction).
  - Slab increments +5/10/20/25 L came from the original cric-games game and are **not verified as official IPL increments**.
- **DB**: 6 tables `mock_meta, mock_lot, mock_teams, mock_players, mock_sales, mock_log` (`supabase/schema.sql`). Browser (anon key) = read-only via RLS + grants. All writes go through `POST /api/admin/action` → `lib/store.ts runAction` → `mock_apply(p_expected, p_ops)` (one transaction, revision check, retried 3× on collision). `lib/rows.ts` maps rows↔state and diffs only changed rows.
- **Live updates**: `lib/useAuction.ts` — snapshot from `/api/state` (1 s CDN cache) + Supabase Realtime `postgres_changes`; reloads on missed revision, reconnect or tab focus; polls every 5 s while Realtime is down. Admin adopts each action's response state immediately.
- **Admin auth** `lib/adminAuth.ts`: `ADMIN_USERNAME` / `ADMIN_PASSWORD` (≥10 chars) / `ADMIN_SESSION_SECRET` (≥32 chars), HMAC-signed httpOnly SameSite=strict cookie (12 h), same-origin check, 10 tries / 10 min per IP. No default password.
- **Security headers / CSP** in `next.config.ts` (connect-src = Supabase URL + wss). `NEXT_DIST_DIR` env lets a test build use its own folder.

## Files
```
app/            pages (/, /teams, /teams/[id], /share, /admin), api routes, globals.css, fonts.ts
components/     LiveBoard, TeamsView, ShareMaker, ui.tsx (TopBar, badges…), admin/{AdminApp,Console,SetupTabs,context}
lib/            engine, rows, store, useAuction, adminAuth, shareCard (canvas), supabase clients, format, env
supabase/       schema.sql (run first, re-runnable), seed.sql (generated; only runs on an empty auction)
data/           preset-ipl-2027.json (built), source/auction-list-2027.json, source/tracker-squads.json
scripts/        build-preset-2027.mjs (npm run build:preset), build-seed.ts (npm run build:seed)
tests/          engine.test.ts (rules), db.test.ts (schema + seed + grants in PGlite)
```

## Data (checked twice)
- Official **TATA IPL 2027 Auction List (3 Dec)** PDF: 282 players, 39 sets; 76 capped, 204 uncapped, 2 associate. Two independent extractions, 0 differences.
- Squads/purses from auction-tracker snapshot (2026-12-03): 182 retained players.
- **Official list wins** on conflict: Himmat Singh is #32 on the list → in the pool, removed from LSG retained.
- Known oddities left as-is: purse+retained totals differ by team (CSK 128 … LSG 130.25 Cr); name spellings differ between sources (Madushanka/Madhushanka, Pravin/Praveen Dubey, …).
- Change data → `npm run build:preset` then `npm run build:seed`, re-run tests.

## Gotchas learned
- **New Supabase projects don't auto-grant table access** to `anon`/`service_role` → "permission denied for table mock_meta". schema.sql now has explicit GRANTs; re-running it is the fix.
- Running `next dev` and `next build` in the same folder clobber each other's `.next`. For a side-by-side production test: `NEXT_DIST_DIR=.next-e2e next build` / `next start`, then delete `.next-e2e`.
- `NEXT_PUBLIC_*` values are baked in at build → redeploy on Vercel after changing them.
- Supabase Realtime concurrent-connection quota (free ≈ 200) caps instant updates; beyond it pages poll every 5 s.

## Environment variables (values only on the laptop `.env` / Vercel — never commit)
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only), `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`. See `.env.example`.

## Next steps
1. Deploy to Vercel with the 6 env vars; open `/` on phone + `/admin` on laptop and confirm bids appear instantly ("Live sync" pill green).
2. Check Supabase Realtime quota vs. expected viewers.
3. Admin → Teams: type each participant's name as owner.
4. Optional ideas not built: participant bidding from the site, light theme, sound on SOLD.
