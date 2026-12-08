import type { World } from './world';

export interface Objective { text: string; done: boolean }
export interface MissionState {
  kind: 'herding' | 'skirmish';
  status: 'playing' | 'won' | 'lost';
  objectives: Objective[];
  winner: number;
  endTick: number;
  /** Herding: enclosure cells and the gate. */
  pen?: Set<number>;
  gateId?: number;
  inPen: number;
  total: number;
  /** Skirmish: domination countdown per player (seconds held). */
  hold: number[];
  result?: { time: number; medal: string; stress: number; lost: number; summary: string };
}

export function newMission(kind: MissionState['kind']): MissionState {
  return { kind, status: 'playing', objectives: [], winner: -1, endTick: 0, inPen: 0, total: 0, hold: [] };
}

export function missionSystem(w: World) {
  const m = w.mission;
  if (!m || m.status !== 'playing') return;
  if (m.kind === 'herding') herding(w, m); else skirmish(w, m);
}

function herding(w: World, m: MissionState) {
  if (w.tick % 3) return;
  let inPen = 0, total = 0, stress = 0;
  for (const e of w.entities) {
    if (!e.alive || e.kind !== 'sheep') continue;
    total++; stress += e.sheep!.stress;
    if (m.pen!.has(w.map.cellAt(e.x, e.y))) inPen++;
  }
  if (inPen > m.inPen && inPen === total) w.emit('announce', 'All sheep in the pen. Close the gate!', 0);
  m.inPen = inPen; m.total = total;
  const gate = w.byId.get(m.gateId!);
  const closed = !!gate && !gate.bld!.open;
  m.objectives = [
    { text: `Herd all ${total} sheep into the pen (${inPen}/${total})`, done: inPen === total },
    { text: 'Close the gate behind them', done: inPen === total && closed },
  ];
  if (inPen === total && closed && total > 0) {
    const H = w.balance.herding, t = w.time;
    const medal = t <= H.gold ? 'Gold' : t <= H.silver ? 'Silver' : 'Bronze';
    m.status = 'won'; m.winner = 0; m.endTick = w.tick;
    const avgStress = stress / Math.max(1, total);
    m.result = { time: t, medal, stress: avgStress, lost: 0, summary: `Flock secured in ${fmt(t)}. Average panic-seconds per sheep: ${avgStress.toFixed(1)}.` };
    w.emit('announce', 'Flock secured. Mission accomplished, shepherd.', 0);
  }
}

function skirmish(w: World, m: MissionState) {
  if (w.tick % 15) return;
  const V = w.balance.victory, zones = w.map.zones, need = Math.ceil(zones.length * V.dominationFraction);
  const dt = 15 * w.dt;
  if (!m.hold.length) m.hold = w.players.map(() => 0);
  for (const p of w.players) {
    const owned = zones.filter((z) => z.owner === p.id).length;
    if (owned >= need) {
      const before = m.hold[p.id];
      m.hold[p.id] += dt;
      if (before === 0) { w.emit('announce', `Domination in progress: hold ${need} zones for ${V.dominationHold}s.`, p.id); for (const q of w.players) if (q.id !== p.id) w.emit('alert', 'Warning: the enemy is close to total pasture domination!', q.id); }
      if (m.hold[p.id] >= V.dominationHold) return finish(w, m, p.id, 'Shear superiority achieved.');
    } else m.hold[p.id] = 0;
  }
  if (V.timeLimit > 0 && w.time >= V.timeLimit) {
    const score = (pid: number) => zones.filter((z) => z.owner === pid).length * 1000 + w.players[pid].stats.woolEarned + w.players[pid].sheepCount * 50;
    const best = w.players.reduce((a, b) => (score(b.id) > score(a.id) ? b : a));
    return finish(w, m, best.id, 'Time is up. Scores tallied.');
  }
  const me = w.players[0];
  const owned = zones.filter((z) => z.owner === 0).length;
  m.objectives = [
    { text: `Control ${need} of ${zones.length} grazing zones (${owned}/${need})`, done: owned >= need },
    { text: m.hold[0] > 0 ? `Hold them: ${Math.max(0, Math.ceil(V.dominationHold - m.hold[0]))}s remaining` : `Then hold them for ${V.dominationHold}s`, done: false },
    { text: `Protect your flock (${me.stats.lost} lost)`, done: me.stats.lost === 0 },
  ];
}

function finish(w: World, m: MissionState, winner: number, line: string) {
  m.status = winner === 0 ? 'won' : 'lost'; m.winner = winner; m.endTick = w.tick;
  const p = w.players[0];
  m.result = { time: w.time, medal: winner === 0 ? 'Victory' : 'Defeat', stress: 0, lost: p.stats.lost, summary: `${line} Wool earned ${Math.round(p.stats.woolEarned)}, sheep branded ${p.stats.captured}, rustled ${p.stats.rustled}, lost ${p.stats.lost}.` };
  w.emit('announce', winner === 0 ? 'Shear superiority achieved. Mission accomplished, shepherd.' : 'Our ranch has been out-grazed. Mission failed.', -1);
}

export function fmt(t: number) { const s = Math.floor(t); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
