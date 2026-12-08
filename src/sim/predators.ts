import type { World } from './world';
import type { Entity } from './types';
import { hyp } from './vec';

/**
 * Predator AI. Wolves and cougars approach a flock, pick the most isolated sheep (far from its
 * flock-mates and from dogs), stalk it quietly, then rush. Dogs, people and especially guardian
 * dogs build up fear in them; at full fear (or hurt, or after too long) they flee off the map.
 * Skirmish mode schedules raids; the herding trial has none.
 */
export function predatorSystem(w: World) {
  const dt = w.dt, P = w.balance.predators;

  if (w.mode === 'skirmish' && P.raidInterval > 0) {
    const t = w.time;
    if (t >= P.firstRaidAt && Math.floor((t - P.firstRaidAt) / P.raidInterval) !== Math.floor((t - dt - P.firstRaidAt) / P.raidInterval)) spawnRaid(w);
  }

  for (const e of w.entities) {
    if (!e.alive || e.kind !== 'predator') continue;
    const p = e.pred!, def = p.def;
    p.age += dt;

    // fear from defenders
    let deter = 0;
    w.agentHash.query(e.x, e.y, 7, (id) => {
      const a = w.byId.get(id)!;
      if (!a.alive || a.kind === 'predator') return;
      const d = hyp(a.x - e.x, a.y - e.y);
      if (d > 7) return;
      const k = a.kind === 'dog' ? a.dog!.def.predatorDeterrence * (a.dog!.bark > 0 ? 1.5 : 1) : a.kind === 'human' ? 0.8 : 1.2;
      deter += k * (1 - d / 7);
      // guardians and dogs that close in actually hurt
      if (a.kind === 'dog' && d < 1.1) e.hp -= (a.dog!.def.id === 'guardian' ? 22 : 6) * dt;
    });
    p.fear = Math.max(0, p.fear + deter * def.fearGain * dt - 0.05 * dt);

    if (p.state !== 'flee' && (p.fear >= 1 || e.hp < e.maxHp * 0.35 || p.age > def.giveUpTime)) {
      p.state = 'flee';
      w.emit('announce', p.fear >= 1 ? `${def.name} driven off.` : `${def.name} is retreating.`, -1, e.x, e.y);
    }

    const m = e.mover!;
    switch (p.state) {
      case 'approach': {
        const c = w.nearestCluster(e.x, e.y);
        if (!c) { p.state = 'flee'; break; }
        m.goalX = c.x; m.goalY = c.y; m.speed = def.speed * 0.55; m.arrived = false;
        if (hyp(c.x - e.x, c.y - e.y) < def.sight) { p.state = 'stalk'; p.target = pickVictim(w, e); }
        e.pose = 'walk';
        break;
      }
      case 'stalk': {
        let t = w.byId.get(p.target);
        if (!t || !t.alive) { p.target = pickVictim(w, e); t = w.byId.get(p.target); if (!t) { p.state = 'approach'; break; } }
        m.goalX = t.x; m.goalY = t.y; m.speed = def.stalkSpeed; m.arrived = false;
        if (hyp(t.x - e.x, t.y - e.y) < 3.2) p.state = 'attack';
        e.pose = 'walk';
        break;
      }
      case 'attack': {
        const t = w.byId.get(p.target);
        if (!t || !t.alive) { p.state = 'flee'; break; }
        const d = hyp(t.x - e.x, t.y - e.y);
        if (d > 11) { p.state = 'stalk'; p.target = pickVictim(w, e); break; }
        m.goalX = t.x; m.goalY = t.y; m.speed = def.speed; m.arrived = false;
        e.pose = 'run';
        if (d < def.attackRange + t.r) {
          e.pose = 'attack';
          t.hp -= def.damage * dt; t.sheep!.panic = 1; t.sheep!.lastAttacker = e.id;
          if (t.hp <= 0) {
            w.kill(t);
            if (t.owner >= 0) { w.players[t.owner].stats.lost++; w.emit('alert', 'Our livestock are under threat. A sheep was lost.', t.owner, t.x, t.y); }
            p.state = 'flee';
          }
        }
        break;
      }
      case 'flee': {
        m.goalX = p.exitX; m.goalY = p.exitY; m.speed = def.speed; m.arrived = false;
        e.pose = 'run';
        if (hyp(p.exitX - e.x, p.exitY - e.y) < 1.2 || e.x < 0.6 || e.y < 0.6 || e.x > w.map.w - 0.6 || e.y > w.map.h - 0.6) w.kill(e);
        break;
      }
    }
  }
}

/** Most isolated sheep: few neighbours, far from dogs, not too far from the predator. */
function pickVictim(w: World, pr: Entity): number {
  let best = 0, bs = Infinity;
  const sight = pr.pred!.def.sight * 1.5;
  w.sheepHash.query(pr.x, pr.y, sight, (id) => {
    const s = w.byId.get(id)!;
    if (!s.alive) return;
    const d = hyp(s.x - pr.x, s.y - pr.y);
    if (d > sight) return;
    let neighbours = 0;
    w.sheepHash.query(s.x, s.y, 2, (o) => { if (o !== id) neighbours++; });
    let dogNear = 0;
    w.agentHash.query(s.x, s.y, 6, (a) => { const e = w.byId.get(a)!; if (e.kind === 'dog' || e.kind === 'human') dogNear += 1; });
    const score = d * 0.6 + neighbours * 1.6 + dogNear * 6 - (1 - s.hp / s.maxHp) * 4;
    if (score < bs) { bs = score; best = id; }
  });
  return best;
}

export function spawnRaid(w: World) {
  const R = w.rng, map = w.map, P = w.balance.predators;
  // pick a map edge point far from every HQ
  let bx = 0, by = 0, bd = -1;
  for (let k = 0; k < 12; k++) {
    const side = R.int(0, 3), t = R.range(4, (side % 2 ? map.h : map.w) - 4);
    const x = side === 0 ? t : side === 1 ? map.w - 1 : side === 2 ? t : 1;
    const y = side === 0 ? 1 : side === 1 ? t : side === 2 ? map.h - 1 : t;
    if (map.isSolid(Math.floor(x), Math.floor(y))) continue;
    let dmin = Infinity;
    for (const p of w.players) { const hq = w.byId.get(p.hqId); if (hq) dmin = Math.min(dmin, hyp(hq.x - x, hq.y - y)); }
    if (dmin > bd) { bd = dmin; bx = x; by = y; }
  }
  if (bd < 0) return;
  const kind = R.chance(0.3) ? 'cougar' : 'wolf';
  const n = kind === 'cougar' ? 1 : R.int(P.pack[0], P.pack[1]);
  for (let i = 0; i < n; i++) w.addPredator(kind, bx + R.range(-1, 1), by + R.range(-1, 1), bx, by);
  w.emit('alert', kind === 'cougar' ? 'Warning: cougar sighted near the pastures.' : `Warning: ${n > 1 ? 'wolf pack' : 'wolf'} sighted near the pastures.`, -1, bx, by);
}
