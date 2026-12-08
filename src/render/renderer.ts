import { Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { World } from '../sim/world';
import type { Entity } from '../sim/types';
import { E, T } from '../sim/map';
import { visibleTo } from '../sim/fog';
import { SpriteBank } from './assets';
import { TerrainLayer, FogLayer } from './terrain';
import { toScreen, toWorld, ellipseR, TH } from './iso';

interface View { root: Container; sprite: Sprite; shadow: Sprite; mark?: Graphics; last: string; phase: number }

const SCALE: Record<string, number> = { sheep: 0.62, black_sheep: 0.62, ram: 0.62, border_collie: 0.62, kelpie: 0.62, aussie: 0.62, guardian: 0.66, wolf: 0.64, cougar: 0.6, shepherd: 0.62, farmhand: 0.62, vet: 0.62, atv: 0.42, tractor: 0.46, livestock_truck: 0.46 };
const FPS: Record<string, number> = { idle: 2.5, walk: 7, run: 12, graze: 2, lie: 1, bark: 9, herd: 8, attack: 10, work: 4, guard: 3 };

export interface Camera { x: number; y: number; zoom: number }

/**
 * Pixi renderer. Reads the simulation, never writes to it. Positions are interpolated between
 * the previous and current sim tick (alpha) so motion is smooth at any frame rate.
 */
export class Renderer {
  readonly stage = new Container();
  readonly world = new Container();
  readonly entities = new Container();
  readonly overlay = new Graphics();
  readonly debugG = new Graphics();
  readonly zoneG = new Graphics();
  terrain!: TerrainLayer;
  fog?: FogLayer;
  private shadows = new Container();
  private decor = new Container();
  private views = new Map<number, View>();
  private fenceViews: Container[] = [];
  private fenceVersion = -1;
  private zoneKey = '';
  private zoneLabels: Text[] = [];
  private fogTick = -1;
  camera: Camera = { x: 0, y: 0, zoom: 1 };
  debug = false;
  /** Local player for fog/ownership colours. */
  me = 0;
  selected = new Set<number>();
  hoverEdge: { kind: 'v' | 'h'; x: number; y: number } | null = null;
  ghost: { item: string; cx: number; cy: number; size: number; ok: boolean } | null = null;
  fenceDraft: { kind: 'v' | 'h'; x: number; y: number }[] = [];
  pings: { x: number; y: number; t: number; color: number }[] = [];
  time = 0;

  constructor(readonly app: Application, readonly bank: SpriteBank, public w: World) {
    this.stage.addChild(this.world);
    this.entities.sortableChildren = true;
  }

  build() {
    const w = this.w;
    this.world.removeChildren();
    this.views.clear(); this.fenceViews = []; this.fenceVersion = -1; this.zoneKey = '';
    this.terrain = new TerrainLayer(w.map);
    this.world.addChild(this.terrain.container, this.zoneG, this.shadows, this.decor, this.entities);
    this.shadows.removeChildren(); this.decor.removeChildren(); this.entities.removeChildren();
    // trees, rocks and props are static sprites in the depth-sorted layer
    const m = w.map;
    const pines = this.bank.family('tree_pine_'), oaks = this.bank.family('tree_oak_'), rocks = this.bank.family('rock_');
    const decorAt = new Map(m.decor.map((d) => [d.y * m.w + d.x, d.sprite]));
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      const t = m.terrain[y * m.w + x];
      if (t !== T.TREE && t !== T.ROCK) continue;
      const hsh = (x * 73856093) ^ (y * 19349663);
      const [sx, sy] = toScreen(x + 0.5, y + 0.5);
      const prop = decorAt.get(y * m.w + x);
      const pick = prop ? this.bank.rendered.get(prop) : t === T.TREE ? ((hsh >>> 3) % 3 === 0 && oaks.length ? oaks : pines)[(hsh >>> 5) % Math.max(1, (((hsh >>> 3) % 3 === 0 && oaks.length) ? oaks : pines).length)] : rocks[(hsh >>> 4) % Math.max(1, rocks.length)];
      let s: Sprite;
      if (pick) {
        s = new Sprite(pick.tex);
        s.anchor.set(pick.ox / pick.w, pick.oy / pick.h);
        const k = prop ? 1 : t === T.TREE ? 0.66 + ((hsh >>> 8) % 100) / 100 * 0.26 : 0.8 + ((hsh >>> 8) % 100) / 100 * 0.35;
        s.scale.set((hsh & 1) && !prop ? -k : k, k);
        s.position.set(sx + (prop ? 0 : ((hsh >>> 12) % 9) - 4), sy + (prop ? 0 : ((hsh >>> 16) % 5) - 2));
      } else {
        // fallback: procedural placeholder art
        const list = t === T.TREE ? this.bank.trees : this.bank.rocks;
        s = new Sprite(list[(x * 7 + y * 13) % list.length]);
        s.anchor.set(0.5, 0.92); s.position.set(sx, sy + 6); s.scale.set(t === T.TREE ? 1.15 : 0.9);
      }
      s.zIndex = sy + 6;
      this.entities.addChild(s);
    }
    if (w.mode === 'skirmish' && w.balance.fog.enabled) { this.fog = new FogLayer(m); this.world.addChild(this.fog.container); }
    else this.fog = undefined;
    this.world.addChild(this.overlay, this.debugG);
  }

  // ------------------------------------------------------------------ camera
  applyCamera() {
    const { width, height } = this.app.screen;
    this.world.scale.set(this.camera.zoom);
    this.world.position.set(Math.round(width / 2 - this.camera.x * this.camera.zoom), Math.round(height / 2 - this.camera.y * this.camera.zoom));
  }
  centerOn(wx: number, wy: number) { const [sx, sy] = toScreen(wx, wy); this.camera.x = sx; this.camera.y = sy; }
  screenToWorld(px: number, py: number): [number, number] {
    const lx = (px - this.world.position.x) / this.camera.zoom, ly = (py - this.world.position.y) / this.camera.zoom;
    return toWorld(lx, ly);
  }
  worldToScreen(x: number, y: number): [number, number] { const [sx, sy] = toScreen(x, y); return [sx * this.camera.zoom + this.world.position.x, sy * this.camera.zoom + this.world.position.y]; }
  clampCamera() {
    const m = this.w.map;
    const [lx] = toScreen(0, m.h), [rx] = toScreen(m.w, 0), [, by] = toScreen(m.w, m.h);
    this.camera.x = Math.max(lx, Math.min(rx, this.camera.x));
    this.camera.y = Math.max(0, Math.min(by, this.camera.y));
  }

  // ------------------------------------------------------------------ frame
  render(alpha: number, dtMs: number) {
    this.time += dtMs / 1000;
    const w = this.w;
    this.applyCamera();
    this.terrain.update(performance.now());
    if (this.fog && w.tick !== this.fogTick && w.tick % 6 === 0) { this.fog.update(w.players[this.me]?.fog ?? null); this.fogTick = w.tick; }
    if (w.map.structureVersion !== this.fenceVersion) this.rebuildFences();
    this.drawZones();

    const seen = new Set<number>();
    for (const e of w.entities) {
      if (!e.alive) continue;
      if (e.kind === 'building' && e.type === 'gate') continue; // drawn with the fences
      const hidden = !this.isVisible(e);
      seen.add(e.id);
      let v = this.views.get(e.id);
      if (!v) { v = this.makeView(e); this.views.set(e.id, v); }
      v.root.visible = !hidden; v.shadow.visible = !hidden;
      if (hidden) continue;
      this.updateView(e, v, alpha);
    }
    for (const [id, v] of this.views) if (!seen.has(id)) { v.root.destroy({ children: true }); v.shadow.destroy(); this.views.delete(id); }
    this.drawOverlay(alpha);
    if (this.debug) this.drawDebug(alpha); else this.debugG.clear();
  }

  isVisible(e: Entity) {
    const w = this.w;
    if (w.mode !== 'skirmish' || !w.balance.fog.enabled) return true;
    if (e.owner === this.me) return true;
    if (e.kind === 'building') return (w.players[this.me]?.fog[w.map.cellAt(e.x, e.y)] ?? 2) > 0;
    return visibleTo(w, this.me, e.x, e.y);
  }

  private spriteName(e: Entity): string {
    if (e.kind === 'sheep') return this.w.balance.breeds[e.type].sprite;
    if (e.kind === 'dog') return e.dog!.def.sprite;
    if (e.kind === 'human') return e.human!.sprite;
    if (e.kind === 'vehicle') return e.veh!.sprite;
    if (e.kind === 'predator') return e.pred!.def.sprite;
    if (e.kind === 'cow') return `cow_${e.type}`;
    return e.bld?.def?.sprite ?? 'gate';
  }

  private makeView(e: Entity): View {
    const root = new Container();
    const sprite = new Sprite(Texture.EMPTY);
    root.addChild(sprite);
    const shadow = new Sprite(this.bank.shadow);
    shadow.anchor.set(0.5);
    const name = this.spriteName(e);
    if (e.kind === 'cow') {
      shadow.scale.set(1.25, 0.9);
      this.entities.addChild(root); this.shadows.addChild(shadow);
      return { root, sprite, shadow, last: '', phase: (e.id * 0.618) % 1 };
    }
    if (e.kind === 'building') {
      sprite.anchor.set(0.5, 1);
      const frames = this.bank.get(name, 'static') ?? this.bank.get(name, 'flags');
      if (frames) sprite.texture = name === 'outpost_flag' ? frames[Math.min(frames.length - 1, this.factionFrame(e.owner))] : frames[0];
      sprite.scale.set(e.bld!.def!.spriteScale);
      shadow.visible = false;
    } else {
      sprite.anchor.set(0.5, 0.94);
      const sc = SCALE[name] ?? 0.6;
      sprite.scale.set(sc);
      shadow.scale.set(e.kind === 'vehicle' ? 1.3 : e.kind === 'human' ? 0.45 : 0.55, e.kind === 'vehicle' ? 1.1 : 0.5);
      if (e.kind === 'sheep' || e.kind === 'dog' || e.kind === 'human' || e.kind === 'vehicle') {
        const mark = new Graphics();
        root.addChildAt(mark, 0);
        return { root, sprite, shadow, mark, last: '', phase: (e.id * 0.618) % 1 };
      }
    }
    this.entities.addChild(root);
    this.shadows.addChild(shadow);
    return { root, sprite, shadow, last: '', phase: (e.id * 0.618) % 1 };
  }

  private factionFrame(owner: number) {
    const f = this.w.players[owner]?.faction;
    return f === 'outback' ? 1 : f === 'alpine' ? 2 : 0;
  }

  private updateView(e: Entity, v: View, alpha: number) {
    if (!v.root.parent) { this.entities.addChild(v.root); this.shadows.addChild(v.shadow); }
    const x = e.px + (e.x - e.px) * alpha, y = e.py + (e.y - e.py) * alpha;
    if (e.kind === 'building') {
      const b = e.bld!;
      const [sx, sy] = toScreen(b.cx + b.size, b.cy + b.size);
      v.root.position.set(sx, sy + (b.size > 1 ? TH * 0.25 : 0));
      v.root.zIndex = toScreen(b.cx + b.size * 0.5, b.cy + b.size * 0.5)[1] + (b.def?.solid ? 0 : -8);
      v.sprite.tint = e.hp < e.maxHp * 0.4 ? 0xcc9988 : 0xffffff;
      return;
    }
    const [sx, sy] = toScreen(x, y);
    v.root.position.set(sx, sy);
    v.root.zIndex = sy;
    v.shadow.position.set(sx, sy);
    if (e.kind === 'cow') {
      // 8 rendered facings: frames 0-7 face SW, S, SE, E, NE, N, NW, W on screen
      const sxd = e.hx - e.hy, syd = (e.hx + e.hy) * 0.5;
      const k = ((Math.round(Math.atan2(syd, sxd) / (Math.PI / 4)) % 8) + 8) % 8;
      const r = this.bank.rendered.get(`cow_${e.type}_${(3 - k + 8) % 8}`);
      if (r) { v.sprite.texture = r.tex; v.sprite.anchor.set(r.ox / r.w, r.oy / r.h); }
      v.sprite.y = e.pose === 'walk' ? -Math.abs(Math.sin(this.time * 5 + v.phase * 6)) * 1.2 : 0;
      return;
    }
    if (e.kind === 'sheep' && this.drawSheep3d(e, v)) return;
    const name = this.spriteName(e);
    const anim = e.kind === 'vehicle' ? 'static' : poseToAnim(e, name);
    const frames = this.bank.get(name, anim);
    if (frames && frames.length) {
      let idx = 0;
      if (e.kind === 'human') {
        idx = 0; // the pack's human rows are three facings, not a walk cycle: use one, bob when walking
        v.sprite.y = e.pose === 'walk' ? -Math.abs(Math.sin(this.time * 9 + v.phase * 6)) * 2 : 0;
      } else {
        const speedK = e.kind === 'sheep' && anim !== 'graze' ? Math.max(0.6, Math.min(1.6, Math.hypot(e.vx, e.vy) / 1.5)) : 1;
        idx = Math.floor((this.time * (FPS[anim] ?? 6) * speedK + v.phase * frames.length)) % frames.length;
      }
      v.sprite.texture = frames[idx];
    }
    // face the way it's moving on screen (sprites are drawn facing right)
    const fx = e.hx - e.hy;
    const sc = Math.abs(v.sprite.scale.x) * (e.kind === 'sheep' && e.sheep!.shearing > 0 ? 1 : 1);
    if (Math.abs(fx) > 0.05) v.sprite.scale.x = fx < 0 ? -sc : sc;
    if (e.kind === 'vehicle') v.sprite.y = Math.sin(this.time * 20 + v.phase * 9) * (Math.hypot(e.vx, e.vy) > 0.3 ? 0.8 : 0);
    // shorn sheep look smaller; damaged sheep flash
    if (e.kind === 'sheep') {
      const wool = e.sheep!.wool;
      const base = SCALE[name] ?? 0.62;
      const k = base * (0.86 + 0.14 * Math.min(1, wool * 1.5));
      v.sprite.scale.set(Math.sign(v.sprite.scale.x) * k, k);
      v.sprite.tint = e.sheep!.lastAttacker && e.hp < e.maxHp ? 0xffcccc : wool < 0.15 ? 0xf3ece2 : 0xffffff;
    }
    if (v.mark) {
      v.mark.clear();
      const owner = e.owner;
      const col = owner >= 0 ? this.w.players[owner]?.color ?? 0xffffff : 0xffffff;
      if (e.kind === 'sheep') {
        // raddle mark: paint on the fleece shows whose sheep it is
        if (owner >= 0) v.mark.circle(-2, -9, 2.2).fill({ color: col, alpha: 0.95 });
      } else {
        const [rx, ry] = ellipseR(e.kind === 'vehicle' ? 0.55 : 0.3);
        const sel = this.selected.has(e.id);
        v.mark.ellipse(0, 0, rx, ry).stroke({ width: sel ? 2 : 1.25, color: sel ? 0x6dff7a : col, alpha: sel ? 1 : 0.75 });
      }
    }
  }

  /**
   * Sheep from the studio's 3D models: 8 facings, animated Merino (idle/walk/run/graze/lie),
   * static Blackface and black sheep (bob when moving), and a short-fleeced look after shearing.
   * Returns false to fall back to the 2D pack sprites if the atlases didn't load.
   */
  private drawSheep3d(e: Entity, v: View): boolean {
    const c = e.sheep!;
    const breedGroup = e.type === 'blackface' ? 'blackface' : e.type === 'blacksheep' ? 'blacksheep' : 'merino';
    const group = c.wool < 0.18 ? 'shorn' : breedGroup;
    const frames = this.bank.sheep.get(group);
    if (!frames) return false;
    // facing -> one of 8 screen directions (frames 0-7 face SW, S, SE, E, NE, N, NW, W)
    const sxd = e.hx - e.hy, syd = (e.hx + e.hy) * 0.5;
    const k = ((Math.round(Math.atan2(syd, sxd) / (Math.PI / 4)) % 8) + 8) % 8;
    const dir = (3 - k + 8) % 8;
    const anim = e.pose === 'graze' ? 'graze' : e.pose === 'lie' ? 'lie' : e.pose === 'run' ? 'run' : e.pose === 'walk' ? 'walk' : 'idle';
    const count: Record<string, number> = { idle: 4, walk: 8, run: 6, graze: 4, lie: 1 };
    let f = frames.get(`${anim}_${dir}_0`) ? anim : 'idle';
    const n = frames.get(`${f}_${dir}_1`) ? count[f] : 1;
    const sp = Math.hypot(e.vx, e.vy);
    const rate = f === 'walk' ? 2.2 * Math.max(0.5, sp) : f === 'run' ? 2.4 * Math.max(1, sp) : f === 'graze' ? 1.6 : 0.7;
    const idx = n > 1 ? Math.floor((this.time * rate + v.phase * n)) % n : 0;
    const fr = frames.get(`${f}_${dir}_${idx}`);
    if (!fr) return false;
    v.sprite.texture = fr.tex;
    v.sprite.anchor.set(fr.ox / fr.w, fr.oy / fr.h);
    const kScale = 0.94 + 0.06 * Math.min(1, c.wool * 1.5);
    v.sprite.scale.set(kScale);
    // static breeds trot with a bob instead of a walk cycle
    v.sprite.y = n === 1 && sp > 0.15 && e.pose !== 'lie' ? -Math.abs(Math.sin(this.time * (8 + sp * 3) + v.phase * 6)) * 1.6 : 0;
    v.sprite.tint = c.lastAttacker && e.hp < e.maxHp ? 0xffcccc : 0xffffff;
    if (v.mark) {
      v.mark.clear();
      if (e.owner >= 0) v.mark.circle(1, -12 + v.sprite.y, 2.4).fill({ color: this.w.players[e.owner]?.color ?? 0xffffff, alpha: 0.95 });
    }
    return true;
  }

  // ------------------------------------------------------------------ fences & gates
  private rebuildFences() {
    this.fenceVersion = this.w.map.structureVersion;
    for (const g of this.fenceViews) g.destroy({ children: true });
    this.fenceViews = [];
    const m = this.w.map;
    const draw = (kind: 'v' | 'h', x: number, y: number, state: number, owner: number) => {
      const [ax, ay] = toScreen(x, y), [bx, by] = kind === 'v' ? toScreen(x, y + 1) : toScreen(x + 1, y);
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      const name = state === E.FENCE ? `fence_${kind}` : state === E.GATE_CLOSED ? `gate_${kind}_closed` : `gate_${kind}_open`;
      const r = this.bank.rendered.get(name);
      const c = new Container();
      if (r) {
        const sp = new Sprite(r.tex);
        sp.anchor.set(r.ox / r.w, r.oy / r.h);
        sp.position.set(mx, my);
        c.addChild(sp);
      }
      // ownership: a painted cap on the fence (rival fences can be sabotaged)
      if (owner >= 0 && this.w.mode === 'skirmish') { const g = new Graphics(); g.circle(mx, my - 12, 2.2).fill(this.w.players[owner]?.color ?? 0xffffff); c.addChild(g); }
      if (state === E.GATE_OPEN) { const g = new Graphics(); g.moveTo(ax, ay).lineTo(bx, by).stroke({ width: 1, color: 0xf0e2a0, alpha: 0.4 }); c.addChildAt(g, 0); }
      c.zIndex = my;
      this.entities.addChild(c);
      this.fenceViews.push(c);
    };
    for (let y = 0; y < m.h; y++) for (let x = 0; x <= m.w; x++) { const i = y * (m.w + 1) + x; if (m.vEdge[i]) draw('v', x, y, m.vEdge[i], m.vOwner[i]); }
    for (let y = 0; y <= m.h; y++) for (let x = 0; x < m.w; x++) { const i = y * m.w + x; if (m.hEdge[i]) draw('h', x, y, m.hEdge[i], m.hOwner[i]); }
  }

  // ------------------------------------------------------------------ zones
  private drawZones() {
    const w = this.w, m = w.map;
    if (!m.zones.length) return;
    const flash = Math.floor(this.time * 3) % 2;
    const key = m.zones.map((z) => `${z.owner}${z.contested ? 'c' + flash : ''}`).join('|') + (this.fogTick >> 4);
    if (key === this.zoneKey) return;
    this.zoneKey = key;
    for (const c of this.zoneG.removeChildren()) c.destroy();
    this.zoneLabels = [];
    for (const z of m.zones) {
      const color = z.contested ? (flash ? 0xffb020 : 0xff6a00) : z.owner < 0 ? 0xe8e0a0 : z.owner === this.me ? 0x52ff6a : 0xff3b30;
      const fillG = new Graphics(), lineG = new Graphics();
      this.zoneG.addChild(fillG, lineG);
      const zid = z.id;
      const edge = (nx: number, ny: number) => !m.inside(nx, ny) || m.zoneOf[ny * m.w + nx] !== zid;
      for (const i of z.cells) {
        if (this.fog && (w.players[this.me]?.fog[i] ?? 2) === 0) continue;
        const x = i % m.w, y = (i - x) / m.w;
        if (z.owner >= 0) {
          const [a, b] = toScreen(x, y), [c, d] = toScreen(x + 1, y), [e2, f] = toScreen(x + 1, y + 1), [h, k] = toScreen(x, y + 1);
          fillG.poly([a, b, c, d, e2, f, h, k]).fill({ color, alpha: 0.07 });
        }
        const seg = (x0: number, y0: number, x1: number, y1: number) => {
          const [ax, ay] = toScreen(x0, y0), [bx, by] = toScreen(x1, y1);
          // dashed: the middle 60% of each tile edge
          lineG.moveTo(ax + (bx - ax) * 0.2, ay + (by - ay) * 0.2).lineTo(ax + (bx - ax) * 0.8, ay + (by - ay) * 0.8);
        };
        if (edge(x - 1, y)) seg(x, y, x, y + 1);
        if (edge(x + 1, y)) seg(x + 1, y, x + 1, y + 1);
        if (edge(x, y - 1)) seg(x, y, x + 1, y);
        if (edge(x, y + 1)) seg(x, y + 1, x + 1, y + 1);
      }
      lineG.stroke({ width: 2.5, color, alpha: 0.9 });
      if (this.fog && (w.players[this.me]?.fog[m.cellAt(z.cx, z.cy)] ?? 2) === 0) continue;
      const [lx, ly] = toScreen(z.cx, z.cy);
      const label = new Text({ text: z.name.toUpperCase(), style: { fontFamily: 'Oswald, Arial Narrow, sans-serif', fontSize: 13, fill: color, fontWeight: '700', letterSpacing: 1.5, stroke: { color: 0x000000, width: 3 } } });
      label.anchor.set(0.5); label.position.set(lx, ly - 40); label.alpha = 0.85;
      this.zoneG.addChild(label); this.zoneLabels.push(label);
    }
  }

  // ------------------------------------------------------------------ overlay
  private drawOverlay(alpha: number) {
    const g = this.overlay, w = this.w;
    g.clear();
    // selection: health/stamina bars
    for (const id of this.selected) {
      const e = w.byId.get(id);
      if (!e || !e.alive) continue;
      const x = e.px + (e.x - e.px) * alpha, y = e.py + (e.y - e.py) * alpha;
      const [sx, sy] = toScreen(x, y);
      if (e.kind === 'building') {
        const b = e.bld!;
        const pts = [toScreen(b.cx, b.cy), toScreen(b.cx + b.size, b.cy), toScreen(b.cx + b.size, b.cy + b.size), toScreen(b.cx, b.cy + b.size)].flat();
        g.poly(pts).stroke({ width: 2, color: 0x6dff7a, alpha: 0.9 });
        if (e.type === 'gate') continue;
        bar(g, sx, sy - 70 * (b.def?.spriteScale ?? 1), 46, e.hp / e.maxHp, 0x48e05a);
        continue;
      }
      const top = e.kind === 'vehicle' ? 34 : e.kind === 'human' ? 36 : 26;
      bar(g, sx, sy - top, 26, e.hp / e.maxHp, 0x48e05a);
      if (e.dog) bar(g, sx, sy - top + 4, 26, e.dog.stamina / e.dog.def.stamina, 0x5ab4ff);
      if (e.sheep) bar(g, sx, sy - top + 4, 26, e.sheep.panic, 0xff5040);
      // queued orders
      let px = sx, py = sy;
      for (const o of e.orders) if (o.x !== undefined && o.type !== 'hold') { const [qx, qy] = toScreen(o.x, o.y!); g.moveTo(px, py).lineTo(qx, qy).stroke({ width: 1, color: 0x6dff7a, alpha: 0.5 }); g.circle(qx, qy, 3).fill({ color: 0x6dff7a, alpha: 0.7 }); px = qx; py = qy; }
    }
    // order pings
    this.pings = this.pings.filter((p) => this.time - p.t < 0.6);
    for (const p of this.pings) {
      const k = (this.time - p.t) / 0.6;
      const [sx, sy] = toScreen(p.x, p.y), [rx, ry] = ellipseR(0.2 + k * 0.6);
      g.ellipse(sx, sy, rx, ry).stroke({ width: 2, color: p.color, alpha: 1 - k });
    }
    // build ghost
    if (this.ghost) {
      const { cx, cy, size, ok } = this.ghost;
      const pts = [toScreen(cx, cy), toScreen(cx + size, cy), toScreen(cx + size, cy + size), toScreen(cx, cy + size)].flat();
      g.poly(pts).fill({ color: ok ? 0x48e05a : 0xff3030, alpha: 0.35 }).stroke({ width: 2, color: ok ? 0x6dff7a : 0xff5050 });
    }
    for (const ed of this.fenceDraft) edgeLine(g, ed, 0xf6d36b, 3);
    if (this.hoverEdge) edgeLine(g, this.hoverEdge, 0x6dff7a, 3);
  }

  private drawDebug(alpha: number) {
    const g = this.debugG, w = this.w, B = w.balance;
    g.clear();
    for (const e of w.entities) {
      if (!e.alive || !this.isVisible(e)) continue;
      const x = e.px + (e.x - e.px) * alpha, y = e.py + (e.y - e.py) * alpha;
      const [sx, sy] = toScreen(x, y);
      if (e.sheep) {
        // movement vector and panic level
        const [vx, vy] = toScreen(x + e.vx * 0.6, y + e.vy * 0.6);
        g.moveTo(sx, sy).lineTo(vx, vy).stroke({ width: 1, color: 0x9ff7ff, alpha: 0.9 });
        const p = e.sheep.panic;
        g.circle(sx, sy - 28, 2.5).fill({ color: p > 0.55 ? 0xff3020 : p > 0.25 ? 0xffb020 : 0x40e060 });
        if (e.sheep.standOff > 0) g.circle(sx, sy - 28, 5).stroke({ width: 1, color: 0xff00ff });
      } else if (e.dog) {
        // influence radius (flight-zone radius of an average sheep for this dog's current pressure)
        const r = B.sheep.flightZone * (0.55 + 0.5 * 0.9) * (1 - 0.35 * 0.35) * (0.75 + 0.25 * e.dog.def.presence) * Math.min(1.2, B.dogs.intensity[e.dog.state] + 0.3);
        const [rx, ry] = ellipseR(r);
        g.ellipse(sx, sy, rx, ry).stroke({ width: 1.2, color: 0xffd34a, alpha: 0.7 });
        const [tx, ty] = toScreen(e.dog.tx, e.dog.ty);
        g.moveTo(sx, sy).lineTo(tx, ty).stroke({ width: 1, color: 0xff7ad9, alpha: 0.9 });
        g.circle(tx, ty, 3).stroke({ width: 1, color: 0xff7ad9 });
      } else if (e.pred) {
        const t = w.byId.get(e.pred.target);
        if (t) { const [tx, ty] = toScreen(t.x, t.y); g.moveTo(sx, sy).lineTo(tx, ty).stroke({ width: 1.5, color: 0xff2020, alpha: 0.8 }); }
      }
      // navigation paths
      if (e.mover && e.mover.path.length) {
        let px = sx, py = sy;
        for (const p of e.mover.path) { const [qx, qy] = toScreen(p.x, p.y); g.moveTo(px, py).lineTo(qx, qy).stroke({ width: 1.5, color: 0x50a0ff, alpha: 0.9 }); g.circle(qx, qy, 2).fill(0x50a0ff); px = qx; py = qy; }
      }
    }
    // flock cohesion: cluster centroid + radius
    for (const c of w.clusters) {
      const [cx, cy] = toScreen(c.x, c.y), [rx, ry] = ellipseR(c.r);
      g.ellipse(cx, cy, rx, ry).stroke({ width: 1.5, color: 0xffffff, alpha: 0.55 });
      g.circle(cx, cy, 3).fill({ color: 0xffffff, alpha: 0.8 });
    }
  }
}

function poseToAnim(e: Entity, name: string): string {
  const p = e.pose;
  if (e.kind === 'sheep') return p === 'graze' ? 'graze' : p === 'lie' ? 'lie' : p === 'run' ? 'run' : p === 'walk' ? 'walk' : 'idle';
  if (e.kind === 'dog') {
    if (name === 'guardian') return p === 'run' ? 'run' : p === 'lie' ? 'lie' : p === 'bark' ? 'bark' : p === 'herd' ? 'run' : 'guard';
    return p === 'herd' ? 'herd' : p;
  }
  if (e.kind === 'predator') return p === 'attack' ? 'attack' : p === 'run' ? 'run' : p === 'walk' ? 'walk' : 'idle';
  if (e.kind === 'human') return 'idle';
  return 'idle';
}

function bar(g: Graphics, x: number, y: number, w: number, v: number, color: number) {
  g.rect(x - w / 2 - 1, y - 1, w + 2, 4).fill({ color: 0x000000, alpha: 0.75 });
  g.rect(x - w / 2, y, w * Math.max(0, Math.min(1, v)), 2).fill(v < 0.3 && color === 0x48e05a ? 0xff4030 : color);
}

function edgeLine(g: Graphics, e: { kind: 'v' | 'h'; x: number; y: number }, color: number, width: number) {
  const [ax, ay] = toScreen(e.x, e.y), [bx, by] = e.kind === 'v' ? toScreen(e.x, e.y + 1) : toScreen(e.x + 1, e.y);
  g.moveTo(ax, ay).lineTo(bx, by).stroke({ width, color, alpha: 0.95 });
}
