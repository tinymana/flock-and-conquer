import type { World } from './world';

const circles = new Map<number, number[]>();
function circle(r: number): number[] {
  const k = Math.round(r * 2) / 2;
  let c = circles.get(k);
  if (!c) { c = []; const R = Math.ceil(k); for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (x * x + y * y <= k * k) c.push(x, y); circles.set(k, c); }
  return c;
}

/** Per-player visibility: 0 unexplored, 1 explored (remembered terrain), 2 currently visible. */
export function fogSystem(w: World) {
  const map = w.map, W = map.w, H = map.h;
  for (const p of w.players) {
    const f = p.fog;
    for (let i = 0; i < f.length; i++) if (f[i] === 2) f[i] = 1;
  }
  for (const e of w.entities) {
    if (!e.alive || e.owner < 0) continue;
    const sight = e.kind === 'sheep' ? 2.5 : e.sight;
    if (sight <= 0) continue;
    const f = w.players[e.owner]?.fog; if (!f) continue;
    const c = circle(sight), cx = Math.floor(e.x), cy = Math.floor(e.y);
    for (let i = 0; i < c.length; i += 2) { const x = cx + c[i], y = cy + c[i + 1]; if (x >= 0 && y >= 0 && x < W && y < H) f[y * W + x] = 2; }
  }
}

export function visibleTo(w: World, pid: number, x: number, y: number) {
  if (w.mode !== 'skirmish' || !w.balance.fog.enabled) return true;
  return w.players[pid]?.fog[w.map.cellAt(x, y)] === 2;
}
