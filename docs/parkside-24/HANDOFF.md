# Parkside 24 • Developer handoff

This checkout contains the playable game. Start from this branch, including the client, server and shared modules together. [Screenshots and earlier benchmark runs](README.md) describe the original local demo. The commit adding this handoff brings its gameplay into the repository.

## Run from the repository root

Use Node.js (tested with 24), npm and Python 3. Install project dependencies with `npm install`. For the network game use `npm start`. For the local solo edition run:

```sh
node tools/build-static.mjs
node local.mjs
```

Open http://127.0.0.1:18224/ and choose Tech Studio for a stocked electronics shop. On Windows, Play.cmd builds and opens the local game. The local dashboard uses tools/parkside-local and generates its own key on first start. Never commit private/, saves, or credentials. The existing deployed dashboard has separate storage.

For the single-file offline edition, after the static build run `python tools/standalone24.py` and open `dist/Play24-Parkside.html`. Rebuild after edits. Standalone disables online play.

## Art and gameplay

- [Editable Blender asset library](../../art/parkside/Parkside24.blend) and [generator](../../tools/parkside24.py). Blender 5.3.1 regenerated the same client/js/sculpt.js in testing. The .blend is an asset library. Three.js assembles and animates the game world at runtime. To regenerate from the script run `blender -b --factory-startup --python-exit-code 1 -P tools/parkside24.py` from the root. This overwrites both files. Preserve any manual edits separately first.
- Keep the short, rounded character proportions. See client/js/people.js, actors.js, looks.js, prints.js and shared/skin.js. Product and vehicle details live in products3d.js, electronics.js, models.js and street.js.
- Environment, grass, flowers, shadows, postprocessing and spatial tree batches live in client/js/scene.js and street.js. Preserve the existing visuals and native scene resolution when optimizing.
- FreshCo is across the park opposite the fountain. Walk along the centre aisle, then press E to purchase a 12-unit case. Flour costs $15, sugar $14, olive oil $52. See shared/grid.js (collision and freshOffer), client/js/main.js (prompt) and server/game.js (freshBuy validation, charge and carry). Existing game saves keep their own inventory.

## Verification and next work

Run each test with Node from the root. Tests passed for tests/freshco.test.mjs, tests/modes.test.js, tests/sim.test.js, tests/multiplayer.test.js, tests/soak.test.js (DAYS=8) and tests/parkside-local.test.mjs. Also verified the local server and standalone purchase via E ($500 to $485, 12 flour received). These checks do not cover every deployment or desktop packaging target.

For the Chromium scenarios install Playwright separately if needed (`npm install --no-save --package-lock=false playwright@1.51.1` and `npx playwright install chromium`). Build the offline HTML first. Run sequentially on Windows with hardware acceleration:

```sh
node tests/parkside-purchase.mjs
node tests/parkside-park.mjs
node tests/parkside-store.mjs
```

Latest local release checks on GTX 1660, High, 3840 × 2160 fixed drawing buffer, 20 seconds each. Park camera in motion averaged 52.1 FPS (p95 frame interval 32.6 ms). Store with all 15 customers in view averaged 54.1 FPS (p95 31.2 ms). Earlier runs reached 58.4–59.5 outside and about 60 inside. High uses up to 1080p for AO and bloom intermediates. PASS means the scenario completed, not a 60 FPS guarantee. The next priority is consistent frame pacing under load. Profile the slow frames, repeat both scenarios and compare screenshots before changing graphics. Keep the character art unchanged.
