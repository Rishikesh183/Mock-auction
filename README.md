# IPL 2027 Mock Auction

Live mock-auction website for a streamed auction. The admin runs the auction from `/admin`. Bids are called out on Google Meet and entered by the admin, or (when the admin switches it on) placed by the teams themselves from **My team**, with the two-team rule: two teams contest a player, a third joins only when one drops out. Viewers watch `/` live and teams appear on `/teams`. Each team's members (up to 4) log in to **My team** (`/my`) to follow their purse, buys and max bid live, and to make their own team's share post.

Built like auction-tracker: **Next.js 15 (App Router) + Supabase** (Postgres + Realtime).

| Page | Who | What |
|---|---|---|
| `/` | everyone | Live board: player on the block, current bid, leader, bid history, purses. `/?obs` = transparent overlay for OBS. |
| `/teams`, `/teams/<id>` | everyone | Purse table for all teams; per team: buys (price, base, bids), retained players, squad/overseas counts. |
| `/login` | team members | The team's shared **username + password** (from the environment), or a member's own PIN / invite link. |
| `/my` | team members | Live "My team": purse left, **max bid now**, what you can do about the player on the block, buys, retained. With team bidding on: **Bid** (next increment) and **Drop out** for your own team. |
| `/my/share` | team members | Squad post for **your own team only** (4:5, 1:1, 9:16) as PNG; team-colour, dark or light. The team saves its names once (captain first, up to 4: “TEAM CSK — Rishi (C), …”, at the top or bottom of the card). Share buttons for WhatsApp, Instagram (Story/DM) and X. The “Made at Cricmawa Mock Auction” credit can be hidden, not changed. |
| `/share?team=<id>` | admin | Squad post for any team (e.g. for the stream), plus **Download all team cards** (one ZIP). Members are sent to `/my/share`, others to `/login`. |
| `/admin` | admin | Pick players, enter bids, sold/unsold, fix mistakes, teams, players, settings, export. |

## How live updates work

* All auction data lives in 6 Supabase tables (`mock_meta`, `mock_lot`, `mock_teams`, `mock_players`, `mock_sales`, `mock_log`). A 7th, `mock_members` (team logins), is server-only: browsers can't read it at all.
* The browser can only **read** them (row-level security). Every change goes through `/api/admin/action`, which checks the admin login, applies the auction rules (`lib/engine.ts`) and writes **only the changed rows** in one transaction (`mock_apply()` in `supabase/schema.sql`). If two changes collide, the later one is retried on fresh data. A bid made against an outdated price is rejected rather than doubled.
* `mock_apply()` also publishes **one Realtime Broadcast message per action** with the changed rows (private topic `mock-auction`: anyone may listen, nobody may send, so bids can't be faked). That is cheaper than `postgres_changes`, which costs one message per changed row per viewer plus a permission check each. If the private channel is refused (database not updated yet), pages use `postgres_changes` instead.
* Every page also checks `mock_meta.revision` straight from Supabase (no Vercel request): every 10–15 s as a safety net while live, every 1.5 s (admin, teams, OBS) or 4 s (viewers) while Realtime is down. A newer revision fetches only what changed (one row for a bid).
* **Viewer updates** (Settings & links): “Live” or “Every 4 s”. Admin, team members and the OBS overlay always stay live; switching viewers to polling saves Realtime connections and messages for the people who bid.

## Team bidding: scale and edge cases

* **Several people press at once.** Every team bid carries the price the person saw (`expect`). The first press wins; a teammate's press gets “MI already leads at ₹2.2 Cr” (shown as success), another team's gets “price moved”. Identical presses that reach the same server instance share one database write. The database's revision check settles races between instances. Tested: 4 teammates on 4 instances → 1 bid; 6 teams racing for an open place → exactly 1 gets in; 420 rounds of simultaneous presses → never more than one bid per round, two-team rule never broken.
* **Rate limits** (per server instance): per person 4 at once then 2/s, per team 12 then 6/s, per network 20 then 10/s → `429` “Too many taps”. The button itself sends one request at a time and waits until the page shows the result.
* **Database slow or down:** every database call times out after 8 s (no automatic retries on the server), bids get `503` “Call your bid on the Meet”, nothing is half-written, and it recovers by itself.
* **Free tiers** (checked Dec 2026): Supabase Realtime free = 200 concurrent connections, 100 messages/s, 2 M messages/month; every delivery to every page counts. One action = one message per live page. 10 teams × 4 + admin + OBS ≈ 45 live pages ≈ 45 messages per bid. Put viewers on “Every 4 s” if many people open the site at once (or if the Realtime report shows `tenant_events` disconnects). Vercel Hobby: 1 M function invocations/month (fluid compute); viewer polling goes to Supabase directly and snapshots are CDN-cached, so an auction uses a few tens of thousands.

## Backup: Google Sheet (plan B)

If the database goes down mid-auction, carry on in a Google Sheet and type the hand-written sales back in later.

1. New Google Sheet → **Extensions → Apps Script** → paste `scripts/sheets-backup.gs`. **Project settings → Script properties**: `SECRET` = a random string (16+ chars).
2. **Deploy → New deployment → Web app**, execute as *Me*, access *Anyone*. Put the `/exec` URL in `SHEETS_WEBHOOK_URL` and the secret in `SHEETS_WEBHOOK_SECRET` (Vercel), redeploy.
3. Admin → **Settings & links → Backup → Send to sheet now**. Tabs: Status, Sales, Teams (purse left, squad and overseas are formulas over Sales), Players.

The site sends the whole auction after every sale, unsold, lot or settings change (not per bid), in the background. **During an outage:** add each sale on the Sales tab (Player, Team code, Price in lakhs, Overseas Y); purses update by formula. **Afterwards:** Backup → **Import sales typed by hand** (paste `Player, TEAM, price` lines; checked before import, all or nothing). Also there: **Backup from this browser** (JSON from the admin's screen, works with the database down; an auto-saved copy is kept in the browser) and **Restore a backup file** (e.g. into a fresh Supabase project).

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
| `TEAM_SESSION_SECRET` | optional, 32+ characters. Signs team-member logins and hashes their PINs. If empty, a key derived from `ADMIN_SESSION_SECRET` is used. Changing it logs everyone out and invalidates all PINs and invite links. |

| `TEAM_<CODE>_USERNAME`, `TEAM_<CODE>_PASSWORD_HASH` | one shared login per team (e.g. `TEAM_CSK_…`). Generate with `npm run team-logins` (see below); never type the hash by hand. |

**Quote values that contain `#`** (e.g. `ADMIN_PASSWORD="abc#123..."`): unquoted, everything after `#` is treated as a comment and silently dropped.

### 3. Run

```bash
npm install
npm run dev        # http://localhost:3000
```

### 4. Deploy (Vercel)

Import the folder or repo into Vercel and add the same environment variables (Production and Preview), plus `SHEETS_WEBHOOK_URL` / `SHEETS_WEBHOOK_SECRET` for the backup sheet. The function region is pinned to the Supabase project's region in `vercel.json` (`hnd1`, Tokyo: this project's database is in AWS ap-northeast-1). If you move the database, change it there. Redeploy after changing a `NEXT_PUBLIC_` value, because those are baked into the build.

**Viewer limit:** each open page holds one Realtime connection (free plan: 200). Pages keep working past the limit by polling Supabase directly, a little more slowly. See “Team bidding: scale and edge cases”.

**Database update (2026-12-05, team bidding):** re-run `supabase/schema.sql` in the SQL editor. It adds `mock_lot.dropped`, the Broadcast step in `mock_apply()` and the read-only policy for the `mock-auction` topic. Until then the admin page shows a banner and team bidding is refused.

## Running the auction (`/admin`)

1. **Team accounts:** run `npm run team-logins`. It writes `TEAM_<CODE>_USERNAME` and `TEAM_<CODE>_PASSWORD_HASH` for every team into `.env` and the plain passwords into `team-logins.local.txt` (git-ignored). Send each team only its own line, then delete or safely store that file. For memorable passwords, put one pattern per team in `team-password-themes.local.json` (git-ignored; format `{"XYZ": "xyz!your-own-words#1999_{R}"}`; `{R}` becomes 4 random digits). Teams without a pattern get 16 random letters/digits. Never commit the patterns: if they were public, only the 4 random digits would be left to guess. `-- --plain-in-env` also keeps a local copy of the plain passwords in `.env` as `TEAM_<CODE>_PASSWORD` (the app ignores them; never copy them to Vercel). each team's hash is scrypt with its own random salt, so the env never contains a password. `npm run team-logins -- --team csk` gives CSK a new password (their old sessions end); `-- --all` renews every team. Copy the `TEAM_*` lines into Vercel too.
2. **Teams** tab → **Team logins** (optional, per person): add each team's members (up to 4). Each new member gets a 6-digit PIN and a one-tap invite link, shown once: use **Copy WhatsApp message** and send it. Lost it? **New PIN** makes new ones and logs the old ones out. 5 wrong PINs lock that member for 15 minutes (New PIN unlocks). Purses and retained players are pre-filled.
3. **Auction** tab → **▶ Start auction**. Left: players (search with `/`, Enter puts the first match up). Middle: the player on the block. Right: Sales / Unsold / Log.
4. **N** (or ▶ Next in list) puts up the next player in official list order. You can also click any player, or use 🎲 random.
5. Enter bids as they are called out: **tap the team** (or press `1`–`0`, Teams tab order). One tap = one bid at the next increment.
   * For a jump bid, pick the raise first: **Q W E R T Y** = +5 L, +10 L, +20 L, +25 L, +50 L, +1 Cr (change them in Settings), or type an exact amount (L or Cr) and **Set**. It goes back to the normal increment after each bid (**Esc** resets it too).
   * Bids show on screen at once; the server confirms in the background, in order. If it refuses, the screen goes back and says why.
6. **G** going once / twice · **S** sold · **U** unsold · **Z** undo last bid · **D** the challenger drops out. Sold, Unsold and Undo stay pinned at the bottom of the screen.
   * **Two-team rule** (Settings, on by default): the line under the bid shows “CSK v MI”; other teams' tiles say *Waiting*. Tapping a waiting team asks “Let RCB in?” and the challenger then counts as dropped out. Dropped teams are listed under “Out:”; ✕ lets one back in. Undo also undoes such a swap.
   * **Team bidding** (green "Team bidding: ON/OFF" switch at the top of the Auction screen; on by default): team members bid the next increment and drop out from `/my`. They can't jump, force past the purse reserve, or bid for another team. You still sell, undo and call “going once”.
7. When the auction is finished, **⬇ All team cards** downloads every team's share post in one ZIP.

Rules: squad max 25, overseas max 8, can't bid more than the purse left. Bids that leave too little to reach the minimum squad (18 × ₹30 L reserve) ask for confirmation. Retained players count toward squad size and overseas, not toward the auction purse. Slab increments are +5 L below ₹1 Cr, +10 L below ₹2 Cr, +20 L below ₹5 Cr, then +25 L. These came from the original game and are not confirmed as official IPL increments; switch to a fixed increment in Settings if you prefer.

Mistakes: **Undo bid**, **Withdraw** (player goes back, bids discarded), in the Sales tab **✎** edit (team or price) and **↺** revert, and in the Unsold tab **Revert** (back to the pool), **Put up now**, or **All back to pool** for a second round. **Settings & links** has the CSV results export, the JSON backup and the reset.

## Data

* `data/source/auction-list-2027.json`: the TATA IPL 2027 Auction List (3 Dec), extracted from the official PDF and checked twice (two independent extractions, 0 differences). 282 players.
* `data/source/tracker-squads.json`: squads and purses from auction-tracker (snapshot 2026-12-03).
* `data/preset-ipl-2027.json` is built from both by `npm run build:preset`. `supabase/seed.sql` is built from the preset by `npm run build:seed`.
* Where the sources disagree, the official list wins. For example, Himmat Singh is on the auction list (#32), so he is in the pool and not in LSG's retained squad.
* Teams are checked against the official IPL retention list (iplt20.com, 18 Nov 2026): `OFFICIAL` (squad size + purse per team), `OFFICIAL_RETAINED` (players the tracker wrongly marks released: Arshin Kulkarni LSG), `PURSE_OVERRIDE` (MI ₹30.25 Cr after the Hardik trade; PBKS ₹25.6 Cr = ₹18.6 Cr + ₹7 Cr for Marco Jansen, retired) and `OFFICIAL_NAME` (official spellings) in `scripts/build-preset-2027.mjs`. The build stops if a team stops matching.
* Sold / unsold sounds (`public/sounds/`) are mixed from Mixkit clips ("Hammer hit on wood", "Huge crowd cheering victory", "Losing piano"), Mixkit Sound Effects Free License.

## Cricmawa

Viewer pages (Teams, My team, login) have a footer with a **Follow us** button and the Cricmawa channels; the Live page has the button in its stats row. It opens the "Follow Cricmawa" card (same card and links as the 300par site; edit them in `lib/socialLinks.ts`). The card also opens once by itself for a viewer who watches the auction finish on the Live page. Admin pages and the OBS view (`/?obs`) show none of it.

## Development

```bash
npm test           # rules, database, and concurrency tests (schema.sql in embedded Postgres, several simulated server instances)
# tests/ is gitignored (kept on the maintainer's machine only), so a fresh clone has none.
npm run typecheck
npm run build
npm run e2e        # production build + load/breakage test against a local stand-in database (never the real one): ~4 min
```
