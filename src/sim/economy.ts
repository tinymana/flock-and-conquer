import type { World } from './world';
import type { Entity } from './types';
import { T, E } from './map';
import { hyp } from './vec';

const GRASS_EVERY = 15; // ticks between grass updates

/**
 * Grass is renewable but exhaustible. It regrows toward 1 in proportion to soil fertility (and
 * irrigation); cells grazed while nearly bare lose fertility (overgrazing) and only recover when
 * rested. Rotation between pastures is therefore rewarded.
 */
export function grassSystem(w: World) {
  if (w.tick % GRASS_EVERY !== 0) return;
  const G = w.balance.grass, map = w.map, dt = w.dt * GRASS_EVERY;
  const n = map.w * map.h;
  for (let i = 0; i < n; i++) {
    const t = map.terrain[i];
    if (t !== T.GRASS && t !== T.MUD && t !== T.DIRT) { map.grazed[i] = 0; continue; }
    const z = map.zoneOf[i];
    const irr = z >= 0 ? map.zones[z].irrigation : 1;
    const fert = map.fertility[i];
    const cap = t === T.GRASS ? 1 : t === T.MUD ? 0.35 : 0.25;
    let g = map.grass[i];
    g += G.regen * fert * irr * (cap - g) * dt;
    if (map.grazed[i] && g < G.overgrazeThreshold) map.fertility[i] = Math.max(map.baseFertility[i] * G.minFertilityFraction, fert - G.degradeRate * dt);
    else if (g > 0.55 && fert < map.baseFertility[i]) map.fertility[i] = Math.min(map.baseFertility[i], fert + G.recoverRate * dt);
    map.grass[i] = g < 0 ? 0 : g;
    map.grazed[i] = 0;
  }
}

/** Shearing, wool market, branding sheep in pens/corrals, flock counts. */
export function economySystem(w: World) {
  const EC = w.balance.economy, dt = w.dt;

  for (const b of w.entities) {
    if (!b.alive || b.kind !== 'building' || b.owner < 0 || !b.bld?.def) continue;
    const def = b.bld.def;
    // shearing
    if (def.shearRadius) {
      b.bld.shearCooldown -= dt;
      if (b.bld.shearCooldown <= 0) {
        let best: Entity | null = null;
        w.sheepHash.query(b.x, b.y, def.shearRadius + b.r, (id) => {
          const s = w.byId.get(id)!;
          if (s.owner !== b.owner || s.sheep!.wool < 0.5 || s.sheep!.panic > 0.5) return;
          if (hyp(s.x - b.x, s.y - b.y) > def.shearRadius! + b.r) return;
          if (!best || s.sheep!.wool > best.sheep!.wool) best = s;
        });
        if (best) {
          const s = best as Entity, p = w.players[b.owner];
          const amount = s.sheep!.wool * EC.woolPerFleece;
          p.wool += amount; p.stats.shorn++; p.stats.woolEarned += amount;
          s.sheep!.wool = 0; s.sheep!.shearing = 1.2;
          b.bld.shearCooldown = def.shearTime!;
        } else b.bld.shearCooldown = 0.5;
      }
    }
    // branding: sheep driven into your pen or HQ corral become yours (rustling if they were a rival's)
    if (def.captures && w.tick % 5 === 0) {
      const p = w.players[b.owner];
      const reach = def.id === 'ranch_hq' ? b.r + 2.2 : b.r + 0.2;
      w.sheepHash.query(b.x, b.y, reach + 1, (id) => {
        const s = w.byId.get(id)!;
        if (!s.alive || s.owner === b.owner) return;
        const inside = def.id === 'ranch_hq' ? hyp(s.x - b.x, s.y - b.y) < reach : Math.abs(s.x - b.x) < b.r && Math.abs(s.y - b.y) < b.r;
        if (!inside) return;
        if (p.sheepCount >= p.sheepCapacity) { if (w.tick % 150 === 0) w.emit('info', 'Flock capacity reached — build a Sheep Pen.', b.owner); return; }
        const prev = s.owner;
        s.owner = b.owner; p.sheepCount++;
        if (prev >= 0) { w.players[prev].sheepCount--; w.players[prev].stats.lost++; p.stats.rustled++; w.emit('alert', 'The sheep have breached containment! A rival is rustling our flock.', prev, s.x, s.y); w.emit('announce', 'Rival sheep rustled.', b.owner, s.x, s.y); }
        else { p.stats.captured++; if (p.stats.captured % 5 === 1) w.emit('announce', 'Flock secured.', b.owner, s.x, s.y); }
      });
    }
  }

  // wool market: a mean-reverting random walk, and a steady sale of the stockpile
  if (w.tick % w.balance.sim.hz === 0) {
    w.market += w.rng.range(-0.035, 0.035) + (1 - w.market) * 0.03;
    w.market = Math.max(1 - EC.marketSwing, Math.min(1 + EC.marketSwing, w.market));
    for (const p of w.players) {
      const sell = p.wool * EC.sellFraction;
      if (sell > 0.01) { p.wool -= sell; p.woolSold += sell; p.cash += sell * EC.woolPrice * w.market; }
    }
  }

  if (w.tick % 15 === 0) for (const p of w.players) { let n = 0; for (const e of w.entities) if (e.alive && e.kind === 'sheep' && e.owner === p.id) n++; p.sheepCount = n; }

  // shorn sheep timer (visual)
  for (const s of w.entities) if (s.kind === 'sheep' && s.sheep!.shearing > 0) s.sheep!.shearing -= dt;
}

// ------------------------------------------------------------------ construction (C&C sidebar)

export function itemInfo(w: World, item: string): { kind: 'structure' | 'unit'; cost: number; time: number; requires?: string; name: string } | null {
  const B = w.balance;
  if (B.buildings[item]) return { kind: 'structure', cost: B.buildings[item].cost, time: B.buildings[item].buildTime, requires: B.buildings[item].requires, name: B.buildings[item].name };
  const u = B.dogTypes[item] ?? B.humanTypes[item] ?? B.vehicleTypes[item];
  if (u) return { kind: 'unit', cost: u.cost, time: u.buildTime, requires: u.requires, name: u.name };
  return null;
}

export function hasBuilding(w: World, pid: number, type: string) {
  return w.entities.some((e) => e.alive && e.kind === 'building' && e.owner === pid && e.type === type);
}

export function canBuild(w: World, pid: number, item: string): string | null {
  const info = itemInfo(w, item), p = w.players[pid];
  if (!info || !p || item === 'ranch_hq') return 'Unavailable';
  if (info.requires && !hasBuilding(w, pid, info.requires)) return `Requires ${w.balance.buildings[info.requires]?.name ?? info.requires}`;
  const job = info.kind === 'structure' ? p.structureJob : p.unitJob;
  if (job) return 'Busy';
  if (p.cash < info.cost) return 'Insufficient funds';
  return null;
}

export function applyBuild(w: World, pid: number, item: string) {
  if (canBuild(w, pid, item)) return;
  const info = itemInfo(w, item)!, p = w.players[pid];
  p.cash -= info.cost;
  const job = { item, kind: info.kind, progress: 0, total: info.time, ready: false };
  if (info.kind === 'structure') p.structureJob = job; else p.unitJob = job;
}

export function applyCancel(w: World, pid: number, kind: 'structure' | 'unit') {
  const p = w.players[pid]; if (!p) return;
  const job = kind === 'structure' ? p.structureJob : p.unitJob;
  if (!job) return;
  p.cash += itemInfo(w, job.item)!.cost;
  if (kind === 'structure') p.structureJob = null; else p.unitJob = null;
}

export function constructionSystem(w: World) {
  for (const p of w.players) {
    const s = p.structureJob;
    if (s && !s.ready) { s.progress += w.dt; if (s.progress >= s.total) { s.ready = true; w.emit('announce', 'Construction complete.', p.id); } }
    const u = p.unitJob;
    if (u) {
      u.progress += w.dt;
      if (u.progress >= u.total) { spawnUnit(w, p.id, u.item); p.unitJob = null; }
    }
  }
}

function spawnUnit(w: World, pid: number, item: string) {
  const B = w.balance;
  const from = B.dogTypes[item]?.requires === 'kennel' ? 'kennel' : B.vehicleTypes[item] ? 'garage' : 'ranch_hq';
  let src = w.entities.find((e) => e.alive && e.owner === pid && e.type === from) ?? w.byId.get(w.players[pid].hqId);
  if (!src) return;
  // exit on the side of the building facing the map centre
  const cx = w.map.w / 2, cy = w.map.h / 2;
  const dx = cx - src.x, dy = cy - src.y, d = hyp(dx, dy) || 1;
  let x = src.x + (dx / d) * (src.r + 1), y = src.y + (dy / d) * (src.r + 1);
  if (w.map.isSolid(Math.floor(x), Math.floor(y))) { x = src.x + src.r + 0.8; y = src.y + src.r + 0.8; }
  let e: Entity;
  if (B.dogTypes[item]) { e = w.addDog(item, pid, x, y); w.emit('announce', 'Sheepdog awaiting orders.', pid, x, y); if (item === 'guardian') e.orders = [{ type: 'guard' }]; }
  else if (B.humanTypes[item]) { e = w.addHuman(item, pid, x, y); w.emit('announce', `${B.humanTypes[item].name} reporting for duty.`, pid, x, y); }
  else { e = w.addVehicle(item, pid, x, y); w.emit('announce', `${B.vehicleTypes[item].name} ready.`, pid, x, y); }
}

/** Placement rules. Returns null if OK, else the reason. (cx, cy) = footprint top-left cell. */
export function placementError(w: World, pid: number, item: string, cx: number, cy: number): string | null {
  const def = w.balance.buildings[item], map = w.map, p = w.players[pid];
  if (!def) return 'Unknown structure';
  const s = def.size;
  for (let y = cy; y < cy + s; y++) for (let x = cx; x < cx + s; x++) {
    if (!map.inside(x, y)) return 'Off the map';
    const t = map.terrain[map.idx(x, y)];
    if (map.isSolid(x, y) || t === T.BRIDGE || t === T.WATER) return 'Blocked';
    if (w.balance.fog.enabled && p.fog[map.idx(x, y)] === 0) return 'Unexplored';
  }
  // no animals or units standing on a solid footprint
  if (def.solid) {
    let blocked = false;
    const check = (id: number) => { const e = w.byId.get(id)!; if (e.alive && e.x > cx - 0.2 && e.x < cx + s + 0.2 && e.y > cy - 0.2 && e.y < cy + s + 0.2) blocked = true; };
    w.sheepHash.query(cx + s / 2, cy + s / 2, s, check); w.agentHash.query(cx + s / 2, cy + s / 2, s, check);
    if (blocked) return 'Something is standing there';
  }
  const zid = map.zoneOf[map.idx(cx, cy)];
  const zone = zid >= 0 ? map.zones[zid] : null;
  if (def.claimsZone) {
    if (!zone) return 'Outposts must stand in a grazing zone';
    if (zone.owner >= 0 && zone.owner !== pid) return 'Enemy territory — neutralise it first';
    if (w.entities.some((e) => e.alive && e.type === item && e.owner === pid && e.bld?.zone === zid)) return 'You already have an outpost here';
    return null;
  }
  if (def.irrigation && (!zone || zone.owner !== pid)) return 'Irrigation needs a zone you own';
  if (inOwnTerritory(w, pid, cx + s / 2, cy + s / 2)) return null;
  return 'Too far from your ranch or territory';
}

export function inOwnTerritory(w: World, pid: number, x: number, y: number) {
  const zone = w.map.zoneAt(x, y);
  if (zone && zone.owner === pid) return true;
  const R = w.balance.economy.baseBuildRadius;
  return w.entities.some((e) => e.alive && e.kind === 'building' && e.owner === pid && e.bld?.def && !e.bld.def.claimsZone && hyp(e.x - x, e.y - y) < R + e.r);
}

export function applyPlace(w: World, pid: number, item: string, x: number, y: number) {
  const p = w.players[pid];
  if (!p?.structureJob?.ready || p.structureJob.item !== item) return;
  const s = w.balance.buildings[item].size;
  const cx = Math.floor(x - s / 2 + 0.5), cy = Math.floor(y - s / 2 + 0.5);
  if (placementError(w, pid, item, cx, cy)) return;
  const b = w.addBuilding(item, pid, cx, cy);
  p.structureJob = null;
  const def = b.bld!.def!;
  if (def.irrigation && b.bld!.zone >= 0) w.map.zones[b.bld!.zone].irrigation = Math.max(w.map.zones[b.bld!.zone].irrigation, def.irrigation);
  if (def.claimsZone) w.emit('info', 'Outpost established. Hold the zone to claim it.', pid, b.x, b.y);
}

function edgeOk(w: World, pid: number, g: { kind: 'v' | 'h'; x: number; y: number }) {
  const m = w.map;
  if (g.kind === 'v') { if (g.x <= 0 || g.x >= m.w || g.y < 0 || g.y >= m.h) return false; if (m.vEdge[g.y * (m.w + 1) + g.x] !== E.NONE) return false; }
  else { if (g.y <= 0 || g.y >= m.h || g.x < 0 || g.x >= m.w) return false; if (m.hEdge[g.y * m.w + g.x] !== E.NONE) return false; }
  const mx = g.kind === 'v' ? g.x : g.x + 0.5, my = g.kind === 'v' ? g.y + 0.5 : g.y;
  if (w.balance.fog.enabled && w.players[pid].fog[m.cellAt(mx, my)] === 0) return false;
  return inOwnTerritory(w, pid, mx, my);
}

export function applyFence(w: World, pid: number, edges: { kind: 'v' | 'h'; x: number; y: number }[]) {
  const p = w.players[pid], cost = w.balance.fence.costPerEdge;
  let placed = 0;
  for (const g of edges) {
    if (p.cash < cost) break;
    if (!edgeOk(w, pid, g)) continue;
    w.map.setEdge(g.kind, g.x, g.y, E.FENCE, pid, w.balance.fence.hp);
    p.cash -= cost; placed++;
  }
  if (placed) w.emit('info', `${placed} fence panel${placed > 1 ? 's' : ''} built.`, pid);
}

export function applyMakeGate(w: World, pid: number, g: { kind: 'v' | 'h'; x: number; y: number }) {
  const m = w.map, p = w.players[pid];
  const i = g.kind === 'v' ? g.y * (m.w + 1) + g.x : g.y * m.w + g.x;
  const state = g.kind === 'v' ? m.vEdge[i] : m.hEdge[i];
  const owner = g.kind === 'v' ? m.vOwner[i] : m.hOwner[i];
  if (state !== E.FENCE || owner !== pid || p.cash < w.balance.fence.gateCost) return;
  p.cash -= w.balance.fence.gateCost;
  w.addGate([g], pid, false);
}
