import type { World } from './world';
import type { Entity } from './types';
import { clamp } from './vec';

/**
 * Sheep intelligence (brief §8, "the most important gameplay system").
 *
 * Every sheep is steered by weighted urges, never by a destination handed to it:
 *   separation · alignment · cohesion        — Reynolds flocking, weighted by flock loyalty and panic
 *   threat avoidance                         — flight zones around dogs, people, vehicles, predators;
 *                                              pressure grows with closeness AND approach speed
 *   panic propagation                        — panic spreads from frightened neighbours (chain reactions)
 *   environmental attraction                 — hunger pulls toward good grass, thirst toward water
 *   obstacle avoidance                       — repulsion from fences, water, rock and buildings
 * plus individual quirks: stubborn sheep stand off against a dog, tired sheep lie down, curious
 * sheep wander. Herding therefore comes from where the dog stands and how it moves.
 */
export function sheepSystem(w: World) {
  const B = w.balance.sheep, DB = w.balance.dogs, map = w.map, dt = w.dt, R = w.rng;
  const rights = w.balance.economy.grazingRights;
  const sepR = B.separationRadius, nR = B.neighbourRadius;
  const maxThreatR = Math.max(B.flightZone * 2, B.predatorFlightZone * 1.6);

  for (const s of w.entities) {
    if (!s.alive || s.kind !== 'sheep') continue;
    const c = s.sheep!;

    // ---------------- neighbours
    let sepX = 0, sepY = 0, alX = 0, alY = 0, coX = 0, coY = 0, n = 0, panicSum = 0, panicMax = 0, closeN = 0;
    w.sheepHash.query(s.x, s.y, nR, (id) => {
      if (id === s.id) return;
      const o = w.byId.get(id)!;
      const dx = s.x - o.x, dy = s.y - o.y, d2 = dx * dx + dy * dy;
      if (d2 > nR * nR) return;
      const d = Math.sqrt(d2) + 1e-6;
      if (d < sepR) { const k = (sepR - d) / sepR / d; sepX += dx * k; sepY += dy * k; closeN++; }
      alX += o.vx; alY += o.vy; coX += o.x; coY += o.y; n++;
      const op = o.sheep!.panic; panicSum += op; if (op > panicMax) panicMax = op;
    });

    // ---------------- threats
    let flX = 0, flY = 0, pressure = 0, panicIn = 0, calm = 0, threatX = 0, threatY = 0, threatP = 0;
    w.agentHash.query(s.x, s.y, maxThreatR, (id) => {
      const a = w.byId.get(id)!;
      if (!a.alive) return;
      const dx = s.x - a.x, dy = s.y - a.y, d = Math.sqrt(dx * dx + dy * dy) + 1e-6;
      // physical contact: sheep get shoved out of the way
      const contact = s.r + a.r;
      if (d < contact) { const k = (contact - d) / d; s.x += dx * k * 0.5; s.y += dy * k * 0.5; }
      let zone = 0, I = 0, panicK = 0;
      const moving = Math.sqrt(a.vx * a.vx + a.vy * a.vy);
      if (a.kind === 'dog') {
        const def = a.dog!.def;
        I = DB.intensity[a.dog!.state] * def.presence * (a.dog!.bark > 0 ? 1.3 : 1);
        zone = B.flightZone * (0.55 + c.fear * 0.9) * (1 - c.familiarity * 0.35) * (0.75 + 0.25 * def.presence);
        panicK = def.panicPerPressure;
      } else if (a.kind === 'human') {
        I = a.human!.presence; zone = B.flightZone * 0.6; panicK = 0.35;
        if (a.human!.calming > 0 && d < a.human!.calmRadius) calm += a.human!.calming;
      } else if (a.kind === 'vehicle') {
        I = a.veh!.presence * (moving > 0.3 ? 1 : 0.45); zone = B.flightZone * 0.75 + a.r; panicK = 0.9;
      } else if (a.kind === 'cow') {
        // an obstacle, not a threat: sheep flow round cattle without panicking
        I = w.balance.cattle.sheepAvoid; zone = a.r + 0.9; panicK = 0;
      } else if (a.kind === 'predator') {
        const st = a.pred!.state;
        I = st === 'stalk' ? 0.55 + c.awareness * 0.6 : st === 'flee' ? 0.4 : 1.7;
        zone = B.predatorFlightZone * (0.5 + c.awareness); panicK = 2;
      }
      if (d >= zone || I <= 0) return;
      const close = 1 - d / zone;
      const approach = (a.vx * dx + a.vy * dy) / d; // + when moving toward this sheep
      const p = I * close * Math.sqrt(close) * (1 + Math.max(0, approach) / 5);
      flX += (dx / d) * p; flY += (dy / d) * p;
      pressure += p; panicIn += p * panicK;
      if (p > threatP) { threatP = p; threatX = a.x; threatY = a.y; }
    });
    c.pressure = pressure;

    // ---------------- panic (with contagion through the flock)
    const nAvg = n ? panicSum / n : 0;
    const contagionTarget = Math.max(nAvg, panicMax * 0.7);
    if (contagionTarget > c.panic) c.panic += (contagionTarget - c.panic) * B.panicContagion * (0.35 + c.loyalty * 0.65) * dt;
    c.panic += panicIn * B.panicGain * (0.35 + c.fear) * dt;
    c.panic -= (B.panicDecay + calm) * dt * (pressure < 0.05 ? 1 : 0.3);
    c.panic = clamp(c.panic, 0, 1);
    c.stress += c.panic * dt;

    // ---------------- needs
    c.hunger = clamp(c.hunger + B.hungerRate * c.metabolism * dt, 0, 1);
    c.thirst = clamp(c.thirst + B.thirstRate * c.metabolism * dt * (1 + c.panic * 0.5), 0, 1);

    // ---------------- lying down
    if (c.lying > 0) {
      c.lying -= dt;
      if (pressure > 0.12 || c.panic > 0.3) { c.lying = 0; c.panic = Math.min(1, c.panic + 0.12); }
      else { c.fatigue = Math.max(0, c.fatigue - B.fatigueRecover * 3 * dt); s.vx *= 0.5; s.vy *= 0.5; s.pose = 'lie'; continue; }
    }

    // ---------------- stand-off: a stubborn sheep turns to face the dog
    if (c.standOff > 0) {
      c.standOff -= dt;
      if (pressure > B.standOffBreakPressure * (0.6 + c.stubbornness)) { c.standOff = 0; c.panic = Math.min(1, c.panic + 0.3); }
      else {
        s.vx *= 0.8; s.vy *= 0.8;
        if (threatP > 0) { const fx = threatX - s.x, fy = threatY - s.y, fl = Math.sqrt(fx * fx + fy * fy) || 1; s.hx = fx / fl; s.hy = fy / fl; }
        s.pose = 'idle';
        integrate(w, s);
        continue;
      }
    } else if (pressure > 0.15 && c.panic < 0.4 && R.next() < B.standOffChance * c.stubbornness * c.stubbornness * 4) {
      c.standOff = B.standOffTime * (0.5 + c.stubbornness);
    }

    // ---------------- desired velocity
    const calmState = c.panic < 0.25 && pressure < 0.08;
    const tired = 1 - 0.45 * c.fatigue;
    const health = 0.5 + 0.5 * (s.hp / s.maxHp);
    const ground = map.speedAt(s.x, s.y);
    const urgency = clamp(c.panic * 1.25 + pressure * 0.45, 0, 1);
    const vmax = (c.walk + (c.run - c.walk) * urgency) * tired * health * ground;

    let dX = 0, dY = 0;
    // threat avoidance
    const fl = Math.sqrt(flX * flX + flY * flY);
    if (fl > 1e-4) { const m = Math.min(1.25, fl * 1.7) * B.fleeWeight * 0.32; dX += (flX / fl) * m * vmax; dY += (flY / fl) * m * vmax; }
    // separation (stronger when crowded)
    dX += sepX * B.separationWeight; dY += sepY * B.separationWeight;
    if (n > 0) {
      // cohesion: frightened sheep bunch up hard; calm sheep drift loosely
      const cx = coX / n - s.x, cy = coY / n - s.y, cl = Math.sqrt(cx * cx + cy * cy);
      if (cl > 0.5) { const k = B.cohesionWeight * c.loyalty * (0.35 + c.panic * 1.4) * Math.min(1, (cl - 0.5) / 1.5); dX += (cx / cl) * k * vmax; dY += (cy / cl) * k * vmax; }
      // alignment: follow neighbours, especially when they are running
      const k = B.alignmentWeight * (0.25 + c.panic + c.loyalty * 0.4);
      dX += (alX / n - s.vx) * k; dY += (alY / n - s.vy) * k;
    } else if (c.loyalty > 0.3) {
      // alone: seek the nearest flock (sheep hate being alone)
      const cl = w.nearestCluster(s.x, s.y, (k) => k.n > 1);
      if (cl) { const cx = cl.x - s.x, cy = cl.y - s.y, d = Math.sqrt(cx * cx + cy * cy); if (d < 18 && d > 1) { const k = 0.35 * c.loyalty; dX += (cx / d) * k * c.walk; dY += (cy / d) * k * c.walk; } }
    }

    // environmental attraction (only when calm enough to think about it)
    c.grazing = false;
    const cell = map.cellAt(s.x, s.y);
    if (calmState) {
      c.wanderT -= dt;
      const grassHere = map.grass[cell];
      const wp = c.thirst > 0.7 ? nearestWater(w, s.x, s.y, 18) : null;
      if (wp) {
        const wx = wp.x - s.x, wy = wp.y - s.y, d = Math.sqrt(wx * wx + wy * wy);
        if (d < 2.4) { c.thirst = Math.max(0, c.thirst - dt * 0.5); if (c.thirst < 0.1) c.wanderT = 0; }
        if (d > 1.2) { dX += (wx / d) * c.walk * 0.6; dY += (wy / d) * c.walk * 0.6; }
      } else if (c.hunger > 0.25 && grassHere >= B.grazeMinGrass) {
        c.grazing = true;
        const eat = Math.min(map.grass[cell], B.eatRate * dt * (0.5 + c.hunger));
        map.grass[cell] -= eat; map.grazed[cell] = 1;
        c.hunger = Math.max(0, c.hunger - eat * 4);
        let mult = 1;
        if (w.mode === 'skirmish') {
          const z = map.zoneOf[cell];
          const owner = z >= 0 ? map.zones[z].owner : -1;
          mult = owner < 0 ? rights.neutral : owner === s.owner ? rights.own : rights.enemy;
          if (c.thirst > 0.85) mult *= 0.5;
        }
        c.wool = Math.min(B.fleeceCapacity, c.wool + eat * c.woolPerGrass * mult);
      } else if (c.hunger > 0.25 && c.wanderT <= 0) {
        // look around for better grass
        let best = -1, bx = 0, by = 0;
        for (let k = 0; k < 6; k++) {
          const d = R.dir(), dist = 1.5 + R.next() * 3;
          const tx = s.x + d.x * dist, ty = s.y + d.y * dist;
          if (!map.inside(Math.floor(tx), Math.floor(ty)) || map.isSolid(Math.floor(tx), Math.floor(ty))) continue;
          const g = map.grass[map.cellAt(tx, ty)];
          if (g > best) { best = g; bx = d.x; by = d.y; }
        }
        if (best >= 0) { c.wanderX = bx; c.wanderY = by; }
        c.wanderT = 2 + R.next() * 4;
      } else if (c.wanderT <= 0) {
        const d = R.dir(); c.wanderX = d.x; c.wanderY = d.y; c.wanderT = 3 + R.next() * 6 * (1.2 - c.curiosity);
        if (c.fatigue > B.lieDownFatigue || R.next() < 0.04 * (1 - c.curiosity)) { c.lying = 6 + R.next() * 10; }
      }
      if (!c.grazing) { const k = B.wanderWeight * (0.4 + c.curiosity) * c.walk; dX += c.wanderX * k; dY += c.wanderY * k; }
      else { dX *= 0.25; dY *= 0.25; }
    }

    // obstacle avoidance
    const [wx, wy] = map.wallForce(s.x, s.y, 0.95);
    dX += wx * B.wallWeight * 0.35 * Math.max(vmax, 1); dY += wy * B.wallWeight * 0.35 * Math.max(vmax, 1);

    // clamp to what this sheep can do, then accelerate toward it
    const dl = Math.sqrt(dX * dX + dY * dY);
    if (dl > vmax) { dX = (dX / dl) * vmax; dY = (dY / dl) * vmax; }
    const gain = Math.min(1, (calmState ? 2.2 : 5.5) * dt);
    s.vx += (dX - s.vx) * gain; s.vy += (dY - s.vy) * gain;
    const sp = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
    if (sp > c.walk * 1.1) c.fatigue = Math.min(1, c.fatigue + B.fatigueRate * dt * (sp / c.run) * 1.5);
    else c.fatigue = Math.max(0, c.fatigue - B.fatigueRecover * dt);

    integrate(w, s);
    s.pose = c.grazing ? 'graze' : sp > c.walk * 1.35 ? 'run' : sp > 0.12 ? 'walk' : 'idle';
  }
}

function integrate(w: World, s: Entity) {
  const nx = s.x + s.vx * w.dt, ny = s.y + s.vy * w.dt;
  const [rx, ry] = w.map.resolve(s.x, s.y, nx, ny, s.r);
  // if a wall stopped us, drop the blocked component so it doesn't build up
  if (Math.abs(rx - nx) > 1e-4 || Math.abs(ry - ny) > 1e-4) { s.vx = (rx - s.x) / w.dt; s.vy = (ry - s.y) / w.dt; }
  s.x = rx; s.y = ry;
  const sp = s.vx * s.vx + s.vy * s.vy;
  if (sp > 0.01) { const l = Math.sqrt(sp); s.hx = s.vx / l; s.hy = s.vy / l; }
}

function nearestWater(w: World, x: number, y: number, maxD: number) {
  let best: { x: number; y: number } | null = null, bd = maxD * maxD;
  for (const p of w.map.waterPoints) { const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; best = p; } }
  return best;
}
