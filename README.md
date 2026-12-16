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
  - 共有 guest links, your owner link and signing devices out
- **DSA tracker** (修, top right): log the questions you solve, see weekly and monthly reports, and race each sheet's deadline. See [DSA tracker](#dsa-tracker-修) below.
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

### Speed
- **Repeat visits open instantly:** the service worker shows the copy of your page kept on the device and marks it, so the page always fetches the latest numbers straight away. A hold still works before they arrive (the server decides the day); only a copy from before midnight waits. The kept copy is refreshed after every change and deleted when you sign out.
- **Loaded only when needed:** Settings and the DSA tracker are separate scripts, fetched when you first open them.
- **Database copies near you:** D1 read replication is on (free; Cloudflare keeps a read-only copy in each region). Reads use the nearest copy, and each device keeps a bookmark so it never sees its own changes go backwards. The `x-shoyo-db` header on `/api/state` names the copy that answered, e.g. `WEUR replica`. Sign-in and link pages always read the main copy.
- **Music starts from the device, somewhere new each visit:** songs start at a 3-minute point (0:00, 3:00, 6:00 …), worked out from each song's own length, so every uploaded song gets them. Three starting points are kept on the device (about 80 KB each); each visit uses one, never the one the last visit started from, and one new point is fetched once the music is playing.
- **No half-drawn wallpapers:** each theme shows its tiny blurred preview until the sharp still has fully downloaded, then the still fades in, then the video once it can play. A tap on the shuffle button switches colours and preview at once and sharpens when the still arrives; the next wallpaper in line is fetched quietly in the background (50–100 KB), so the next tap or visit is sharp straight away.
- **Videos never freeze:** a theme's video plays only once the whole file is on the device (the still shows until then), so a slow connection can't make it stop and start mid-loop. The last 6 videos stay kept on the device (Cache Storage `shoyo-video`) and start instantly next time. If a video ever stops to wait anyway, it fades back to the still after 2 s and fades in again when it moves. The videos themselves are not re-compressed: a test re-encode was only 28–44% smaller and visibly softer.
- **Updates wait their turn:** the service worker is registered, and a site update downloads its files, only once the wallpaper is sharp and the music has started (or after 15 s), so an update never slows what you see and hear first.
- **A kept copy can't get stuck:** each kept page belongs to one version of the site, so after an update the device never shows an old page that points at files that are gone. If the page's script or styles still fail to load, the page deletes its kept copy and reloads itself once.
- **Load timings:** each visit from your own devices sends one small report, about 25 s in or when you leave the page. It holds how long the page, habits, music and video took, plus any file that took over 0.8 s or failed. Reports go only to the Worker's logs, not the database: Cloudflare → shoyo → Observability → Logs, search for `rum`. Guests send nothing.

### 期日 Events (countdowns)
- Add a date to count down to in Settings → 期日 Events: a name, a date and an optional time (India time). Saving asks you to confirm, because **each date is locked**: the database refuses any edit or delete (`migrations/0008_events.sql`), and a date must be in the future.
- The home screen shows your nearest event in one line under the date: days to go ("Tomorrow" the day before), then a live clock in the last 24 hours. When the moment comes there is a celebration (once per device), and the line says **Today** until midnight. `+2` means two more events are ahead.
- Tap the line to see all events, each with a bar of time passed since you added it, plus recent past ones.
- Up to 12 upcoming events at a time. Guest links don't see events.
- The maths (IST calendar days, the clock, ordering) is in `public/assets/events.js`, tested by `tests/events.test.js`.

### Habit icons
- Habits show thin line icons (from [Lucide](https://lucide.dev), ISC License) instead of emoji, in `public/assets/hicons.js`.
- A new habit's icon follows its name as you type ("Reading" → book) until you pick one: quick picks under the name, or **···** for all 37.
- Older habits made with an emoji get an icon from their name first, then from the emoji.
- To change an icon later: Settings → 習慣 Habits → tap the icon in "Your habits". This is a display choice kept in settings (`habit_icons`); the habit itself stays exactly as created.
- To add an icon: add it to `hicons.js` and to `HABIT_ICONS` in `src/worker.js` (a unit test checks the two lists match).

### Streak rules
- Each habit has its own streak. Streaks are always **calculated from check-ins**, never stored, so they cannot be edited.
- You can check in once a day, for today only (Asia/Kolkata). The day resets at midnight IST, using server time.
- Missing a required day resets that habit's streak to 0. Rest days don't count against you.
- The check-in table's primary key `(habit, day)` makes a duplicate impossible, even when two devices tap at the same moment.
- Each reward level unlocks once, ever, with a celebration. New levels must need more days than the current streak.

### DSA tracker 修
One click on 修 (top right) opens it in place, so the music keeps playing. It has three tabs:
- **今日 Today:** a ring of what you've solved today against your daily target, your solving streak and this week's and month's totals.
  - **Log N questions:** pick the sheet, set the count with − and +, then tap the button.
  - **Log a question with details…:** paste a link (LeetCode, GFG, Codeforces, CodeChef or HackerRank fill in the name and platform), then add the topic, difficulty and minutes if you like.
  - **Today's log:** each log can be undone for 2 minutes, then it locks for good. Only today can be logged; there is no back-dating and no editing.
  - **Daily target:** tap *Set a daily target* (or *Change*) to set it, optionally linked to one of your habits. Reaching the target ticks that habit for today, a normal permanent check-in. With no target, the first question ticks it.
- **表 Sheets:** each sheet is a list you're working through (presets for Blind 75, NeetCode 150, Striver SDE and Striver A2Z, or your own).
  - It shows progress, your pace over the last 7 days, the questions per day needed to make the deadline, the projected finish and a status: ✓ on track, ! behind, ✕ deadline passed, 完 finished early or late.
  - **Deadline:** set once, in IST, after a warning step. It can never be changed, moved or removed, and a sheet with a deadline can't be deleted.
  - Names are fixed and totals can only go up. A sheet with no deadline and nothing logged can be deleted.
- **報 Reports:** week (bars with the target line) or month (calendar heatmap), with ‹ › to go back up to a year.
  - Totals, daily average, best day and active days, compared with the previous week or month.
  - A breakdown by difficulty, topic and sheet, and the minutes logged.

Logging needs only a signed-in device (your owner link). Adding sheets, deadlines, totals and the target need the Settings password; the page asks for it and returns to 修 afterwards. Guests never see the tracker. As with habits, the rules live in the database itself (`migrations/0007_dsa.sql`), so not even a direct API call can back-date a log, edit one, change a deadline or shrink a total.

### Access
SHOYO is private. Who sees what:

| Who | Home page | Tick habits | Settings |
|---|---|---|---|
| Anyone without access | a closed page (私) | no | no |
| Your devices (owner link or password) | yes, signed in for a year | yes | password once every 30 days |
| A guest with a one-time link | once, view-only | no | no |

- **Your devices:** open your owner link once on a phone or laptop and it stays signed in for a year. Settings → 共有 Share → *Make a new owner link* replaces it; the old link stops working and every other device is signed out.
- **Settings password:** on each device, Settings asks for the password once every 30 days. Entering it also signs that device in, so the password alone is enough on a new device.
  - Only a salted PBKDF2 hash is stored, in the Worker secret `ADMIN_PASSWORD`. The password itself is not in this repository or in the database.
  - After 5 wrong tries from one connection (or 40 from anywhere), sign-in pauses for 15 minutes. Devices already signed in keep working.
- **Guest links:** Settings → 共有 Share → *Create link*, then copy it or tap *Send…*.
  - The link first shows an **Open** button. Only that tap uses the view, so WhatsApp, Telegram and other link previews can't use it up.
  - A second tap on Open is ignored (the button says "Opening…"). If the same button is tapped again within 15 s, for example after a dropped connection, the guest still gets the page.
  - The guest sees your home page once, read-only: habits, streaks, theme and music, with no ticking and no Settings. Closing or refreshing ends the view; the link then says "already used".
  - Unused links expire after 7 days. You can cancel a link that hasn't been opened. The list shows when each one was opened.
  - Only a SHA-256 hash of each link is stored, so a link is shown once, when you make it.
  - A guest can still take a screenshot; no website can stop that.
- **Sign out:** Settings → 共有 Share has *Sign out other devices* and *Sign out here*.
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
  - A new kanji in a theme or label must also be added to the Japanese font subsets `public/fonts/yuji-jp.woff2` (Yuji Syuku) and `shippori-jp.woff2` (Shippori Mincho 500). Download each again from Google Fonts' `css2?family=…&text=<every kanji the site uses>` URL. The build gives fonts content-hashed names, so every device gets the new file at once.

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
| Worker secrets | Worker `shoyo` → Settings → Variables and Secrets: `ADMIN_PASSWORD` (password hash), `SESSION_SECRET`, `GITHUB_TOKEN`, `MEDIA_HOOK_SECRET` |
| Deploys | Worker `shoyo` → Deployments. Every push to `main` builds and deploys automatically (Cloudflare's GitHub app is installed on the repo). |
| Upload processing | GitHub → Actions → **media** |

## If something goes wrong
- **The site doesn't show a change you pushed:** check Cloudflare → shoyo → Deployments. A failed build shows its log there; the site keeps running the last good version.
- **An upload stays on "Processing…" for more than 10 minutes, or shows "Failed":**
  1. Open GitHub → Actions → **media** and look at the newest run.
  2. Remove the item in Settings and upload it again.
  3. If every upload fails with an error about GitHub, the token has probably expired. Make a new fine-grained token (repository `streak`, **Contents** and **Actions** read and write), then replace `GITHUB_TOKEN` in the Worker's Variables and Secrets.
- **The site is slow or doesn't load on one device:** open Cloudflare → shoyo → Observability → Logs and search for `rum`. Each report shows what that visit waited for: `habits`, `music` and `video` are milliseconds from opening the page, `slow` lists files that took over 0.8 s, and `errors` lists anything that failed. If a device keeps showing an old or blank page, clear that browser's data for the site; the next visit rebuilds it.
- **Music doesn't start:** browsers block sound until you tap. Tap anywhere once, or tap the 音 pill.
- **Change or reset the password:** turn the new password into a hash, then paste the output as the new value of `ADMIN_PASSWORD` in Cloudflare → shoyo → Settings → Variables and Secrets (type: Secret):
  ```bash
  node scripts/hash-password.mjs 'new password'
  ```
  Devices that already unlocked Settings stay unlocked until their 30 days end. To sign everyone out as well, use Settings → 共有 Share → *Sign out other devices*, or replace `SESSION_SECRET` with a new random value.
- **Locked out everywhere:** set a new password as above, then open `/admin` and sign in.

## Setup from scratch (only if rebuilding elsewhere)

1. Create the database, then put its id in `wrangler.jsonc`:
   ```bash
   npx wrangler d1 create shoyo
   ```
2. Set the Worker secrets:
   ```bash
   node scripts/hash-password.mjs 'your password' | npx wrangler secret put ADMIN_PASSWORD
   ```
   ```bash
   openssl rand -hex 32 | npx wrangler secret put SESSION_SECRET
   ```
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

Run the unit tests (streak logic and the DSA tracker's maths):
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

The end-to-end test expects an empty local database. Before each run, delete `.wrangler/state` (or start `wrangler dev` with a fresh `--persist-to` folder), then apply the migrations:
```bash
npx wrangler d1 migrations apply shoyo --local
```

Local secrets go in `.dev.vars`, which is git-ignored. The end-to-end test signs in with `TEST_PASSWORD` (default `test-pass-123`), so put the hash of that password in `.dev.vars` as `ADMIN_PASSWORD`, along with any random `SESSION_SECRET`.

## Free-tier limits (₹0/month)

| Service | Free allowance |
|---|---|
| Workers | 100k requests a day |
| D1 | 5 GB storage, 5M row reads a day |
| Static assets | Unlimited and free; up to 20,000 files and 25 MB per file |
| GitHub Actions | Unlimited minutes for public repositories |

A one-hour song is about 390 files, about 32 MB in total. The repository grows with every upload, so keep the media library reasonably sized (GitHub recommends repositories under about 5 GB).

**Note:** while this repository is public, the wallpapers and music in it can be downloaded by anyone. Make the repository private if that matters; everything still works.
