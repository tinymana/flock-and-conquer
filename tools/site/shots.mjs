// Website screenshots from real play: boots the built game in headless Chrome, scripts a few
// minutes of herding and skirmish through the window.__FC test hook, and saves WebP images to site/assets.
//   npm run build && node tools/site/shots.mjs
import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const TMP = 'tests/e2e/out/site'; mkdirSync(TMP, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--port', '4174', '--strictPort'], { stdio: 'pipe' });
await new Promise((r) => { server.stdout.on('data', (d) => { if (String(d).includes('4174')) r(); }); setTimeout(r, 6000); });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const wait = (ms) => page.waitForTimeout(ms);
const shot = async (name) => { await page.screenshot({ path: `${TMP}/${name}.png` }); console.log('shot', name, new Date().toISOString().slice(11, 19)); };
const steps = (sec) => page.evaluate((n) => { const w = window.__FC.world; for (let i = 0; i < n; i++) w.step(); }, Math.round(sec * 30));
const hud = (on) => page.evaluate((v) => { document.querySelector('.hud').style.display = v ? '' : 'none'; }, on);

await page.goto('http://localhost:4174/');
await page.waitForSelector('.menu-panel'); await wait(1200); await shot('shot-menu');

// herding: gather, then drive to the gate mouth
await page.goto('http://localhost:4174/?mode=herding&seed=trial-1');
await page.waitForSelector('.hud'); await wait(800);
await page.evaluate(() => { const w = window.__FC.world, d = w.entities.find((e) => e.kind === 'dog'); w.submit({ t: 'order', player: 0, units: [d.id], order: { type: 'gather', x: 23, y: 11 }, queue: false }); });
await steps(100);
await page.evaluate(() => { const w = window.__FC.world, d = w.entities.find((e) => e.kind === 'dog'); w.submit({ t: 'order', player: 0, units: [d.id], order: { type: 'drive', x: 26.5, y: 9.8 }, queue: false }); });
await steps(55);
await page.evaluate(() => { const { session } = window.__FC, w = session.world, d = w.entities.find((e) => e.kind === 'dog'); session.renderer.camera.zoom = 1.45; session.renderer.centerOn(d.x - 1, d.y - 3); session.renderer.selected.clear(); session.renderer.selected.add(d.id); });
await wait(1500); await shot('shot-herding');
await hud(false); await page.evaluate(() => { window.__FC.session.renderer.camera.zoom = 1.25; }); await wait(800); await shot('hero'); await hud(true);
await page.keyboard.press('F3'); await page.evaluate(() => { window.__FC.session.renderer.camera.zoom = 1.6; }); await wait(1200); await shot('shot-debug'); await page.keyboard.press('F3');

// skirmish: let the match develop, then look at the centre pastures and the sidebar
await page.goto('http://localhost:4174/?mode=skirmish&seed=skirmish-1');
await page.waitForSelector('.sidebar .card'); await wait(800);
await page.evaluate(() => { const w = window.__FC.world; w.players[0].isAI = true; w.players[0].personality = 'economist'; });
await steps(300);
await page.evaluate(() => { const { session } = window.__FC, w = session.world, hq = w.byId.get(w.players[0].hqId); session.renderer.camera.zoom = 1.05; session.renderer.centerOn(hq.x + 9, hq.y - 9); });
await wait(1800); await shot('shot-skirmish');
await page.evaluate(() => { const { session } = window.__FC, w = session.world; w.balance.fog.enabled = false; session.renderer.fog?.container && (session.renderer.fog.container.visible = false); session.renderer.camera.zoom = 0.62; session.renderer.centerOn(44, 44); });
await wait(1800); await shot('shot-territory');
await browser.close(); server.kill();
for (const n of ['shot-menu', 'shot-herding', 'hero', 'shot-debug', 'shot-skirmish', 'shot-territory']) {
  execFileSync('python3', ['-I', '-c', `from PIL import Image; im=Image.open('${TMP}/${n}.png').convert('RGB'); im.thumbnail((1600,1600)); im.save('site/assets/${n}.webp', quality=82)`]);
}
console.log('shots written to site/assets');
process.exit(0);
