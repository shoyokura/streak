# SHOYO 翔陽

A personal daily-streak page: one screen, no scrolling, cinematic anime wallpapers, Japanese typography and endless background music.

**Live:** https://shoyo.dhruv2006jain.workers.dev

## Using it
- **Tick a habit:** press and hold its circle for about half a second until the 済 stamp lands. A quick tap does nothing, so you can't tick one by accident. Today's tick can't be undone.
- **Details:** tap a habit's name to see its streak, best streak, next reward, the levels and the last six weeks.
- **Settings** (sliders icon, top right):
  - 習慣 add habits, with a confirmation step because habits are permanent
  - 褒美 add reward levels and see unlocked rewards
  - 主題 wallpapers and themes
  - 音楽 songs
- **Music:** the 音 pill at the top left plays and pauses; hover it on a computer for volume. ⏭ appears when you have two or more songs.
- **⤮** at the bottom right shows another theme. The bottom centre counts down to midnight IST.
- **Install it like an app:** on iPhone, use Share → Add to Home Screen; on Android, use Chrome's menu → Install app.

## How it works

| Part | What it does |
|---|---|
| **Cloudflare Worker** (`src/worker.js`) | Serves the page with today's state already inside, plus the API. Free plan. |
| **D1 database** (`migrations/`) | Habits, check-ins, reward levels, unlocks, wallpapers, songs and settings. Triggers in the database itself refuse edits and deletes, back-dated or future check-ins, and check-ins on rest days. |
| **Static assets** (`public/` → `dist/`) | Page, fonts, wallpapers and music, served from Cloudflare's CDN with long-lived caching. |
| **GitHub Action** (`.github/workflows/media.yml`) | Turns uploaded wallpapers and songs into small web files and commits them; the next deploy makes them live. |

### Streak rules
- Each habit has its own streak. Streaks are always **calculated from check-ins**, never stored, so they cannot be edited.
- You can check in once a day, for today only (Asia/Kolkata). The day resets at midnight IST, using server time.
- Missing a required day resets that habit's streak to 0. Rest days don't count against you.
- The check-in table's primary key `(habit, day)` makes a duplicate impossible, even when two devices tap at the same moment.
- Each reward level unlocks once, ever, with a celebration. New levels must need more days than the current streak.

### Access
SHOYO is open: anyone with the link can view it, complete today's rituals and use Settings. There is no password.
- The rules still protect your history: past days can't be changed, nothing can be edited or deleted, and a streak can only grow by checking in on the day.
- Changes must come from the SHOYO page itself; other websites can't send them on your behalf.

### Wallpapers and themes (Settings → 主題)
- Drop images or videos (JPG, PNG, WebP, AVIF, MP4, MOV or WebM, up to 80 MB).
- The Worker puts the file in a temporary GitHub release, then starts the media workflow.
  - The workflow compresses it: a 1080p desktop loop and a 3:4 phone crop around your focal point, with a seamless loop seam.
  - It commits the files to `public/wallpapers/<id>/`, which triggers a redeploy.
  - The new theme goes live about 3–5 minutes later.
- **Random:** a different theme on each visit, with no repeats until every theme has shown.
- **Fixed:** the same theme on every visit.
- **Built in (14):** 夜 Midnight Skyline, 陽 Sun God, 紅 Crimson Strike, 梅 Silent Bloom, 無 Hollow Eyes, 秋 Autumn Wind, 影 Scarlet Veil, 煙 Midnight Smoke, 雅 Dark Elegance, 笑 Pastel Smile, 冬 Winter Smile, 呪 Cursed Bond, 蒼 Blue Gaze, 星 Galaxy Within.
  - They are seeded by `migrations/0002_builtin_themes.sql` and `migrations/0004_more_themes.sql`, both written by `scripts/seed-themes.mjs`.
  - A new kanji in a theme or label must also be added to the font subsets in `public/fonts/*-jp.woff2`.

### Music (Settings → 音楽)
- Drop songs (MP3, M4A, AAC, WAV, OGG, Opus or FLAC). Each one is re-encoded to AAC at 64 kbps and cut into 10-second pieces in `public/music/<id>/`. The end of the song is crossfaded into its start, so it loops without a seam.
- The player streams pieces through Media Source Extensions. It keeps only about 30 s buffered, roughly 0.5 MB a minute, so it never downloads a whole file.
- **Random:** a random song from a random point; when it ends, another random song follows with no gap.
- **One song:** the pinned song from a random point, looping.
- Use **Play now** to switch songs, or **⏭** in the music pill to skip. Volume and mute are remembered, and music keeps playing between the dashboard and Settings.

## Where everything lives

| What | Where |
|---|---|
| Code and media | GitHub: `shoyokura/streak` (branch `main`) |
| Site and API | Cloudflare Worker `shoyo` (Compute (Workers) → Workers & Pages → shoyo) |
| Database | Cloudflare D1 database `shoyo` (Storage & Databases → D1) |
| Worker secrets | Worker `shoyo` → Settings → Variables and Secrets: `GITHUB_TOKEN`, `MEDIA_HOOK_SECRET` |
| Deploys | Worker `shoyo` → Deployments. Every push to `main` builds and deploys automatically (Cloudflare's GitHub app is installed on the repo). |
| Upload processing | GitHub → Actions → **media** |

## If something goes wrong
- **The site doesn't show a change you pushed:** check Cloudflare → shoyo → Deployments. A failed build shows its log there; the site keeps running the last good version.
- **An upload stays on "Processing…" for more than 10 minutes, or shows "Failed":**
  1. Open GitHub → Actions → **media** and look at the newest run.
  2. Remove the item in Settings and upload it again.
  3. If every upload fails with an error about GitHub, the token has probably expired. Make a new fine-grained token (repository `streak`, **Contents** and **Actions** read and write), then replace `GITHUB_TOKEN` in the Worker's Variables and Secrets.
- **Music doesn't start:** browsers block sound until you tap. Tap anywhere once, or tap the 音 pill.

## Setup from scratch (only if rebuilding elsewhere)

1. Create the database, then put its id in `wrangler.jsonc`:
   ```bash
   npx wrangler d1 create shoyo
   ```
2. Set the Worker secrets:
   ```bash
   npx wrangler secret put MEDIA_HOOK_SECRET
   ```
   ```bash
   npx wrangler secret put GITHUB_TOKEN
   ```
   `GITHUB_TOKEN` is a fine-grained token for this repository only, with **Contents** and **Actions** set to read and write.
3. **Optional:** add the GitHub repository secret `MEDIA_HOOK_SECRET` (the same value) and the repository variable `SITE_URL`. The workflow then reports back right away; without them the site notices new files once they're deployed.
4. In Cloudflare, connect the repository under Worker → Settings → Builds, with the deploy command `npm run deploy` (it builds, applies database migrations and deploys). Install the **Cloudflare Workers and Pages** GitHub app on the repository so that pushes trigger builds.

## Develop

Start the local server:
```bash
npm install
```
```bash
npm run dev
```

Run the unit tests (streak logic):
```bash
npm test
```

For the end-to-end test, run each of these in its own terminal. The first two are the mock GitHub API and the local server; the third runs the test.
```bash
node tests/mock-github.cjs
```
```bash
npm run dev
```
```bash
BASE=http://localhost:8787 node tests/e2e.cjs
```

Local secrets go in `.dev.vars`, which is git-ignored.

## Free-tier limits (₹0/month)

| Service | Free allowance |
|---|---|
| Workers | 100k requests a day |
| D1 | 5 GB storage, 5M row reads a day |
| Static assets | Unlimited and free; up to 20,000 files and 25 MB per file |
| GitHub Actions | Unlimited minutes for public repositories |

A one-hour song is about 390 files, about 32 MB in total. The repository grows with every upload, so keep the media library reasonably sized (GitHub recommends repositories under about 5 GB).

**Note:** while this repository is public, the wallpapers and music in it can be downloaded by anyone. Make the repository private if that matters; everything still works.
