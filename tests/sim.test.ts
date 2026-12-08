import { describe, it, expect } from 'vitest';
import { Rng } from '../src/sim/rng';
import { SpatialHash } from '../src/sim/spatialHash';
import { GameMap, E } from '../src/sim/map';
import { findPath } from '../src/sim/pathfinding';
import { World } from '../src/sim/world';
import { createHerdingWorld, createSkirmishWorld, HERD } from '../src/sim/mapgen';
import { placementError } from '../src/sim/economy';
import { newMission } from '../src/sim/mission';

const run = (w: World, seconds: number) => { for (let i = 0; i < seconds * 30; i++) w.step(); };
const sheepOf = (w: World) => w.entities.filter((e) => e.alive && e.kind === 'sheep');

function openField(seed = 'field', size = 30) {
  const w = new World({ seed, mode: 'herding' });
  const m = new GameMap(size, size);
  for (let i = 0; i < size * size; i++) { m.grass[i] = 0.8; m.fertility[i] = m.baseFertility[i] = 1; }
  w.setMap(m);
  w.players = [{ id: 0, name: 'p', faction: 'highland', color: 0, isAI: false, personality: '', cash: 0, wool: 0, woolSold: 0, structureJob: null, unitJob: null, hqId: 0, fog: new Uint8Array(size * size), sheepCapacity: 0, sheepCount: 0, stats: { captured: 0, lost: 0, rustled: 0, shorn: 0, woolEarned: 0, zonesTaken: 0 }, defeated: false }];
  w.mission = newMission('herding'); w.mission.pen = new Set(); w.mission.gateId = -1;
  return w;
}

describe('core', () => {
  it('rng is deterministic and roughly uniform', () => {
    const a = new Rng('x'), b = new Rng('x'), c = new Rng('y');
    const sa = Array.from({ length: 5 }, () => a.next()), sb = Array.from({ length: 5 }, () => b.next());
    expect(sa).toEqual(sb);
    expect(c.next()).not.toBe(sa[0]);
    const r = new Rng(7); let mean = 0; for (let i = 0; i < 20000; i++) mean += r.next(); mean /= 20000;
    expect(Math.abs(mean - 0.5)).toBeLessThan(0.01);
  });
  it('spatial hash finds neighbours and only nearby buckets', () => {
    const h = new SpatialHash(50, 50, 2);
    h.insert(1, 10, 10); h.insert(2, 11, 10.5); h.insert(3, 40, 40);
    const got: number[] = []; h.query(10, 10, 2, (id) => got.push(id));
    expect(got.sort()).toEqual([1, 2]);
  });
  it('fences physically block movement and pathing goes round them', () => {
    const m = new GameMap(20, 20);
    for (let y = 0; y < 15; y++) m.setEdge('v', 10, y, E.FENCE);
    const [x] = m.resolve(9.5, 5.5, 10.4, 5.5, 0.24);
    expect(x).toBeLessThan(10);
    const p = findPath(m, 8.5, 5.5, 12.5, 5.5);
    expect(p.length).toBeGreaterThan(0);
    expect(p.some((q) => q.y > 15)).toBe(true); // walks round the end of the fence
  });
});

describe('sheep behaviour', () => {
  it('a calm sheep flees an approaching dog and gets frightened', () => {
    const w = openField();
    const s = w.addSheep('merino', 15, 15);
    const d = w.addDog('collie', 0, 9, 15);
    w.submit({ t: 'order', player: 0, units: [d.id], order: { type: 'move', x: 15, y: 15 }, queue: false });
    run(w, 2.5);
    expect(s.x).toBeGreaterThan(15.8);
    expect(s.sheep!.panic).toBeGreaterThan(0.2);
  });
  it('panic propagates through a flock (chain reaction)', () => {
    const w = openField();
    const flock = Array.from({ length: 12 }, (_, i) => w.addSheep('merino', 14 + (i % 4) * 0.7, 14 + Math.floor(i / 4) * 0.7));
    flock[0].sheep!.panic = 1;
    run(w, 0.1);
    for (let i = 0; i < 20; i++) { flock[0].sheep!.panic = 1; w.step(); }
    const others = flock.slice(1).filter((s) => s.sheep!.panic > 0.15).length;
    expect(others).toBeGreaterThan(5);
  });
  it('sheep cluster into flocks', () => {
    const w = openField();
    for (let i = 0; i < 10; i++) w.addSheep('merino', 6 + i * 0.6, 6);
    for (let i = 0; i < 10; i++) w.addSheep('merino', 22 + i * 0.6, 22);
    w.step();
    expect(w.clusters.length).toBe(2);
  });
});

describe('herding trial', () => {
  it('is deterministic: same seed + same commands = same state', () => {
    const play = () => {
      const w = createHerdingWorld('det');
      const dog = w.entities.find((e) => e.kind === 'dog')!;
      for (let t = 0; t < 30 * 40; t++) {
        if (t === 30) w.submit({ t: 'order', player: 0, units: [dog.id], order: { type: 'gather', x: 24, y: 12 }, queue: false });
        if (t === 600) w.submit({ t: 'order', player: 0, units: [dog.id], order: { type: 'comeBye' }, queue: false });
        w.step();
      }
      return w;
    };
    const a = play(), b = play();
    expect(a.hash()).toBe(b.hash());
    expect(createHerdingWorld('other').hash()).not.toBe(createHerdingWorld('det').hash());
  });
  it('replaying the command log reproduces the match', () => {
    const w = createHerdingWorld('replay');
    const dog = w.entities.find((e) => e.kind === 'dog')!;
    w.submit({ t: 'order', player: 0, units: [dog.id], order: { type: 'drive', x: 33, y: 10 }, queue: false });
    run(w, 20);
    const log = w.commandLog.slice();
    const r = createHerdingWorld('replay');
    for (let t = 0; t < w.tick; t++) { for (const c of log) if (c.tick === t) r.submit(c.cmd); r.step(); }
    expect(r.hash()).toBe(w.hash());
  });
  it('herding emerges from dog positioning: gather, drive to the gate mouth, then in', () => {
    const w = createHerdingWorld('trial-1');
    const dog = w.entities.find((e) => e.kind === 'dog')!;
    const order = (type: 'gather' | 'drive', x: number, y: number) => w.submit({ t: 'order', player: 0, units: [dog.id], order: { type, x, y }, queue: false });
    order('gather', 23, 11);
    run(w, 110);
    order('drive', 26.5, 9.8);
    run(w, 40);
    order('drive', 34, 10);
    let best = 0;
    for (let i = 0; i < 90; i++) { run(w, 1); best = Math.max(best, w.mission.inPen); }
    expect(best).toBeGreaterThanOrEqual(8);
  }, 30000);
  it('the gate will not close on a sheep, and penning everything + closing wins', () => {
    const w = createHerdingWorld('win');
    const gate = w.byId.get(w.mission.gateId!)!;
    const s0 = sheepOf(w)[0];
    s0.x = HERD.gate[0].x + 0.05; s0.y = HERD.gate[0].y + 0.5; s0.px = s0.x; s0.py = s0.y;
    w.step();
    w.submit({ t: 'gate', player: 0, gateId: gate.id, open: false }); w.step();
    expect(gate.bld!.open).toBe(true);
    const P = HERD.pen;
    sheepOf(w).forEach((s, i) => { s.x = s.px = P.x0 + 1 + (i % 5) * 1.1; s.y = s.py = P.y0 + 1 + Math.floor(i / 5) * 0.9; });
    w.submit({ t: 'gate', player: 0, gateId: gate.id, open: false });
    run(w, 0.5);
    expect(gate.bld!.open).toBe(false);
    expect(w.mission.status).toBe('won');
    expect(w.mission.result!.medal).toBe('Gold');
  });
});

describe('grazing economy', () => {
  it('grass is eaten, regrows, and overgrazing degrades fertility', () => {
    const w = openField('graze', 12);
    const m = w.map;
    for (let i = 0; i < 10; i++) { const s = w.addSheep('merino', 6, 6); s.sheep!.hunger = 1; }
    const cell = m.idx(6, 6);
    const before = m.grass[cell];
    run(w, 40);
    expect(m.grass[cell]).toBeLessThan(before);
    const fert = m.fertility.reduce((a, b) => a + b, 0) / m.fertility.length;
    expect(fert).toBeLessThan(1);
    // remove the flock: grass recovers
    for (const s of sheepOf(w)) w.kill(s);
    const low = m.grass[cell];
    run(w, 60);
    expect(m.grass[cell]).toBeGreaterThan(low);
  });
  it('shearing sheep near a shed earns wool and wool sells for cash', () => {
    const w = createSkirmishWorld({ seed: 'econ', balance: { fog: { enabled: false } } });
    const p = w.players[0];
    const cash0 = p.cash;
    run(w, 60);
    expect(p.stats.woolEarned).toBeGreaterThan(20);
    expect(p.cash).toBeGreaterThan(cash0);
  });
});

describe('territory & construction', () => {
  it('outposts claim neutral zones; contested zones freeze; rivals can neutralise them', () => {
    const w = createSkirmishWorld({ seed: 'terr', balance: { fog: { enabled: false }, predators: { raidInterval: 0 } } });
    for (const p of w.players) p.isAI = false;
    const z = w.map.zones[2];
    const cx = Math.floor(z.cx), cy = Math.floor(z.cy);
    w.addBuilding('outpost', 0, cx, cy);
    run(w, 30);
    expect(z.owner).toBe(0);
    // a rival dog walks in: contested, nothing changes
    const rival = w.addDog('collie', 1, z.cx + 2, z.cy + 2);
    const mine = w.addDog('collie', 0, z.cx - 2, z.cy - 2);
    run(w, 3);
    expect(z.contested).toBe(true);
    const c = z.control;
    run(w, 5);
    expect(z.control).toBe(c);
    // my presence leaves (outpost destroyed) -> rival drains control and the zone falls neutral
    w.kill(mine);
    for (const e of w.entities) if (e.type === 'outpost' && e.owner === 0) w.kill(e);
    run(w, 30);
    expect(z.owner).toBe(-1);
    expect(rival.alive).toBe(true);
  });
  it('construction: pay, build over time, place only in your territory', () => {
    const w = createSkirmishWorld({ seed: 'build', balance: { fog: { enabled: false } } });
    w.players[1].isAI = false;
    const p = w.players[0];
    const cash = p.cash;
    w.submit({ t: 'build', player: 0, item: 'kennel' });
    w.step();
    expect(p.cash).toBeLessThan(cash - w.balance.buildings.kennel.cost + 60); // + any wool sold this tick
    run(w, w.balance.buildings.kennel.buildTime + 1);
    expect(p.structureJob?.ready).toBe(true);
    expect(placementError(w, 0, 'kennel', 70, 10)).toBeTruthy(); // far away, in the rival's corner
    const hq = w.byId.get(p.hqId)!;
    let placed = false;
    for (let r = 3; r < 7 && !placed; r++) for (let dx = -r; dx <= r && !placed; dx++) {
      const x = Math.floor(hq.x) + dx, y = Math.floor(hq.y) - r;
      if (!placementError(w, 0, 'kennel', x, y)) { w.submit({ t: 'place', player: 0, item: 'kennel', x: x + 1, y: y + 1 }); w.step(); placed = true; }
    }
    expect(w.entities.some((e) => e.type === 'kennel' && e.owner === 0)).toBe(true);
    // kennel unlocks the guardian dog
    w.submit({ t: 'build', player: 0, item: 'guardian' }); w.step();
    expect(p.unitJob?.item).toBe('guardian');
  });
  it('sheep driven into a rival corral are rustled', () => {
    const w = createSkirmishWorld({ seed: 'rustle', balance: { fog: { enabled: false } } });
    const hq1 = w.byId.get(w.players[1].hqId)!;
    const mine = sheepOf(w).find((s) => s.owner === 0)!;
    mine.x = mine.px = hq1.x + hq1.r + 0.8; mine.y = mine.py = hq1.y;
    run(w, 0.5);
    expect(mine.owner).toBe(1);
    expect(w.players[1].stats.rustled).toBe(1);
  });
});

describe('predators', () => {
  it('a wolf kills an unguarded sheep; a guardian dog drives one off', () => {
    const a = openField('wolf1');
    const s = a.addSheep('merino', 15, 15);
    a.addPredator('wolf', 15, 9, 15, 0);
    run(a, 30);
    expect(s.alive).toBe(false);

    const b = openField('wolf2');
    const s2 = b.addSheep('merino', 15, 15);
    b.addDog('guardian', 0, 15, 14);
    const wolf = b.addPredator('wolf', 15, 9, 15, 0);
    run(b, 30);
    expect(s2.alive).toBe(true);
    expect(wolf.pred!.state === 'flee' || !wolf.alive).toBe(true);
  });
});

describe('cattle', () => {
  it('cows wander near home and act as obstacles: sheep go round calmly, dogs are pushed aside', () => {
    const w = openField('cows');
    const cow = w.addCow('holstein', 15, 15);
    const sheep = Array.from({ length: 8 }, (_, i) => w.addSheep('merino', 12 + (i % 4) * 0.6, 14 + Math.floor(i / 4) * 0.6));
    const dog = w.addDog('collie', 0, 8, 15);
    w.submit({ t: 'order', player: 0, units: [dog.id], order: { type: 'move', x: 22, y: 15 }, queue: false });
    let minGap = Infinity, minDogGap = Infinity, maxPanicFromCowAlone = 0;
    for (let i = 0; i < 30 * 40; i++) {
      w.step();
      for (const s of sheep) minGap = Math.min(minGap, Math.hypot(s.x - cow.x, s.y - cow.y) - (s.r + cow.r));
      minDogGap = Math.min(minDogGap, Math.hypot(dog.x - cow.x, dog.y - cow.y) - (dog.r + cow.r));
      if (i > 30 * 20) maxPanicFromCowAlone = Math.max(maxPanicFromCowAlone, ...sheep.map((s) => s.sheep!.panic));
    }
    expect(minGap).toBeGreaterThan(-0.15);
    expect(minDogGap).toBeGreaterThan(-0.12);
    expect(maxPanicFromCowAlone).toBeLessThan(0.25);
    expect(Math.hypot(cow.x - 15, cow.y - 15)).toBeLessThan(w.balance.cattle.wanderRadius + 1);
  }, 30000);
  it('skirmish maps place mirrored herds, so neither side gets more obstacles', () => {
    const w = createSkirmishWorld({ seed: 'herds' });
    const cows = w.entities.filter((e) => e.kind === 'cow');
    expect(cows.length).toBeGreaterThanOrEqual(6);
    const near0 = cows.filter((c) => c.y > c.x).length, near1 = cows.filter((c) => c.x > c.y).length;
    expect(Math.abs(near0 - near1)).toBeLessThanOrEqual(1);
  });
});

describe('rival AI', () => {
  it('plays a fair 1v1: expands, earns and builds within six minutes', () => {
    const w = createSkirmishWorld({ seed: 'ai-test' });
    run(w, 360);
    const ai = w.players[1];
    expect(w.map.zones.filter((z) => z.owner === 1).length).toBeGreaterThanOrEqual(3);
    expect(ai.stats.woolEarned).toBeGreaterThan(100);
    expect(w.entities.filter((e) => e.alive && e.owner === 1 && e.kind === 'building').length).toBeGreaterThanOrEqual(3);
  }, 60000);
});
