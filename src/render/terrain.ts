import { Container, Matrix, Sprite, Texture } from 'pixi.js';
import { T, type GameMap } from '../sim/map';
import { TW, TH } from './iso';
import { hash2 } from './assets';

const CELL = 24; // texture pixels per tile in the top-down ground canvas
const LEVELS = 10; // grass is redrawn when a tile crosses one of these steps

/**
 * The ground is painted top-down into one canvas (procedural, original art — the pack's terrain
 * tiles are reference-only) and shown through an isometric affine transform, so every tile is a
 * true 2:1 diamond. Grass tiles are repainted as they are eaten or regrow.
 */
export class TerrainLayer {
  readonly container = new Container();
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private texture: Texture;
  private level: Uint8Array;
  private last = 0;

  constructor(private map: GameMap) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = map.w * CELL; this.canvas.height = map.h * CELL;
    this.ctx = this.canvas.getContext('2d')!;
    this.level = new Uint8Array(map.w * map.h).fill(255);
    for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) this.paint(x, y);
    this.texture = Texture.from(this.canvas);
    this.texture.source.scaleMode = 'linear';
    const s = new Sprite(this.texture);
    this.container.addChild(s);
    const k = 1 / CELL;
    this.container.setFromMatrix(new Matrix((TW / 2) * k, (TH / 2) * k, -(TW / 2) * k, (TH / 2) * k, 0, 0));
  }

  /** Repaint tiles whose grass changed a step; uploads at most twice a second. */
  update(now: number) {
    if (now - this.last < 500) return;
    this.last = now;
    const m = this.map;
    let changed = false;
    const dirty: number[] = [];
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      const i = y * m.w + x, t = m.terrain[i];
      if (t !== T.GRASS && t !== T.MUD && t !== T.DIRT) continue;
      const l = Math.min(LEVELS, Math.floor(m.grass[i] * LEVELS));
      if (l !== this.level[i]) { this.paint(x, y); dirty.push(i); changed = true; }
    }
    // neighbours share blended corners: repaint them too so seams don't show
    for (const i of dirty) { const x = i % m.w, y = (i - x) / m.w; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (m.inside(x + dx, y + dy) && m.terrain[(y + dy) * m.w + x + dx] !== T.WATER) this.paint(x + dx, y + dy); }
    if (changed) this.texture.source.update();
  }

  /** Flat colour of a ground tile, used for blending between neighbours. */
  private col(x: number, y: number): [number, number, number] {
    const m = this.map;
    if (!m.inside(x, y)) return [100, 120, 60];
    const i = y * m.w + x, t = m.terrain[i];
    if (t === T.DIRT) return [139, 106, 66];
    if (t === T.SAND) return [190, 170, 120];
    if (t === T.MUD) return [92, 72, 46];
    if (t === T.WATER || t === T.BRIDGE) return [96, 92, 60];
    const lush = t === T.GRASS ? Math.min(LEVELS, Math.floor(m.grass[i] * LEVELS)) / LEVELS : 0.85;
    const fert = m.baseFertility[i];
    return [lerp(128, 66 + fert * 6, lush), lerp(104, 118 + fert * 22, lush), lerp(62, 44, lush)];
  }
  /** Average of the four tiles meeting at grid corner (x, y). */
  private corner(x: number, y: number): [number, number, number] {
    const a = this.col(x - 1, y - 1), b = this.col(x, y - 1), c = this.col(x - 1, y), d = this.col(x, y);
    return [(a[0] + b[0] + c[0] + d[0]) / 4, (a[1] + b[1] + c[1] + d[1]) / 4, (a[2] + b[2] + c[2] + d[2]) / 4];
  }

  private paint(x: number, y: number) {
    const m = this.map, g = this.ctx, i = y * m.w + x, t = m.terrain[i];
    const px = x * CELL, py = y * CELL;
    const grass = m.grass[i];
    this.level[i] = Math.min(LEVELS, Math.floor(grass * LEVELS));
    const n = hash2(x, y);
    switch (t) {
      case T.GRASS: case T.TREE: case T.ROCK: case T.DIRT: case T.SAND: {
        // smooth base: bilinear blend of the four tile-corner colours, painted in 4px blocks
        const c00 = this.corner(x, y), c10 = this.corner(x + 1, y), c01 = this.corner(x, y + 1), c11 = this.corner(x + 1, y + 1);
        const B = 4;
        for (let by = 0; by < CELL; by += B) for (let bx = 0; bx < CELL; bx += B) {
          const u = (bx + B / 2) / CELL, v = (by + B / 2) / CELL;
          const mott = (hash2(x * 6 + bx / B, y * 6 + by / B, 3) - 0.5) * 10;
          g.fillStyle = rgb(bil(c00[0], c10[0], c01[0], c11[0], u, v) + mott, bil(c00[1], c10[1], c01[1], c11[1], u, v) + mott * 1.2, bil(c00[2], c10[2], c01[2], c11[2], u, v) + mott * 0.5);
          g.fillRect(px + bx, py + by, B, B);
        }
        const lush = t === T.DIRT || t === T.SAND ? 0 : t === T.GRASS ? Math.floor(grass * LEVELS) / LEVELS : 0.85;
        const [r, gg, b] = this.col(x, y);
        for (let k = 0; k < 18; k++) {
          const u = hash2(x * 31 + k, y * 17, 1), v = hash2(x * 13, y * 29 + k, 2);
          const bx = px + Math.floor(u * CELL), by = py + Math.floor(v * CELL);
          if (lush > 0.35) { g.fillStyle = rgb(r - 22, gg - 18, b - 10); g.fillRect(bx, by, 1, 2); if (k % 3 === 0) { g.fillStyle = rgb(r + 26, gg + 28, b + 10); g.fillRect(bx + 1, by, 1, 1); } }
          else { g.fillStyle = rgb(r - 18, gg - 16, b - 10); g.fillRect(bx, by, 2, 1); if (lush > 0.12 && t === T.GRASS && k % 2) { g.fillStyle = rgb(90, 120, 50); g.fillRect(bx, by - 1, 1, 2); } }
        }
        if (t === T.GRASS && lush > 0.7 && n > 0.93) { g.fillStyle = n > 0.97 ? '#e8d26a' : '#d9d4e8'; g.fillRect(px + 8, py + 10, 2, 2); g.fillRect(px + 15, py + 5, 1, 1); }
        break;
      }
      case T.MUD: {
        fill(g, px, py, rgb(92 + (n - 0.5) * 10, 70 + (n - 0.5) * 8, 44));
        for (let k = 0; k < 5; k++) { g.fillStyle = 'rgba(60,80,90,0.55)'; g.fillRect(px + Math.floor(hash2(x, k, 6) * 18), py + Math.floor(hash2(k, y, 7) * 20), 5, 2); }
        if (grass > 0.2) for (let k = 0; k < 6; k++) { g.fillStyle = '#5d7a34'; g.fillRect(px + Math.floor(hash2(k, x, 8) * CELL), py + Math.floor(hash2(y, k, 9) * CELL), 1, 2); }
        break;
      }
      case T.WATER: {
        const deep = edgeDist(m, x, y, T.WATER);
        fill(g, px, py, deep > 1 ? rgb(38, 92, 132) : rgb(58, 120, 150));
        for (let k = 0; k < 4; k++) { const u = hash2(x, y + k, 10), v = hash2(x + k, y, 11); g.fillStyle = 'rgba(190,225,240,0.55)'; g.fillRect(px + Math.floor(u * 18), py + Math.floor(v * 22), 5, 1); }
        // banks
        g.fillStyle = 'rgba(70,60,40,0.7)';
        if (!isW(m, x - 1, y)) g.fillRect(px, py, 2, CELL);
        if (!isW(m, x + 1, y)) g.fillRect(px + CELL - 2, py, 2, CELL);
        if (!isW(m, x, y - 1)) g.fillRect(px, py, CELL, 2);
        if (!isW(m, x, y + 1)) g.fillRect(px, py + CELL - 2, CELL, 2);
        break;
      }
      case T.BRIDGE: {
        fill(g, px, py, rgb(58, 120, 150));
        const along = isW(m, x - 1, y) || isW(m, x + 1, y) ? 'h' : 'v';
        for (let k = 0; k < 6; k++) {
          g.fillStyle = k % 2 ? '#8a5f35' : '#9c6d3f';
          if (along === 'h') g.fillRect(px, py + k * 4, CELL, 3); else g.fillRect(px + k * 4, py, 3, CELL);
        }
        g.fillStyle = '#4a3018';
        if (along === 'h') { g.fillRect(px, py, CELL, 1); g.fillRect(px, py + CELL - 1, CELL, 1); } else { g.fillRect(px, py, 1, CELL); g.fillRect(px + CELL - 1, py, 1, CELL); }
        break;
      }
    }
  }
}

function isW(m: GameMap, x: number, y: number) { if (!m.inside(x, y)) return true; const t = m.terrain[y * m.w + x]; return t === T.WATER || t === T.BRIDGE; }
function edgeDist(m: GameMap, x: number, y: number, t: number) { let d = 0; for (let r = 1; r <= 2; r++) { let all = true; for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) if (!m.inside(x + dx, y + dy) || m.terrain[(y + dy) * m.w + x + dx] !== t) all = false; if (all) d = r; else break; } return d; }
function fill(g: CanvasRenderingContext2D, x: number, y: number, c: string) { g.fillStyle = c; g.fillRect(x, y, CELL, CELL); }
function rgb(r: number, g: number, b: number) { return `rgb(${r | 0},${g | 0},${b | 0})`; }
function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }
function bil(a: number, b: number, c: number, d: number, u: number, v: number) { return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v; }

/** Fog of war: one pixel per tile, smoothed by linear filtering, drawn through the same iso transform. */
export class FogLayer {
  readonly container = new Container();
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  private texture: Texture;
  constructor(private map: GameMap) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = map.w; this.canvas.height = map.h;
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(map.w, map.h);
    this.texture = Texture.from(this.canvas);
    this.texture.source.scaleMode = 'linear';
    this.container.addChild(new Sprite(this.texture));
    this.container.setFromMatrix(new Matrix(TW / 2, TH / 2, -TW / 2, TH / 2, 0, 0));
  }
  update(fog: Uint8Array | null) {
    const d = this.img.data;
    for (let i = 0; i < this.map.w * this.map.h; i++) {
      const f = fog ? fog[i] : 2;
      d[i * 4] = 6; d[i * 4 + 1] = 10; d[i * 4 + 2] = 14;
      d[i * 4 + 3] = f === 2 ? 0 : f === 1 ? 120 : 236;
    }
    this.ctx.putImageData(this.img, 0, 0);
    this.texture.source.update();
  }
}
