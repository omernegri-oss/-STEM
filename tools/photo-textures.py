# Photo textures for the store and the street, from Poly Haven (CC0, https://polyhaven.com/license).
# Downloads each texture's colour, normal (OpenGL), roughness and ambient-occlusion maps at 1K, then:
#  - bakes a little of the occlusion into the colour (the cracks between tiles, bricks and stones are darker),
#  - matches the average colour and gloss to what the game's own procedural texture of that kind had, so a
#    material keeps its colour (and tinted kinds stay white, ready for the material's colour to tint them),
#  - writes client/tex/<kind>_c.jpg (colour), _n.jpg (normal) and _r.jpg (roughness, half size).
# Run: python3 tools/photo-textures.py   (needs network access to api.polyhaven.com and dl.polyhaven.org)
import io, json, os, sys, urllib.request
import numpy as np
from PIL import Image, ImageOps, ImageStat

OUT = os.path.join(os.path.dirname(__file__), '..', 'client', 'tex')
# kind: (Poly Haven id, target average colour, grey (tinted by the material), target roughness, size[, contrast])
KINDS = {
    'vct':        ('granite_tile_03',      (0.86, 0.85, 0.82), True,  0.3,  1024),
    'porcelain':  ('large_floor_tiles_02', (0.30, 0.30, 0.30), False, 0.38, 1024),
    'paintbrick': ('whitewashed_brick',    (0.88, 0.88, 0.88), True,  0.82, 1024),
    'block':      ('concrete_block_wall',  (0.88, 0.88, 0.88), True,  0.85, 1024, 0.7),
    'plaster':    ('white_plaster_02',     (0.91, 0.91, 0.91), True,  0.85, 1024, 0.35),
    'wood':       ('white_oak_veneer',     (0.62, 0.45, 0.27), False, 0.55, 1024),
    'concrete':   ('concrete_pavement',    (0.71, 0.70, 0.68), False, 0.9,  1024),
    'asphalt':    ('asphalt_02',           (0.27, 0.27, 0.28), False, 0.9,  1024),
    'brick':      ('red_brick',            (0.55, 0.29, 0.22), False, 0.85, 1024),
    'soil':       ('brown_mud_dry',        (0.22, 0.15, 0.10), False, 0.93, 1024),
    'grass':      ('leafy_grass',          (0.24, 0.36, 0.13), False, 0.95, 1024),
    'rooftile':   ('clay_roof_tiles_02',   (0.48, 0.25, 0.18), False, 0.75, 1024),
}

# surfaces seen up close: these also get 2048px colour and normal maps (_c2, _n2) for high graphics
HI = {'vct', 'porcelain', 'paintbrick', 'wood', 'brick', 'rooftile', 'asphalt', 'concrete'}

def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'texture-fetch/1.0'})
    with urllib.request.urlopen(req, timeout=120) as r: return r.read()

def fit(a, target, grey, contrast=1):
    # a: float array 0..1 (h, w, 3); scale each channel so its average is the target's (contrast < 1: flatter)
    if grey: a = np.repeat(a.mean(axis=2, keepdims=True), 3, axis=2)
    if contrast != 1: m = a.reshape(-1, 3).mean(axis=0); a = m + (a - m) * contrast
    return np.clip(a * (np.array(target) / np.maximum(1e-3, a.reshape(-1, 3).mean(axis=0))), 0, 1)

def main():
    os.makedirs(OUT, exist_ok=True)
    meta = {}
    for kind, (pid, target, grey, rough, size, *rest) in KINDS.items():
        contrast = rest[0] if rest else 1
        if len(sys.argv) > 1 and kind not in sys.argv[1:]: continue
        info = json.loads(get(f'https://api.polyhaven.com/info/{pid}'))
        files = json.loads(get(f'https://api.polyhaven.com/files/{pid}'))
        url = lambda m, res='1k': files[m][res]['jpg']['url']
        def colour_and_normal(res, size):
            col = Image.open(io.BytesIO(get(url('Diffuse', res)))).convert('RGB')
            nor = Image.open(io.BytesIO(get(url('nor_gl', res)))).convert('RGB')
            ao = ImageOps.grayscale(Image.open(io.BytesIO(get(url('AO', res))))) if 'AO' in files else None
            a = np.asarray(col, dtype='float32') / 255
            if ao is not None: a = a * (np.asarray(ao.resize(col.size), dtype='float32')[..., None] / 255) ** 0.6  # darker cracks
            col = Image.fromarray(np.uint8(fit(a, target, grey, contrast) * 255 + 0.5)).resize((size, size), Image.LANCZOS)
            return col, nor.resize((size, size), Image.LANCZOS)
        col, nor = colour_and_normal('1k', size)
        rgh = ImageOps.grayscale(Image.open(io.BytesIO(get(url('Rough')))))
        if kind in HI:  # twice as sharp, for high graphics only
            c2, n2 = colour_and_normal('2k', 2048)
            c2.save(os.path.join(OUT, f'{kind}_c2.jpg'), quality=78, optimize=True, progressive=True)
            n2.save(os.path.join(OUT, f'{kind}_n2.jpg'), quality=80, optimize=True)
        m = ImageStat.Stat(rgh).mean[0] / 255
        rgh = rgh.point(lambda v: max(0, min(255, int(((v / 255 - m) * 0.8 + rough) * 255)))).resize((size // 2, size // 2), Image.LANCZOS)
        col.save(os.path.join(OUT, f'{kind}_c.jpg'), quality=80, optimize=True, progressive=True)
        nor.save(os.path.join(OUT, f'{kind}_n.jpg'), quality=82, optimize=True)
        rgh.save(os.path.join(OUT, f'{kind}_r.jpg'), quality=85, optimize=True)
        meta[kind] = {'source': f'https://polyhaven.com/a/{pid}', 'meters': round(info['dimensions'][0] / 1000, 3), **({'hi': True} if kind in HI else {})}
        print(kind, pid, meta[kind]['meters'], 'm')
    path = os.path.join(OUT, 'textures.json')
    old = json.load(open(path)) if os.path.exists(path) else {}
    old.update(meta)
    json.dump(old, open(path, 'w'), indent=1)

if __name__ == '__main__':
    main()
