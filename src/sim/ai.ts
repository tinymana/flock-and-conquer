import type { World } from './world';
import type { Entity, Player } from './types';
import type { Zone } from './map';
import { canBuild, placementError, hasBuilding } from './economy';
import { visibleTo } from './fog';
import { hyp } from './vec';

/**
 * Rival rancher AI (brief §18). It plays by the player's rules: it submits the same commands,
 * pays the same prices, sees only through its own fog of war, and gets no hidden bonuses.
 * Personality weights shift priorities: 'expansionist' grabs zones and rustles, 'economist'
 * builds wool infrastructure first, 'defensive' holds what it has with guardians.
 */
interface AIState { next: number; noOutpostUntil: number; tasks: Map<number, { kind: string; until: number; zone?: number }> }
const states = new WeakMap<World, Map<number, AIState>>();

export function aiSystem(w: World) {
  let m = states.get(w);
  if (!m) { m = new Map(); states.set(w, m); }
  for (const p of w.players) {
    if (!p.isAI || p.defeated) continue;
    let st = m.get(p.id);
    if (!st) { st = { next: 2 + p.id * 0.37, noOutpostUntil: 0, tasks: new Map() }; m.set(p.id, st); }
    if (w.time < st.next) continue;
    st.next = w.time + w.balance.ai.thinkInterval;
    think(w, p, st);
  }
}

function mine(w: World, p: Player, kind: Entity['kind'], type?: string) {
  return w.entities.filter((e) => e.alive && e.owner === p.id && e.kind === kind && (!type || e.type === type));
}

function think(w: World, p: Player, st: AIState) {
  const hq = w.byId.get(p.hqId);
  if (!hq) return;
  const zones = w.map.zones;
  const pers = p.personality;
  const dogs = mine(w, p, 'dog');
  const herders = dogs.filter((d) => d.type !== 'guardian');
  const guardians = dogs.filter((d) => d.type === 'guardian');
  const farmhands = mine(w, p, 'human', 'farmhand');
  const outposts = mine(w, p, 'building', 'outpost');

  // ------------------------------------------------ placement of a finished structure
  if (p.structureJob?.ready) {
    const item = p.structureJob.item;
    const spot = item === 'outpost' ? outpostSpot(w, p) : nearBase(w, p, hq, item);
    if (spot) w.submit({ t: 'place', player: p.id, item, x: spot.x, y: spot.y });
    else if (item === 'outpost') scout(w, p, st);
    else w.submit({ t: 'cancel', player: p.id, kind: 'structure' });
  }

  // ------------------------------------------------ what to build
  if (!p.structureJob) {
    const claimable = w.time < st.noOutpostUntil ? [] : zones.filter((z) => z.owner < 0 && !outposts.some((o) => o.bld!.zone === z.id));
    const wants: string[] = [];
    if (!hasBuilding(w, p.id, 'shearing_shed') && pers !== 'expansionist') wants.push('shearing_shed');
    if (claimable.length && outposts.length < 1) wants.push('outpost');
    if (!hasBuilding(w, p.id, 'shearing_shed')) wants.push('shearing_shed');
    if (claimable.length && outposts.length < 2) wants.push('outpost');
    if (!hasBuilding(w, p.id, 'kennel')) wants.push('kennel');
    if (p.sheepCount >= p.sheepCapacity - 4) wants.push('sheep_pen');
    if (claimable.length) wants.push('outpost');
    if (!hasBuilding(w, p.id, 'watchtower') && w.time > 300) wants.push('watchtower');
    const ownZones = zones.filter((z) => z.owner === p.id && z.irrigation <= 1);
    if (ownZones.length > 1 && p.cash > 900 && pers !== 'expansionist') wants.push('irrigation_pump');
    for (const item of wants) if (!canBuild(w, p.id, item)) { w.submit({ t: 'build', player: p.id, item }); break; }
  }
  if (!p.unitJob) {
    const want: string[] = [];
    if (herders.length < 2) want.push('collie');
    if (farmhands.length < 1) want.push('farmhand');
    if (hasBuilding(w, p.id, 'kennel') && guardians.length < (pers === 'defensive' ? 2 : 1) && w.time > 180) want.push('guardian');
    if (herders.length < w.balance.ai.maxDogs) want.push(hasBuilding(w, p.id, 'kennel') && pers === 'expansionist' ? 'kelpie' : 'collie');
    // keep a reserve for structures once the first herding dog is in place
    const reserve = herders.length < 1 ? 0 : p.structureJob ? 150 : 400;
    for (const item of want) if (!canBuild(w, p.id, item) && p.cash - (w.balance.dogTypes[item]?.cost ?? w.balance.humanTypes[item]?.cost ?? 0) >= reserve) { w.submit({ t: 'build', player: p.id, item }); break; }
  }

  // ------------------------------------------------ dog tasks
  const home = captureSpot(w, p, hq);
  for (const d of herders) {
    const task = st.tasks.get(d.id);
    const idle = d.orders.length === 0 || (d.orders.length === 1 && (d.orders[0].type === 'hold' || d.orders[0].type === 'lieDown'));
    if (task && !idle && w.time < task.until) continue;
    st.tasks.delete(d.id);

    // 1. defend a contested own zone
    const contested = zones.find((z) => z.owner === p.id && z.contested);
    if (contested && !herders.some((o) => st.tasks.get(o.id)?.kind === 'defend' && st.tasks.get(o.id)?.zone === contested.id)) {
      w.submit({ t: 'order', player: p.id, units: [d.id], order: { type: 'move', x: contested.cx, y: contested.cy }, queue: false });
      st.tasks.set(d.id, { kind: 'defend', until: w.time + 25, zone: contested.id }); continue;
    }
    // 2. fetch a flock that isn't ours (neutral first; rivals' if aggressive) and bring it home
    const target = pickFlock(w, p, d, pers === 'expansionist' || w.time > 420);
    if (target) {
      const [bx, by] = behind(target, home, 3 + target.r);
      w.submit({ t: 'order', player: p.id, units: [d.id], order: { type: 'move', x: bx, y: by }, queue: false });
      w.submit({ t: 'order', player: p.id, units: [d.id], order: { type: 'gather', x: home.x, y: home.y }, queue: true });
      st.tasks.set(d.id, { kind: 'fetch', until: w.time + 70 }); continue;
    }
    // 3. move own sheep off bare ground into the best pasture we own
    const best = bestOwnPasture(w, p);
    const flock = w.clusters.filter((c) => c.members.some((id) => w.byId.get(id)?.owner === p.id)).sort((a, b) => b.n - a.n)[0];
    if (best && flock && grassUnder(w, flock) < 0.3 && hyp(flock.x - best.cx, flock.y - best.cy) > 6) {
      const [bx, by] = behind(flock, { x: best.cx, y: best.cy }, 3 + flock.r);
      w.submit({ t: 'order', player: p.id, units: [d.id], order: { type: 'move', x: bx, y: by }, queue: false });
      w.submit({ t: 'order', player: p.id, units: [d.id], order: { type: 'drive', x: best.cx, y: best.cy }, queue: true });
      st.tasks.set(d.id, { kind: 'rotate', until: w.time + 60 }); continue;
    }
    // 4. stand in a zone we're claiming (speeds the claim, blocks rivals)
    const claiming = zones.find((z) => z.owner < 0 && outposts.some((o) => o.bld!.zone === z.id));
    if (claiming) { w.submit({ t: 'order', player: p.id, units: [d.id], order: { type: 'move', x: claiming.cx + 1, y: claiming.cy + 1 }, queue: false }); st.tasks.set(d.id, { kind: 'claim', until: w.time + 30 }); }
  }
  // guardians stay with the biggest own flock
  for (const g of guardians) if (g.orders[0]?.type !== 'guard') w.submit({ t: 'order', player: p.id, units: [g.id], order: { type: 'guard' }, queue: false });

  // ------------------------------------------------ farmhands sabotage visible, undefended enemy outposts
  for (const f of farmhands) {
    if (f.orders.length) continue;
    const enemyOutpost = w.entities.find((e) => e.alive && e.kind === 'building' && e.owner >= 0 && e.owner !== p.id && e.type === 'outpost' && visibleTo(w, p.id, e.x, e.y) && hyp(e.x - hq.x, e.y - hq.y) < 55);
    if (enemyOutpost && (pers !== 'economist' || w.time > 600)) w.submit({ t: 'order', player: p.id, units: [f.id], order: { type: 'sabotage', targetId: enemyOutpost.id, x: enemyOutpost.x, y: enemyOutpost.y }, queue: false });
  }
}

/** Send a farmhand (or a dog) to look at the most valuable unexplored neutral zone. */
function scout(w: World, p: Player, st: AIState) {
  const hq = w.byId.get(p.hqId)!;
  const z = w.map.zones.filter((z) => z.owner < 0 && p.fog[w.map.cellAt(z.cx, z.cy)] === 0)
    .sort((a, b) => hyp(a.cx - hq.x, a.cy - hq.y) - a.value * 4 - (hyp(b.cx - hq.x, b.cy - hq.y) - b.value * 4))[0];
  if (!z) { w.submit({ t: 'cancel', player: p.id, kind: 'structure' }); st.noOutpostUntil = w.time + 45; return; }
  const scouts = w.entities.filter((e) => e.alive && e.owner === p.id && (e.type === 'farmhand' || e.type === 'atv'));
  const u = scouts.find((e) => !e.orders.length) ?? w.entities.find((e) => e.alive && e.owner === p.id && e.kind === 'dog' && e.type !== 'guardian' && !st.tasks.has(e.id));
  if (!u) return;
  w.submit({ t: 'order', player: p.id, units: [u.id], order: { type: 'move', x: z.cx, y: z.cy }, queue: false });
  if (u.kind === 'dog') st.tasks.set(u.id, { kind: 'scout', until: w.time + 40 });
}

function behind(c: { x: number; y: number }, to: { x: number; y: number }, dist: number): [number, number] {
  const dx = c.x - to.x, dy = c.y - to.y, d = hyp(dx, dy) || 1;
  return [c.x + (dx / d) * dist, c.y + (dy / d) * dist];
}

function grassUnder(w: World, c: { members: number[] }) {
  let g = 0; for (const id of c.members) { const s = w.byId.get(id)!; g += w.map.grass[w.map.cellAt(s.x, s.y)]; } return g / c.members.length;
}

function bestOwnPasture(w: World, p: Player): Zone | null {
  let best: Zone | null = null, bg = -1;
  for (const z of w.map.zones) {
    if (z.owner !== p.id) continue;
    let g = 0; for (let i = 0; i < z.cells.length; i += 3) g += w.map.grass[z.cells[i]];
    g /= Math.ceil(z.cells.length / 3);
    if (g > bg) { bg = g; best = z; }
  }
  return best;
}

function pickFlock(w: World, p: Player, d: Entity, includeRivals: boolean) {
  let best = null as (typeof w.clusters)[number] | null, bs = Infinity;
  for (const c of w.clusters) {
    if (!visibleTo(w, p.id, c.x, c.y)) continue;
    let neutral = 0, rival = 0;
    for (const id of c.members) { const o = w.byId.get(id)!.owner; if (o < 0) neutral++; else if (o !== p.id) rival++; }
    const worth = neutral + (includeRivals ? rival : 0);
    if (worth < Math.max(2, c.n * 0.5)) continue;
    const z = w.map.zoneAt(c.x, c.y);
    if (z && z.owner >= 0 && z.owner !== p.id && !includeRivals) continue;
    const s = hyp(c.x - d.x, c.y - d.y) - worth * 1.5;
    if (s < bs) { bs = s; best = c; }
  }
  return best;
}

function captureSpot(w: World, p: Player, hq: Entity) {
  const pen = w.entities.find((e) => e.alive && e.owner === p.id && e.type === 'sheep_pen');
  if (pen) return { x: pen.x, y: pen.y };
  const dx = w.map.w / 2 - hq.x, dy = w.map.h / 2 - hq.y, d = hyp(dx, dy) || 1;
  return { x: hq.x + (dx / d) * (hq.r + 1.6), y: hq.y + (dy / d) * (hq.r + 1.6) };
}

function outpostSpot(w: World, p: Player) {
  const outposts = w.entities.filter((e) => e.alive && e.owner === p.id && e.type === 'outpost');
  const hq = w.byId.get(p.hqId)!;
  const zones = w.map.zones.filter((z) => z.owner < 0 && p.fog[w.map.cellAt(z.cx, z.cy)] > 0 && !outposts.some((o) => o.bld!.zone === z.id))
    .sort((a, b) => (hyp(a.cx - hq.x, a.cy - hq.y) - a.value * 4) - (hyp(b.cx - hq.x, b.cy - hq.y) - b.value * 4));
  for (const z of zones) {
    for (let r = 0; r < 5; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const cx = Math.floor(z.cx) + dx, cy = Math.floor(z.cy) + dy;
      if (!placementError(w, p.id, 'outpost', cx, cy)) return { x: cx + 0.5, y: cy + 0.5 };
    }
  }
  return null;
}

function nearBase(w: World, p: Player, hq: Entity, item: string) {
  const s = w.balance.buildings[item].size;
  const dx = w.map.w / 2 - hq.x, dy = w.map.h / 2 - hq.y, d = hyp(dx, dy) || 1;
  const ux = dx / d, uy = dy / d;
  // try a ring of candidate spots, preferring the side facing the map centre, avoiding the corral
  for (let r = 4; r < 9; r++) for (let k = 0; k < 16; k++) {
    const t = (k / 16) * 2 - 1;
    const px = hq.x + (ux * 0.3 + -uy * t) * r, py = hq.y + (uy * 0.3 + ux * t) * r;
    const cx = Math.floor(px - s / 2 + 0.5), cy = Math.floor(py - s / 2 + 0.5);
    if (hyp(px - (hq.x + ux * 3.2), py - (hq.y + uy * 3.2)) < 2.5) continue;
    if (!placementError(w, p.id, item, cx, cy)) return { x: cx + s / 2, y: cy + s / 2 };
  }
  return null;
}
