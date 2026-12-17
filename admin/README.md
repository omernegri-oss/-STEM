# Owner dashboard — upstream hosting notes (see ../STUDIO24.md for local mode)

A private website for the game's owner: how many people play, the feedback they send from the game, error reports,
and the itch.io page's views and downloads. It is in English and separate from the game: `https://<site>/admin`.

## What it shows

- **Players connected now**, and how many of them are in a store, on the website or in the desktop app.
- **Unique players** today, this week, this month and all time (with how many are new).
- **Sessions** (times the game was started) today, this week, this month and all time.
- **itch.io page**: views and downloads, all time (itch.io's own totals), today and this month. Kept separate from
  the players above: itch.io counts in its own way.
- **Last 30 days**: unique players per day (hover a bar for sessions, play time and the busiest moment; or show it
  as a table).
- **Play time** and the most players connected at once.
- **Feedback** from the in-game Feedback button: category (complaint, request, bug report, other), message, date and
  status. Statuses are **New**, **In progress** and **Closed**. Filters: category, status, and a text search.
- **Error reports** the game sends by itself, which can be marked fixed.
- **Devices and systems**, and **how everything is counted** (also below).

Times are Israel time (`Asia/Jerusalem`). The page says when collection began, and the all-time numbers are labelled
with that date.

## How things are counted

| | |
|---|---|
| Unique player | One copy of the game (a browser, or the desktop app on one computer) that started the game. It is a random id kept on that device: no names, accounts or IP addresses. The same person on two devices counts twice; clearing the browser's data makes a new id. Players who turned statistics off in Settings, and automated tests, are not counted. |
| Today / this week / this month | Calendar periods in Israel time: today since midnight, the week since Sunday, the month since the 1st. A player counts once per period. |
| Session | One start of the game until it is closed: each page load on the website, each start of the desktop app. Versions of the game from before this dashboard do not send a session id: for them a new session starts after 30 minutes without a heartbeat. |
| Connected now | A heartbeat in the last 100 seconds. The game sends one every 45 seconds while it is open (on the menu only while its tab is visible) and says goodbye when it closes. Counted by the server that answers; if Vercel runs several copies of the function at once, each knows only its own players for up to a minute. |
| Play time | Each heartbeat counts as 45 seconds (extra heartbeats within 30 seconds are not counted). |
| itch.io views and downloads | itch.io's own totals for the game's page, read at most every 15 minutes. Today and this month are the change since the first reading of that day or month. |

## Signing in

The owner signs in with a **private link**: `https://<site>/admin#key=<ADMIN_KEY>`.

- The key is after a `#`, so browsers never send it to any server and it is not kept in server logs.
- The page sends it once, gets back a **session cookie** (HttpOnly, Secure, SameSite=Strict, 365 days, renewed on authenticated visits), and removes the
  key from the address bar and the browser history.
- Every page with numbers and every data request checks that cookie on the server (`api/t.js`). Without it there is
  only the sign-in page; data requests answer 401. Changes (statuses) must also come from the dashboard page itself.
- Old links (`/stats/#key=...`) still work: they forward to `/admin`.
- **Sign out** ends the session on that browser. Changing `ADMIN_KEY` signs everyone out.
- On a new device, open the private link again, or paste it into the sign-in page.

## Setup and deployment

The dashboard is part of the Vercel project that already serves the web version (`vercel.json`): the function
`api/t.js`, the page `admin/pages.mjs`, and `/admin` rewritten to the function.

1. **Storage** (already connected): a Vercel Blob store connected to the project gives the function
   `BLOB_READ_WRITE_TOKEN`. Without it, numbers are kept only until the function restarts, and the dashboard says so.
2. **The key**: in the Vercel project, *Settings → Environment Variables*, `ADMIN_KEY` = a long random secret
   (for example the output of `openssl rand -hex 16`). Your private link is `https://<site>/admin#key=<that secret>`.
   Keep it like a password. Without `ADMIN_KEY` the function uses a built-in key (only its SHA-256 is in the code).
3. **itch.io** (optional): on itch.io, *Settings → API keys → Generate new API key*. Add it in Vercel as
   `ITCH_API_KEY` (Production and Preview). If the account has more than one game, also add `ITCH_GAME` with the game's
   id or the end of its address (`supermarket`). The key stays on the server.
4. Optional: `SESSION_SECRET` (any long random text) to sign session cookies; otherwise they are signed with a secret
   made from the key and the storage token.
5. **Deploy**: Vercel builds every push. Pushes to `main` update the live site; other branches get a test link
   (preview), which also builds the version from before the current upgrade at `/old/` for comparison.
   A test link's dashboard works on its own copy of the numbers: it starts from the live ones (the date of the copy is
   shown at the top) and adds what happens on that test link (the game there reports to the test link itself). It never
   writes to or removes the live file, so nothing done on a test link shows on the live dashboard.
6. After changing environment variables, redeploy (*Deployments → newest → Redeploy*).

Check: `https://<site>/api/t?health` answers `{"ok":true,"storage":true,"key":"env","itch":true}` (no numbers).

## Tests

- `node tests/stats-storage.test.mjs`: where the numbers are kept (with a stand-in for Vercel Blob): the move from the
  older file, a test link's separate copy, and that nothing is saved over the real numbers while they cannot be read.
- `node tests/stats-api.test.mjs`: counting, sessions, feedback limits, signing in, the cookie, what is refused
  without it, statuses, itch.io (with a stand-in for itch.io).
- `npm run test:admin` (builds the static site, then runs `tests/browser-admin.mjs`): in a browser, the link signs in and leaves
  the address bar, starting the game updates the numbers, feedback sent from the game appears and its status is
  saved, filters, signing out, and the page on a phone. Screenshots: `shots/85-admin*.png`.

## Privacy

No names, accounts or IP addresses are stored. A player is a random id made on their device; feedback is the text the
player wrote with the kind of device and the game's version. The data file sits in the Blob store at an address that
cannot be worked out from the code. Note: the Blob library used here (`@vercel/blob` 1.x) only stores public files,
so the file is protected by its address alone: it is long, made from the storage token, never sent to a browser and
not listed anywhere public, but anyone who learned the full address could read it. Players can turn statistics off
in the game's Settings.
