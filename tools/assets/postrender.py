"""Turn 2x renders of the studio's 3D models into crisp pixel-art sprites.

    python3 -I tools/assets/postrender.py <renders_dir> <out_dir>

Renders come from tools/assets/isorender.mjs with the model's ground origin at the canvas centre.
Steps: premultiplied 2x box downscale -> hard alpha (no soft halos on grass) -> slight posterise ->
1px dark outline like the pack's sprites -> trim. rendered.json records each sprite's size and the
pixel (ox, oy) of its ground origin, which the game uses as the anchor.
"""
import json, os, sys
import numpy as np
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
meta = {}
for fn in sorted(os.listdir(src)):
    if not fn.endswith('.png'):
        continue
    a = np.array(Image.open(os.path.join(src, fn)).convert('RGBA')).astype(np.float32) / 255
    H, W = a.shape[0] // 2 * 2, a.shape[1] // 2 * 2
    a = a[:H, :W]
    rgb, al = a[..., :3] * a[..., 3:4], a[..., 3:4]
    def down(x):
        return (x[0::2, 0::2] + x[1::2, 0::2] + x[0::2, 1::2] + x[1::2, 1::2]) / 4
    rgb, al = down(rgb), down(al)
    col = np.where(al > 1e-4, rgb / np.maximum(al, 1e-4), 0)
    solid = al[..., 0] > 0.42
    col = np.round(col * 255 / 6) * 6 / 255  # gentle posterise
    # 1px outline: transparent pixels touching opaque ones become a dark tint of their neighbours
    pad = np.pad(solid, 1)
    neigh = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
    edge = neigh & ~solid
    cp = np.pad(col * solid[..., None], ((1, 1), (1, 1), (0, 0)))
    cnt = np.pad(solid, 1).astype(np.float32)
    s = cp[:-2, 1:-1] + cp[2:, 1:-1] + cp[1:-1, :-2] + cp[1:-1, 2:]
    n = cnt[:-2, 1:-1] + cnt[2:, 1:-1] + cnt[1:-1, :-2] + cnt[1:-1, 2:]
    dark = s / np.maximum(n, 1)[..., None] * 0.32
    outc = np.where(edge[..., None], dark, col)
    outa = (solid | edge).astype(np.float32)
    img = np.dstack([np.clip(outc, 0, 1), outa])
    ys, xs = np.nonzero(outa)
    if not len(ys):
        print('empty', fn); continue
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    crop = (img[y0:y1, x0:x1] * 255).astype(np.uint8)
    name = fn[:-4]
    im = Image.fromarray(crop, 'RGBA')
    from PIL import ImageEnhance
    grade = (1.4, 1.12) if name.startswith('tree_') else (1.0, 1.22) if name.startswith(('merino_', 'shorn_')) else (1.0, 1.1) if name.startswith(('blackface_', 'blacksheep_')) else None
    if grade:
        # renders come out flat next to the pack's bright pixel art: foliage needs colour, fleece needs light
        rgb_im = ImageEnhance.Brightness(ImageEnhance.Color(im.convert('RGB')).enhance(grade[0])).enhance(grade[1])
        im = Image.merge('RGBA', (*rgb_im.split(), im.split()[3]))
    im.save(os.path.join(out, fn), optimize=True)
    meta[name] = {'w': int(x1 - x0), 'h': int(y1 - y0), 'ox': float(W / 4 - x0), 'oy': float(H / 4 - y0)}
json.dump({'generatedBy': 'tools/assets/postrender.py', 'scale': '45.25 px per tile unit, 30 deg elevation', 'sprites': meta}, open(os.path.join(out, 'rendered.json'), 'w'), indent=1)
print(len(meta), 'sprites')
