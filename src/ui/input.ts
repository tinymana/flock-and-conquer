import type { Session } from '../game/session';
import type { Entity, OrderType } from '../sim/types';
import { placementError } from '../sim/economy';
import { DOG_COMMANDS } from './hud';

type Tool = 'fence' | 'gate' | null;

/**
 * Classic RTS controls (brief §7): left-click select, drag-box, right-click contextual orders,
 * shift-queue, ctrl+number groups, double-click same-type, WASD/edge scroll, wheel zoom.
 * Everything the player does becomes a Command submitted to the simulation.
 */
export class Input {
  pendingOrder: OrderType | null = null;
  placing: string | null = null;
  tool: Tool = null;
  private keys = new Set<string>();
  private drag: { x0: number; y0: number; x1: number; y1: number; active: boolean } | null = null;
  private fenceStart: { x: number; y: number } | null = null;
  private groups = new Map<string, number[]>();
  private lastClick = { t: 0, id: 0 };
  private box: HTMLDivElement;
  private mouse = { x: 0, y: 0, inside: false };
  edgeScroll = true;
  private off: (() => void)[] = [];

  constructor(private s: Session, private canvas: HTMLCanvasElement, host: HTMLElement) {
    this.box = document.createElement('div');
    this.box.className = 'dragbox';
    host.appendChild(this.box);
    const on = <K extends keyof WindowEventMap>(t: EventTarget, ev: K | string, fn: (e: any) => void, opts?: any) => { t.addEventListener(ev, fn, opts); this.off.push(() => t.removeEventListener(ev, fn, opts)); };
    on(canvas, 'pointerdown', (e: PointerEvent) => this.down(e));
    on(window, 'pointermove', (e: PointerEvent) => this.move(e));
    on(window, 'pointerup', (e: PointerEvent) => this.up(e));
    on(canvas, 'contextmenu', (e: Event) => e.preventDefault());
    on(canvas, 'wheel', (e: WheelEvent) => this.wheel(e), { passive: false });
    on(window, 'keydown', (e: KeyboardEvent) => this.keydown(e));
    on(window, 'keyup', (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase()));
    on(canvas, 'pointerleave', () => (this.mouse.inside = false));
    on(canvas, 'pointerenter', () => (this.mouse.inside = true));
    on(window, 'blur', () => this.keys.clear());
  }
  destroy() { for (const f of this.off) f(); this.box.remove(); }

  // ------------------------------------------------------------------ per frame: camera
  update(dtMs: number) {
    const r = this.s.renderer, k = (dtMs / 1000) * 900 / r.camera.zoom;
    let dx = 0, dy = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) dy -= k;
    if (this.keys.has('s') && !this.s.selectedEntities().some((e) => e.owner === 0 && (e.kind === 'human' || e.kind === 'vehicle'))) dy += k;
    if (this.keys.has('arrowdown')) dy += k;
    if (this.keys.has('a') || this.keys.has('arrowleft')) dx -= k;
    if (this.keys.has('d') || this.keys.has('arrowright')) dx += k;
    if (this.edgeScroll && this.mouse.inside && !this.drag?.active) {
      const m = 6, W = innerWidth, H = innerHeight;
      if (this.mouse.x < m) dx -= k; if (this.mouse.x > W - m) dx += k;
      if (this.mouse.y < m) dy -= k; if (this.mouse.y > H - m) dy += k;
    }
    r.camera.x += dx; r.camera.y += dy;
    r.clampCamera();
    // placement ghost / gate hover follow the mouse
    const [wx, wy] = r.screenToWorld(this.mouse.x, this.mouse.y);
    if (this.placing) {
      const def = this.s.world.balance.buildings[this.placing];
      const cx = Math.floor(wx - def.size / 2 + 0.5), cy = Math.floor(wy - def.size / 2 + 0.5);
      r.ghost = { item: this.placing, cx, cy, size: def.size, ok: !placementError(this.s.world, 0, this.placing, cx, cy) };
    } else r.ghost = null;
    r.hoverEdge = this.tool === 'gate' ? nearestEdge(wx, wy) : null;
    if (this.tool === 'fence' && this.fenceStart) r.fenceDraft = edgesBetween(this.fenceStart.x, this.fenceStart.y, wx, wy);
    else r.fenceDraft = this.tool === 'fence' ? [nearestEdge(wx, wy)] : [];
    this.canvas.style.cursor = this.pendingOrder || this.placing || this.tool ? 'crosshair' : 'default';
  }

  // ------------------------------------------------------------------ mouse
  private down(e: PointerEvent) {
    if (this.s.hud.modalOpen) return;
    this.canvas.setPointerCapture?.(e.pointerId);
    const r = this.s.renderer;
    const [wx, wy] = r.screenToWorld(e.clientX, e.clientY);
    if (e.button === 2) {
      if (this.pendingOrder || this.placing || this.tool) { this.cancelModes(); return; }
      this.contextOrder(wx, wy, e.shiftKey);
      return;
    }
    if (e.button !== 0) return;
    if (this.placing) { this.s.world.submit({ t: 'place', player: 0, item: this.placing, x: wx, y: wy }); if (r.ghost?.ok) this.placing = null; return; }
    if (this.tool === 'gate') { this.s.world.submit({ t: 'makeGate', player: 0, edge: nearestEdge(wx, wy) }); return; }
    if (this.tool === 'fence') { this.fenceStart = { x: wx, y: wy }; return; }
    if (this.pendingOrder) { this.issue(this.pendingOrder, wx, wy, e.shiftKey); if (!e.shiftKey) this.pendingOrder = null; return; }
    this.drag = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, active: false };
  }

  private move(e: PointerEvent) {
    this.mouse.x = e.clientX; this.mouse.y = e.clientY;
    if (!this.drag) return;
    this.drag.x1 = e.clientX; this.drag.y1 = e.clientY;
    if (!this.drag.active && Math.hypot(this.drag.x1 - this.drag.x0, this.drag.y1 - this.drag.y0) > 6) this.drag.active = true;
    if (this.drag.active) {
      const b = this.box.style;
      b.display = 'block';
      b.left = `${Math.min(this.drag.x0, this.drag.x1)}px`; b.top = `${Math.min(this.drag.y0, this.drag.y1)}px`;
      b.width = `${Math.abs(this.drag.x1 - this.drag.x0)}px`; b.height = `${Math.abs(this.drag.y1 - this.drag.y0)}px`;
    }
  }

  private up(e: PointerEvent) {
    const r = this.s.renderer;
    if (this.tool === 'fence' && this.fenceStart && e.button === 0) {
      const [wx, wy] = r.screenToWorld(e.clientX, e.clientY);
      const edges = edgesBetween(this.fenceStart.x, this.fenceStart.y, wx, wy);
      this.s.world.submit({ t: 'fence', player: 0, edges });
      this.fenceStart = null;
      return;
    }
    if (!this.drag) return;
    const d = this.drag; this.drag = null; this.box.style.display = 'none';
    if (d.active) { this.boxSelect(d, e.shiftKey); return; }
    const hit = this.pick(e.clientX, e.clientY);
    const now = performance.now();
    if (hit && now - this.lastClick.t < 320 && this.lastClick.id === hit.id) { this.selectSameType(hit); this.lastClick.t = 0; return; }
    this.lastClick = { t: now, id: hit?.id ?? 0 };
    const sel = this.s.renderer.selected;
    if (!e.shiftKey) sel.clear();
    if (hit) { if (e.shiftKey && sel.has(hit.id)) sel.delete(hit.id); else sel.add(hit.id); }
  }

  private wheel(e: WheelEvent) {
    e.preventDefault();
    const r = this.s.renderer;
    const [wx, wy] = r.screenToWorld(e.clientX, e.clientY);
    r.camera.zoom = Math.max(0.45, Math.min(2.6, r.camera.zoom * (e.deltaY > 0 ? 0.88 : 1.14)));
    r.applyCamera();
    // keep the point under the cursor fixed
    const [nx, ny] = r.worldToScreen(wx, wy);
    r.camera.x += (nx - e.clientX) / r.camera.zoom; r.camera.y += (ny - e.clientY) / r.camera.zoom;
  }

  // ------------------------------------------------------------------ selection
  /** Topmost entity under a screen point: own units first, then gates/buildings, then animals. */
  pick(px: number, py: number): Entity | null {
    const r = this.s.renderer, w = this.s.world;
    let best: Entity | null = null, bs = Infinity;
    for (const e of w.entities) {
      if (!e.alive || !r.isVisible(e)) continue;
      const [sx, sy] = r.worldToScreen(e.x, e.y);
      const z = r.camera.zoom;
      let d: number;
      if (e.kind === 'building') {
        if (e.bld?.gateEdges) { d = Math.hypot(px - sx, py - (sy - 8 * z)); if (d > 22 * z) continue; d += 4; }
        else { const b = e.bld!; const [cx, cy] = r.worldToScreen(b.cx + b.size / 2, b.cy + b.size / 2); const dx = Math.abs(px - cx) / (b.size * 32 * z), dy = Math.abs(py - (cy - 20 * z)) / (b.size * 26 * z + 20 * z); if (dx + dy > 1.1) continue; d = 30 + (dx + dy) * 10; }
      } else {
        const h = (e.kind === 'human' ? 34 : e.kind === 'vehicle' || e.kind === 'cow' ? 30 : e.kind === 'sheep' ? 22 : 18) * z;
        const dx = px - sx, dy = py - (sy - h / 2);
        if (Math.abs(dx) > 18 * z || Math.abs(dy) > h / 2 + 6 * z) continue;
        d = Math.hypot(dx, dy) + (e.owner === 0 && e.kind !== 'sheep' ? -20 : e.kind === 'sheep' ? 6 : 0);
      }
      if (d < bs) { bs = d; best = e; }
    }
    return best;
  }

  private boxSelect(d: { x0: number; y0: number; x1: number; y1: number }, add: boolean) {
    const r = this.s.renderer, w = this.s.world;
    const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
    const inBox = w.entities.filter((e) => { if (!e.alive || !r.isVisible(e) || e.kind === 'building') return false; const [sx, sy] = r.worldToScreen(e.x, e.y); return sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1; });
    const units = inBox.filter((e) => e.owner === 0 && (e.kind === 'dog' || e.kind === 'human' || e.kind === 'vehicle'));
    if (!add) r.selected.clear();
    for (const e of units.length ? units : inBox.filter((e) => e.kind === 'sheep')) r.selected.add(e.id);
  }

  private selectSameType(hit: Entity) {
    const r = this.s.renderer, w = this.s.world, W = innerWidth, H = innerHeight;
    r.selected.clear();
    for (const e of w.entities) {
      if (!e.alive || e.kind !== hit.kind || e.type !== hit.type || e.owner !== hit.owner || !r.isVisible(e)) continue;
      const [sx, sy] = r.worldToScreen(e.x, e.y);
      if (sx >= 0 && sx <= W && sy >= 0 && sy <= H) r.selected.add(e.id);
    }
  }

  // ------------------------------------------------------------------ orders
  private myUnits(): Entity[] { return this.s.selectedEntities().filter((e) => e.owner === 0 && (e.kind === 'dog' || e.kind === 'human' || e.kind === 'vehicle')); }

  /** Right-click: move, or sabotage when a farmhand right-clicks enemy property. */
  contextOrder(wx: number, wy: number, queue: boolean) {
    const units = this.myUnits();
    if (!units.length) return;
    const target = this.pickAt(wx, wy);
    const farmhands = units.filter((u) => u.type === 'farmhand');
    if (target && target.kind === 'building' && target.owner >= 0 && target.owner !== 0 && farmhands.length) {
      this.s.world.submit({ t: 'order', player: 0, units: farmhands.map((u) => u.id), order: { type: 'sabotage', targetId: target.id, x: target.x, y: target.y }, queue });
      this.ping(target.x, target.y, 0xff5040);
      return;
    }
    this.orderAt(wx, wy, queue);
  }
  orderAt(wx: number, wy: number, queue: boolean) {
    const units = this.myUnits();
    if (!units.length) return;
    // spread a group around the click so they don't all fight for one spot
    units.forEach((u, i) => {
      const ring = i === 0 ? 0 : 0.9 + Math.floor((i - 1) / 6) * 0.9, a = (i * 2.399) % (Math.PI * 2);
      this.s.world.submit({ t: 'order', player: 0, units: [u.id], order: { type: 'move', x: wx + Math.cos(a) * ring, y: wy + Math.sin(a) * ring }, queue });
    });
    this.ping(wx, wy, 0x6dff7a);
  }
  private pickAt(wx: number, wy: number): Entity | null { const [px, py] = this.s.renderer.worldToScreen(wx, wy); return this.pick(px, py); }

  /** Command-bar button or hotkey. */
  command(type: string) {
    const w = this.s.world;
    if (type === 'gate') { this.toggleGate(); return; }
    const units = this.myUnits();
    if (type === 'stop') { this.issueAll(units.filter((u) => u.kind !== 'dog'), { type: 'stop' }); this.issueAll(units.filter((u) => u.kind === 'dog'), { type: 'hold' }); return; }
    if (type === 'move' || type === 'sabotage') { this.pendingOrder = type as OrderType; return; }
    const c = DOG_COMMANDS.find((d) => d.type === type);
    if (!c) return;
    const dogs = units.filter((u) => u.kind === 'dog');
    if (!dogs.length) return;
    if (c.target) { this.pendingOrder = c.type; return; }
    w.submit({ t: 'order', player: 0, units: dogs.map((d) => d.id), order: { type: c.type }, queue: false });
  }

  private issueAll(units: Entity[], order: { type: OrderType }) { if (units.length) this.s.world.submit({ t: 'order', player: 0, units: units.map((u) => u.id), order, queue: false }); }

  private issue(type: OrderType, wx: number, wy: number, queue: boolean) {
    const units = this.myUnits();
    if (type === 'move') { this.orderAt(wx, wy, queue); return; }
    if (type === 'sabotage') { const t = this.pickAt(wx, wy); const fh = units.filter((u) => u.type === 'farmhand'); if (fh.length) this.s.world.submit({ t: 'order', player: 0, units: fh.map((u) => u.id), order: { type: 'sabotage', targetId: t && t.kind === 'building' && t.owner !== 0 ? t.id : undefined, x: wx, y: wy }, queue }); this.ping(wx, wy, 0xff5040); return; }
    const dogs = units.filter((u) => u.kind === 'dog');
    if (!dogs.length) return;
    this.s.world.submit({ t: 'order', player: 0, units: dogs.map((d) => d.id), order: { type, x: wx, y: wy }, queue });
    this.ping(wx, wy, 0xffd34a);
  }

  toggleGate() {
    const w = this.s.world, r = this.s.renderer;
    let gate = this.s.selectedEntities().find((e) => e.bld?.gateEdges);
    if (!gate) {
      // nearest gate to the selection (or to the screen centre)
      const sel = this.myUnits();
      const [cx, cy] = sel.length ? [sel[0].x, sel[0].y] : r.screenToWorld(innerWidth / 2, innerHeight / 2);
      let bd = Infinity;
      for (const e of w.entities) if (e.alive && e.bld?.gateEdges && (e.owner < 0 || e.owner === 0)) { const d = Math.hypot(e.x - cx, e.y - cy); if (d < bd) { bd = d; gate = e; } }
    }
    if (gate) w.submit({ t: 'gate', player: 0, gateId: gate.id });
  }

  private ping(x: number, y: number, color: number) { const r = this.s.renderer; r.pings.push({ x, y, t: r.time, color }); }

  // ------------------------------------------------------------------ construction
  sidebarClick(item: string) {
    const p = this.s.world.players[0];
    const job = this.s.world.balance.buildings[item] ? p.structureJob : p.unitJob;
    if (job?.item === item && job.ready) { this.placing = item; this.pendingOrder = null; this.tool = null; return; }
    if (!job) this.s.world.submit({ t: 'build', player: 0, item });
  }
  sidebarCancel(item: string) {
    const p = this.s.world.players[0], isS = !!this.s.world.balance.buildings[item];
    const job = isS ? p.structureJob : p.unitJob;
    if (job?.item === item) { this.s.world.submit({ t: 'cancel', player: 0, kind: isS ? 'structure' : 'unit' }); if (this.placing === item) this.placing = null; }
  }
  setTool(t: Tool) { this.tool = this.tool === t ? null : t; this.placing = null; this.pendingOrder = null; this.fenceStart = null; }
  cancelModes() { this.pendingOrder = null; this.placing = null; this.tool = null; this.fenceStart = null; }

  // ------------------------------------------------------------------ keyboard
  private keydown(e: KeyboardEvent) {
    const k = e.key.toLowerCase();
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    if (k === 'escape') { if (this.pendingOrder || this.placing || this.tool) this.cancelModes(); else this.s.togglePause(); return; }
    if (this.s.hud.modalOpen) return;
    if (k === 'f3' || k === '`') { e.preventDefault(); this.s.toggleDebug(); return; }
    if (k === 'f1' || k === '?') { e.preventDefault(); this.s.hud.showHelp(); return; }
    if (k === 'f8') { e.preventDefault(); this.s.restart(); return; }
    this.keys.add(k);
    if (/^[1-9]$/.test(k)) {
      e.preventDefault();
      const sel = this.s.renderer.selected;
      if (e.ctrlKey || e.metaKey) { this.groups.set(k, [...sel]); this.s.world.emit('info', `Group ${k} set.`, 0); return; }
      const g = this.groups.get(k);
      if (g) { const alive = g.filter((id) => this.s.world.byId.get(id)?.alive); if (alive.length && alive.every((id) => sel.has(id)) && sel.size === alive.length) this.centerSelection(); sel.clear(); alive.forEach((id) => sel.add(id)); }
      return;
    }
    if (k === ' ') { e.preventDefault(); this.centerSelection(); return; }
    if (k === 'g') { this.toggleGate(); return; }
    if (k === 's' && this.myUnits().some((u) => u.kind === 'human' || u.kind === 'vehicle')) { this.command('stop'); return; }
    if (k === 'tab') { e.preventDefault(); this.cycleDogs(); return; }
    const c = DOG_COMMANDS.find((d) => d.key.toLowerCase() === k);
    if (c && this.myUnits().some((u) => u.kind === 'dog')) { this.command(c.type); return; }
  }

  private cycleDogs() {
    const dogs = this.s.world.entities.filter((e) => e.alive && e.owner === 0 && e.kind === 'dog');
    if (!dogs.length) return;
    const sel = this.s.renderer.selected;
    const cur = dogs.findIndex((d) => sel.has(d.id));
    const next = dogs[(cur + 1) % dogs.length];
    sel.clear(); sel.add(next.id); this.s.renderer.centerOn(next.x, next.y);
  }
  centerSelection() {
    const sel = this.s.selectedEntities();
    if (!sel.length) return;
    const x = sel.reduce((a, e) => a + e.x, 0) / sel.length, y = sel.reduce((a, e) => a + e.y, 0) / sel.length;
    this.s.renderer.centerOn(x, y);
  }
}

/** Nearest tile edge to a world point. */
export function nearestEdge(wx: number, wy: number): { kind: 'v' | 'h'; x: number; y: number } {
  const fx = wx - Math.floor(wx), fy = wy - Math.floor(wy);
  const dv = Math.min(fx, 1 - fx), dh = Math.min(fy, 1 - fy);
  if (dv < dh) return { kind: 'v', x: Math.round(wx), y: Math.floor(wy) };
  return { kind: 'h', x: Math.floor(wx), y: Math.round(wy) };
}

/** Straight fence run between two points along the dominant axis. */
export function edgesBetween(x0: number, y0: number, x1: number, y1: number) {
  const out: { kind: 'v' | 'h'; x: number; y: number }[] = [];
  if (Math.abs(x1 - x0) >= Math.abs(y1 - y0)) {
    const y = Math.round(y0), a = Math.floor(Math.min(x0, x1)), b = Math.floor(Math.max(x0, x1));
    for (let x = a; x <= b; x++) out.push({ kind: 'h', x, y });
  } else {
    const x = Math.round(x0), a = Math.floor(Math.min(y0, y1)), b = Math.floor(Math.max(y0, y1));
    for (let y = a; y <= b; y++) out.push({ kind: 'v', x, y });
  }
  return out.slice(0, 40);
}
