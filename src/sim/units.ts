import type { World, Cluster } from './world';
import type { Entity, Order } from './types';
import { findPath } from './pathfinding';
import { clamp, hyp, norm, rotateStep } from './vec';

/**
 * Dog behaviours (brief §9). A command never moves sheep: it decides where the DOG goes, how fast,
 * and how much pressure it radiates (its `state`). Sheep react to that through their own brains.
 * Flanking dogs circle at the edge of the flight zone; driving dogs hold the balance point behind
 * the flock; a dog that blunders straight through a flock will split it.
 */
export function orderSystem(w: World) {
  for (const u of w.entities) {
    if (!u.alive || !u.mover) continue;
    if (u.kind === 'dog') dogThink(w, u);
    else if (u.kind === 'human' || u.kind === 'vehicle') unitThink(w, u);
  }
}

function popOrder(u: Entity, fallback: Order = { type: 'hold' }) {
  u.orders.shift();
  if (!u.orders.length) u.orders.push({ ...fallback });
}

function goTo(u: Entity, x: number, y: number, speed: number) {
  const m = u.mover!;
  m.goalX = x; m.goalY = y; m.speed = speed; m.arrived = false;
}

function stay(u: Entity) { const m = u.mover!; m.goalX = u.x; m.goalY = u.y; m.speed = 0; m.arrived = true; m.path.length = 0; }

/** Re-acquire the flock this dog is working: the cluster closest to where it last was. */
function trackFlock(w: World, d: Entity, seedX?: number, seedY?: number): Cluster | null {
  const dog = d.dog!;
  const sx = seedX ?? (dog.fn > 0 ? dog.fx : d.x), sy = seedY ?? (dog.fn > 0 ? dog.fy : d.y);
  const c = w.nearestCluster(sx, sy);
  if (c) { dog.fx = c.x; dog.fy = c.y; dog.fr = c.r; dog.fn = c.n; }
  else dog.fn = 0;
  return c;
}

function nearestOwn(w: World, u: Entity, kind: Entity['kind'], type?: string): Entity | null {
  let best: Entity | null = null, bd = Infinity;
  for (const e of w.entities) if (e.alive && e.kind === kind && e.owner === u.owner && (!type || e.type === type)) { const d = (e.x - u.x) ** 2 + (e.y - u.y) ** 2; if (d < bd) { bd = d; best = e; } }
  return best;
}

function dogThink(w: World, d: Entity) {
  const dog = d.dog!, def = dog.def, B = w.balance.dogs, R = w.rng, dt = w.dt;
  if (!d.orders.length) d.orders.push({ type: def.id === 'guardian' ? 'guard' : 'hold' });
  const o = d.orders[0];
  const first = !o.started; o.started = true;

  // shepherd's aura: steadier, quicker dogs near their handler
  const sh = nearestOwn(w, d, 'human', 'shepherd');
  const aura = sh && (sh.x - d.x) ** 2 + (sh.y - d.y) ** 2 < sh.human!.auraRadius ** 2 ? sh.human!.auraBonus : 0;
  const imprecision = def.imprecision * (aura ? 0.5 : 1);
  const wb = R.dir();
  dog.wobbleX = dog.wobbleX * 0.97 + wb.x * imprecision * 0.12; dog.wobbleY = dog.wobbleY * 0.97 + wb.y * imprecision * 0.12;

  // stamina
  const tired = dog.stamina <= 0.05 * def.stamina;
  const run = def.runSpeed * (1 + aura) * (tired ? B.tiredSpeedFactor : 1);
  const walk = def.walkSpeed * (1 + aura);
  dog.bark = Math.max(0, dog.bark - dt);

  // predators nearby: bark (deters them), guardians give chase
  const threat = nearestPredator(w, d.x, d.y, def.id === 'guardian' ? 11 : 6);
  if (threat && (o.type === 'hold' || o.type === 'lieDown' || o.type === 'guard')) {
    dog.bark = 0.6;
    if (def.id === 'guardian' || o.type === 'guard') { goTo(d, threat.x, threat.y, run); dog.state = 'run'; dog.tx = threat.x; dog.ty = threat.y; return finishPose(d); }
  }

  switch (o.type) {
    case 'move': {
      goTo(d, o.x!, o.y!, hyp(o.x! - d.x, o.y! - d.y) > 3 ? run : walk);
      dog.state = d.mover!.speed > walk ? 'run' : 'walk';
      dog.tx = o.x!; dog.ty = o.y!;
      if (d.mover!.arrived || hyp(o.x! - d.x, o.y! - d.y) < 0.35) popOrder(d);
      break;
    }
    case 'hold': case 'stop': stay(d); dog.state = 'hold'; dog.tx = d.x; dog.ty = d.y; break;
    case 'lieDown': stay(d); dog.state = 'lie'; dog.tx = d.x; dog.ty = d.y; break;
    case 'guard': {
      // livestock guardian: stay with the nearest flock (or the guard point), facing outwards
      const c = trackFlock(w, d, o.x ?? undefined, o.y ?? undefined);
      if (c) {
        const [dx, dy] = norm(d.x - c.x, d.y - c.y);
        const tx = c.x + (dx || 1) * (c.r + 1.5), ty = c.y + (dy || 0) * (c.r + 1.5);
        if (hyp(tx - d.x, ty - d.y) > 1.5) goTo(d, tx, ty, walk); else stay(d);
        dog.tx = tx; dog.ty = ty;
      } else stay(d);
      dog.state = 'hold';
      break;
    }
    case 'comeBye': case 'awayToMe': {
      const c = trackFlock(w, d, first ? d.x : undefined, first ? d.y : undefined);
      if (!c) { popOrder(d); break; }
      const sign: 1 | -1 = o.type === 'comeBye' ? 1 : -1; // clockwise on screen = come bye
      const ro = c.r + def.workDistance;
      const dist = hyp(d.x - c.x, d.y - c.y);
      let [ux, uy] = norm(d.x - c.x, d.y - c.y); if (!ux && !uy) ux = 1;
      let tx: number, ty: number;
      if (dist > ro + 2.5) { tx = c.x + ux * ro; ty = c.y + uy * ro; }
      else { const [rx, ry] = rotateStep(ux, uy, 0.75, sign); [tx, ty] = orbitPoint(w, c, rx, ry, ro, sign); }
      tx += dog.wobbleX; ty += dog.wobbleY;
      goTo(d, tx, ty, run * B.flankSpeedFactor); dog.state = 'run'; dog.tx = tx; dog.ty = ty;
      break;
    }
    case 'walkUp': {
      const c = trackFlock(w, d, first ? d.x : undefined, first ? d.y : undefined);
      if (!c) { popOrder(d); break; }
      const [ux, uy] = norm(c.x - d.x, c.y - d.y);
      const dist = hyp(c.x - d.x, c.y - d.y);
      const stopAt = c.r + 1.1;
      if (dist > stopAt) { const tx = d.x + ux * 1.5 + dog.wobbleX, ty = d.y + uy * 1.5 + dog.wobbleY; goTo(d, tx, ty, walk * (dist > c.r + def.workDistance + 4 ? 1.6 : B.walkUpSpeedFactor * 2)); dog.tx = tx; dog.ty = ty; }
      else { stay(d); dog.tx = d.x; dog.ty = d.y; }
      dog.state = 'walk';
      break;
    }
    case 'getBack': {
      const c = trackFlock(w, d, first ? d.x : undefined, first ? d.y : undefined);
      if (!c) { popOrder(d); break; }
      if (first) o.dist = hyp(d.x - c.x, d.y - c.y) + B.getBackDistance;
      const [ux, uy] = norm(d.x - c.x, d.y - c.y);
      const tx = c.x + ux * o.dist!, ty = c.y + uy * o.dist!;
      dog.tx = tx; dog.ty = ty;
      if (hyp(tx - d.x, ty - d.y) < 0.5) { popOrder(d); stay(d); dog.state = 'hold'; }
      else { goTo(d, tx, ty, walk); dog.state = 'walk'; }
      break;
    }
    case 'recall': {
      if (!sh) { popOrder(d); break; }
      dog.tx = sh.x + 0.8; dog.ty = sh.y + 0.8;
      goTo(d, dog.tx, dog.ty, run); dog.state = 'run';
      if (hyp(sh.x - d.x, sh.y - d.y) < 1.6) { popOrder(d); stay(d); }
      break;
    }
    case 'drive': {
      const c = trackFlock(w, d, first ? d.x : undefined, first ? d.y : undefined);
      if (!c) { popOrder(d); break; }
      if (hyp(c.x - o.x!, c.y - o.y!) < 1.2 + c.r * 0.35) { popOrder(d); stay(d); dog.state = 'hold'; w.emit('info', `${d.name}: flock delivered.`, d.owner, c.x, c.y); break; }
      pushCluster(w, d, c, o.x!, o.y!, run, walk);
      break;
    }
    case 'gather': {
      // A real fetch: bring outlying groups into the main group, then bring the whole flock to the point.
      const P = { x: o.x!, y: o.y! };
      const radius = B.gatherRadius;
      const groups = w.clusters.filter((c) => hyp(c.x - P.x, c.y - P.y) < radius + c.r);
      if (!groups.length) { popOrder(d); break; }
      // main group: the biggest group, nearer the point breaking ties
      let main = groups[0];
      for (const c of groups) if (c.n - hyp(c.x - P.x, c.y - P.y) * 0.08 > main.n - hyp(main.x - P.x, main.y - P.y) * 0.08) main = c;
      // sticky target so the dog doesn't dither between groups
      let target: Cluster | null = null;
      if (o.ax !== undefined) {
        let bd = 16;
        for (const c of groups) { const dd = (c.x - o.ax) ** 2 + (c.y - o.ay!) ** 2; if (dd < bd) { bd = dd; target = c; } }
        if (target === main && groups.length > 1) target = null;
      }
      if (!target) {
        if (groups.length > 1) {
          // nearest outlier to the dog first (cheapest fetch), weighted toward the far ones
          let bs = Infinity;
          for (const c of groups) { if (c === main) continue; const sc = hyp(c.x - d.x, c.y - d.y) - hyp(c.x - main.x, c.y - main.y) * 0.4; if (sc < bs) { bs = sc; target = c; } }
        } else target = main;
      }
      const t = target!;
      o.ax = t.x; o.ay = t.y;
      dog.fx = t.x; dog.fy = t.y; dog.fr = t.r; dog.fn = t.n;
      if (t !== main) { pushCluster(w, d, t, main.x, main.y, run, walk); break; }
      const loose = hyp(t.x - P.x, t.y - P.y) - t.r;
      if (loose < B.gatherLooseDistance) {
        // gathered: hold the balance point on the far side, lying down to keep them calm
        const [ux, uy] = norm(t.x - P.x, t.y - P.y);
        const tx = t.x + (ux || 1) * (t.r + def.workDistance), ty = t.y + uy * (t.r + def.workDistance);
        dog.tx = tx; dog.ty = ty;
        if (hyp(tx - d.x, ty - d.y) > 1) { goTo(d, tx, ty, walk); dog.state = 'walk'; } else { stay(d); dog.state = 'lie'; }
        break;
      }
      pushCluster(w, d, t, P.x, P.y, run, walk);
      break;
    }
    case 'shed': {
      const c = trackFlock(w, d, o.x, o.y);
      if (!c) { popOrder(d); break; }
      let gx = 0, gy = 0, gn = 0, hx = 0, hy = 0, hn = 0;
      for (const id of c.members) {
        const s = w.byId.get(id)!;
        if (hyp(s.x - o.x!, s.y - o.y!) < B.shedGroupRadius) { gx += s.x; gy += s.y; gn++; } else { hx += s.x; hy += s.y; hn++; }
      }
      // the two groups may already be apart (different clusters): look for the shed group itself
      if (!gn || !hn) { popOrder(d); stay(d); dog.state = 'hold'; w.emit('info', `${d.name}: shed complete.`, d.owner); break; }
      gx /= gn; gy /= gn; hx /= hn; hy /= hn;
      const mx = (gx * hn + hx * gn) / (gn + hn), my = (gy * hn + hy * gn) / (gn + hn);
      if (!o.ax) o.ax = 0;
      const [ux, uy] = norm(hx - gx, hy - gy);
      if (o.ax === 0) {
        // come in through the gap from the side
        const tx = mx + dog.wobbleX * 0.5, ty = my + dog.wobbleY * 0.5;
        goTo(d, tx, ty, run); dog.state = 'run'; dog.tx = tx; dog.ty = ty;
        if (hyp(tx - d.x, ty - d.y) < 0.8) o.ax = 1;
      } else {
        // turn to face the main flock and hold it off while the shed group drifts away
        const tx = mx + ux * 1.2, ty = my + uy * 1.2;
        goTo(d, tx, ty, walk); dog.state = 'hold'; dog.tx = tx; dog.ty = ty;
      }
      break;
    }
    case 'sabotage': popOrder(d); break;
  }
  finishPose(d);
}

/**
 * Get to the balance point behind cluster `c` (opposite destination P) without cutting through the
 * flock, then walk on to push it toward P, easing off when the sheep start running.
 */
function pushCluster(w: World, d: Entity, c: Cluster, px: number, py: number, run: number, walk: number) {
  const dog = d.dog!, def = dog.def;
  let [ux, uy] = norm(c.x - px, c.y - py); if (!ux && !uy) ux = 1;
  const ro = c.r + def.workDistance;
  [ux, uy] = reachableSide(w, c.x, c.y, ux, uy, ro);
  const bx = c.x + ux * ro + dog.wobbleX, by = c.y + uy * ro + dog.wobbleY;
  const toB = hyp(bx - d.x, by - d.y);
  if (toB > 1.4) {
    // flank: if the straight line to the balance point passes through the flock, circle round it
    const ddx = d.x - c.x, ddy = d.y - c.y, dd = hyp(ddx, ddy) || 1;
    const t = clamp(((c.x - d.x) * (bx - d.x) + (c.y - d.y) * (by - d.y)) / (toB * toB), 0, 1);
    const cx = d.x + (bx - d.x) * t, cy = d.y + (by - d.y) * t;
    const passesThrough = hyp(cx - c.x, cy - c.y) < c.r + def.workDistance * 0.65;
    let tx = bx, ty = by;
    if (passesThrough || dd < ro * 0.8) {
      const cross = ddx * (by - c.y) - ddy * (bx - c.x);
      const sign: 1 | -1 = cross > 0 ? 1 : -1;
      const [rx, ry] = rotateStep(ddx / dd, ddy / dd, 0.75, sign);
      const rr = Math.max(ro, Math.min(dd, ro + 1.5));
      [tx, ty] = orbitPoint(w, c, rx, ry, rr, sign);
    }
    goTo(d, tx, ty, run); dog.state = 'run'; dog.tx = tx; dog.ty = ty;
    return;
  }
  // at the balance point: walk on, but steady when the flock is already moving fast
  let panic = 0;
  for (const id of c.members) panic += w.byId.get(id)!.sheep!.panic;
  panic /= c.n;
  if (panic > 0.6) { stay(d); dog.state = 'lie'; dog.tx = d.x; dog.ty = d.y; return; }
  const tx = d.x - ux * 1.2, ty = d.y - uy * 1.2;
  goTo(d, tx, ty, walk * (panic > 0.35 ? 0.4 : 0.85)); dog.state = panic > 0.35 ? 'hold' : 'walk'; dog.tx = tx; dog.ty = ty;
}

/**
 * The ideal side may be in a stream or behind a fence. Swing round the flock (alternating
 * directions) to the nearest side the dog can actually stand on with a clear line to the sheep.
 */
function reachableSide(w: World, cx: number, cy: number, ux: number, uy: number, ro: number): [number, number] {
  const ok = (x: number, y: number) => { const px = cx + x * ro, py = cy + y * ro; return !w.map.isSolid(Math.floor(px), Math.floor(py)) && w.map.lineClear(cx, cy, px, py); };
  if (ok(ux, uy)) return [ux, uy];
  let ax = ux, ay = uy, bx = ux, by = uy;
  for (let k = 0; k < 10; k++) {
    [ax, ay] = rotateStep(ax, ay, 0.33, 1); if (ok(ax, ay)) return [ax, ay];
    [bx, by] = rotateStep(bx, by, 0.33, -1); if (ok(bx, by)) return [bx, by];
  }
  return [ux, uy];
}

/** A flanking waypoint on the flock's side of any water/fence: pull in closer, else swing further round. */
function orbitPoint(w: World, c: Cluster, ux: number, uy: number, rr: number, sign: 1 | -1): [number, number] {
  const ok = (x: number, y: number) => !w.map.isSolid(Math.floor(x), Math.floor(y)) && w.map.lineClear(c.x, c.y, x, y);
  let ax = ux, ay = uy;
  for (let k = 0; k < 8; k++) {
    for (const f of [1, 0.8, 0.6]) { const r = Math.max(c.r + 0.9, rr * f), x = c.x + ax * r, y = c.y + ay * r; if (ok(x, y)) return [x, y]; }
    [ax, ay] = rotateStep(ax, ay, 0.35, sign);
  }
  return [c.x + ux * rr, c.y + uy * rr];
}

function nearestPredator(w: World, x: number, y: number, r: number): Entity | null {
  let best: Entity | null = null, bd = r * r;
  w.agentHash.query(x, y, r, (id) => { const e = w.byId.get(id)!; if (e.kind === 'predator' && e.alive && e.pred!.state !== 'flee') { const d = (e.x - x) ** 2 + (e.y - y) ** 2; if (d < bd) { bd = d; best = e; } } });
  return best;
}

function finishPose(d: Entity) {
  const dog = d.dog!;
  const sp = hyp(d.vx, d.vy);
  if (dog.bark > 0 && sp < 1) d.pose = 'bark';
  else if (dog.state === 'lie' && sp < 0.3) d.pose = 'lie';
  else if (sp > dog.def.walkSpeed * 1.3) d.pose = 'run';
  else if (sp > 0.2) d.pose = 'herd';
  else d.pose = 'idle';
  // stamina
  if (sp > dog.def.walkSpeed * 1.3) dog.stamina = Math.max(0, dog.stamina - 1 / 30);
  else dog.stamina = Math.min(dog.def.stamina, dog.stamina + (1 / 30) * 0.35 * 3);
}

function unitThink(w: World, u: Entity) {
  if (!u.orders.length) { stay(u); u.pose = 'idle'; return; }
  const o = u.orders[0];
  const speed = u.human ? u.human.speed : u.veh!.speed;
  switch (o.type) {
    case 'move': case 'walkUp': case 'drive': case 'gather': {
      goTo(u, o.x!, o.y!, speed);
      if (u.mover!.arrived || hyp(o.x! - u.x, o.y! - u.y) < 0.4) { u.orders.shift(); if (!u.orders.length) stay(u); }
      break;
    }
    case 'sabotage': {
      // farmhand: walk up to an enemy structure or fence and take it apart, unless defended
      const t = o.targetId ? w.byId.get(o.targetId) : null;
      let tx = o.x!, ty = o.y!;
      if (t) { if (!t.alive) { u.orders.shift(); break; } tx = t.x; ty = t.y; }
      const reach = t ? t.r + 0.9 : 0.9;
      if (hyp(tx - u.x, ty - u.y) > reach) { goTo(u, tx, ty, speed); u.work = 0; break; }
      stay(u);
      const dmg = (u.human?.sabotage ?? 0) * w.dt;
      if (!dmg) { u.orders.shift(); break; }
      if (defended(w, u, tx, ty)) { u.pose = 'idle'; if (w.tick % 90 === 0) w.emit('info', `${u.name} can't work — the site is guarded.`, u.owner, tx, ty); break; }
      u.pose = 'work';
      if (t) {
        t.hp -= dmg;
        if (t.hp <= 0) { w.kill(t); w.emit('announce', `Enemy ${t.name.toLowerCase()} dismantled.`, u.owner, t.x, t.y); w.emit('alert', `${t.name} sabotaged!`, t.owner, t.x, t.y); u.orders.shift(); }
      } else if (sabotageEdge(w, u, tx, ty, dmg)) u.orders.shift();
      break;
    }
    default: stay(u); u.orders.shift(); break;
  }
  const sp = hyp(u.vx, u.vy);
  if (u.pose !== 'work') u.pose = sp > 0.2 ? 'walk' : 'idle';
}

/** Saboteurs can't work while an enemy dog or person stands guard nearby. */
function defended(w: World, u: Entity, x: number, y: number) {
  let yes = false;
  w.agentHash.query(x, y, 4, (id) => { const e = w.byId.get(id)!; if (e.alive && e.owner >= 0 && e.owner !== u.owner && (e.kind === 'dog' || e.kind === 'human') && hyp(e.x - x, e.y - y) < 4) yes = true; });
  return yes;
}

function sabotageEdge(w: World, u: Entity, x: number, y: number, dmg: number): boolean {
  const m = w.map, cx = Math.floor(x), cy = Math.floor(y);
  let best: { kind: 'v' | 'h'; i: number; ex: number; ey: number } | null = null, bd = 2.2;
  for (let yy = cy - 1; yy <= cy + 1; yy++) for (let xx = cx - 1; xx <= cx + 1; xx++) {
    if (xx >= 0 && xx <= m.w && yy >= 0 && yy < m.h) { const i = yy * (m.w + 1) + xx; if (m.vEdge[i] && m.vOwner[i] >= 0 && m.vOwner[i] !== u.owner) { const d = hyp(xx - x, yy + 0.5 - y); if (d < bd) { bd = d; best = { kind: 'v', i, ex: xx, ey: yy }; } } }
    if (xx >= 0 && xx < m.w && yy >= 0 && yy <= m.h) { const i = yy * m.w + xx; if (m.hEdge[i] && m.hOwner[i] >= 0 && m.hOwner[i] !== u.owner) { const d = hyp(xx + 0.5 - x, yy - y); if (d < bd) { bd = d; best = { kind: 'h', i, ex: xx, ey: yy }; } } }
  }
  if (!best) return true;
  const hp = best.kind === 'v' ? (m.vHp[best.i] -= dmg) : (m.hHp[best.i] -= dmg);
  u.pose = 'work';
  if (hp <= 0) {
    const owner = best.kind === 'v' ? m.vOwner[best.i] : m.hOwner[best.i];
    m.setEdge(best.kind, best.ex, best.ey, 0);
    // a gate whose edge was destroyed is gone too
    for (const g of w.entities) if (g.alive && g.bld?.gateEdges?.some((e) => e.kind === best!.kind && e.x === best!.ex && e.y === best!.ey)) { for (const e of g.bld.gateEdges) m.setEdge(e.kind, e.x, e.y, 0); w.kill(g); }
    w.emit('alert', 'Fence integrity compromised.', owner, best.ex, best.ey);
    return false;
  }
  return false;
}

/** Path-following movement for every non-sheep mover. */
export function moveSystem(w: World) {
  const map = w.map, dt = w.dt;
  for (const u of w.entities) {
    if (!u.alive || !u.mover) continue;
    const m = u.mover;
    let dx = 0, dy = 0;
    if (m.speed > 0 && !m.arrived) {
      // straight line if possible, else A* (throttled), else keep last path
      const direct = map.lineClear(u.x, u.y, m.goalX, m.goalY);
      let tx = m.goalX, ty = m.goalY;
      if (!direct) {
        const last = m.path[m.path.length - 1];
        const stale = !last || hyp(last.x - m.goalX, last.y - m.goalY) > 1 || w.tick >= m.repathAt;
        if (stale && w.tick >= m.repathAt - 20) { m.path = findPath(map, u.x, u.y, m.goalX, m.goalY); m.repathAt = w.tick + 30; }
        while (m.path.length > 1 && hyp(m.path[0].x - u.x, m.path[0].y - u.y) < 0.35) m.path.shift();
        if (m.path.length) { tx = m.path[0].x; ty = m.path[0].y; }
      } else m.path.length = 0;
      const ddx = tx - u.x, ddy = ty - u.y, dist = hyp(ddx, ddy);
      if (dist < 0.12 && (direct || m.path.length <= 1)) m.arrived = true;
      else {
        const sp = Math.min(m.speed * map.speedAt(u.x, u.y), dist / dt);
        dx = (ddx / dist) * sp; dy = (ddy / dist) * sp;
      }
    }
    const agility = u.kind === 'dog' ? 9 : u.kind === 'vehicle' ? 3 : 7;
    const g = Math.min(1, agility * dt);
    u.vx += (dx - u.vx) * g; u.vy += (dy - u.vy) * g;
    const nx = u.x + u.vx * dt, ny = u.y + u.vy * dt;
    const [rx, ry] = map.resolve(u.x, u.y, nx, ny, u.r);
    u.x = rx; u.y = ry;
    const sp2 = u.vx * u.vx + u.vy * u.vy;
    if (sp2 > 0.04) { const l = Math.sqrt(sp2); u.hx = u.vx / l; u.hy = u.vy / l; }
  }
}
