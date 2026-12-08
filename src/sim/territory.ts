import type { World } from './world';

/**
 * Grazing-zone control (the revision's foundational mechanic, like resource fields in C&C).
 *  - Influence in a zone = sum of a player's units/buildings standing in it (outposts weigh most).
 *  - Two players present: CONTESTED — nothing changes until one side is driven out.
 *  - Alone in an enemy zone: their control drains; at 0 the zone falls neutral and their outposts there fall.
 *  - Alone in a neutral zone WITH an outpost there: control builds to 100 and the zone becomes yours.
 *  - Alone in your own zone: control recovers to 100.
 */
export function territorySystem(w: World, dt: number) {
  const map = w.map, TB = w.balance.territory, np = w.players.length;
  const inf = map.zones.map(() => new Float32Array(np));
  const outpost = map.zones.map(() => new Int8Array(np));
  for (const e of w.entities) {
    if (!e.alive || e.owner < 0 || e.influence <= 0) continue;
    const z = map.zoneOf[map.cellAt(e.x, e.y)];
    if (z < 0) continue;
    inf[z][e.owner] += e.influence;
    if (e.bld?.def?.claimsZone) outpost[z][e.owner] = 1;
  }
  for (const zone of map.zones) {
    const I = inf[zone.id];
    const present: number[] = [];
    for (let p = 0; p < np; p++) if (I[p] > 0) present.push(p);
    const wasContested = zone.contested;
    zone.contested = present.length > 1;
    if (zone.contested) {
      if (!wasContested && zone.owner >= 0) w.emit('alert', `${zone.name} is contested!`, zone.owner, zone.cx, zone.cy);
      continue;
    }
    if (present.length === 0) continue;
    const p = present[0];
    if (zone.owner === p) { zone.control = Math.min(100, zone.control + TB.captureRate * I[p] * dt); continue; }
    if (zone.owner >= 0) {
      zone.control -= TB.decayRate * I[p] * dt;
      if (zone.control <= 0) {
        const lost = zone.owner;
        zone.owner = -1; zone.control = 0; zone.claimant = -1;
        for (const e of w.entities) if (e.alive && e.owner === lost && e.bld?.def?.claimsZone && e.bld.def.id !== 'ranch_hq' && e.bld.zone === zone.id) w.kill(e);
        zone.irrigation = 1;
        w.emit('alert', `Pasture lost: ${zone.name}.`, lost, zone.cx, zone.cy);
        w.emit('announce', `${zone.name} neutralised.`, p, zone.cx, zone.cy);
      }
      continue;
    }
    // neutral zone
    if (!outpost[zone.id][p]) { if (zone.claimant !== p) { zone.control = Math.max(0, zone.control - TB.decayRate * dt); if (zone.control === 0) zone.claimant = -1; } continue; }
    if (zone.claimant !== p) { zone.control = Math.max(0, zone.control - TB.decayRate * I[p] * dt); if (zone.control === 0) zone.claimant = p; continue; }
    zone.control += TB.captureRate * I[p] * dt;
    if (zone.control >= 100) {
      zone.control = 100; zone.owner = p;
      w.players[p].stats.zonesTaken++;
      w.emit('announce', 'New pasture acquired.', p, zone.cx, zone.cy);
      for (const q of w.players) if (q.id !== p) w.emit('alert', `Rival has claimed ${zone.name}.`, q.id, zone.cx, zone.cy);
    }
  }
}
