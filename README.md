# 🛒 Supermarket

A cooperative **1–4 player** multiplayer supermarket building and management game that runs in the browser.
You and your friends start in an **empty building** with $500. You agree on a store name, then build, stock,
staff and grow the biggest supermarket in town together.

![stylized 3D, Three.js, Node.js WebSocket multiplayer](https://img.shields.io/badge/3D-Three.js-orange) ![multiplayer](https://img.shields.io/badge/co--op-1--4%20players-blue)

## Quick start

```bash
npm install
npm start            # → http://localhost:3000
```

Open the URL, click **Build a New Store**, and share the 5-letter store code. Friends type it and press
**Join with code**, from anywhere (see [Playing together online](#playing-together-online)). Everyone shares the
same money, inventory and store.

Requires Node.js 18+. No build step: the client is plain ES modules plus Three.js served by the game server.

## How to play

| Action | Key |
| --- | --- |
| Move / sprint | `WASD` / `Shift` |
| Look around (first person) · switch camera | mouse · `V` |
| Interact · drop (first person) | left click · right click |
| Rotate camera / zoom | drag mouse, `Z`/`C` · mouse wheel |
| Interact (hold to repeat) | `E` or `Space` |
| Drop what you carry | `Q` |
| Baton out / away · swing it (friends are knocked down; customers leave without buying and your reputation drops) | `1` · left click |
| Punch (friends get dizzy, customers walk out) | `F` |
| Arrange furniture (move / rotate / pack / sell) | `B` (`M` / `R` / `P` / `X`) |
| Stock overview · money · progress | `I` · `M` · `K` |
| Chat · gestures (wave, point, thumbs up, shrug, clap, nod) · mark a spot | `Enter` · `2`–`7` · `G` |
| Help | `?` |

**How it works**

- You start in an empty building with **$500** (Normal and Hard; **$1,000** in Easy, **$800** in Chain), a
  **store computer** and one checkout counter. In Normal that pays for a Grocery Shelf ($250 + $25 delivery)
  and a few boxes of flour, oil or sugar, the only products you're licensed to sell at first.
- **First-day guide.** A new player in a new store gets a small optional card with the next step (find the
  computer, order a shelf, order stock, unpack and arrange, check a price, open, make the first sale), a marker
  over the place to go, and the matching tab and button outlined on the computer. Steps a friend does count for
  everyone. **Hide** turns it off for good; the **?** help screen starts it again. Players who already finished
  it, or who join a store that already has a shelf or has opened, don't see it.
- **Everything is bought on the computer.** Walk to it and press `E`. From there you can:
  - order stock from suppliers;
  - buy a **license** for each new product ($50–$200 each);
  - buy furniture and plants;
  - set prices (each product has a minimum and maximum price). Prices can also be changed at the shelf: look at a
    price label and press `E` to open the price calculator (cost from the suppliers you can use now, selling
    price, profit per item, margin, and the share of shoppers who buy at that price);
  - inspect a product up close: look at its price label (or carry it) and press `I`, or use **Inspect the package**
    in the price calculator. Drag to turn it, **Front** / **Back** to read the nutrition table and ingredients;
  - hire staff (from store level 3; each hire costs a one-time fee of one day's wage), buy upgrades and expansions;
  - pay your **bills**;
  - read **messages**.
- Deliveries arrive as boxes at the loading area. Furniture comes in a box too: carry it inside, press `E`
  and place it wherever you like. Nobody tells you how to lay out your store.
- **Household & toiletries** (toilet tissue, bleach, dish soap, shampoo, soap, washing powder, detergent) share the
  gondola shelves with groceries; order them from CleanCo Supply (from level 2).
- **Bakery** (level 3): order dough from Miller's Bakehouse, put the box in the **Bakery Oven**, take the fresh
  bread out about 20 seconds later and stock the **Bread Rack**. Baked goods stay fresh for one day.
- **Shopping carts**: shoppers with a big shop push a cart from the bay outside the entrance. Players can take one
  too (`E` at the bay) to move 4 boxes at once.
- **Shoplifters** (level 2+): now and then a shopper walks out without paying, marked SHOPLIFTER. Stop them before
  the door with the baton or a punch (the goods go back on the shelf), or hire a **Security Guard**.
- **Promotions**: in a shelf label's price calculator, put up to 4 products on promotion (20% off, a yellow sign,
  many more shoppers pick it).
- **Settings** (gear button): graphics quality (low / medium / high), mouse sensitivity, volumes, FPS counter.
- **Fridges and freezers have doors**: open them before stocking.
- **At the register**, shoppers unload their basket onto the belt (side by side, stacked, some lying down). Click each
  product to pass it over the scanner, then take the payment:
  - **cash**: the customer hands you notes; count the change from the cash drawer. Too little and they complain
    (try again); too much and the extra is lost;
  - **card**: type the total on the card terminal and press OK. A wrong amount is refused.
  Staff cashiers and self-checkouts take payments on their own.
- **Butcher and deli departments** have a big fridge and a prep station (cleaver block or cheese slicer) behind
  the counter. To serve an order, take it from the fridge, cut and wrap it at the station, then hand it over at the counter.
- Customers don't show their wishes above their heads. If they can't find a product, they tell you in the
  computer's messages.
- At most **15 shoppers** are in the store at once. In Hard it is 8 to 15, depending on how you do against FreshCo.
- Every evening a bill for rent, electricity and maintenance arrives. Pay it within 2 days or late fees stack
  up, and after 3 days you're evicted. Salaries are paid automatically.
- The chat only shows your team's messages, level-ups and deliveries.
- There are **10 store levels**. The last expansion adds a **second floor** with stairs, which customers and players walk up.

## Architecture

```
server/        Node.js authoritative simulation (20 Hz) + WebSocket rooms
  index.js       HTTP static hosting, lobby/room management, tick loop, autosave
  room.js        players, message handling, snapshots (10 Hz), world/meta deltas
  game.js        store state, actions, economy, orders, day cycle, events, goals
  customers.js   customer AI      staff.js   employee AI     persistence.js   JSON saves
shared/        data.js (all game content & balance) · grid.js (placement rules, A*, collision)
client/        Three.js renderer, procedural models, actors, build mode, UI panels, WebAudio
  online.js      online play by store code (WebRTC through PeerJS)
desktop/       main.mjs (Electron app: runs the game server inside the app) · preload.cjs
media/         promo images and screenshots (tools/media-assets.mjs)
tests/         sim · multiplayer · soak (unit) · browser-* · browser-online · desktop-smoke (Playwright)
```

The server owns all game state. Clients send intents (`place`, `order`, `pickup`, `stock`, `work`…) and their
own position (client-predicted movement with shared collision code). They receive world/meta updates when
something changes, plus 10 Hz snapshots of moving actors, which they interpolate.

## Playing together online

The player who builds the store is its host: the store runs on their computer. The lobby shows the 5-letter
store code (also in the top bar during the game). Friends type it in the main menu and press **Join with code**.
This works on the website and in the downloaded game, in any mix, over the internet. No accounts are needed.

There are two routes, tried in order:

1. **Direct**: the free public PeerJS service (0.peerjs.com) introduces the two computers, and the game runs over
   a direct WebRTC connection (STUN/TURN help with routers).
2. **Relay**: when two home networks can't connect directly (strict routers, carrier-grade NAT), messages go
   through free public MQTT brokers over a secure WebSocket (EMQX, HiveMQ, Mosquitto test servers). The host
   listens on all of them; the friend uses the first one that reaches the store.

The friend's loading screen shows each step. The host must keep the game open; friends see a message and return
to the menu when the host leaves. Self-hosting: `window.ST_PEER = { host, port, path, secure }` and
`window.ST_RELAYS = ['wss://…']` before the game loads.

Keys work by their place on the keyboard, so WASD and all shortcuts work with any keyboard layout (for example
Hebrew).

## Desktop version

`npm run desktop` starts the desktop app (Electron). It runs the game server inside the app and keeps saves in
the app data folder. It starts fullscreen (F11 toggles). If a copy is stuck in the background it offers to
close it and start again; after a graphics-driver crash it restarts with software graphics. Each start writes
`startup-log.txt` (and errors `error-log.txt`) in the app data folder (`%APPDATA%\\Supermarket` on Windows). Builds for Windows, macOS and Linux come from `npm run dist:win|dist:mac|dist:linux` or from
the **Desktop builds** GitHub Actions workflow, which publishes them on the Releases page.

## Web version (no server)

`npm run build:static` creates `dist/`, a static build. The same game server code runs inside the browser and
stores are saved in the browser; friends join online with the store code. All paths are relative, so you can host `dist/` on any static web host
or in a subfolder. `dist/artifact.html` is the same page without the document wrapper, for hosts that add their own.

## Download

The newest build is on the Releases page: Windows, Mac and Linux. The browser version is published
at https://omernegri-oss.github.io/-STEM/ by the "Website (GitHub Pages)" workflow once the repository is public and
Pages is set to "GitHub Actions" (Settings > Pages).

## Tests

```bash
npm test                    # simulation, multiplayer, 8-day soak
npm run test:desktop        # starts the Electron app and plays the opening (Linux: xvfb-run -a npm run test:desktop)
npm run test:browser        # 2-player browser playthrough (needs Playwright + Chromium)
npm run test:online         # online play by code: website and game-server hosts and friends (local PeerServer)
node tests/browser-ui.mjs   # UI flows: butcher counter, build card, panels, events, report
npm run showcase            # builds a level-10 store and saves screenshots (SHOTS=dir)
npm run test:look           # "Your look" editor: prints, doodles, a friend sees it, the server cleans it
npm run test:all            # everything above that runs headless, plus the static build, phone, stairs and soak
```

Saves are written to `saves/` (override with `SAVES_DIR`). Port via `PORT` (default 3000).

## Measuring performance

Open the game with `?bench` in the address (web version), for example
`https://omernegri-oss.github.io/-STEM/?bench`. It builds the same busy store every time (two floors, full
shelves, six staff, about 15 shoppers at 3x speed), stands at the entrance, warms up for 10 seconds and measures
30 seconds on that computer: frame rate, slow frames (over 50 and 100 ms), long tasks, draw calls, triangles and
load times. `?bench=low`, `?bench=medium` or `?bench=high` picks the graphics level. Your settings and saved stores
are left as they were; the benchmark store is deleted afterwards. **Copy results** puts the numbers on the
clipboard.

On test links (Vercel preview deployments) the version from before the current upgrade is also built, at `/old/`
(`tools/build-old.mjs`), so both can be measured on the same computer: `<test link>/?bench` and
`<test link>/old/?bench`.

Without a graphics card (headless Chromium renders on the CPU), compare two builds in the same run:

```bash
node tools/build-static.mjs                                  # dist/
GFX=low VW=960 node tests/perf-bench.mjs dist new            # one JSON line: fps, p95, stutters, draw calls, ...
GFX=low VW=960 PROFILE=1 node tests/perf-bench.mjs dist new  # also where the main thread's time goes
```
