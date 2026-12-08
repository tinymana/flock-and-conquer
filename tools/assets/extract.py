"""Re-extract Flock & Conquer prototype sprites from the supplied atlas.

    python3 -I tools/assets/extract.py <pack_dir> <out_dir>

Why: the pack's PNGs use a global black colour key, which punches holes through
black fur (Border Collie, Kelpie), and many crops carry baked label text, panel
borders or fragments of neighbouring sprites. This tool re-crops the same
manifest rectangles from reference/original_atlas.png and:
  1. treats as background only near-black pixels CONNECTED TO THE CROP EDGE
     (flood fill), so dark interior detail stays opaque;
  2. keeps the largest connected component plus any component that overlaps
     its bounding box, dropping labels, border lines and neighbour fragments;
  3. trims, then pads every frame of an animation set to one canvas with the
     feet on the bottom row and the body centred (a fixed foot anchor);
  4. writes one horizontal strip per animation plus sprites.json and an audit.
Extra sprites the pack never cropped (shepherd, guardian dog, flags...) are
found by component detection inside atlas regions listed in EXTRA_REGIONS.
"""
import json, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage

PACK, OUT = sys.argv[1], sys.argv[2]
atlas = np.array(Image.open(os.path.join(PACK, 'reference/original_atlas.png')).convert('RGB')).astype(np.int16)
manifest = json.load(open(os.path.join(PACK, 'manifest.json')))
BG_T = 22  # max channel below this, edge-connected => background

def cut(rect):
    x0, y0, x1, y1 = rect
    rgb = atlas[y0:y1, x0:x1]
    dark = rgb.max(axis=2) < BG_T
    lab, _ = ndimage.label(dark)
    edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bg = np.isin(lab, list(edge))
    alpha = (~bg).astype(np.uint8) * 255
    return rgb.astype(np.uint8), alpha

def clean(alpha, notes, rgb_ref, label_check=False):
    lab, n = ndimage.label(alpha > 0, structure=np.ones((3, 3)))
    if n == 0:
        return alpha
    sizes = ndimage.sum(alpha > 0, lab, range(1, n + 1))
    main = int(np.argmax(sizes)) + 1
    sl = ndimage.find_objects(lab)
    my0, my1 = sl[main - 1][0].start - 2, sl[main - 1][0].stop + 2
    mx0, mx1 = sl[main - 1][1].start - 2, sl[main - 1][1].stop + 2
    keep = np.zeros(n + 1, bool); keep[main] = True
    dropped = 0
    for i in range(1, n + 1):
        if i == main:
            continue
        ys, xs = sl[i - 1]
        h, w = ys.stop - ys.start, xs.stop - xs.start
        inside = ys.start < my1 and ys.stop > my0 and xs.start < mx1 and xs.stop > mx0
        thin = h <= 4 or w <= 4                     # panel border lines
        tiny = sizes[i - 1] < 0.03 * sizes[main - 1]  # neighbour fragments
        below = ys.start > my0 + 0.7 * (my1 - my0) and sizes[i - 1] < 0.12 * sizes[main - 1]  # label under a vehicle/building
        big = sizes[i - 1] >= 0.12 * sizes[main - 1]  # e.g. the far post of an open gate
        comp = lab[ys, xs] == i
        whiteish = rgb_ref[ys, xs][comp].mean() > 185 if comp.any() else False  # baked label text
        if (inside or big) and not thin and not tiny and not (label_check and below) and not (whiteish and sizes[i - 1] < 0.08 * sizes[main - 1]):
            keep[i] = True
        else:
            dropped += int(sizes[i - 1])
    if dropped:
        notes.append(f'removed {dropped}px of stray fragments/labels/borders')
    out = alpha.copy(); out[~keep[lab]] = 0
    return out

def strip_attached_lines(a, notes):
    # A 1-2px horizontal line fused to the sprite (an atlas panel edge): clear bottom/top rows that
    # are a long run while the neighbouring row has little coverage at those columns.
    a = a.copy(); h, w = a.shape; cleared = 0
    for rows in (range(h - 1, max(h - 6, 0), -1), range(0, min(5, h))):
        for y in rows:
            row = a[y] > 0
            if row.sum() < 0.35 * w:
                continue
            ny = y - 3 if y > h // 2 else y + 3
            if 0 <= ny < h and (a[ny][row] > 0).mean() < 0.5:
                cleared += int(row.sum()); a[y] = 0
    if cleared:
        notes.append(f'cleared {cleared}px attached border line')
    return a

def trim(rgb, a):
    ys, xs = np.nonzero(a)
    return rgb[ys.min():ys.max() + 1, xs.min():xs.max() + 1], a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]

def rgba(rgb, a):
    return Image.fromarray(np.dstack([rgb, a]), 'RGBA')

# ---------- group manifest entries into sets ----------
sets = {}
for e in manifest['assets']:
    p = e['path']; cat, name = p.split('/'); stem = name[:-4]
    if cat == 'units':
        parts = stem.split('_'); frame = parts[-1]; anim = parts[-2]; ent = '_'.join(parts[:-2])
        sets.setdefault((cat, ent), {}).setdefault(anim, []).append((frame, e['source_rect']))
    else:
        sets.setdefault((cat, stem), {}).setdefault('static', []).append(('01', e['source_rect']))

# Sprites the pack did not crop, located by component detection in atlas regions.
# region = (x0, y0, x1, y1); frames = rows x cols expected, read left-to-right, top-to-bottom.
EXTRA_REGIONS = {
    ('units', 'shepherd'): dict(region=(352, 845, 458, 1005), rows=['idle', 'walk', 'work'], cols=3),
    ('units', 'farmhand'): dict(region=(463, 845, 570, 1005), rows=['idle', 'walk', 'work'], cols=3),
    ('units', 'vet'): dict(region=(575, 845, 676, 1005), rows=['idle', 'walk', 'work'], cols=3),
    ('units', 'guardian'): dict(region=(66, 828, 336, 1008), rows=['idle', 'run', 'guard', 'bark', 'lie'], cols=5),
    ('units', 'aussie'): dict(region=(66, 612, 336, 785), rows=['idle', 'run', 'herd', 'bark', 'lie'], cols=5),
    ('units', 'ram'): dict(region=(400, 292, 672, 345), rows=['idle'], cols=5),
    ('units', 'black_sheep'): dict(region=(400, 378, 672, 432), rows=['idle'], cols=5),
    ('props', 'outpost_flag'): dict(region=(1238, 898, 1378, 1002), rows=['flags'], cols=3, split=True),
}

def detect(region, nrows, ncols):
    x0, y0, x1, y1 = region
    _, a = cut(region)
    lab, n = ndimage.label(a > 0, structure=np.ones((3, 3)))
    objs = ndimage.find_objects(lab)
    sizes = ndimage.sum(a > 0, lab, range(1, n + 1))
    big = [(objs[i], sizes[i]) for i in range(n) if sizes[i] > 120]
    big.sort(key=lambda t: -t[1])
    big = big[: nrows * ncols * 2]
    boxes = [(s[0].start, s[0].stop, s[1].start, s[1].stop) for s, _ in big]
    # merge boxes into a row/col grid by centre
    H = (y1 - y0) / nrows; W = (x1 - x0) / ncols
    grid = {}
    for (ys, ye, xs, xe) in boxes:
        r = min(nrows - 1, int(((ys + ye) / 2) // H)); c = min(ncols - 1, int(((xs + xe) / 2) // W))
        g = grid.get((r, c))
        grid[(r, c)] = (min(g[0], ys), max(g[1], ye), min(g[2], xs), max(g[3], xe)) if g else (ys, ye, xs, xe)
    return {k: (x0 + v[2] - 1, y0 + v[0] - 1, x0 + v[3] + 1, y0 + v[1] + 1) for k, v in grid.items()}

for key, spec in EXTRA_REGIONS.items():
    if spec.get('split'):  # equal columns, each cleaned to its main component
        x0, y0, x1, y1 = spec['region']; W = (x1 - x0) // spec['cols']
        g = {(0, c): (x0 + c * W, y0, x0 + (c + 1) * W, y1) for c in range(spec['cols'])}
    else:
        g = detect(spec['region'], len(spec['rows']), spec['cols'])
    anims = {}
    for (r, c), rect in sorted(g.items()):
        anims.setdefault(spec['rows'][r], []).append((f'{c + 1:02d}', list(rect)))
    sets[key] = {'_extra': True, **anims} if anims else {'_extra': True}

# Frames judged unusable on inspection (wrong pose crop / fused neighbour fragment).
SKIP = {('kelpie', 'herd', '01'), ('cougar', 'run', '04')}

# ---------- build ----------
os.makedirs(OUT, exist_ok=True)
index, audit = {}, []
for (cat, ent), anims in sorted(sets.items()):
    extra = anims.pop('_extra', False)
    frames = {}
    for anim, lst in anims.items():
        for fr, rect in sorted(lst):
            notes = []
            if (ent, anim, fr) in SKIP:
                audit.append((cat, ent, anim, fr, 'SKIPPED on inspection (bad crop)')); continue
            rgb, a = cut(rect)
            a2 = clean(a, notes, rgb, label_check=cat in ('buildings', 'vehicles'))
            a2 = strip_attached_lines(a2, notes)
            if a2.sum() == 0:
                audit.append((cat, ent, anim, fr, 'EMPTY after cleaning — dropped')); continue
            if cat == 'buildings' or cat == 'vehicles':
                rgb[a2 == 0] = 0
            t = trim(rgb, a2)
            frames.setdefault(anim, []).append((fr, t, notes))
    if not frames:
        audit.append((cat, ent, '-', '-', 'no frames found')); continue
    fw = max(t[1].shape[1] for fl in frames.values() for _, t, _ in fl)
    fh = max(t[1].shape[0] for fl in frames.values() for _, t, _ in fl)
    entry = {'category': cat, 'frameWidth': fw, 'frameHeight': fh, 'anchor': [0.5, 1.0],
             'source': 'atlas component detection (not in pack manifest)' if extra else 'pack manifest rect, re-keyed',
             'facing': 'right' if cat == 'units' else 'fixed', 'animations': {}}
    for anim, fl in frames.items():
        strip = Image.new('RGBA', (fw * len(fl), fh), (0, 0, 0, 0))
        for i, (fr, (rgb, a), notes) in enumerate(fl):
            im = rgba(rgb, a)
            strip.paste(im, (i * fw + (fw - im.width) // 2, fh - im.height), im)
            jitter = abs((im.width - fw)) // 2
            audit.append((cat, ent, anim, fr, f'{im.width}x{im.height}' + ('; ' + '; '.join(notes) if notes else '')))
        fn = f'{cat}/{ent}_{anim}.png' if anim != 'static' else f'{cat}/{ent}.png'
        os.makedirs(os.path.join(OUT, cat), exist_ok=True)
        strip.save(os.path.join(OUT, fn))
        entry['animations'][anim] = {'file': fn, 'frames': len(fl)}
    index[ent] = entry
json.dump({'generatedBy': 'tools/assets/extract.py', 'sprites': index}, open(os.path.join(OUT, 'sprites.json'), 'w'), indent=1)
with open(os.path.join(OUT, 'extraction_audit.txt'), 'w') as f:
    for row in audit:
        f.write(' | '.join(row) + '\n')
print(len(index), 'sprite sets;', sum(1 for r in audit if 'removed' in r[4]), 'frames had fragments removed')
for k, v in index.items():
    print(k, v['frameWidth'], v['frameHeight'], {a: d['frames'] for a, d in v['animations'].items()})
