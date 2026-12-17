# Build 24 Motion
Run node tools/build-static.mjs from the repository root after installing dependencies. Use node local.mjs (or Play.cmd with Node on Windows) to play on 127.0.0.1:18224. Visit /admin locally and keep private/owner.txt private. Sessions renew on authenticated access for 365 days. Local statistics are isolated from hosted storage. External itch.io traffic needs the hosted integration.

For a portable solo preview run python standalone.py after building. Open dist/Play24-Motion.html in a modern WebGL browser. Online play and reporting are disabled in this preview.

To regenerate the shared mesh library run blender --factory-startup -b -P tools/motion24.py from the repository root with Blender 5.3. This writes Motion24.blend and client/js/sculpt.js. Vehicles, pedestrians and products are assembled at runtime. Shelf pickup events include a slot index to animate the transfer locally without changing simulation authority.

Test with node tests/modes.test.js, node tests/sim.test.js, node tests/multiplayer.test.js and node tests/soak.test.js.
