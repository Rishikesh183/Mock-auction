# IPL 2027 Mock Auction

Live mock-auction website for a streamed auction. The admin runs the auction from `/admin` (bids are called out on Google Meet and entered by the admin). Viewers watch `/` live, teams appear on `/teams`, and after the auction each participant makes a share post on `/share`.

Built like auction-tracker: **Next.js 15 (App Router) + Supabase** (Postgres + Realtime).

| Page | Who | What |
|---|---|---|
| `/` | everyone | Live board: player on the block, current bid, leader, bid history, purses. `/?obs` = transparent overlay for OBS. |
| `/teams`, `/teams/<id>` | everyone | Squads (retained + bought), purse left, overseas count. |
| `/share?team=<id>` | participants | Squad post (4:5, 1:1, 9:16) as PNG, with team, dark or light style. Watermark can be switched off. |
| `/admin` | admin | Pick players, enter bids, sold/unsold, fix mistakes, teams, players, settings, export. |

## How live updates work

* All auction data lives in 6 Supabase tables (`mock_meta`, `mock_lot`, `mock_teams`, `mock_players`, `mock_sales`, `mock_log`).
* The browser can only **read** them (row-level security). Every change goes through `/api/admin/action`, which checks the admin login, applies the auction rules (`lib/engine.ts`) and writes **only the changed rows** in one transaction (`mock_apply()` in `supabase/schema.sql`). If two changes collide, the later one is retried on fresh data. A bid made against an outdated price is rejected rather than doubled.
* Viewers subscribe to Supabase Realtime (`postgres_changes`). A bid sends one small `mock_lot` row to each viewer, not the whole auction.
* If Realtime drops, pages re-load a snapshot and poll every 5 s until it reconnects. They also re-sync when they notice a missed change.

## Setup

### 1. Supabase (a new, separate project)

1. Create a new project at <https://supabase.com/dashboard>.
2. **SQL Editor** → paste and run `supabase/schema.sql` (tables, read-only policies, `mock_apply`, Realtime).
3. **SQL Editor** → paste and run `supabase/seed.sql`. This loads the 10 teams with retained squads and purses, and the 282 players from the official auction list. It only runs on an empty auction.
4. **Project settings → API**: copy the Project URL, the `anon` key and the `service_role` key.

Both scripts are safe to re-run.

### 2. Environment

```bash
cp .env.example .env.local     # Windows: copy .env.example .env.local
```

Fill in:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `anon` key (public, read-only) |
| `SUPABASE_SERVICE_ROLE_KEY` | `service_role` key (**server only, never share**) |
| `ADMIN_USERNAME` | admin login name |
| `ADMIN_PASSWORD` | 10+ characters |
| `ADMIN_SESSION_SECRET` | 32+ random characters: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |

### 3. Run

```bash
npm install
npm run dev        # http://localhost:3000
```

### 4. Deploy (Vercel)

Import the folder or repo into Vercel and add the same 6 environment variables (Production and Preview). Redeploy after changing a `NEXT_PUBLIC_` value, because those are baked into the build.

**Viewer limit:** each open page holds one Realtime connection. Check your plan's *Realtime concurrent connections* quota in Supabase (Project → Settings → Billing / Usage; the free plan allows about 200). Pages keep working past the limit by polling every 5 s, but more slowly.

## Running the auction (`/admin`)

1. **Teams** tab: type each participant's name as owner. Purses and retained players are pre-filled.
2. **Auction** tab → **▶ Start auction**.
3. **N** (or ▶ Next in list) puts up the next player in official list order. You can also click any player, or use 🎲 random.
4. Enter bids as they are called out:
   * `1`–`0` select a team (in Teams tab order), then **Enter** bids the default increment.
   * **Q W E R T Y** = quick raises (+5 L, +10 L, +20 L, +25 L, +50 L, +1 Cr; change them in Settings).
   * Exact amount box: in lakhs or crores.
   * Or tick **Tap team = instant bid**.
5. **G** going once / twice · **S** sold · **U** unsold · **Z** undo last bid · **Esc** clear the selected team.

Rules: squad max 25, overseas max 8, can't bid more than the purse left. Bids that leave too little to reach the minimum squad (18 × ₹30 L reserve) ask for confirmation. Retained players count toward squad size and overseas, not toward the auction purse. Slab increments are +5 L below ₹1 Cr, +10 L below ₹2 Cr, +20 L below ₹5 Cr, then +25 L. These came from the original game and are not confirmed as official IPL increments; switch to a fixed increment in Settings if you prefer.

Mistakes: **Undo bid**, **Withdraw** (player goes back, bids discarded), and in the Sales list **Edit** (team or price) and **Revert**. **Settings & links** has the CSV results export, the JSON backup and the reset.

## Data

* `data/source/auction-list-2027.json`: the TATA IPL 2027 Auction List (3 Dec), extracted from the official PDF and checked twice (two independent extractions, 0 differences). 282 players.
* `data/source/tracker-squads.json`: squads and purses from auction-tracker (snapshot 2026-12-03).
* `data/preset-ipl-2027.json` is built from both by `npm run build:preset`. `supabase/seed.sql` is built from the preset by `npm run build:seed`.
* Where the sources disagree, the official list wins. For example, Himmat Singh is on the auction list (#32), so he is in the pool and not in LSG's retained squad.

## Development

```bash
npm test           # rules + database tests (schema.sql runs in embedded Postgres)
npm run typecheck
npm run build
```
