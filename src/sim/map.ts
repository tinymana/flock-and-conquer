import { clamp } from './vec';

/** Terrain codes. Bridges are walkable water. Trees/rock are solid decoration. */
export const T = { GRASS: 0, DIRT: 1, WATER: 2, ROCK: 3, MUD: 4, BRIDGE: 5, TREE: 6, SAND: 7 } as const;
export type Terrain = (typeof T)[keyof typeof T];

/** Edge states: fences and gates live on tile edges so they physically split space. */
export const E = { NONE: 0, FENCE: 1, GATE_CLOSED: 2, GATE_OPEN: 3 } as const;

export interface Zone {
  id: number;
  name: string;
  cells: number[];
  cx: number; cy: number;
  /** 0..1 multiplier on grass regrowth. */
  fertility: number;
  /** 0..1: how easily sheep find water here. */
  water: number;
  owner: number;
  /** 0..100 control held by owner (or being built up by `claimant` while neutral). */
  control: number;
  claimant: number;
  contested: boolean;
  irrigation: number;
  /** Strategic value used by AI and shown in tooltips (computed). */
  value: number;
}

export class GameMap {
  readonly terrain: Uint8Array;
  readonly grass: Float32Array;
  readonly fertility: Float32Array;
  readonly baseFertility: Float32Array;
  readonly zoneOf: Int16Array;
  /** Building/obstacle occupancy (entity id + 1), 0 = free. */
  readonly occupant: Int32Array;
  /** Vertical edges: index y*(w+1)+x is the edge at x between columns x-1 and x on row y. */
  readonly vEdge: Uint8Array;
  /** Horizontal edges: index y*w+x is the edge at y between rows y-1 and y on column x. */
  readonly hEdge: Uint8Array;
  readonly vOwner: Int8Array; readonly hOwner: Int8Array;
  readonly vHp: Float32Array; readonly hHp: Float32Array;
  /** Cells grazed since the last grass update (overgrazing bookkeeping). */
  readonly grazed: Uint8Array;
  /** Walkable cells next to drinkable water (streams, troughs added at runtime). */
  waterPoints: { x: number; y: number }[] = [];
  zones: Zone[] = [];
  /** Scenery props drawn instead of the solid cell's default rock (e.g. a well). */
  decor: { x: number; y: number; sprite: string }[] = [];
  /** Incremented whenever edges/occupancy change, so renderers and path caches can refresh. */
  structureVersion = 0;

  constructor(readonly w: number, readonly h: number) {
    const n = w * h;
    this.terrain = new Uint8Array(n);
    this.grass = new Float32Array(n);
    this.fertility = new Float32Array(n);
    this.baseFertility = new Float32Array(n);
    this.zoneOf = new Int16Array(n).fill(-1);
    this.occupant = new Int32Array(n);
    this.grazed = new Uint8Array(n);
    this.vEdge = new Uint8Array((w + 1) * h); this.hEdge = new Uint8Array(w * (h + 1));
    this.vOwner = new Int8Array((w + 1) * h).fill(-1); this.hOwner = new Int8Array(w * (h + 1)).fill(-1);
    this.vHp = new Float32Array((w + 1) * h); this.hHp = new Float32Array(w * (h + 1));
  }

  idx(x: number, y: number) { return y * this.w + x; }
  inside(x: number, y: number) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  cellAt(x: number, y: number) { return this.idx(clamp(Math.floor(x), 0, this.w - 1), clamp(Math.floor(y), 0, this.h - 1)); }

  isSolid(cx: number, cy: number): boolean {
    if (!this.inside(cx, cy)) return true;
    const i = cy * this.w + cx, t = this.terrain[i];
    return t === T.WATER || t === T.ROCK || t === T.TREE || this.occupant[i] > 0;
  }
  /** Movement multiplier for the ground under (x, y). */
  speedAt(x: number, y: number) { const t = this.terrain[this.cellAt(x, y)]; return t === T.MUD ? 0.65 : t === T.SAND ? 0.85 : 1; }
  /** Recompute water access points from terrain (call after map generation). */
  computeWaterPoints() {
    this.waterPoints = [];
    for (let y = 0; y < this.h; y += 1) for (let x = 0; x < this.w; x += 1) {
      if (this.isSolid(x, y)) continue;
      if (this.isWater(x + 1, y) || this.isWater(x - 1, y) || this.isWater(x, y + 1) || this.isWater(x, y - 1)) if ((x * 7 + y * 13) % 3 === 0) this.waterPoints.push({ x: x + 0.5, y: y + 0.5 });
    }
  }
  isWater(cx: number, cy: number) { return this.inside(cx, cy) && this.terrain[cy * this.w + cx] === T.WATER; }

  vBlocks(x: number, y: number) { if (x <= 0 || x >= this.w || y < 0 || y >= this.h) return true; const e = this.vEdge[y * (this.w + 1) + x]; return e === E.FENCE || e === E.GATE_CLOSED; }
  hBlocks(x: number, y: number) { if (y <= 0 || y >= this.h || x < 0 || x >= this.w) return true; const e = this.hEdge[y * this.w + x]; return e === E.FENCE || e === E.GATE_CLOSED; }

  /** Can an agent step between adjacent cells (8-neighbour)? Used by A* and line-of-sight. */
  canStep(ax: number, ay: number, bx: number, by: number): boolean {
    if (this.isSolid(bx, by)) return false;
    const dx = bx - ax, dy = by - ay;
    if (dx !== 0 && dy !== 0) return this.canStep(ax, ay, bx, ay) && this.canStep(bx, ay, bx, by) && this.canStep(ax, ay, ax, by) && this.canStep(ax, by, bx, by);
    if (dx !== 0) return !this.vBlocks(Math.max(ax, bx), ay);
    if (dy !== 0) return !this.hBlocks(ax, Math.max(ay, by));
    return true;
  }

  /** Straight-line walkability between two points (samples cell transitions). */
  lineClear(x0: number, y0: number, x1: number, y1: number): boolean {
    const dx = x1 - x0, dy = y1 - y0, steps = Math.ceil(Math.sqrt(dx * dx + dy * dy) / 0.2);
    let cx = Math.floor(x0), cy = Math.floor(y0);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, nx = Math.floor(x0 + dx * t), ny = Math.floor(y0 + dy * t);
      if (nx !== cx || ny !== cy) { if (!this.canStep(cx, cy, nx, ny)) return false; cx = nx; cy = ny; }
    }
    return true;
  }

  /**
   * Resolve a circle moving from (ox,oy) to (nx,ny): no tunnelling through blocking edges or solid
   * cells, then push out of anything it overlaps. Returns the corrected position.
   */
  resolve(ox: number, oy: number, nx: number, ny: number, r: number): [number, number] {
    let ocx = Math.floor(ox), ocy = Math.floor(oy);
    const ncx = Math.floor(nx);
    if (ncx !== ocx) {
      const step = ncx > ocx ? 1 : -1;
      if (!this.canStep(ocx, ocy, ocx + step, ocy)) nx = step > 0 ? ocx + 1 - r : ocx + r; else ocx += step;
    }
    const ncy = Math.floor(ny);
    if (ncy !== ocy) {
      const step = ncy > ocy ? 1 : -1;
      if (!this.canStep(ocx, ocy, ocx, ocy + step)) ny = step > 0 ? ocy + 1 - r : ocy + r;
    }
    // push-out passes
    for (let pass = 0; pass < 2; pass++) {
      const cx = Math.floor(nx), cy = Math.floor(ny);
      for (let yy = cy - 1; yy <= cy + 1; yy++) for (let xx = cx - 1; xx <= cx + 1; xx++) {
        if (this.isSolid(xx, yy)) {
          const px = clamp(nx, xx, xx + 1), py = clamp(ny, yy, yy + 1);
          const dx = nx - px, dy = ny - py, d2 = dx * dx + dy * dy;
          if (d2 < r * r) {
            if (d2 > 1e-12) { const d = Math.sqrt(d2), k = (r - d) / d; nx += dx * k; ny += dy * k; }
            else { nx = clamp(nx, xx - r, xx + 1 + r); }
          }
        }
        // the cell's left (x=xx) and top (y=yy) edges
        if (this.vBlocksSeg(xx, yy)) [nx, ny] = pushSeg(nx, ny, r, xx, yy, xx, yy + 1);
        if (this.hBlocksSeg(xx, yy)) [nx, ny] = pushSeg(nx, ny, r, xx, yy, xx + 1, yy);
      }
    }
    return [clamp(nx, r, this.w - r), clamp(ny, r, this.h - r)];
  }
  private vBlocksSeg(x: number, y: number) { if (x < 0 || x > this.w || y < 0 || y >= this.h) return false; const e = this.vEdge[y * (this.w + 1) + x]; return e === E.FENCE || e === E.GATE_CLOSED; }
  private hBlocksSeg(x: number, y: number) { if (y < 0 || y > this.h || x < 0 || x >= this.w) return false; const e = this.hEdge[y * this.w + x]; return e === E.FENCE || e === E.GATE_CLOSED; }

  /**
   * Repulsion from nearby blocking edges and solid cells, for steering (sheep slide along fences
   * instead of grinding into them). Returns a vector whose length grows as walls get closer.
   */
  wallForce(x: number, y: number, range: number): [number, number] {
    let fx = 0, fy = 0;
    const cx = Math.floor(x), cy = Math.floor(y), reach = Math.ceil(range);
    for (let yy = cy - reach; yy <= cy + reach; yy++) for (let xx = cx - reach; xx <= cx + reach; xx++) {
      if (this.isSolid(xx, yy)) { [fx, fy] = addAway(fx, fy, x, y, clamp(x, xx, xx + 1), clamp(y, yy, yy + 1), range); }
      if (this.vBlocksSeg(xx, yy)) { [fx, fy] = addAway(fx, fy, x, y, xx, clamp(y, yy, yy + 1), range); }
      if (this.hBlocksSeg(xx, yy)) { [fx, fy] = addAway(fx, fy, x, y, clamp(x, xx, xx + 1), yy, range); }
    }
    return [fx, fy];
  }

  setEdge(kind: 'v' | 'h', x: number, y: number, state: number, owner = -1, hp = 0) {
    if (kind === 'v') { const i = y * (this.w + 1) + x; this.vEdge[i] = state; this.vOwner[i] = owner; this.vHp[i] = hp; }
    else { const i = y * this.w + x; this.hEdge[i] = state; this.hOwner[i] = owner; this.hHp[i] = hp; }
    this.structureVersion++;
  }

  /** Fence a rectangle of cells [x0,x1) x [y0,y1) along its border. */
  fenceRect(x0: number, y0: number, x1: number, y1: number, owner = -1, hp = 120) {
    for (let x = x0; x < x1; x++) { this.setEdge('h', x, y0, E.FENCE, owner, hp); this.setEdge('h', x, y1, E.FENCE, owner, hp); }
    for (let y = y0; y < y1; y++) { this.setEdge('v', x0, y, E.FENCE, owner, hp); this.setEdge('v', x1, y, E.FENCE, owner, hp); }
  }

  zoneAt(x: number, y: number): Zone | null { const z = this.zoneOf[this.cellAt(x, y)]; return z >= 0 ? this.zones[z] : null; }
}

function pushSeg(x: number, y: number, r: number, ax: number, ay: number, bx: number, by: number): [number, number] {
  const px = clamp(x, Math.min(ax, bx), Math.max(ax, bx)), py = clamp(y, Math.min(ay, by), Math.max(ay, by));
  const dx = x - px, dy = y - py, d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return [x, y];
  if (d2 < 1e-12) return ax === bx ? [x + (x >= ax ? r : -r), y] : [x, y + (y >= ay ? r : -r)];
  const d = Math.sqrt(d2), k = (r - d) / d;
  return [x + dx * k, y + dy * k];
}

function addAway(fx: number, fy: number, x: number, y: number, px: number, py: number, range: number): [number, number] {
  const dx = x - px, dy = y - py, d = Math.sqrt(dx * dx + dy * dy);
  if (d >= range || d < 1e-6) return [fx, fy];
  const w = (1 - d / range); const k = (w * w) / d;
  return [fx + dx * k, fy + dy * k];
}
