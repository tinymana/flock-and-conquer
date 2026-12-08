import type { World } from './world';
import { hyp } from './vec';

/**
 * Neutral cattle (creative-director decision D-18: wandering obstacles). Cows amble between
 * grazing spots near home, pay no attention to dogs, and are heavy: dogs, people, vehicles and
 * predators that bump into one are pushed aside (sheep are shoved and steer round them in sheep.ts).
 */
export function cattleSystem(w: World) {
  const C = w.balance.cattle, R = w.rng, map = w.map, dt = w.dt;
  for (const c of w.entities) {
    if (!c.alive || c.kind !== 'cow') continue;
    const cow = c.cow!, m = c.mover!;
    cow.timer -= dt;
    if (m.arrived || m.speed === 0) {
      if (c.pose === 'walk') { c.pose = 'graze'; cow.timer = R.range(C.graze[0], C.graze[1]); m.speed = 0; }
      if (cow.timer <= 0) {
        for (let k = 0; k < 8; k++) {
          const d = R.dir(), r = R.range(1.5, C.wanderRadius);
          const tx = cow.homeX + d.x * r, ty = cow.homeY + d.y * r;
          if (map.inside(Math.floor(tx), Math.floor(ty)) && !map.isSolid(Math.floor(tx), Math.floor(ty)) && map.lineClear(c.x, c.y, tx, ty)) {
            m.goalX = tx; m.goalY = ty; m.speed = C.walkSpeed; m.arrived = false; c.pose = 'walk'; break;
          }
        }
        if (c.pose !== 'walk') cow.timer = 2;
      }
    }
    // heavy: push other agents out of the cow's body
    w.agentHash.query(c.x, c.y, c.r + 0.6, (id) => {
      if (id === c.id) return;
      const a = w.byId.get(id)!;
      if (!a.alive) return;
      const dx = a.x - c.x, dy = a.y - c.y, d = hyp(dx, dy) || 1e-6, min = c.r + a.r;
      if (d >= min) return;
      const k = (min - d) / d * (a.kind === 'cow' ? 0.5 : 1);
      const [nx, ny] = map.resolve(a.x, a.y, a.x + dx * k, a.y + dy * k, a.r);
      a.x = nx; a.y = ny;
    });
  }
}
