"""Pack post-processed render frames into one atlas per group.

    python3 -I tools/assets/packatlas.py <frames_dir> <out_dir> <group> [<group> ...]

<frames_dir> holds PNGs + rendered.json from postrender.py. Each group is a filename prefix
(e.g. 'merino'); writes <out_dir>/<group>.png and <group>.json with every frame's rect and
ground anchor (ox, oy), so the game loads one texture per breed instead of hundreds of files.
"""
import json, os, sys
from PIL import Image

src, out, groups = sys.argv[1], sys.argv[2], sys.argv[3:]
meta = json.load(open(os.path.join(src, 'rendered.json')))['sprites']
os.makedirs(out, exist_ok=True)
for g in groups:
    names = sorted(n for n in meta if n.startswith(g + '_'))
    ims = {n: Image.open(os.path.join(src, n + '.png')) for n in names}
    # shelf packing, rows of the tallest-first frames, 1px padding
    order = sorted(names, key=lambda n: -ims[n].height)
    W = 1024; x = y = row = 0; rects = {}
    for n in order:
        w, h = ims[n].size
        if x + w + 1 > W: x = 0; y += row + 1; row = 0
        rects[n] = (x, y, w, h); x += w + 1; row = max(row, h)
    H = y + row + 1
    sheet = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    frames = {}
    for n, (x, y, w, h) in rects.items():
        sheet.paste(ims[n], (x, y))
        frames[n[len(g) + 1:]] = {'x': x, 'y': y, 'w': w, 'h': h, 'ox': meta[n]['ox'], 'oy': meta[n]['oy']}
    sheet.save(os.path.join(out, g + '.png'), optimize=True)
    json.dump({'image': g + '.png', 'frames': frames}, open(os.path.join(out, g + '.json'), 'w'))
    print(g, len(frames), 'frames', sheet.size)
