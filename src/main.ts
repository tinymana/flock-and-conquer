import { Application } from 'pixi.js';
import './styles.css';
import { SpriteBank } from './render/assets';
import { Menu, SkirmishSetup } from './ui/menu';
import { Session } from './game/session';
import { createHerdingWorld, createSkirmishWorld } from './sim/mapgen';
import { placementError } from './sim/economy';

const BASE = `${import.meta.env.BASE_URL}assets/`;
const app = document.getElementById('app')!;
const prefs = { edgeScroll: true };

declare global { interface Window { __FC?: any } }

async function boot() {
  const loading = document.createElement('div');
  loading.className = 'loading';
  loading.innerHTML = `<img src="${BASE}brand/crest.png" alt="Flock &amp; Conquer"/><div class="bar"><i></i></div><p>MUSTERING THE FLOCK…</p>`;
  app.appendChild(loading);
  const pixi = new Application();
  await pixi.init({ resizeTo: window, background: '#0d1310', antialias: false, autoStart: false, resolution: Math.min(2, devicePixelRatio || 1), autoDensity: true, preference: 'webgl' });
  pixi.ticker.stop();
  const bank = new SpriteBank(BASE);
  await bank.load((p) => ((loading.querySelector('.bar i') as HTMLElement).style.width = `${Math.round(p * 100)}%`));
  loading.remove();

  let session: Session | null = null;
  let menu: Menu | null = null;
  const showMenu = () => {
    session = null;
    menu = new Menu(BASE, { herding: startHerding, skirmish: startSkirmish }, prefs);
    app.appendChild(menu.root);
    window.__FC = { state: 'menu', bank };
  };
  const start = (factory: () => any) => {
    menu?.destroy(); menu = null;
    session = new Session(pixi, bank, factory(), BASE, factory, showMenu, app);
    session.input.edgeScroll = prefs.edgeScroll;
    // test/automation hook (used by the e2e smoke test and handy in the console)
    window.__FC = { state: 'playing', session, api: { placementError }, get world() { return session!.world; } };
  };
  const startHerding = () => start(() => createHerdingWorld('pasture-one'));
  const startSkirmish = (o: SkirmishSetup) => start(() => createSkirmishWorld({
    seed: o.seed, ai: o.ai,
    balance: { fog: { enabled: o.fog }, predators: { raidInterval: o.predators ? 150 : 0 }, victory: { dominationFraction: o.domination, timeLimit: o.timeLimit } },
  }));
  const q = new URLSearchParams(location.search);
  if (q.get('mode') === 'herding') start(() => createHerdingWorld(q.get('seed') ?? 'trial-1'));
  else if (q.get('mode') === 'skirmish') start(() => createSkirmishWorld({ seed: q.get('seed') ?? 'skirmish-1', ai: q.get('ai') ?? 'balanced' }));
  else showMenu();
}

boot().catch((e) => {
  console.error(e);
  app.innerHTML = `<div class="fatal"><h1>Flock &amp; Conquer couldn't start</h1><p>${String(e?.message ?? e)}</p><p>This game needs WebGL.</p></div>`;
});
