import { GameMap, T, Zone } from './map';
import { Rng } from './rng';
import { World } from './world';
import { newMission } from './mission';
import type { Player } from './types';
import type { DeepPartial, Balance } from '../config/balance';

/** Smooth value noise in [0,1] from a seeded lattice (deterministic, no trig). */
function noiseField(w: number, h: number, scale: number, rng: Rng): Float32Array {
  const gw = Math.ceil(w / scale) + 2, gh = Math.ceil(h / scale) + 2;
  const lattice = new Float32Array(gw * gh).map(() => rng.next());
  const out = new Float32Array(w * h);
  const s = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = x / scale, fy = y / scale, ix = Math.floor(fx), iy = Math.floor(fy), tx = s(fx - ix), ty = s(fy - iy);
    const a = lattice[iy * gw + ix], b = lattice[iy * gw + ix + 1], c = lattice[(iy + 1) * gw + ix], d = lattice[(iy + 1) * gw + ix + 1];
    out[y * w + x] = a + (b - a) * tx + (c - a + (a - b + d - c) * tx) * ty;
  }
  return out;
}

function baseTerrain(map: GameMap, rng: Rng, fertMin: number, fertMax: number) {
  const n1 = noiseField(map.w, map.h, 9, rng), n2 = noiseField(map.w, map.h, 3.5, rng);
  for (let i = 0; i < map.w * map.h; i++) {
    const f = fertMin + (fertMax - fertMin) * (n1[i] * 0.75 + n2[i] * 0.25);
    map.baseFertility[i] = map.fertility[i] = f;
    map.terrain[i] = T.GRASS;
    map.grass[i] = Math.min(1, 0.45 + f * 0.5 + (n2[i] - 0.5) * 0.2);
  }
  return n1;
}

function makePlayer(w: World, id: number, name: string, faction: string, color: number, isAI: boolean, personality = 'balanced'): Player {
  return {
    id, name, faction, color, isAI, personality, cash: w.balance.economy.startCash, wool: 0, woolSold: 0,
    structureJob: null, unitJob: null, hqId: 0, fog: new Uint8Array(w.map.w * w.map.h), sheepCapacity: 0, sheepCount: 0,
    stats: { captured: 0, lost: 0, rustled: 0, shorn: 0, woolEarned: 0, zonesTaken: 0 }, defeated: false,
  };
}

// ======================================================================= Phase 1: herding trial

export const HERD = { w: 44, h: 44, pen: { x0: 30, y0: 7, x1: 37, y1: 13 }, gate: [{ kind: 'v' as const, x: 30, y: 9 }, { kind: 'v' as const, x: 30, y: 10 }] };

/**
 * One pasture: a fenced pen with a two-panel gate, 25 sheep in loose groups across a field with a
 * stream, a footbridge, trees and boulders. One Border Collie, one shepherd. Herd them all in.
 */
export function createHerdingWorld(seed: number | string = 'trial-1', balance?: DeepPartial<Balance>): World {
  const w = new World({ seed, mode: 'herding', balance });
  const map = new GameMap(HERD.w, HERD.h);
  w.setMap(map);
  const rng = new Rng(`${seed}:map`);
  baseTerrain(map, rng, 0.55, 1.1);

  // stream down the left side with a footbridge
  let sx = 7.5;
  for (let y = 0; y < map.h; y++) {
    sx += (rng.next() - 0.5) * 0.9; sx = Math.max(4, Math.min(11, sx));
    for (let x = Math.floor(sx) - 1; x <= Math.floor(sx); x++) { const i = map.idx(x, y); map.terrain[i] = y === 27 || y === 28 ? T.BRIDGE : T.WATER; map.grass[i] = 0; }
    for (const x of [Math.floor(sx) - 2, Math.floor(sx) + 1]) { const i = map.idx(x, y); if (map.terrain[i] === T.GRASS && rng.chance(0.5)) map.terrain[i] = T.MUD; }
  }
  // dirt track from the bridge to the pen gate
  for (let t = 0; t <= 1; t += 0.01) {
    const x = Math.floor(9 + (29 - 9) * t + (Math.abs(((t * 3) % 2) - 1) * 3 - 1.5)), y = Math.floor(27.5 + (9.5 - 27.5) * t);
    for (const [dx, dy] of [[0, 0], [1, 0]]) { const i = map.idx(x + dx, y + dy); if (map.terrain[i] === T.GRASS) { map.terrain[i] = T.DIRT; map.grass[i] = 0.1; } }
  }
  // trees along the edges and a copse, boulders
  for (let i = 0; i < 90; i++) {
    const edge = rng.int(0, 3), t = rng.int(0, map.w - 1), d = rng.int(0, 2);
    const x = edge === 0 ? t : edge === 1 ? map.w - 1 - d : edge === 2 ? t : d;
    const y = edge === 0 ? d : edge === 1 ? t : edge === 2 ? map.h - 1 - d : t;
    const k = map.idx(x, y); if (map.terrain[k] === T.GRASS) map.terrain[k] = T.TREE;
  }
  for (const [cx, cy, n] of [[20, 34, 7], [24, 18, 4], [38, 30, 5]] as const) for (let i = 0; i < n; i++) {
    const x = cx + rng.int(-2, 2), y = cy + rng.int(-2, 2), k = map.idx(x, y); if (map.terrain[k] === T.GRASS) map.terrain[k] = i % 3 === 0 ? T.ROCK : T.TREE;
  }
  // the pen: lush grass inside, clear ground around it
  const P = HERD.pen;
  for (let y = P.y0 - 2; y < P.y1 + 2; y++) for (let x = P.x0 - 3; x < P.x1 + 2; x++) { const k = map.idx(x, y); if (map.terrain[k] === T.TREE || map.terrain[k] === T.ROCK) map.terrain[k] = T.GRASS; }
  map.fenceRect(P.x0, P.y0, P.x1, P.y1, 0, 999);
  // a well beside the track: scenery, solid, and somewhere thirsty sheep drink
  map.terrain[map.idx(24, 4)] = T.ROCK; map.decor.push({ x: 24, y: 4, sprite: 'well' });
  map.computeWaterPoints();
  map.waterPoints.push({ x: 25.4, y: 4.5 }, { x: 24.5, y: 5.4 });

  w.players = [makePlayer(w, 0, 'You', 'highland', 0x3d7bff, false)];
  const gate = w.addGate(HERD.gate, -1, true);
  const pen = new Set<number>();
  for (let y = P.y0; y < P.y1; y++) for (let x = P.x0; x < P.x1; x++) pen.add(map.idx(x, y));

  // 25 sheep: three groups and two loners, mostly Merino, a few Blackface, one black sheep
  const groups: [number, number, number][] = [[17, 30, 9], [27, 36, 8], [15, 16, 6]];
  let count = 0;
  for (const [gx, gy, n] of groups) for (let i = 0; i < n; i++) {
    const breed = count === 12 ? 'blacksheep' : rng.chance(0.2) ? 'blackface' : 'merino';
    placeSheep(w, rng, breed, gx, gy, 2.2, 0); count++;
  }
  placeSheep(w, rng, 'blackface', 36, 38, 0.5, 0); placeSheep(w, rng, 'merino', 14.5, 39.5, 0.5, 0);
  for (const s of w.entities) if (s.kind === 'sheep') s.owner = -1;

  w.addHuman('shepherd', 0, 27.5, 12.5);
  const dog = w.addDog('collie', 0, 26.5, 13.5);
  dog.name = 'Moss';
  w.mission = newMission('herding');
  w.mission.pen = pen; w.mission.gateId = gate.id;
  w.computeClusters();
  return w;
}

function placeSheep(w: World, rng: Rng, breed: string, cx: number, cy: number, spread: number, owner: number) {
  for (let tries = 0; tries < 30; tries++) {
    const x = cx + rng.range(-spread, spread), y = cy + rng.range(-spread, spread);
    if (!w.map.isSolid(Math.floor(x), Math.floor(y)) && !w.map.isWater(Math.floor(x), Math.floor(y))) return w.addSheep(breed, x, y, owner);
  }
  return w.addSheep(breed, cx, cy, owner);
}

// ======================================================================= skirmish (1v1)

const ZONE_NAMES = ['Baa Hill', 'Mutton Meadow', 'Fleece Flats', 'Ewe Valley', 'Lamb Chop Ridge', 'Woolly Bend', 'Shear Point', 'Crook\'s Hollow', 'Tup Tor'];

export interface SkirmishOptions { seed: number | string; ai?: string; balance?: DeepPartial<Balance>; factions?: [string, string] }

/**
 * Two ranches on opposite banks of a diagonal river, mirror-symmetric (fair) about the river.
 * Home zones start owned; five more neutral zones hold wild flocks; three sit astride bridges.
 */
export function createSkirmishWorld(o: SkirmishOptions): World {
  const w = new World({ seed: o.seed, mode: 'skirmish', balance: o.balance });
  const N = 88;
  const map = new GameMap(N, N);
  w.setMap(map);
  const rng = new Rng(`${o.seed}:map`);
  const n1 = baseTerrain(map, rng, 0.45, 1.05);
  // make fertility symmetric about the x=y diagonal so neither side is favoured
  for (let y = 0; y < N; y++) for (let x = 0; x < y; x++) { const a = map.idx(x, y), b = map.idx(y, x); map.baseFertility[a] = map.fertility[a] = map.baseFertility[b]; map.grass[a] = map.grass[b]; n1[a] = n1[b]; }

  // river along the diagonal, with bridges
  const bridges = [16, 44, 72];
  for (let t = 0; t < N; t++) {
    for (let k = -1; k <= 1; k++) {
      const x = t + k, y = t; if (!map.inside(x, y)) continue;
      const i = map.idx(x, y);
      map.terrain[i] = bridges.some((b) => Math.abs(b - t) <= 1) ? T.BRIDGE : T.WATER; map.grass[i] = 0;
    }
    for (const [x, y] of [[t - 2, t], [t + 2, t], [t - 1, t + 1], [t + 1, t - 1]]) if (map.inside(x, y)) { const i = map.idx(x, y); if (map.terrain[i] === T.GRASS && rng.chance(0.55)) { map.terrain[i] = T.MUD; } }
  }
  // forests where the noise is low (mirrored), keeping the playable centre open
  for (let y = 0; y < N; y++) for (let x = y + 3; x < N; x++) {
    const i = map.idx(x, y), j = map.idx(y, x);
    const edge = Math.min(x, y, N - 1 - x, N - 1 - y);
    const forest = (n1[i] < 0.23 && edge > 2) || edge < 2 && rng.chance(0.7);
    if (forest && map.terrain[i] === T.GRASS) { map.terrain[i] = T.TREE; if (map.terrain[j] === T.GRASS) map.terrain[j] = T.TREE; }
    else if (rng.chance(0.006) && map.terrain[i] === T.GRASS) { map.terrain[i] = T.ROCK; if (map.terrain[j] === T.GRASS) map.terrain[j] = T.ROCK; }
  }

  // zones: (x, y) for the low side (y > x = player 0's bank), mirrored to (y, x) for player 1
  const hq0 = { x: 12, y: 74 }, hq1 = { x: 74, y: 12 };
  const zoneSeeds: { x: number; y: number; r: number; home?: number }[] = [
    { x: 15, y: 71, r: 9, home: 0 }, { x: 71, y: 15, r: 9, home: 1 },
    { x: 30, y: 60, r: 8 }, { x: 60, y: 30, r: 8 },
    { x: 13, y: 42, r: 7.5 }, { x: 42, y: 13, r: 7.5 },
    { x: 44, y: 44, r: 10 }, { x: 18, y: 18, r: 7 }, { x: 70, y: 70, r: 7 },
  ];
  const zones: Zone[] = [];
  zoneSeeds.forEach((z, id) => {
    const cells: number[] = [];
    for (let y = Math.floor(z.y - z.r - 2); y <= z.y + z.r + 2; y++) for (let x = Math.floor(z.x - z.r - 2); x <= z.x + z.r + 2; x++) {
      if (!map.inside(x, y)) continue;
      const wob = (n1[map.idx(x, y)] - 0.5) * 3;
      if ((x - z.x) ** 2 + (y - z.y) ** 2 > (z.r + wob) ** 2) continue;
      const i = map.idx(x, y);
      if (map.zoneOf[i] >= 0) continue;
      if (map.terrain[i] === T.TREE) map.terrain[i] = T.GRASS;
      if (map.terrain[i] === T.ROCK) map.terrain[i] = T.GRASS;
      map.zoneOf[i] = id; cells.push(i);
    }
    const onRiver = Math.abs(z.x - z.y) < 3;
    const fert = onRiver ? 1.25 : z.home !== undefined ? 0.9 : 1;
    for (const i of cells) { map.baseFertility[i] = map.fertility[i] = Math.min(1.4, map.baseFertility[i] * fert + 0.1); if (map.terrain[i] === T.GRASS) map.grass[i] = Math.min(1, map.grass[i] + 0.15); }
    zones.push({ id, name: z.home === 0 ? 'Highland Home Range' : z.home === 1 ? 'Outback Home Range' : ZONE_NAMES[id], cells, cx: z.x, cy: z.y, fertility: fert, water: onRiver ? 1 : 0.5, owner: z.home ?? -1, control: z.home !== undefined ? 100 : 0, claimant: z.home ?? -1, contested: false, irrigation: 1, value: cells.length * fert / 40 + (onRiver ? 2 : 0) });
  });
  map.zones = zones;
  // clear ground around HQs
  for (const hq of [hq0, hq1]) for (let y = hq.y - 6; y <= hq.y + 6; y++) for (let x = hq.x - 6; x <= hq.x + 6; x++) if (map.inside(x, y)) { const i = map.idx(x, y); if (map.terrain[i] !== T.WATER && map.terrain[i] !== T.BRIDGE) map.terrain[i] = (x - hq.x) ** 2 + (y - hq.y) ** 2 < 8 ? T.DIRT : T.GRASS; }
  map.computeWaterPoints();

  const factions = o.factions ?? ['highland', 'outback'];
  w.players = [
    makePlayer(w, 0, 'Highland Union', factions[0], 0x3d7bff, false),
    makePlayer(w, 1, 'Outback Collective', factions[1], 0xe0352b, true, o.ai ?? 'balanced'),
  ];
  const hqs = [hq0, hq1];
  for (const p of w.players) {
    const h = hqs[p.id];
    const hq = w.addBuilding('ranch_hq', p.id, h.x - 1, h.y - 1);
    p.hqId = hq.id;
    const dx = Math.sign(N / 2 - h.x), dy = Math.sign(N / 2 - h.y);
    // starting flock grazing in front of the ranch
    for (let i = 0; i < w.balance.economy.startSheep; i++) placeSheep(w, rng, rng.chance(0.15) ? 'blackface' : 'merino', h.x + dx * 6, h.y + dy * 6, 2.5, p.id);
    w.addDog('collie', p.id, h.x + dx * 3, h.y + dy * 2);
    w.addHuman('shepherd', p.id, h.x + dx * 2.5, h.y + dy * 3);
    w.addHuman('farmhand', p.id, h.x + dx * 3.5, h.y + dy * 3.5);
    w.recomputeCapacity(p.id);
    const wx = h.x - dx * 3, wy = h.y + dy * 2;
    if (map.inside(wx, wy)) { map.terrain[map.idx(wx, wy)] = T.ROCK; map.decor.push({ x: wx, y: wy, sprite: 'well' }); }
  }
  // wild flocks in the neutral zones (mirrored counts so it stays fair)
  const wildCounts = [0, 0, 7, 7, 6, 6, 14, 8, 8];
  zones.forEach((z, i) => {
    const n = wildCounts[i];
    const zr = new Rng(`${o.seed}:wild:${Math.min(i, i ^ 1)}`);
    for (let k = 0; k < n; k++) placeSheep(w, zr, i === 6 && k === 0 ? 'blacksheep' : zr.chance(0.25) ? 'blackface' : 'merino', z.cx + 1.5, z.cy + 1.5, 2.2, -1);
  });
  // neutral cattle: wandering obstacles, in mirrored herds so neither bank gets more of them
  const cr = new Rng(`${o.seed}:cattle`);
  const breeds = ['holstein', 'hereford', 'ayrshire'];
  for (const [hx, hy] of [[24, 49], [38, 70], [8, 28]] as const) {
    const n = cr.int(w.balance.cattle.herdSize[0], w.balance.cattle.herdSize[1]);
    const breed = cr.pick(breeds);
    for (let k = 0; k < n; k++) {
      const ox = cr.range(-1.5, 1.5), oy = cr.range(-1.5, 1.5);
      for (const [x, y] of [[hx + ox, hy + oy], [hy + oy, hx + ox]]) if (!map.isSolid(Math.floor(x), Math.floor(y))) w.addCow(breed, x, y);
    }
  }
  w.mission = newMission('skirmish');
  w.computeClusters();
  return w;
}
