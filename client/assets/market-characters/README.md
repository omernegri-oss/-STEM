# Animated supermarket characters

100 self-contained GLB files, each with an 18-joint skeleton, skinned mesh and three looping animation clips. [Manifest](manifest.json) · [Original character art](../../../docs/character-art/README.md)

These replace the static assets at their existing paths. IDs and roles are unchanged. The game must drive the animations. Use a fresh asset cache when switching versions.

| Clip | Duration | Use |
| --- | --- | --- |
| Idle | 3.2 s | Breathing and head movement |
| Walk | 1.08 s | In-place two-step stride. Move and turn the game entity separately. |
| Work | 2.8 s (3.6 s for Security) | Role-specific interaction |

| Role | Work animation |
| --- | --- |
| Checkout | Sweep the scanner across the counter and reach for an item |
| Produce | Raise and inspect an apple |
| Bakery | Present and turn a baguette |
| Security | Look both ways and gesture to a visitor |
| Cleaning | Sweep the mop side to side |
| Manager | Check the phone and tap the screen |
| Shopper | Reach toward a shelf or check a phone when equipped |

## Three.js integration

For a module in client/js/, resolve the manifest relative to the module. Pass an initialized GLTFLoader. Make sure your static build includes GLTFLoader and its dependencies. Use SkeletonUtils.clone for independent skinned instances, keeping the entire hierarchy and original scale. Bind a separate mixer to each instance. GLB coordinates are Y-up, facing +Z.

```js
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { AnimationMixer } from 'three';

const base = new URL('../assets/market-characters/manifest.json', import.meta.url);
const { characters } = await (await fetch(base)).json();
const cache = new Map();

export async function createActor(loader, id) {
  const entry = characters.find(c => c.id === String(id).padStart(3, '0'));
  if (!entry) throw new Error('Unknown market character ' + id);
  if (!cache.has(entry.file)) {
    cache.set(entry.file, loader.loadAsync(new URL(entry.file, base).href)
      .catch(e => { cache.delete(entry.file); throw e; }));
  }
  const gltf = await cache.get(entry.file);
  const model = clone(gltf.scene);
  const mixer = new AnimationMixer(model);
  const actions = new Map(gltf.animations.map(c => [c.name, mixer.clipAction(c)]));
  let current;
  function play(name) {
    const next = actions.get(name);
    if (!next || next === current) return;
    current?.fadeOut(0.18);
    next.reset().fadeIn(0.18).play();
    current = next;
  }
  play('Idle');
  return { model, play, update: dt => mixer.update(dt),
    dispose() { mixer.stopAllAction(); mixer.uncacheRoot(model); model.removeFromParent(); } };
}
```

Call update with elapsed seconds, e.g. actor.update(deltaSeconds). Switch with actor.play('Walk') or actor.play('Work'). Place the actor at the workstation and handle inventory, scanning events and navigation in game logic. Props are part of the skinned character. No external objects are created by the clips. Load only the actors you need.
