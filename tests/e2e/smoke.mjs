// Browser smoke test: boots the built game in headless Chrome, screenshots the menu, the herding
// trial and a skirmish, plays a few commands, and fails on console errors.
//   npm run build && node tests/e2e/smoke.mjs
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const OUT = 'tests/e2e/out'; mkdirSync(OUT, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], { stdio: 'pipe' });
await new Promise((r) => { server.stdout.on('data', (d) => { if (String(d).includes('4173')) r(); }); setTimeout(r, 6000); });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png` });
const wait = (ms) => page.waitForTimeout(ms);
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${info}`); if (!ok) failed++; };

try {
  await page.goto('http://localhost:4173/');
  await page.waitForSelector('.menu-panel', { timeout: 30000 });
  await wait(800); await shot('01-menu');
  check('menu has live buttons', (await page.$$('.mbtn')).length === 10);

  await page.click('.mbtn[data-i="0"]');
  await page.waitForSelector('.hud', { timeout: 20000 });
  await wait(1500); await shot('02-herding');
  const st = await page.evaluate(() => ({ sheep: window.__FC.world.entities.filter((e) => e.kind === 'sheep').length, tick: window.__FC.world.tick }));
  check('herding: 25 sheep and the sim is ticking', st.sheep === 25 && st.tick > 10, JSON.stringify(st));
  // send the dog with Gather via the command bar + map click
  await page.keyboard.press('f');
  await page.mouse.click(860, 560);
  await wait(6000);
  const dog = await page.evaluate(() => { const d = window.__FC.world.entities.find((e) => e.kind === 'dog'); return { order: d.orders[0]?.type, x: d.x, y: d.y }; });
  check('herding: dog took the Gather order', dog.order === 'gather', JSON.stringify(dog));
  await page.keyboard.press('F3'); await wait(600); await shot('03-herding-debug');
  await page.keyboard.press('F3');

  await page.goto('http://localhost:4173/?mode=skirmish&seed=skirmish-1');
  await page.waitForSelector('.sidebar .cards .card', { timeout: 30000 });
  await wait(2500); await shot('04-skirmish');
  await page.click('.card[data-item="shearing_shed"]');
  await wait(500);
  const job = await page.evaluate(() => window.__FC.world.players[0].structureJob?.item);
  check('skirmish: sidebar starts construction', job === 'shearing_shed', String(job));
  await page.evaluate(() => { const w = window.__FC.world; for (let i = 0; i < 30 * 45; i++) w.step(); });
  await wait(800);
  const ready = await page.evaluate(() => window.__FC.world.players[0].structureJob?.ready);
  check('skirmish: structure becomes ready to place', ready === true);
  await page.click('.card[data-item="shearing_shed"]');
  await wait(300);
  // find a valid site with the game's own placement rules, then click it on screen
  const spot = await page.evaluate(async () => {
    const { session } = window.__FC, w = session.world, hq = w.byId.get(w.players[0].hqId);
    const { placementError } = window.__FC.api;
    for (let r = 4; r < 8; r++) for (let dx = -r; dx <= r; dx++) {
      const cx = Math.floor(hq.x) + dx, cy = Math.floor(hq.y) - r;
      const ok = placementError ? !placementError(w, 0, 'shearing_shed', cx, cy) : true;
      if (ok) { session.renderer.centerOn(cx + 1, cy + 1); session.renderer.applyCamera(); return session.renderer.worldToScreen(cx + 1, cy + 1); }
    }
    return null;
  });
  await wait(300);
  const [px, py] = spot ?? [900, 470];
  await page.mouse.move(px, py); await wait(300); await shot('05-placing');
  for (const [ox, oy] of [[0, 0], [24, 12], [-24, 12], [0, 24], [32, 0], [-32, 0]]) {
    await page.mouse.click(px + ox, py + oy); await wait(400);
    if (await page.evaluate(() => window.__FC.world.entities.some((e) => e.type === 'shearing_shed' && e.owner === 0))) break;
  }
  const placed = await page.evaluate(() => window.__FC.world.entities.some((e) => e.type === 'shearing_shed' && e.owner === 0));
  check('skirmish: structure placed on the map', placed);
  await page.evaluate(() => { const w = window.__FC.world; for (let i = 0; i < 30 * 240; i++) w.step(); });
  await wait(1200); await shot('06-skirmish-later');
  const ai = await page.evaluate(() => { const w = window.__FC.world; return { zones: w.map.zones.filter((z) => z.owner === 1).length, aiBlds: w.entities.filter((e) => e.alive && e.owner === 1 && e.kind === 'building').length }; });
  check('skirmish: AI expands', ai.zones >= 2 && ai.aiBlds >= 2, JSON.stringify(ai));
} catch (e) { console.log('FAIL exception', e); failed++; }
check('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
await browser.close(); server.kill();
console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
