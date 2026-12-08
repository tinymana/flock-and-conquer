// Simulation cost vs flock size (node, no rendering). Run: npx vitest run tests/perf.bench.ts --silent=false
import { test } from 'vitest';
import { createHerdingWorld } from '../src/sim/mapgen';
test('sim cost per tick by flock size', () => {
  for (const n of [25, 100, 200, 400, 800]) {
    const w = createHerdingWorld('perf');
    for (let i = 25; i < n; i++) w.addSheep('merino', 12 + (i % 25), 12 + Math.floor(i / 25) * 0.8 % 26);
    const dog = w.entities.find((e) => e.kind === 'dog')!;
    w.submit({ t: 'order', player: 0, units: [dog.id], order: { type: 'gather', x: 24, y: 20 }, queue: false });
    for (let i = 0; i < 60; i++) w.step(); // warm up
    const t0 = performance.now();
    for (let i = 0; i < 300; i++) w.step();
    const ms = (performance.now() - t0) / 300;
    process.stdout.write(`\nsheep ${String(n).padStart(4)}: ${ms.toFixed(3)} ms/tick  (${(ms * 30).toFixed(1)} ms of CPU per real second at 30 Hz)`);
  }
}, 120000);
