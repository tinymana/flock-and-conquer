import type { GameMap } from './map';

/**
 * A* over the tile grid (8-neighbour, fence edges and solid cells respected), followed by
 * string-pulling so units walk straight lines where they can. Returns world-space waypoints
 * (cell centres, last one = exact goal). Empty array = unreachable.
 */
export function findPath(map: GameMap, sx: number, sy: number, gx: number, gy: number, maxNodes = 12000): { x: number; y: number }[] {
  const w = map.w, h = map.h;
  const scx = Math.floor(sx), scy = Math.floor(sy);
  let gcx = Math.floor(gx), gcy = Math.floor(gy);
  if (!map.inside(gcx, gcy)) return [];
  if (map.lineClear(sx, sy, gx, gy)) return [{ x: gx, y: gy }];
  if (map.isSolid(gcx, gcy)) {
    // retarget to the nearest free cell around the goal
    let best = -1, bd = 1e9;
    for (let r = 1; r < 6 && best < 0; r++) for (let y = gcy - r; y <= gcy + r; y++) for (let x = gcx - r; x <= gcx + r; x++) {
      if (!map.isSolid(x, y)) { const d = (x - gcx) ** 2 + (y - gcy) ** 2; if (d < bd) { bd = d; best = y * w + x; } }
    }
    if (best < 0) return [];
    gcx = best % w; gcy = Math.floor(best / w); gx = gcx + 0.5; gy = gcy + 0.5;
  }
  const n = w * h, start = scy * w + scx, goal = gcy * w + gcx;
  const g = new Float32Array(n).fill(Infinity), came = new Int32Array(n).fill(-1), closed = new Uint8Array(n);
  const heap = new MinHeap();
  g[start] = 0; heap.push(start, heur(scx, scy, gcx, gcy));
  let found = false, expanded = 0;
  while (heap.size) {
    const cur = heap.pop();
    if (cur === goal) { found = true; break; }
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (++expanded > maxNodes) break;
    const cx = cur % w, cy = (cur - cx) / w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy;
      if (!map.inside(nx, ny)) continue;
      const ni = ny * w + nx;
      if (closed[ni] || !map.canStep(cx, cy, nx, ny)) continue;
      const cost = g[cur] + (dx && dy ? 1.41421356 : 1) + (map.terrain[ni] === 4 ? 0.6 : 0);
      if (cost < g[ni]) { g[ni] = cost; came[ni] = cur; heap.push(ni, cost + heur(nx, ny, gcx, gcy)); }
    }
  }
  if (!found) return [];
  const cells: number[] = [];
  for (let c = goal; c !== -1; c = came[c]) cells.push(c);
  cells.reverse();
  const pts = cells.map((c) => ({ x: (c % w) + 0.5, y: Math.floor(c / w) + 0.5 }));
  pts[pts.length - 1] = { x: gx, y: gy };
  // string pulling
  const out: { x: number; y: number }[] = [];
  let ax = sx, ay = sy, i = 0;
  while (i < pts.length - 1) {
    let j = pts.length - 1;
    while (j > i + 1 && !map.lineClear(ax, ay, pts[j].x, pts[j].y)) j--;
    out.push(pts[j]); ax = pts[j].x; ay = pts[j].y; i = j;
  }
  if (!out.length) out.push(pts[pts.length - 1]);
  return out;
}

function heur(ax: number, ay: number, bx: number, by: number) {
  const dx = Math.abs(ax - bx), dy = Math.abs(ay - by);
  return dx + dy + (1.41421356 - 2) * Math.min(dx, dy);
}

class MinHeap {
  private ids: number[] = []; private keys: number[] = [];
  get size() { return this.ids.length; }
  push(id: number, k: number) {
    const ids = this.ids, keys = this.keys; let i = ids.length; ids.push(id); keys.push(k);
    while (i > 0) { const p = (i - 1) >> 1; if (keys[p] <= k) break; ids[i] = ids[p]; keys[i] = keys[p]; i = p; }
    ids[i] = id; keys[i] = k;
  }
  pop(): number {
    const ids = this.ids, keys = this.keys, top = ids[0], lastId = ids.pop()!, lastK = keys.pop()!;
    if (ids.length) {
      let i = 0; const n = ids.length;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && keys[c + 1] < keys[c]) c++; if (keys[c] >= lastK) break; ids[i] = ids[c]; keys[i] = keys[c]; i = c; }
      ids[i] = lastId; keys[i] = lastK;
    }
    return top;
  }
}
