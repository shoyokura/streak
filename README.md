# SHOYO 翔陽

A personal daily-streak page: one screen, no scrolling, cinematic anime wallpapers, Japanese typography and endless background music.

## How it works

| Part | What it does |
|---|---|
| **Cloudflare Worker** (`src/worker.js`) | Serves the page with today's state already inside, plus the API. Free plan. |
| **D1 database** (`migrations/`) | Habits, check-ins, reward levels, unlocks, wallpapers, songs, settings and passkeys. Triggers in the database itself refuse edits and deletes, back-dated or future check-ins, and check-ins on rest days. |
| **Static assets** (`public/` → `dist/`) | Page, fonts, wallpapers and music, served from Cloudflare's CDN with long-lived caching. |
| **GitHub Action** (`.github/workflows/media.yml`) | Turns uploaded wallpapers and songs into small web files, commits them, and tells the Worker they are ready. |

### Streak rules
- Each habit has its own streak. Streaks are always **calculated from check-ins**, never stored, so they cannot be edited.
- You can check in once a day, for today only (Asia/Kolkata). The day resets at midnight IST, using server time.
- Missing a required day resets that habit's streak to 0. Rest days don't count against you.
- The check-in table's primary key `(habit, day)` makes a duplicate impossible, even when two devices tap at the same moment.
- Each reward level unlocks once, ever, with a celebration. New levels must need more days than the current streak.

### Access: passwordless passkeys
Anyone with the link can **see** SHOYO. Only **trusted devices** can complete rituals or change settings.
- **First device:** tap the lock, enter the setup code (a server-side secret, `SETUP_CODE`), then create a passkey (Face ID, fingerprint or PIN).
- **After that:** unlock with the passkey. A passkey synced through iCloud Keychain or Google Password Manager works on your other devices too.
- A trusted device stays signed in for a year, with an HttpOnly, Secure, SameSite=Strict cookie. You can remove devices in Settings → 端末.
- Every write is also checked against the page's origin, so other sites cannot send requests on your behalf.

### Wallpapers and themes (Settings → 主題)
- Drop images or videos (JPG, PNG, WebP, AVIF, MP4, MOV or WebM, up to 80 MB).
- The Worker puts the file in a temporary GitHub release, then starts the media workflow.
  - The workflow compresses it: a 1080p desktop loop and a 3:4 phone crop around your focal point, with a seamless loop seam.
  - It commits the files to `public/wallpapers/<id>/`, which triggers a redeploy.
  - The new theme goes live about 2–3 minutes later.
- **Random:** a different theme on each visit, with no repeats until every theme has shown.
- **Fixed:** the same theme on every visit.

### Music (Settings → 音楽)
- Drop songs (MP3, M4A, AAC, WAV, OGG, Opus or FLAC). Each one is re-encoded to AAC at 64 kbps and cut into 10-second pieces in `public/music/<id>/`. The end of the song is crossfaded into its start, so it loops without a seam.
- The player streams pieces through Media Source Extensions. It keeps only about 30 s buffered, roughly 0.5 MB a minute, so it never downloads a whole file.
- **Random:** a random song from a random point; when it ends, another random song follows with no gap.
- **One song:** the pinned song from a random point, looping.
- Use **Play now** to switch songs, or **⏭** in the music pill to skip. Volume and mute are remembered, and music keeps playing between the dashboard and Settings.

## Setup (one time)

1. **Cloudflare:** create the database, then put its id in `wrangler.jsonc`:
   ```bash
   npx wrangler d1 create shoyo
   ```
2. **Worker secrets:**
   ```bash
   npx wrangler secret put SETUP_CODE
   ```
   ```bash
   npx wrangler secret put MEDIA_HOOK_SECRET
   ```
   ```bash
   npx wrangler secret put GITHUB_TOKEN
   ```
   `GITHUB_TOKEN` is a fine-grained token for this repository only, with **Contents** (read and write) and **Actions** (read and write) permissions.
3. **GitHub (optional):** add the repository secret `MEDIA_HOOK_SECRET` (same value as the Worker's) and the repository variable `SITE_URL`. The workflow then reports back right away. Without them the site still notices new files once they are deployed, and a failed upload shows as failed after an hour.
4. **Automatic deploys:** in Cloudflare, go to Workers → shoyo → Settings → Builds and connect this repository. Set the deploy command to `npm run deploy`, which builds, applies migrations and deploys. Every push to `main` then deploys, including the workflow's media commits.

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
