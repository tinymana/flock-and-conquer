// Render GLB models to isometric sprites for Flock & Conquer according to a JSON job list.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const [dir, jobsFile, out] = process.argv.slice(2); mkdirSync(out, { recursive: true });
const jobs = JSON.parse(readFileSync(jobsFile, 'utf8'));
const srv = spawn('python3', ['-I', '-m', 'http.server', '8812', '--directory', dir], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.goto('http://localhost:8812/index.html'); await page.waitForFunction(() => window.ready);
let loaded = '';
for (const j of jobs) {
  if (loaded !== j.model) { await page.evaluate((u) => window.loadModel(u), `models/${j.model}.glb`); loaded = j.model; }
  if (j.pose) await page.evaluate((q) => window.poseSheep(q.kind, q.p, q.opt || {}), j.pose);
  const png = await page.evaluate((j) => window.renderIso(j.az, j.K * 2, j.W * 2, j.H * 2, j.opts || {}), j);
  writeFileSync(`${out}/${j.name}.png`, Buffer.from(png.split(',')[1], 'base64'));
}
console.log('rendered', jobs.length);
await browser.close(); srv.kill(); process.exit(0);
