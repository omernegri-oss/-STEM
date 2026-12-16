#!/usr/bin/env python3
"""Make client/tex/outdoor.hdr: a small outdoor panorama the cars, shop windows and glass reflect.

Downloads a 1K HDRI from Poly Haven (CC0), averages it down to 512x256 and writes it back as plain
(uncompressed) Radiance RGBE, which three.js's RGBELoader reads. Very bright pixels (the sun) are
capped so the reflections stay soft, and the ground is darkened; the sun itself is drawn by the scene's own light.

  python3 tools/hdri-env.py [polyhaven-id]
"""
import sys, os, json, urllib.request
import numpy as np

ID = sys.argv[1] if len(sys.argv) > 1 else 'mall_parking_lot'
UA = {'User-Agent': 'texture-fetch/1.0'}
OUT = os.path.join(os.path.dirname(__file__), '..', 'client', 'tex', 'outdoor.hdr')


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA)) as r:
        return r.read()


def read_rgbe(data):
    end = data.index(b'\n\n') + 2
    rest = data[end:]
    nl = rest.index(b'\n')
    dims = rest[:nl].split()
    h, w = int(dims[1]), int(dims[3])
    p = nl + 1
    img = np.zeros((h, w, 4), np.uint8)
    for y in range(h):
        if rest[p] == 2 and rest[p + 1] == 2:  # run-length encoded scanline
            p += 4
            for c in range(4):
                x = 0
                while x < w:
                    n = rest[p]; p += 1
                    if n > 128:
                        n -= 128; img[y, x:x + n, c] = rest[p]; p += 1
                    else:
                        img[y, x:x + n, c] = np.frombuffer(rest[p:p + n], np.uint8); p += n
                    x += n
        else:
            img[y] = np.frombuffer(rest[p:p + w * 4], np.uint8).reshape(w, 4); p += w * 4
    e = img[..., 3].astype(np.float32)
    f = np.where(e > 0, np.ldexp(1.0, (e - 136).astype(np.int32)), 0).astype(np.float32)
    return img[..., :3].astype(np.float32) * f[..., None]


def write_rgbe(path, rgb):
    h, w, _ = rgb.shape
    m = rgb.max(axis=2)
    mant, ex = np.frexp(m)
    scale = np.where(m > 1e-32, mant * 256.0 / np.maximum(m, 1e-32), 0)
    out = np.zeros((h, w, 4), np.uint8)
    out[..., :3] = np.clip(rgb * scale[..., None], 0, 255).astype(np.uint8)
    out[..., 3] = np.where(m > 1e-32, ex + 128, 0).astype(np.uint8)
    with open(path, 'wb') as f:
        f.write(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n')
        f.write(f'-Y {h} +X {w}\n'.encode())
        f.write(out.tobytes())


info = json.loads(get(f'https://api.polyhaven.com/files/{ID}'))
src = read_rgbe(get(info['hdri']['1k']['hdr']['url']))
h, w, _ = src.shape
small = src.reshape(h // 2, 2, w // 2, 2, 3).mean(axis=(1, 3))
lum = small @ np.array([0.2126, 0.7152, 0.0722], np.float32)
cap = np.percentile(lum, 99.5) * 1.5
small *= np.minimum(1, cap / np.maximum(lum, 1e-6))[..., None]
small /= np.percentile(lum, 60)  # the typical brightness of the panorama becomes 1
# darken the ground a little more than the photo has it, so a car's sides show a crisp horizon line
rows = (np.arange(small.shape[0]) + 0.5) / small.shape[0]
small *= (1 - 0.55 * np.clip((rows - 0.5) / 0.03, 0, 1))[:, None, None]
write_rgbe(OUT, small.astype(np.float32))
print(f'{ID}: {small.shape[1]}x{small.shape[0]} -> {os.path.normpath(OUT)} ({os.path.getsize(OUT) // 1024} KB)')
