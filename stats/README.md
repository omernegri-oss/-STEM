# Stats dashboard

Private player counts and bug reports for the game.

- `api/t.js` (repository root): the Vercel function. The game POSTs heartbeats and error reports; the dashboard GETs the numbers with the key. `GET /api/t?health` is a public health check (no numbers).
- `stats/index.html`: the dashboard, served at `/stats/` on the Vercel site (`vercel.json` copies it into the build). Open it as `https://<site>/stats/#key=<key>`.
- The Vercel project builds this repository on every push to `main` (no build step, `npm ci --ignore-scripts`).
- Storage: the public Vercel Blob store "supermarket-stats" connected to the project (`BLOB_READ_WRITE_TOKEN`; the file sits at a path derived from the key). Without it, live numbers work but history resets when the function restarts.
- The key: `ADMIN_KEY` environment variable if set, otherwise the built-in one (only its SHA-256 is in the code).
- What it shows: players online now (and by device), today / week / month / ever, play time (each counted heartbeat is 45 s), the most players online at once (today and ever), devices and systems, error reports, and the feedback players send with the in-game button (bug, complaint, request, idea), which can be marked as handled. There is no way to answer a player.
- Writes to storage are rationed (Blob counts operations): new players and bugs within 2 minutes, play time and peaks every 20 minutes and when a player leaves, feedback and dashboard clicks at once.
- Test: `node tests/stats-api.test.mjs` (in memory, with a test-only key).
