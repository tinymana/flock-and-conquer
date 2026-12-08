import type { Application } from 'pixi.js';
import type { World } from '../sim/world';
import type { Entity } from '../sim/types';
import { Renderer } from '../render/renderer';
import type { SpriteBank } from '../render/assets';
import { Hud } from '../ui/hud';
import { Input } from '../ui/input';
import { fmt } from '../sim/mission';

/**
 * One match: owns the World (simulation), the Renderer, the HUD and Input, and runs the
 * fixed-timestep loop — the sim advances in exact 1/30 s ticks however fast the display runs;
 * the renderer interpolates between ticks.
 */
export class Session {
  renderer: Renderer;
  hud: Hud;
  input: Input;
  paused = false;
  renderMs = 0;
  fps = 60;
  private acc = 0;
  private last = 0;
  private raf = 0;
  private host: HTMLElement;
  private ended = false;

  constructor(readonly app: Application, readonly bank: SpriteBank, public world: World, readonly base: string, private factory: () => World, private onQuit: () => void, parent: HTMLElement) {
    this.host = document.createElement('div');
    this.host.className = 'session';
    parent.appendChild(this.host);
    this.host.appendChild(app.canvas);
    this.renderer = new Renderer(app, bank, world);
    app.stage.addChild(this.renderer.stage);
    this.renderer.build();
    this.hud = new Hud(this);
    this.host.appendChild(this.hud.root);
    this.input = new Input(this, app.canvas, this.host);
    this.frameCamera();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  private frameCamera() {
    const w = this.world, r = this.renderer;
    if (w.mode === 'herding') {
      const dog = w.entities.find((e) => e.kind === 'dog');
      // frame the scattered flock and the pen, leaving room for the right-hand column
      r.camera.zoom = innerWidth < 1500 ? 0.85 : 1.05;
      r.centerOn(26, 20.5);
      r.camera.x += (innerWidth * 0.1) / r.camera.zoom;
      if (dog) { r.selected.add(dog.id); }
    } else {
      const hq = w.byId.get(w.players[0].hqId)!;
      r.camera.zoom = 1.1;
      r.centerOn(hq.x + 5, hq.y - 5);
    }
  }

  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(250, now - this.last);
    if (dt > 0) this.fps = this.fps * 0.95 + (1000 / dt) * 0.05;
    this.last = now;
    const w = this.world;
    if (!this.paused && !this.hud.modalOpen) {
      this.acc += dt / 1000;
      let steps = 0;
      while (this.acc >= w.dt && steps < 6) { w.step(); this.acc -= w.dt; steps++; }
      if (steps === 6) this.acc = 0;
    }
    this.input.update(dt);
    const t0 = performance.now();
    this.renderer.render(this.paused ? 1 : this.acc / w.dt, this.paused ? 0 : dt);
    this.app.renderer.render(this.app.stage);
    this.renderMs = this.renderMs * 0.9 + (performance.now() - t0) * 0.1;
    this.hud.update();
    if (!this.ended && w.mission.status !== 'playing') { this.ended = true; setTimeout(() => this.showResult(), 1400); }
  };

  selectedEntities(): Entity[] {
    const out: Entity[] = [];
    for (const id of this.renderer.selected) { const e = this.world.byId.get(id); if (e && e.alive) out.push(e); else this.renderer.selected.delete(id); }
    return out;
  }

  togglePause() {
    if (this.hud.modalOpen) { this.hud.closeModal(); this.paused = false; return; }
    this.paused = true;
    this.hud.modal(`<h2>PAUSED</h2><p class="note">${this.world.mode === 'herding' ? 'Sheepdog Trial · Pasture One' : 'Skirmish · Highland Union vs Outback Collective'} — ${fmt(this.world.time)}</p>
      <label class="opt"><input type="checkbox" data-o="edge" ${this.input.edgeScroll ? 'checked' : ''}/> Edge scrolling</label>
      <label class="opt"><input type="checkbox" data-o="debug" ${this.renderer.debug ? 'checked' : ''}/> Developer debug overlay</label>`,
      [['RESUME', () => { this.hud.closeModal(); this.paused = false; }], ['FIELD MANUAL', () => { this.hud.closeModal(); this.hud.showHelp(); }], ['RESTART', () => this.restart()], ['QUIT TO MENU', () => this.quit()]]);
    this.hud.root.querySelector<HTMLInputElement>('[data-o="edge"]')?.addEventListener('change', (e) => (this.input.edgeScroll = (e.target as HTMLInputElement).checked));
    this.hud.root.querySelector<HTMLInputElement>('[data-o="debug"]')?.addEventListener('change', () => this.toggleDebug());
  }

  toggleDebug() { this.renderer.debug = !this.renderer.debug; this.hud.setDebug(this.renderer.debug); }

  private showResult() {
    const m = this.world.mission, r = m.result!;
    const herding = m.kind === 'herding';
    this.hud.modal(`<div class="result ${m.status}"><div class="medal ${r.medal.toLowerCase()}">${r.medal.toUpperCase()}</div>
      <h2>${m.status === 'won' ? (herding ? 'FLOCK SECURED' : 'SHEAR SUPERIORITY ACHIEVED') : 'MISSION FAILED'}</h2>
      <p>${r.summary}</p>${herding ? `<p class="note">Gold ≤ ${fmt(this.world.balance.herding.gold)} · Silver ≤ ${fmt(this.world.balance.herding.silver)}. Calmer flocks score lower panic.</p>` : ''}</div>`,
      [['PLAY AGAIN', () => this.restart()], ['MAIN MENU', () => this.quit()]]);
  }

  restart() {
    this.hud.closeModal();
    this.swapWorld(this.factory());
  }

  private swapWorld(w: World) {
    this.world = w; this.ended = false; this.paused = false; this.acc = 0;
    this.renderer.w = w; this.renderer.selected.clear(); this.renderer.build();
    this.hud.root.remove(); this.hud = new Hud(this); this.host.appendChild(this.hud.root);
    this.hud.setDebug(this.renderer.debug);
    this.frameCamera();
  }

  quit() { this.destroy(); this.onQuit(); }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.input.destroy();
    this.app.stage.removeChildren();
    this.host.remove();
  }

  /** Debug: add sheep for performance testing. */
  stressTest(n: number) {
    const w = this.world;
    const [cx, cy] = this.renderer.screenToWorld(innerWidth / 2, innerHeight / 2);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 20; k++) {
        const x = cx + (Math.random() - 0.5) * 16, y = cy + (Math.random() - 0.5) * 16;
        if (w.map.inside(Math.floor(x), Math.floor(y)) && !w.map.isSolid(Math.floor(x), Math.floor(y))) { w.addSheep('merino', x, y, -1); break; }
      }
    }
    w.emit('info', `Stress test: ${n} sheep added (debug only; breaks replay determinism).`, 0);
  }
  spawnWolf() {
    const w = this.world;
    w.addPredator('wolf', 1.5, 1.5, 1, 1);
    w.emit('alert', 'Warning: wolf sighted near the pastures.', -1, 1.5, 1.5);
  }
}
