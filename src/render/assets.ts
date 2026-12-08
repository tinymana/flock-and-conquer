import { Assets, Rectangle, Texture } from 'pixi.js';

/**
 * Loads the cleaned sprite strips listed in public/assets/sprites/sprites.json (written by
 * tools/assets/extract.py) and slices them into frames. All pixel art uses nearest filtering.
 * Anything the art pack does not supply (trees, rocks, shadows) is drawn procedurally here and
 * listed as a placeholder in ASSET_MANIFEST.md.
 */
export interface SpriteDef {
  category: string; frameWidth: number; frameHeight: number; anchor: [number, number];
  animations: Record<string, { file: string; frames: number }>;
}

export class SpriteBank {
  defs: Record<string, SpriteDef> = {};
  frames = new Map<string, Texture[]>();
  /** URL of each animation strip, for DOM use (sidebar cards, portraits). */
  urls = new Map<string, string>();
  shadow!: Texture;
  trees: Texture[] = [];
  rocks: Texture[] = [];
  missing: string[] = [];
  /** Isometric renders of the studio's 3D models (trees, rocks, fences, gates, well, cattle). */
  rendered = new Map<string, { tex: Texture; ox: number; oy: number; w: number; h: number }>();
  /** 8-direction sheep rendered from the studio's 3D models: group -> 'anim_dir_frame' -> frame. */
  sheep = new Map<string, Map<string, { tex: Texture; ox: number; oy: number; w: number; h: number }>>();

  constructor(readonly base: string) {}

  async load(onProgress?: (p: number) => void) {
    const res = await fetch(`${this.base}sprites/sprites.json`);
    const json = await res.json();
    this.defs = json.sprites;
    const jobs: [string, string, number, number, number][] = [];
    for (const [name, d] of Object.entries(this.defs)) for (const [anim, a] of Object.entries(d.animations)) jobs.push([name, anim, a.frames, d.frameWidth, d.frameHeight]);
    let done = 0;
    await Promise.all(jobs.map(async ([name, anim, n, fw, fh]) => {
      const file = this.defs[name].animations[anim].file;
      const url = `${this.base}sprites/${file}`;
      try {
        const tex: Texture = await Assets.load(url);
        tex.source.scaleMode = 'nearest';
        const list: Texture[] = [];
        for (let i = 0; i < n; i++) list.push(new Texture({ source: tex.source, frame: new Rectangle(i * fw, 0, fw, fh) }));
        this.frames.set(`${name}:${anim}`, list);
        this.urls.set(`${name}:${anim}`, url);
      } catch {
        this.missing.push(`${name}:${anim}`);
      }
      onProgress?.(++done / jobs.length);
    }));
    this.makeProcedural();
    await this.loadRendered();
    await Promise.all(['merino', 'blackface', 'blacksheep', 'shorn'].map((g) => this.loadSheepAtlas(g)));
  }

  private async loadSheepAtlas(group: string) {
    try {
      const meta = await (await fetch(`${this.base}sprites/sheep3d/${group}.json`)).json();
      const sheet: Texture = await Assets.load(`${this.base}sprites/sheep3d/${meta.image}`);
      sheet.source.scaleMode = 'nearest';
      const frames = new Map<string, { tex: Texture; ox: number; oy: number; w: number; h: number }>();
      for (const [k, f] of Object.entries(meta.frames) as [string, { x: number; y: number; w: number; h: number; ox: number; oy: number }][]) {
        frames.set(k, { tex: new Texture({ source: sheet.source, frame: new Rectangle(f.x, f.y, f.w, f.h) }), ox: f.ox, oy: f.oy, w: f.w, h: f.h });
      }
      this.sheep.set(group, frames);
    } catch { this.missing.push(`sheep3d/${group}`); }
  }

  private async loadRendered() {
    try {
      const meta = (await (await fetch(`${this.base}sprites/rendered/rendered.json`)).json()).sprites as Record<string, { w: number; h: number; ox: number; oy: number }>;
      await Promise.all(Object.entries(meta).map(async ([name, m]) => {
        const tex: Texture = await Assets.load(`${this.base}sprites/rendered/${name}.png`);
        tex.source.scaleMode = 'nearest';
        this.rendered.set(name, { tex, ...m });
      }));
    } catch { this.missing.push('rendered/*'); }
  }
  /** All rendered sprites whose name starts with prefix (e.g. 'tree_oak_'). */
  family(prefix: string) { return [...this.rendered.entries()].filter(([k]) => k.startsWith(prefix)).map(([, v]) => v); }

  /** Frames for an entity animation, falling back to idle, then to any animation it has. */
  get(name: string, anim: string): Texture[] | null {
    return this.frames.get(`${name}:${anim}`) ?? this.frames.get(`${name}:idle`) ?? this.frames.get(`${name}:static`) ?? first(this.frames, name);
  }
  url(name: string, anim = 'static'): string | undefined {
    return this.urls.get(`${name}:${anim}`) ?? this.urls.get(`${name}:idle`) ?? [...this.urls.entries()].find(([k]) => k.startsWith(name + ':'))?.[1];
  }

  private makeProcedural() {
    // soft elliptical contact shadow
    const s = canvas(64, 32), g = s.getContext('2d')!;
    const grad = g.createRadialGradient(32, 16, 2, 32, 16, 30);
    grad.addColorStop(0, 'rgba(0,0,0,0.45)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.save(); g.scale(1, 0.5); g.fillStyle = grad; g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill(); g.restore();
    this.shadow = Texture.from(s);
    // trees and rocks: original pixel-art placeholders (the pack's terrain is reference-only)
    for (let v = 0; v < 3; v++) this.trees.push(nearest(Texture.from(drawPine(v))));
    this.trees.push(nearest(Texture.from(drawOak(0))), nearest(Texture.from(drawOak(1))));
    for (let v = 0; v < 3; v++) this.rocks.push(nearest(Texture.from(drawRock(v))));
  }
}

function first(m: Map<string, Texture[]>, name: string) { for (const [k, v] of m) if (k.startsWith(name + ':')) return v; return null; }
function nearest(t: Texture) { t.source.scaleMode = 'nearest'; return t; }
function canvas(w: number, h: number) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

/** Tiny deterministic hash noise for procedural art. */
export function hash2(x: number, y: number, s = 0) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

function drawPine(v: number) {
  const c = canvas(40, 64), g = c.getContext('2d')!;
  const greens = [['#1f4d2b', '#2f6b37', '#4d8f45'], ['#1c4428', '#2b6234', '#467f3e'], ['#24502c', '#356f3a', '#5a9a4c']][v];
  g.fillStyle = '#4a3020'; g.fillRect(18, 50, 5, 12);
  g.fillStyle = '#2e1d12'; g.fillRect(18, 50, 2, 12);
  const tiers = [[20, 6, 8, 18], [20, 14, 12, 30], [20, 24, 15, 42], [20, 34, 18, 54]];
  for (const [cx, top, half, bottom] of tiers) {
    for (let y = top; y <= bottom; y++) {
      const w = Math.round(((y - top) / (bottom - top)) * half) + 1;
      for (let x = cx - w; x <= cx + w; x++) {
        const shade = x < cx - w / 3 ? 2 : x > cx + w / 3 ? 0 : 1;
        g.fillStyle = hash2(x, y, v) < 0.12 ? greens[Math.min(2, shade + 1)] : greens[shade];
        g.fillRect(x, y, 1, 1);
      }
    }
  }
  g.fillStyle = '#10261a'; for (let i = 0; i < 40; i++) { const x = 6 + Math.floor(hash2(i, v, 3) * 28), y = 10 + Math.floor(hash2(v, i, 5) * 44); if (g.getImageData(x, y, 1, 1).data[3]) g.fillRect(x, y, 1, 1); }
  return c;
}

function drawOak(v: number) {
  const c = canvas(48, 56), g = c.getContext('2d')!;
  g.fillStyle = '#4b3121'; g.fillRect(21, 34, 6, 20); g.fillStyle = '#2f1e14'; g.fillRect(21, 34, 2, 20);
  const pal = v ? ['#3f6b2c', '#5a8a36', '#7aa845', '#2d4f22'] : ['#3a6a33', '#4f8a3f', '#73a956', '#28492a'];
  const blobs = [[24, 20, 15], [14, 26, 10], [34, 26, 10], [24, 30, 12]];
  for (let y = 0; y < 56; y++) for (let x = 0; x < 48; x++) {
    let inside = false;
    for (const [bx, by, r] of blobs) if ((x - bx) ** 2 + (y - by) ** 2 < r * r) inside = true;
    if (!inside) continue;
    const light = (x - 20) * -0.03 + (y - 20) * -0.04 + (hash2(x, y, v + 9) - 0.5) * 0.9;
    g.fillStyle = light > 0.35 ? pal[2] : light > -0.1 ? pal[1] : light > -0.5 ? pal[0] : pal[3];
    g.fillRect(x, y, 1, 1);
  }
  return c;
}

function drawRock(v: number) {
  const c = canvas(36, 26), g = c.getContext('2d')!;
  const pal = ['#5d5a55', '#7a766f', '#9b968c', '#3c3a37'];
  for (let y = 0; y < 26; y++) for (let x = 0; x < 36; x++) {
    const nx = (x - 18) / (14 + v * 2), ny = (y - 16) / (9 + v);
    const d = nx * nx + ny * ny + (hash2(x >> 2, y >> 2, v) - 0.5) * 0.25;
    if (d > 1 || y > 24) continue;
    const light = -nx * 0.6 - ny * 0.8 + (hash2(x, y, v) - 0.5) * 0.5;
    g.fillStyle = d > 0.85 ? pal[3] : light > 0.5 ? pal[2] : light > -0.2 ? pal[1] : pal[0];
    g.fillRect(x, y, 1, 1);
  }
  return c;
}
