/**
 * Main menu over the supplied title art. The art's own baked-in buttons are covered by a live
 * panel (brief §20: no static baked buttons as controls). Keyboard: arrows + Enter, Esc = back.
 */
export interface MenuActions { herding: () => void; skirmish: (opts: SkirmishSetup) => void }
export interface SkirmishSetup { seed: string; ai: string; fog: boolean; predators: boolean; domination: number; timeLimit: number }

const ITEMS: { id: string; label: string; enabled: boolean; note: string }[] = [
  { id: 'herding', label: 'HERDING TRIAL', enabled: true, note: 'Phase 1 prototype: one dog, 25 sheep, one pen.' },
  { id: 'skirmish', label: 'SKIRMISH', enabled: true, note: '1v1 against a rival rancher AI.' },
  { id: 'campaign', label: 'CAMPAIGN', enabled: false, note: 'Locked until competitive skirmish is approved.' },
  { id: 'career', label: 'CAREER', enabled: false, note: 'Locked: later phase.' },
  { id: 'multiplayer', label: 'MULTIPLAYER', enabled: false, note: 'Locked: after 1v1 AI skirmish is proven.' },
  { id: 'trials', label: 'SHEEPDOG TRIALS', enabled: false, note: 'Locked: later phase.' },
  { id: 'sandbox', label: 'SANDBOX', enabled: false, note: 'Locked: later phase.' },
  { id: 'leaderboards', label: 'LEADERBOARDS', enabled: false, note: 'Locked: needs online profiles.' },
  { id: 'options', label: 'OPTIONS', enabled: true, note: '' },
  { id: 'credits', label: 'CREDITS', enabled: true, note: '' },
];

export class Menu {
  root: HTMLElement;
  private idx = 0;
  private onKey = (e: KeyboardEvent) => this.key(e);
  private radarRaf = 0;
  constructor(base: string, private actions: MenuActions, private prefs: { edgeScroll: boolean }) {
    this.root = document.createElement('div');
    this.root.className = 'menu';
    this.root.innerHTML = `
      <div class="stage16x9">
        <img class="title-art" src="${base}brand/title.webp" alt="" />
        <div class="menu-panel">
          <canvas class="radar" width="300" height="230"></canvas>
          <nav>${ITEMS.map((it, i) => `<button class="mbtn ${it.enabled ? '' : 'locked'}" data-i="${i}" ${it.enabled ? '' : 'aria-disabled="true"'} title="${it.note}">${it.label}${it.enabled ? '' : '<small>LOCKED</small>'}</button>`).join('')}</nav>
          <div class="menu-note" data-note></div>
        </div>
        <div class="build-tag">BUILD 0.1 · PHASE 1 + SKIRMISH PROTOTYPE · TINY MANA STUDIOS</div>
        <div class="menu-sub" hidden></div>
      </div>`;
    this.root.querySelectorAll<HTMLButtonElement>('.mbtn').forEach((b) => {
      b.addEventListener('click', () => this.activate(+b.dataset.i!));
      b.addEventListener('mouseenter', () => this.focus(+b.dataset.i!));
    });
    addEventListener('keydown', this.onKey);
    this.focus(0);
    this.radar();
  }
  destroy() { removeEventListener('keydown', this.onKey); cancelAnimationFrame(this.radarRaf); this.root.remove(); }

  private get sub() { return this.root.querySelector<HTMLElement>('.menu-sub')!; }

  private focus(i: number) {
    this.idx = i;
    this.root.querySelectorAll('.mbtn').forEach((b, k) => b.classList.toggle('focus', k === i));
    (this.root.querySelector('[data-note]') as HTMLElement).textContent = ITEMS[i].note;
  }
  private key(e: KeyboardEvent) {
    if (!this.sub.hidden) { if (e.key === 'Escape') this.closeSub(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); let i = this.idx; do i = (i + 1) % ITEMS.length; while (!ITEMS[i].enabled); this.focus(i); }
    if (e.key === 'ArrowUp') { e.preventDefault(); let i = this.idx; do i = (i - 1 + ITEMS.length) % ITEMS.length; while (!ITEMS[i].enabled); this.focus(i); }
    if (e.key === 'Enter') this.activate(this.idx);
  }
  private activate(i: number) {
    const it = ITEMS[i];
    if (!it.enabled) { this.focus(i); return; }
    if (it.id === 'herding') this.actions.herding();
    else if (it.id === 'skirmish') this.skirmishSetup();
    else if (it.id === 'options') this.options();
    else if (it.id === 'credits') this.credits();
  }
  private openSub(html: string) { this.sub.innerHTML = `<div class="dialog panel">${html}</div>`; this.sub.hidden = false; }
  private closeSub() { this.sub.hidden = true; this.sub.innerHTML = ''; }

  private skirmishSetup() {
    const seed = `ranch-${Math.floor(Math.random() * 1e6)}`;
    this.openSub(`<h2>SKIRMISH SETUP</h2>
      <div class="form">
        <label>You <b class="blue">Highland Union</b> vs <b class="red">Outback Collective</b> (AI)</label>
        <label>Rival personality <select data-k="ai"><option value="balanced">Balanced rancher</option><option value="expansionist">Aggressive expansionist</option><option value="economist">Economic specialist</option><option value="defensive">Defensive rancher</option></select></label>
        <label>Map seed <input data-k="seed" value="${seed}" spellcheck="false"/></label>
        <label>Domination: own <select data-k="dom"><option value="0.7">70%</option><option value="0.56">5 of 9</option><option value="0.85">85%</option><option value="1">all</option></select> of zones for 60 s</label>
        <label>Time limit <select data-k="time"><option value="1800">30 min</option><option value="1200">20 min</option><option value="2700">45 min</option><option value="0">none</option></select></label>
        <label class="opt"><input type="checkbox" data-k="fog" checked/> Fog of war</label>
        <label class="opt"><input type="checkbox" data-k="pred" checked/> Predator raids</label>
      </div>
      <div class="actions"><button class="btn" data-go>DEPLOY</button><button class="btn" data-back>BACK</button></div>`);
    const q = (k: string) => this.sub.querySelector<HTMLInputElement & HTMLSelectElement>(`[data-k="${k}"]`)!;
    this.sub.querySelector('[data-back]')!.addEventListener('click', () => this.closeSub());
    this.sub.querySelector('[data-go]')!.addEventListener('click', () => this.actions.skirmish({ seed: q('seed').value || seed, ai: q('ai').value, fog: q('fog').checked, predators: q('pred').checked, domination: +q('dom').value, timeLimit: +q('time').value }));
    (this.sub.querySelector('[data-go]') as HTMLButtonElement).focus();
  }
  private options() {
    this.openSub(`<h2>OPTIONS</h2><div class="form"><label class="opt"><input type="checkbox" data-k="edge" ${this.prefs.edgeScroll ? 'checked' : ''}/> Edge scrolling</label>
      <p class="note">Audio is not in this build: the asset pack has no sound, and nothing here is faked. See ASSET_MANIFEST.md.</p></div>
      <div class="actions"><button class="btn" data-back>BACK</button></div>`);
    this.sub.querySelector<HTMLInputElement>('[data-k="edge"]')!.addEventListener('change', (e) => (this.prefs.edgeScroll = (e.target as HTMLInputElement).checked));
    this.sub.querySelector('[data-back]')!.addEventListener('click', () => this.closeSub());
  }
  private credits() {
    this.openSub(`<h2>CREDITS</h2><p><b>FLOCK &amp; CONQUER</b> — Tiny Mana Studios</p><p>Creative direction: Tiny Mana Studios<br/>Development: Claude (Anthropic), lead developer<br/>Prototype sprites: Flock &amp; Conquer Claude Asset Pack v1 (re-extracted)<br/>Engine: PixiJS · TypeScript · Vite</p><p class="note">Inspired by the great RTS games of the late 1990s. All code and art here is original or from the studio's own pack.</p>
      <div class="actions"><button class="btn" data-back>BACK</button></div>`);
    this.sub.querySelector('[data-back]')!.addEventListener('click', () => this.closeSub());
  }

  /** Animated red radar with sheep blips (live, replacing the art's baked radar). */
  private radar() {
    const c = this.root.querySelector<HTMLCanvasElement>('.radar')!, g = c.getContext('2d')!;
    const blips = Array.from({ length: 9 }, (_, i) => ({ a: i * 0.7 + Math.random(), r: 30 + Math.random() * 70, s: 0.05 + Math.random() * 0.1 }));
    const draw = (t: number) => {
      this.radarRaf = requestAnimationFrame(draw);
      const W = c.width, H = c.height, cx = W / 2, cy = H / 2;
      g.fillStyle = '#1a0405'; g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(255,60,50,0.35)'; g.lineWidth = 1;
      for (let r = 25; r < 120; r += 25) { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); }
      g.beginPath(); g.moveTo(cx - 110, cy); g.lineTo(cx + 110, cy); g.moveTo(cx, cy - 110); g.lineTo(cx, cy + 110); g.stroke();
      const sweep = (t / 1000) * 1.4;
      const grad = g.createConicGradient(sweep, cx, cy);
      grad.addColorStop(0, 'rgba(255,70,50,0.55)'); grad.addColorStop(0.12, 'rgba(255,70,50,0)'); grad.addColorStop(1, 'rgba(255,70,50,0)');
      g.fillStyle = grad; g.beginPath(); g.arc(cx, cy, 110, 0, Math.PI * 2); g.fill();
      for (const b of blips) {
        b.a += b.s * 0.02;
        const x = cx + Math.cos(b.a) * b.r, y = cy + Math.sin(b.a) * b.r * 0.8;
        const age = ((sweep - Math.atan2(y - cy, x - cx)) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        g.fillStyle = `rgba(255,${80 + 100 * Math.max(0, 1 - age)},70,${0.35 + 0.65 * Math.max(0, 1 - age / 2)})`;
        // tiny sheep blip: body + head
        g.beginPath(); g.ellipse(x, y, 6, 4, 0, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(x + 6, y - 2, 2.2, 0, Math.PI * 2); g.fill();
      }
    };
    this.radarRaf = requestAnimationFrame(draw);
  }
}
