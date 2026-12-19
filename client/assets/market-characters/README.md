# Supermarket characters · detailed edition

100 standalone GLB files for Three.js. See [the art brief](../../../docs/character-art/README.md) for previews. The files contain static meshes with materials and props. There are no skeletons or animation clips. Use the scene root to preserve each character's scale.

[manifest.json](manifest.json) lists stable three-digit IDs, case-sensitive role names, filenames and byte sizes. All filenames are relative to the manifest. The total is 131 MB. Load on demand and reuse cached models.

| Role | Count |
|---|---:|
| Checkout | 8 |
| Produce | 7 |
| Bakery | 7 |
| Security | 6 |
| Cleaning | 6 |
| Manager | 6 |
| Shopper | 60 |

## Example for a module in client/js/

The server maps client/ to the site root. The static build copies client/ into dist/. Make GLTFLoader available in both builds before using the example. The current static build does not copy the loaders directory. Pass an initialized GLTFLoader as loader.

```js
const url = new URL('../assets/market-characters/manifest.json', import.meta.url);
const response = await fetch(url);
if (!response.ok) throw new Error('Missing character manifest');
const { characters } = await response.json();
const shopper = characters.find(c => c.role === 'Shopper');
const { scene } = await loader.loadAsync(new URL(shopper.file, url).href);
```

These assets do not replace the game's existing actors automatically.
