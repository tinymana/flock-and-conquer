import { Balance, makeBalance, DeepPartial } from '../config/balance';
import { GameMap, E } from './map';
import { Rng } from './rng';
import { SpatialHash } from './spatialHash';
import type { Command, Entity, GameEvent, Kind, Order, Player } from './types';
import { sheepSystem } from './sheep';
import { orderSystem, moveSystem } from './units';
import { predatorSystem } from './predators';
import { grassSystem, economySystem, constructionSystem, applyBuild, applyCancel, applyPlace, applyFence, applyMakeGate } from './economy';
import { territorySystem } from './territory';
import { fogSystem } from './fog';
import { aiSystem } from './ai';
import { missionSystem, MissionState } from './mission';
import { cattleSystem } from './cattle';

export interface Cluster { x: number; y: number; r: number; n: number; members: number[] }

const SHEEP_NAMES = ['Dolly', 'Shaun', 'Mutton', 'Fleecy', 'Baabara', 'Woolfgang', 'Lambert', 'Clover', 'Bluebell', 'Haggis', 'Ewan', 'Ramsay', 'Wooly', 'Daisy', 'Nettle', 'Heather', 'Thistle', 'Bramble', 'Puddle', 'Dumpling', 'Biscuit', 'Crumpet', 'Ruth', 'Morag', 'Shirley', 'Lanolin', 'Tweed', 'Cardigan', 'Jumper', 'Duffle', 'Fergus', 'Gordon', 'Agnes', 'Mabel', 'Rambo', 'Baaxter', 'Sheila', 'Bruce', 'Kiri', 'Hemi'];
const DOG_NAMES = ['Moss', 'Fly', 'Cap', 'Nell', 'Glen', 'Bess', 'Roy', 'Jess', 'Spot', 'Bob', 'Meg', 'Sweep', 'Tess', 'Ben', 'Kep', 'Mirk', 'Rex', 'Lass'];
const PEOPLE_NAMES = ['Angus', 'Morag', 'Duncan', 'Fiona', 'Bluey', 'Shazza', 'Davo', 'Kylie', 'Hamish', 'Isla', 'Callum', 'Eilidh'];

export interface WorldOptions {
  seed: number | string;
  mode: 'herding' | 'skirmish';
  balance?: DeepPartial<Balance>;
}

export class World {
  readonly balance: Balance;
  readonly rng: Rng;
  /** A separate stream for AI so AI decisions never shift the world's random sequence. */
  readonly aiRng: Rng;
  map!: GameMap;
  entities: Entity[] = [];
  byId = new Map<number, Entity>();
  players: Player[] = [];
  tick = 0;
  readonly dt: number;
  mode: 'herding' | 'skirmish';
  sheepHash!: SpatialHash;
  agentHash!: SpatialHash;
  clusters: Cluster[] = [];
  clusterOf = new Map<number, number>();
  events: GameEvent[] = [];
  private pending: Command[] = [];
  /** Every applied command with its tick: replays and future lockstep/authoritative netcode. */
  readonly commandLog: { tick: number; cmd: Command }[] = [];
  mission!: MissionState;
  market = 1;
  nextId = 1;
  /** Perf counters for the debug overlay. */
  perf = { tickMs: 0, avgTickMs: 0 };

  constructor(readonly opts: WorldOptions) {
    this.balance = makeBalance(opts.balance);
    this.rng = new Rng(opts.seed);
    this.aiRng = new Rng(`${opts.seed}:ai`);
    this.dt = 1 / this.balance.sim.hz;
    this.mode = opts.mode;
  }

  get time() { return this.tick * this.dt; }

  setMap(map: GameMap) {
    this.map = map;
    this.sheepHash = new SpatialHash(map.w, map.h, 2);
    this.agentHash = new SpatialHash(map.w, map.h, 4);
  }

  // ------------------------------------------------------------------ entities
  private base(kind: Kind, type: string, owner: number, x: number, y: number, r: number): Entity {
    const e: Entity = {
      id: this.nextId++, kind, type, owner, name: '', x, y, px: x, py: y, vx: 0, vy: 0, hx: 1, hy: 0, r,
      alive: true, hp: 100, maxHp: 100, pose: 'idle', orders: [], sight: 0, influence: 0, work: 0,
    };
    this.entities.push(e); this.byId.set(e.id, e);
    return e;
  }

  addSheep(breedId: string, x: number, y: number, owner = -1): Entity {
    const b = this.balance.breeds[breedId], R = this.rng;
    const e = this.base('sheep', breedId, owner, x, y, this.balance.sheep.radius);
    e.name = R.pick(SHEEP_NAMES);
    e.hp = e.maxHp = b.maxHealth;
    const d = R.dir();
    e.hx = d.x; e.hy = d.y;
    e.sheep = {
      breed: breedId, fear: R.attr(b.fear), stubbornness: R.attr(b.stubbornness), loyalty: R.attr(b.loyalty),
      curiosity: R.attr(b.curiosity), awareness: R.attr(b.awareness), familiarity: R.attr(b.dogFamiliarity),
      hunger: R.range(0.2, 0.7), thirst: R.range(0, 0.45), fatigue: R.range(0, 0.3), metabolism: R.range(0.55, 1.45),
      walk: b.walkSpeed * R.range(0.85, 1.15), run: b.runSpeed * R.range(0.88, 1.12), woolPerGrass: b.woolPerGrass,
      panic: 0, pressure: 0, wool: R.range(0.1, 0.6), standOff: 0, lying: 0, grazing: false,
      wanderX: d.x, wanderY: d.y, wanderT: R.range(0, 4), stress: 0, shearing: 0, lastAttacker: 0,
    };
    return e;
  }

  addDog(typeId: string, owner: number, x: number, y: number): Entity {
    const def = this.balance.dogTypes[typeId];
    const e = this.base('dog', typeId, owner, x, y, this.balance.dogs.radius);
    e.name = this.rng.pick(DOG_NAMES);
    e.hp = e.maxHp = 100; e.sight = def.sight; e.influence = def.influence;
    e.dog = { def, stamina: def.stamina, state: 'hold', fx: x, fy: y, fr: 0, fn: 0, tx: x, ty: y, bark: 0, wobbleX: 0, wobbleY: 0 };
    e.mover = { path: [], goalX: x, goalY: y, speed: 0, repathAt: 0, arrived: true };
    e.orders = [{ type: 'hold' }];
    return e;
  }

  addHuman(typeId: string, owner: number, x: number, y: number): Entity {
    const def = this.balance.humanTypes[typeId];
    const e = this.base('human', typeId, owner, x, y, 0.22);
    e.name = this.rng.pick(PEOPLE_NAMES);
    e.human = def; e.sight = def.sight; e.influence = def.influence;
    e.mover = { path: [], goalX: x, goalY: y, speed: 0, repathAt: 0, arrived: true };
    return e;
  }

  addVehicle(typeId: string, owner: number, x: number, y: number): Entity {
    const def = this.balance.vehicleTypes[typeId];
    const e = this.base('vehicle', typeId, owner, x, y, def.radius);
    e.veh = def; e.sight = def.sight; e.influence = def.influence; e.hp = e.maxHp = 300;
    e.mover = { path: [], goalX: x, goalY: y, speed: 0, repathAt: 0, arrived: true };
    return e;
  }

  /** Neutral cow (breed = holstein | hereford | ayrshire): a wandering obstacle. */
  addCow(breed: string, x: number, y: number): Entity {
    const C = this.balance.cattle;
    const e = this.base('cow', breed, -1, x, y, C.radius);
    e.name = `${breed[0].toUpperCase()}${breed.slice(1)} cow`; e.hp = e.maxHp = 400;
    const d = this.rng.dir(); e.hx = d.x; e.hy = d.y;
    e.cow = { homeX: x, homeY: y, timer: this.rng.range(0, C.graze[1]) };
    e.mover = { path: [], goalX: x, goalY: y, speed: 0, repathAt: 0, arrived: true };
    e.pose = 'graze';
    return e;
  }

  addPredator(typeId: 'wolf' | 'cougar', x: number, y: number, exitX: number, exitY: number): Entity {
    const def = this.balance.predators[typeId];
    const e = this.base('predator', typeId, -2, x, y, 0.26);
    e.name = def.name; e.hp = e.maxHp = def.hp;
    e.pred = { def, state: 'approach', target: 0, fear: 0, age: 0, exitX, exitY };
    e.mover = { path: [], goalX: x, goalY: y, speed: 0, repathAt: 0, arrived: true };
    return e;
  }

  /** Building occupying a size x size footprint whose top-left cell is (cx, cy). */
  addBuilding(typeId: string, owner: number, cx: number, cy: number): Entity {
    const def = this.balance.buildings[typeId];
    const s = def.size;
    const e = this.base('building', typeId, owner, cx + s / 2, cy + s / 2, s / 2);
    e.name = def.name; e.hp = e.maxHp = def.hp; e.sight = def.sight; e.influence = def.influence;
    e.bld = { def, cx, cy, size: s, shearCooldown: 0, zone: this.map.zoneOf[this.map.idx(cx, cy)] };
    if (def.solid) for (let y = cy; y < cy + s; y++) for (let x = cx; x < cx + s; x++) this.map.occupant[this.map.idx(x, y)] = e.id;
    if (def.water) this.map.waterPoints.push({ x: cx + s + 0.45, y: cy + s / 2 }, { x: cx + s / 2, y: cy + s + 0.45 }, { x: cx - 0.45, y: cy + s / 2 }, { x: cx + s / 2, y: cy - 0.45 });
    this.map.structureVersion++;
    if (owner >= 0) this.recomputeCapacity(owner);
    return e;
  }

  addGate(edges: { kind: 'v' | 'h'; x: number; y: number }[], owner = -1, open = false): Entity {
    const mx = edges.reduce((s, e) => s + e.x + (e.kind === 'h' ? 0.5 : 0), 0) / edges.length;
    const my = edges.reduce((s, e) => s + e.y + (e.kind === 'v' ? 0.5 : 0), 0) / edges.length;
    const e = this.base('building', 'gate', owner, mx, my, 0.5);
    e.name = 'Gate'; e.hp = e.maxHp = 200;
    e.bld = { def: null, cx: Math.floor(mx), cy: Math.floor(my), size: 1, shearCooldown: 0, gateEdges: edges, open, zone: -1 };
    for (const g of edges) this.map.setEdge(g.kind, g.x, g.y, open ? E.GATE_OPEN : E.GATE_CLOSED, owner, 200);
    return e;
  }

  setGate(gate: Entity, open: boolean): boolean {
    const b = gate.bld!;
    if (!b.gateEdges || b.open === open) return false;
    if (!open) {
      // refuse to close on top of an animal standing in the gateway
      for (const g of b.gateEdges) {
        const ax = g.kind === 'v' ? g.x : g.x + 0.5, ay = g.kind === 'v' ? g.y + 0.5 : g.y;
        let blocked = false;
        this.sheepHash.query(ax, ay, 1, (id) => { const s = this.byId.get(id)!; if (Math.abs(s.x - ax) < 0.55 && Math.abs(s.y - ay) < 0.55) blocked = true; });
        if (blocked) { this.emit('info', 'A sheep is standing in the gateway.', gate.owner, ax, ay); return false; }
      }
    }
    b.open = open;
    for (const g of b.gateEdges) this.map.setEdge(g.kind, g.x, g.y, open ? E.GATE_OPEN : E.GATE_CLOSED, gate.owner, 200);
    return true;
  }

  kill(e: Entity) {
    if (!e.alive) return;
    e.alive = false;
    if (e.bld && e.bld.def?.solid) {
      const b = e.bld;
      for (let y = b.cy; y < b.cy + b.size; y++) for (let x = b.cx; x < b.cx + b.size; x++) if (this.map.occupant[this.map.idx(x, y)] === e.id) this.map.occupant[this.map.idx(x, y)] = 0;
      this.map.structureVersion++;
    }
    if (e.kind === 'building' && e.owner >= 0) this.recomputeCapacity(e.owner);
  }

  recomputeCapacity(pid: number) {
    const p = this.players[pid]; if (!p) return;
    let cap = 0;
    for (const e of this.entities) if (e.alive && e.kind === 'building' && e.owner === pid && e.bld?.def?.sheepCapacity) cap += e.bld.def.sheepCapacity;
    p.sheepCapacity = cap;
  }

  emit(type: GameEvent['type'], text: string, player = -1, x?: number, y?: number) {
    this.events.push({ tick: this.tick, type, text, player, x, y });
    if (this.events.length > 200) this.events.splice(0, this.events.length - 200);
  }

  // ------------------------------------------------------------------ commands
  /** Queue a command; it is applied at the start of the next tick (deterministic ordering). */
  submit(cmd: Command) { this.pending.push(cmd); }

  private apply(cmd: Command) {
    switch (cmd.t) {
      case 'order': {
        for (const id of cmd.units) {
          const u = this.byId.get(id);
          if (!u || !u.alive || u.owner !== cmd.player || !(u.kind === 'dog' || u.kind === 'human' || u.kind === 'vehicle')) continue;
          const o: Order = { ...cmd.order, started: false };
          if (cmd.queue) {
            // replace a standing hold/stop at the head instead of queueing behind it forever
            if (u.orders.length === 1 && (u.orders[0].type === 'hold' || u.orders[0].type === 'stop' || u.orders[0].type === 'lieDown')) u.orders = [o];
            else u.orders.push(o);
          } else u.orders = [o];
        }
        break;
      }
      case 'gate': {
        const g = this.byId.get(cmd.gateId);
        if (g && g.alive && g.bld?.gateEdges && (g.owner === -1 || g.owner === cmd.player)) this.setGate(g, cmd.open ?? !g.bld.open);
        break;
      }
      case 'build': applyBuild(this, cmd.player, cmd.item); break;
      case 'cancel': applyCancel(this, cmd.player, cmd.kind); break;
      case 'place': applyPlace(this, cmd.player, cmd.item, cmd.x, cmd.y); break;
      case 'fence': applyFence(this, cmd.player, cmd.edges); break;
      case 'makeGate': applyMakeGate(this, cmd.player, cmd.edge); break;
    }
  }

  // ------------------------------------------------------------------ tick
  step() {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const cmds = this.pending; this.pending = [];
    for (const c of cmds) { this.commandLog.push({ tick: this.tick, cmd: c }); this.apply(c); }

    for (const e of this.entities) { e.px = e.x; e.py = e.y; }
    this.rebuildHashes();
    if (this.tick % 3 === 0) this.computeClusters();

    orderSystem(this);
    moveSystem(this);
    sheepSystem(this);
    predatorSystem(this);
    cattleSystem(this);
    grassSystem(this);
    if (this.mode === 'skirmish') {
      economySystem(this);
      constructionSystem(this);
      if (this.tick % 5 === 0) territorySystem(this, 5 * this.dt);
      if (this.balance.fog.enabled && this.tick % Math.max(1, Math.round(this.balance.fog.updateInterval / this.dt)) === 0) fogSystem(this);
      aiSystem(this);
    }
    missionSystem(this);

    if (this.tick % 150 === 0) this.compact();
    this.tick++;
    if (t0) { this.perf.tickMs = performance.now() - t0; this.perf.avgTickMs = this.perf.avgTickMs * 0.95 + this.perf.tickMs * 0.05; }
  }

  private rebuildHashes() {
    this.sheepHash.clear(); this.agentHash.clear();
    for (const e of this.entities) {
      if (!e.alive) continue;
      if (e.kind === 'sheep') this.sheepHash.insert(e.id, e.x, e.y);
      else if (e.kind !== 'building') this.agentHash.insert(e.id, e.x, e.y);
    }
  }

  /** Connected components of sheep within `clusterLink` of each other: "flocks". */
  computeClusters() {
    const link = this.balance.dogs.clusterLink, link2 = link * link;
    const sheep = this.entities.filter((e) => e.alive && e.kind === 'sheep');
    const parent = new Map<number, number>();
    const find = (a: number): number => { let r = a; while (parent.get(r)! !== r) r = parent.get(r)!; let c = a; while (c !== r) { const n = parent.get(c)!; parent.set(c, r); c = n; } return r; };
    for (const s of sheep) parent.set(s.id, s.id);
    for (const s of sheep) this.sheepHash.query(s.x, s.y, link, (id) => {
      if (id <= s.id) return; const o = this.byId.get(id)!; if (!o.alive) return;
      const dx = o.x - s.x, dy = o.y - s.y; if (dx * dx + dy * dy < link2) { const a = find(s.id), b = find(id); if (a !== b) parent.set(Math.max(a, b), Math.min(a, b)); }
    });
    const groups = new Map<number, number[]>();
    for (const s of sheep) { const r = find(s.id); let g = groups.get(r); if (!g) groups.set(r, (g = [])); g.push(s.id); }
    this.clusters = []; this.clusterOf.clear();
    for (const members of groups.values()) {
      let x = 0, y = 0; for (const id of members) { const s = this.byId.get(id)!; x += s.x; y += s.y; }
      x /= members.length; y /= members.length;
      // radius: 85th percentile distance (robust to a single straggler)
      const ds = members.map((id) => { const s = this.byId.get(id)!; return Math.sqrt((s.x - x) ** 2 + (s.y - y) ** 2); }).sort((a, b) => a - b);
      const r = Math.max(0.6, ds[Math.min(ds.length - 1, Math.floor(ds.length * 0.85))]);
      const ci = this.clusters.length;
      this.clusters.push({ x, y, r, n: members.length, members });
      for (const id of members) this.clusterOf.set(id, ci);
    }
  }

  nearestCluster(x: number, y: number, filter?: (c: Cluster) => boolean): Cluster | null {
    let best: Cluster | null = null, bd = Infinity;
    for (const c of this.clusters) { if (filter && !filter(c)) continue; const d = (c.x - x) ** 2 + (c.y - y) ** 2 - c.n * 0.5; if (d < bd) { bd = d; best = c; } }
    return best;
  }

  private compact() {
    if (this.entities.some((e) => !e.alive)) {
      this.entities = this.entities.filter((e) => e.alive);
      this.byId = new Map(this.entities.map((e) => [e.id, e]));
    }
  }

  /** Stable digest of simulation state for determinism tests and desync detection. */
  hash(): string {
    let h = 2166136261 >>> 0;
    const mix = (v: number) => { h ^= v | 0; h = Math.imul(h, 16777619) >>> 0; };
    mix(this.tick);
    for (const e of this.entities) {
      if (!e.alive) continue;
      mix(e.id); mix(Math.round(e.x * 1e5)); mix(Math.round(e.y * 1e5)); mix(Math.round(e.hp * 100));
      if (e.sheep) mix(Math.round(e.sheep.panic * 1e4));
    }
    for (const p of this.players) { mix(Math.round(p.cash * 100)); mix(Math.round(p.wool * 100)); }
    for (let i = 0; i < this.map.grass.length; i += 7) mix(Math.round(this.map.grass[i] * 1e4));
    return h.toString(16).padStart(8, '0');
  }
}
