import type { Session } from '../game/session';
import type { Entity, OrderType } from '../sim/types';
import { canBuild, itemInfo } from '../sim/economy';
import { fmt } from '../sim/mission';
import { ICONS } from './icons';
import { T } from '../sim/map';
import { visibleTo } from '../sim/fog';

export const DOG_COMMANDS: { type: OrderType; label: string; key: string; target: boolean; tip: string }[] = [
  { type: 'gather', label: 'Gather', key: 'F', target: true, tip: 'Fetch scattered sheep into one flock and bring it to the point you click.' },
  { type: 'drive', label: 'Drive', key: 'T', target: true, tip: 'Push the nearest flock toward the point you click, holding the balance point behind it.' },
  { type: 'comeBye', label: 'Come Bye', key: 'Z', target: false, tip: 'Circle the flock clockwise at working distance.' },
  { type: 'awayToMe', label: 'Away to Me', key: 'X', target: false, tip: 'Circle the flock counter-clockwise at working distance.' },
  { type: 'walkUp', label: 'Walk Up', key: 'C', target: false, tip: 'Walk steadily straight at the flock, pushing it away.' },
  { type: 'hold', label: 'Hold', key: 'H', target: false, tip: 'Stand still, keeping pressure on.' },
  { type: 'lieDown', label: 'Lie Down', key: 'V', target: false, tip: 'Drop and take the pressure off. Calms the flock.' },
  { type: 'getBack', label: 'Get Back', key: 'B', target: false, tip: 'Back off a few metres from the flock.' },
  { type: 'shed', label: 'Shed', key: 'Y', target: true, tip: 'Click sheep at the edge of a flock: the dog drives through the gap to split them off.' },
  { type: 'recall', label: 'Recall', key: 'R', target: false, tip: 'Return to the shepherd.' },
];

const STRUCTURES = ['outpost', 'shearing_shed', 'sheep_pen', 'kennel', 'watchtower', 'irrigation_pump', 'garage'];
const UNITS = ['collie', 'kelpie', 'aussie', 'guardian', 'shepherd', 'farmhand', 'atv', 'tractor'];
const UNIT_SPRITE: Record<string, string> = { collie: 'border_collie', kelpie: 'kelpie', aussie: 'aussie', guardian: 'guardian', shepherd: 'shepherd', farmhand: 'farmhand', atv: 'atv', tractor: 'tractor' };

export class Hud {
  root: HTMLElement;
  private el: Record<string, HTMLElement> = {};
  private mini: HTMLCanvasElement;
  private miniBase: HTMLCanvasElement | null = null;
  private tab: 'structures' | 'units' = 'structures';
  private lastEvent = 0;
  private selKey = '';
  private sideKey = '';
  private frame = 0;

  constructor(private s: Session) {
    const w = s.world;
    const skirm = w.mode === 'skirmish';
    this.root = document.createElement('div');
    this.root.className = 'hud';
    this.root.innerHTML = `
      <div class="topbar">
        <img class="brand" src="${s.base}brand/crest.png" alt="Flock &amp; Conquer" />
        <div class="matchup">
          ${skirm ? `<div class="plaque blue"><i class="emblem" style="background-image:url('${s.base}sprites/props/outpost_flag_flags.png')"></i><b>HIGHLAND<br/>UNION</b></div><div class="vs">VS</div><div class="plaque red"><b>OUTBACK<br/>COLLECTIVE</b><i class="emblem r" style="background-image:url('${s.base}sprites/props/outpost_flag_flags.png')"></i></div>`
            : `<div class="plaque blue wide"><b>SHEEPDOG TRIAL · PASTURE ONE</b></div>`}
          <div class="clock" data-el="clock">00:00</div>
        </div>
        <div class="resources" data-el="res"></div>
      </div>
      <div class="objectives panel"><h3>OBJECTIVES</h3><ul data-el="obj"></ul></div>
      <div class="toasts" data-el="toasts"></div>
      <div class="rightcol">
        <div class="minimap panel"><canvas data-el="mini" width="440" height="230"></canvas></div>
        ${skirm ? `<div class="sidebar panel">
          <div class="tabs"><button data-tab="structures" class="on" title="Structures">${ICONS.fence}<span>BUILD</span></button><button data-tab="units" title="Units">${ICONS.guard}<span>RECRUIT</span></button></div>
          <div class="cards" data-el="cards"></div>
          <div class="tools"><button data-tool="fence" title="Draw fences: drag along tile edges inside your territory (cost per panel)">${ICONS.fence}<span>FENCE</span></button><button data-tool="gate" title="Click one of your fence panels to turn it into a gate">${ICONS.gateClose}<span>GATE</span></button></div>
          <div class="market" data-el="market"></div>
        </div>` : `<div class="sidebar panel trial"><h3>HANDLER'S NOTES</h3><p>Sheep are never controlled directly. Position your Border Collie and they react to its pressure.</p><p><b>Right-click</b> to send Moss. Use the commands below. Push gently — a rushed flock splits at the gate.</p><p>When they're all in, <b>close the gate</b> (select it, or press <kbd>G</kbd>).</p><button class="btn" data-act="help">CONTROLS</button></div>`}
      </div>
      <div class="unitpanel panel" data-el="unit"></div>
      <div class="commandbar panel" data-el="cmds"></div>
      <div class="corner"><button class="btn small" data-act="pause" title="Menu (Esc)">MENU</button><button class="btn small" data-act="debug" title="Developer debug overlay (F3)">DEBUG</button></div>
      <div class="debugpanel" data-el="debug" hidden></div>
      <div class="tooltip" data-el="tip" hidden></div>
      <div class="modal" data-el="modal" hidden></div>`;
    this.root.querySelectorAll<HTMLElement>('[data-el]').forEach((n) => (this.el[n.dataset.el!] = n));
    this.mini = this.el.mini as HTMLCanvasElement;
    this.root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => { this.tab = b.dataset.tab as any; this.root.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b)); this.sideKey = ''; }));
    this.root.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.addEventListener('click', () => s.input.setTool(b.dataset.tool as any)));
    this.root.querySelector('[data-act="pause"]')?.addEventListener('click', () => s.togglePause());
    this.root.querySelector('[data-act="debug"]')?.addEventListener('click', () => s.toggleDebug());
    this.root.querySelector('[data-act="help"]')?.addEventListener('click', () => this.showHelp());
    this.bindMinimap();
    this.root.addEventListener('mouseover', (ev) => { const t = (ev.target as HTMLElement).closest<HTMLElement>('[data-tip]'); if (t) this.tip(t.dataset.tip!, t); });
    this.root.addEventListener('mouseout', (ev) => { if ((ev.target as HTMLElement).closest('[data-tip]')) this.el.tip.hidden = true; });
  }

  private tip(text: string, anchor: HTMLElement) {
    const t = this.el.tip, r = anchor.getBoundingClientRect();
    t.innerHTML = text; t.hidden = false;
    const tw = t.offsetWidth, th = t.offsetHeight;
    t.style.left = `${Math.max(8, Math.min(innerWidth - tw - 8, r.left + r.width / 2 - tw / 2))}px`;
    t.style.top = `${r.top - th - 8 < 8 ? r.bottom + 8 : r.top - th - 8}px`;
  }

  // ------------------------------------------------------------------ per frame
  update() {
    const w = this.s.world;
    this.frame++;
    this.el.clock.textContent = fmt(w.time);
    if (this.frame % 6 === 0) { this.resources(); this.objectives(); }
    this.events();
    if (this.frame % 4 === 0) { this.unitPanel(); this.commands(); if (w.mode === 'skirmish') this.sidebar(); }
    if (this.frame % 3 === 0) this.minimap();
    if (this.s.renderer.debug && this.frame % 10 === 0) this.debugPanel();
  }

  private resources() {
    const w = this.s.world, p = w.players[0];
    if (w.mode === 'skirmish') {
      this.el.res.innerHTML = `
        <span class="res" data-tip="Cash. Earned by selling wool."><i class="ico cash"></i>${Math.floor(p.cash).toLocaleString()}</span>
        <span class="res" data-tip="Wool in the store, sold steadily at the market price."><i class="ico wool"></i>${Math.floor(p.wool).toLocaleString()}</span>
        <span class="res" data-tip="Wool market price (×${w.market.toFixed(2)})"><i class="ico market ${w.market >= 1 ? 'up' : 'down'}"></i>${(w.balance.economy.woolPrice * w.market).toFixed(2)}</span>
        <span class="res" data-tip="Your sheep / flock capacity. Build Sheep Pens for more room."><i class="ico sheep"></i>${p.sheepCount} / ${p.sheepCapacity}</span>`;
      if (this.el.market) this.el.market.innerHTML = `WOOL SOLD <b>${Math.floor(p.woolSold)}</b> · SHORN <b>${p.stats.shorn}</b> · BRANDED <b>${p.stats.captured + p.stats.rustled}</b>`;
    } else {
      const m = w.mission;
      this.el.res.innerHTML = `<span class="res" data-tip="Sheep in the pen"><i class="ico sheep"></i>${m.inPen} / ${m.total || 25} PENNED</span><span class="res" data-tip="Par time for a Gold rating"><i class="ico clockico"></i>GOLD ${fmt(w.balance.herding.gold)}</span>`;
    }
  }

  private objectives() {
    const m = this.s.world.mission;
    this.el.obj.innerHTML = m.objectives.map((o) => `<li class="${o.done ? 'done' : ''}"><i></i>${o.text}</li>`).join('');
  }

  private events() {
    const w = this.s.world;
    const fresh = w.events.filter((e) => e.tick >= this.lastEvent && (e.player === -1 || e.player === 0));
    if (!w.events.length) return;
    this.lastEvent = w.events[w.events.length - 1].tick + 1;
    for (const e of fresh.slice(-3)) {
      const d = document.createElement('div');
      d.className = `toast ${e.type}`;
      d.textContent = e.type === 'info' ? e.text : e.text.toUpperCase();
      this.el.toasts.prepend(d);
      setTimeout(() => d.classList.add('out'), e.type === 'info' ? 3200 : 4200);
      setTimeout(() => d.remove(), e.type === 'info' ? 3800 : 4800);
      if (e.x !== undefined && e.type === 'alert') this.s.renderer.pings.push({ x: e.x, y: e.y!, t: this.s.renderer.time, color: 0xff3020 });
    }
    while (this.el.toasts.children.length > 5) this.el.toasts.lastChild!.remove();
  }

  // ------------------------------------------------------------------ selection panel
  private unitPanel() {
    const sel = this.s.selectedEntities();
    const el = this.el.unit;
    if (!sel.length) { el.innerHTML = `<div class="empty">Select a dog, a person or a sheep.<br/><small>Drag to box-select · Double-click selects all of a kind</small></div>`; this.selKey = ''; return; }
    const e = sel[0];
    const key = sel.map((x) => x.id).join(',');
    const head = key !== this.selKey;
    this.selKey = key;
    if (sel.length > 1 && !head) { this.updateBars(sel[0]); return; }
    if (sel.length > 1) {
      el.innerHTML = `<div class="multi">${sel.slice(0, 18).map((u) => `<div class="mini-portrait ${u.kind === 'sheep' || u.kind === 'cow' ? 'whole' : ''}" style="background-image:url('${this.portrait(u)}')" title="${u.name}"></div>`).join('')}</div><div class="multi-label">${sel.length} SELECTED</div>`;
      return;
    }
    if (head) {
      el.innerHTML = `<div class="portrait ${e.kind === 'cow' || e.kind === 'sheep' ? 'whole' : ''}" style="background-image:url('${this.portrait(e)}')"></div>
        <div class="info"><h3>${this.title(e)}</h3><div class="sub">${this.subtitle(e)}</div><div class="bars" data-el2="bars"></div></div>`;
    }
    this.updateBars(e);
  }

  private updateBars(e: Entity) {
    const bars = this.el.unit.querySelector<HTMLElement>('[data-el2="bars"]');
    if (!bars) return;
    const rows: [string, number, string][] = [];
    if (e.kind !== 'building' || e.type !== 'gate') rows.push(['Health', e.hp / e.maxHp, 'g']);
    if (e.dog) { rows.push(['Stamina', e.dog.stamina / e.dog.def.stamina, 'b']); }
    if (e.sheep) {
      const c = e.sheep;
      rows.push(['Panic', c.panic, 'r'], ['Fleece', c.wool, 'w'], ['Hunger', c.hunger, 'y'], ['Thirst', c.thirst, 'b'], ['Fatigue', c.fatigue, 'y']);
    }
    if (e.bld?.gateEdges) { bars.innerHTML = `<div class="gate-state ${e.bld.open ? 'open' : 'closed'}">GATE ${e.bld.open ? 'OPEN' : 'CLOSED'}</div>`; return; }
    let html = rows.map(([n, v, c]) => `<div class="bar"><span>${n}</span><div class="track"><i class="${c}" style="width:${Math.round(Math.max(0, Math.min(1, v)) * 100)}%"></i></div></div>`).join('');
    if (e.sheep) {
      const c = e.sheep;
      const trait = (n: string, v: number) => `<span class="trait" title="${n} ${(v * 100).toFixed(0)}%">${n} <b>${(v * 100).toFixed(0)}</b></span>`;
      html += `<div class="traits">${trait('Fear', c.fear)}${trait('Stubborn', c.stubbornness)}${trait('Loyalty', c.loyalty)}${trait('Curious', c.curiosity)}${trait('Dog-wise', c.familiarity)}</div>`;
    }
    if (e.dog) html += `<div class="traits"><span class="trait">Order <b>${e.orders[0]?.type ?? 'hold'}</b></span><span class="trait">Speed <b>${e.dog.def.runSpeed}</b></span><span class="trait">Precision <b>${Math.round((1 - e.dog.def.imprecision) * 100)}</b></span></div>`;
    if (e.pred) html += `<div class="traits"><span class="trait">State <b>${e.pred.state}</b></span><span class="trait">Fear <b>${Math.round(e.pred.fear * 100)}</b></span></div>`;
    bars.innerHTML = html;
  }

  private portrait(e: Entity): string {
    const b = this.s.bank;
    if (e.kind === 'sheep') return `${this.s.base}sprites/sheep3d/portrait_${e.type === 'blackface' || e.type === 'blacksheep' ? e.type : 'merino'}.png`;
    if (e.kind === 'dog') return b.url(e.dog!.def.sprite, 'idle') ?? '';
    if (e.kind === 'human') return b.url(e.human!.sprite, 'idle') ?? '';
    if (e.kind === 'vehicle') return b.url(e.veh!.sprite, 'static') ?? '';
    if (e.kind === 'predator') return b.url(e.pred!.def.sprite, 'idle') ?? '';
    if (e.kind === 'cow') return `${this.s.base}sprites/rendered/cow_${e.type}_3.png`;
    if (e.bld?.gateEdges) return b.url('gate_closed') ?? '';
    return b.url(e.bld?.def?.sprite ?? '', e.type === 'outpost' ? 'flags' : 'static') ?? '';
  }
  private title(e: Entity) {
    if (e.kind === 'sheep') return `${e.name.toUpperCase()}`;
    if (e.kind === 'dog') return `${e.dog!.def.name.toUpperCase()} · ${e.name.toUpperCase()}`;
    if (e.kind === 'human') return `${e.human!.name.toUpperCase()} · ${e.name.toUpperCase()}`;
    return e.name.toUpperCase();
  }
  private subtitle(e: Entity) {
    const w = this.s.world;
    const owner = e.owner >= 0 ? w.players[e.owner]?.name ?? '' : e.kind === 'sheep' ? 'Wild / unbranded' : e.kind === 'predator' ? 'Predator' : 'Neutral';
    if (e.kind === 'sheep') return `${w.balance.breeds[e.type].name} · ${owner} · ${e.pose === 'graze' ? 'grazing' : e.sheep!.standOff > 0 ? 'standing off!' : e.pose}`;
    if (e.kind === 'building') return `${owner}${e.bld?.def ? ' · ' + e.bld.def.description : ''}`;
    if (e.kind === 'cow') return `Wandering livestock · nobody's · gets in the way`;
    return owner;
  }

  // ------------------------------------------------------------------ command bar
  private commands() {
    const sel = this.s.selectedEntities().filter((e) => e.owner === 0 || (e.bld?.gateEdges && e.owner < 0));
    const dogs = sel.filter((e) => e.kind === 'dog');
    const people = sel.filter((e) => e.kind === 'human' || e.kind === 'vehicle');
    const gate = sel.find((e) => e.bld?.gateEdges);
    const mode = this.s.input.pendingOrder;
    const key = `${dogs.length}|${people.map((p) => p.type).join()}|${gate ? gate.id + ':' + gate.bld!.open : ''}|${mode ?? ''}`;
    if (key === (this.el.cmds as any)._key) return;
    (this.el.cmds as any)._key = key;
    let html = '';
    if (dogs.length) html += DOG_COMMANDS.map((c) => `<button class="cmd ${mode === c.type ? 'armed' : ''}" data-cmd="${c.type}" data-tip="<b>${c.label}</b> [${c.key}]<br/>${c.tip}${c.target ? '<br/><i>Then click the map.</i>' : ''}">${ICONS[c.type]}<span>${c.label.toUpperCase()}</span><kbd>${c.key}</kbd></button>`).join('');
    if (people.length) {
      html += `<button class="cmd" data-cmd="move" data-tip="<b>Move</b><br/>Or just right-click the map.">${ICONS.move}<span>MOVE</span></button><button class="cmd" data-cmd="stop" data-tip="<b>Stop</b> [S]">${ICONS.stop}<span>STOP</span></button>`;
      if (people.some((p) => p.type === 'farmhand')) html += `<button class="cmd ${mode === 'sabotage' ? 'armed' : ''}" data-cmd="sabotage" data-tip="<b>Sabotage</b><br/>Click an enemy outpost, building or fence. Farmhands can't work while enemy dogs or people guard the site.">${ICONS.sabotage}<span>SABOTAGE</span></button>`;
    }
    if (gate) html += `<button class="cmd wide" data-cmd="gate" data-tip="<b>${gate.bld!.open ? 'Close' : 'Open'} gate</b> [G]">${gate.bld!.open ? ICONS.gateClose : ICONS.gateOpen}<span>${gate.bld!.open ? 'CLOSE GATE' : 'OPEN GATE'}</span><kbd>G</kbd></button>`;
    if (!html) html = `<div class="cmd-empty">${this.s.world.mode === 'herding' ? 'Select Moss the Border Collie to give herding commands.' : 'Select units to see their commands.'}</div>`;
    this.el.cmds.innerHTML = html;
    this.el.cmds.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach((b) => b.addEventListener('click', () => this.s.input.command(b.dataset.cmd!)));
  }

  // ------------------------------------------------------------------ construction sidebar
  private sidebar() {
    const w = this.s.world, p = w.players[0];
    const items = this.tab === 'structures' ? STRUCTURES : UNITS;
    const job = this.tab === 'structures' ? p.structureJob : p.unitJob;
    const key = `${this.tab}|${items.map((i) => canBuild(w, 0, i) ?? 'ok').join()}|${job?.item}:${job ? Math.floor((job.progress / job.total) * 40) : ''}:${job?.ready}|${Math.floor(p.cash / 50)}`;
    if (key === this.sideKey) return;
    this.sideKey = key;
    const B = w.balance;
    this.el.cards.innerHTML = items.map((item) => {
      const info = itemInfo(w, item)!;
      const err = canBuild(w, 0, item);
      const mine = job?.item === item;
      const pct = mine ? Math.min(1, job!.progress / job!.total) : 0;
      const locked = !!err && err.startsWith('Requires');
      const sprite = this.tab === 'structures' ? (item === 'outpost' ? this.s.bank.url('outpost_flag', 'flags') : this.s.bank.url(B.buildings[item].sprite)) : this.s.bank.url(UNIT_SPRITE[item], 'idle');
      const desc = this.tab === 'structures' ? B.buildings[item].description : unitDesc(w, item);
      const state = mine ? (job!.ready ? 'ready' : 'building') : locked ? 'locked' : err === 'Insufficient funds' ? 'poor' : err === 'Busy' ? 'busy' : '';
      return `<button class="card ${state}" data-item="${item}" data-tip="<b>${info.name}</b> — $${info.cost} · ${info.time}s<br/>${desc}${err && !mine ? `<br/><i>${err}</i>` : ''}${mine ? '<br/><i>Right-click to cancel (full refund).</i>' : ''}">
        <div class="art ${item === 'outpost' ? 'flag' : ''} ${this.tab === 'units' ? 'unit' : ''}" style="background-image:url('${sprite}')"></div>
        <span class="name">${info.name.toUpperCase()}</span><span class="cost">$${info.cost}</span>
        ${mine ? `<div class="clockwipe" style="--p:${pct}"></div>${job!.ready ? '<div class="readytag">READY · CLICK TO PLACE</div>' : `<div class="pct">${Math.floor(pct * 100)}%</div>`}` : ''}
        ${locked ? `<div class="lock">${err!.replace('Requires ', 'NEEDS ').toUpperCase()}</div>` : ''}
      </button>`;
    }).join('');
    this.el.cards.querySelectorAll<HTMLButtonElement>('[data-item]').forEach((b) => {
      b.addEventListener('click', () => this.s.input.sidebarClick(b.dataset.item!));
      b.addEventListener('contextmenu', (ev) => { ev.preventDefault(); this.s.input.sidebarCancel(b.dataset.item!); });
    });
  }

  // ------------------------------------------------------------------ minimap (isometric diamond)
  private bindMinimap() {
    const go = (ev: PointerEvent) => {
      const r = this.mini.getBoundingClientRect();
      const mx = ((ev.clientX - r.left) / r.width) * this.mini.width, my = ((ev.clientY - r.top) / r.height) * this.mini.height;
      const [wx, wy] = this.miniToWorld(mx, my);
      if (ev.button === 2) { this.s.input.orderAt(wx, wy, ev.shiftKey); return; }
      this.s.renderer.centerOn(wx, wy);
    };
    let down = false;
    this.mini.addEventListener('pointerdown', (ev) => { down = ev.button === 0; go(ev); });
    this.mini.addEventListener('pointermove', (ev) => { if (down) go(ev); });
    addEventListener('pointerup', () => (down = false));
    this.mini.addEventListener('contextmenu', (ev) => ev.preventDefault());
  }
  private miniK() { const m = this.s.world.map; return Math.min(this.mini.width / (m.w + m.h), (this.mini.height * 2) / (m.w + m.h)); }
  private worldToMini(x: number, y: number): [number, number] { const k = this.miniK(), m = this.s.world.map; return [this.mini.width / 2 + (x - y) * k, (x + y) * k * 0.5 + (this.mini.height - (m.w + m.h) * k * 0.5) / 2]; }
  private miniToWorld(mx: number, my: number): [number, number] {
    const k = this.miniK(), m = this.s.world.map;
    const a = (mx - this.mini.width / 2) / k, b = (my - (this.mini.height - (m.w + m.h) * k * 0.5) / 2) / (k * 0.5);
    return [(a + b) / 2, (b - a) / 2];
  }

  private minimap() {
    const w = this.s.world, m = w.map, g = this.mini.getContext('2d')!;
    const k = this.miniK();
    if (!this.miniBase || this.frame % 90 === 0) {
      const c = this.miniBase ?? document.createElement('canvas');
      c.width = this.mini.width; c.height = this.mini.height;
      const b = c.getContext('2d')!;
      b.clearRect(0, 0, c.width, c.height);
      for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
        const i = y * m.w + x, t = m.terrain[i];
        const gr = m.grass[i];
        b.fillStyle = t === T.WATER ? '#2f6f9a' : t === T.BRIDGE ? '#8a6038' : t === T.TREE ? '#1f4a28' : t === T.ROCK ? '#6b6862' : t === T.DIRT ? '#80643c' : t === T.MUD ? '#5a4630' : `rgb(${(110 - gr * 50) | 0},${(100 + gr * 60) | 0},${(55 - gr * 10) | 0})`;
        const [px, py] = this.worldToMini(x, y);
        b.beginPath(); b.moveTo(px, py); b.lineTo(px + k, py + k * 0.5); b.lineTo(px, py + k); b.lineTo(px - k, py + k * 0.5); b.closePath(); b.fill();
      }
      this.miniBase = c;
    }
    g.clearRect(0, 0, this.mini.width, this.mini.height);
    g.drawImage(this.miniBase, 0, 0);
    // zones
    for (const z of m.zones) {
      const [zx, zy] = this.worldToMini(z.cx, z.cy);
      g.strokeStyle = z.contested ? (this.frame % 20 < 10 ? '#ffb020' : '#ff6a00') : z.owner < 0 ? '#e8e0a0' : z.owner === 0 ? '#52ff6a' : '#ff3b30';
      g.lineWidth = 2; g.strokeRect(zx - 5, zy - 5, 10, 10);
    }
    // fog
    if (w.mode === 'skirmish' && w.balance.fog.enabled) {
      const f = w.players[0].fog;
      g.fillStyle = 'rgba(4,6,8,0.85)';
      for (let y = 0; y < m.h; y += 2) for (let x = 0; x < m.w; x += 2) {
        if (f[y * m.w + x] > 0) continue;
        const [px, py] = this.worldToMini(x, y);
        g.beginPath(); g.moveTo(px, py); g.lineTo(px + 2 * k, py + k); g.lineTo(px, py + 2 * k); g.lineTo(px - 2 * k, py + k); g.closePath(); g.fill();
      }
    }
    // units
    for (const e of w.entities) {
      if (!e.alive || (e.kind === 'building' && e.type === 'gate')) continue;
      if (w.mode === 'skirmish' && e.owner !== 0 && !visibleTo(w, 0, e.x, e.y) && e.kind !== 'building') continue;
      if (e.kind === 'building' && e.owner !== 0 && w.mode === 'skirmish' && w.players[0].fog[m.cellAt(e.x, e.y)] === 0) continue;
      const [px, py] = this.worldToMini(e.x, e.y);
      const col = e.kind === 'cow' ? '#b89a72' : e.kind === 'predator' ? (this.frame % 16 < 8 ? '#ff2020' : '#ffff40') : e.owner < 0 ? (e.kind === 'sheep' ? '#f4f0e0' : '#ddd') : w.players[e.owner]?.color === 0x3d7bff ? '#4d8bff' : '#ff4a3a';
      g.fillStyle = col;
      const s = e.kind === 'building' ? 4 : e.kind === 'sheep' ? 1.6 : e.kind === 'cow' ? 3 : 2.6;
      g.fillRect(px - s / 2, py - s / 2, s, s);
    }
    // camera viewport
    const r = this.s.renderer, W = r.app.screen.width, H = r.app.screen.height;
    const corners = [[0, 0], [W, 0], [W, H], [0, H]].map(([x, y]) => this.worldToMini(...r.screenToWorld(x, y)));
    g.strokeStyle = '#e8f0ff'; g.lineWidth = 1.2; g.beginPath(); corners.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.stroke();
    // radar sweep flourish
    const t = performance.now() / 1000;
    g.strokeStyle = 'rgba(120,255,140,0.08)'; g.lineWidth = 10; g.beginPath(); g.arc(this.mini.width / 2, this.mini.height / 2, ((t * 60) % 260), 0, Math.PI * 2); g.stroke();
  }

  private debugPanel() {
    const w = this.s.world;
    const counts: Record<string, number> = {};
    for (const e of w.entities) if (e.alive) counts[e.kind] = (counts[e.kind] ?? 0) + 1;
    this.el.debug.innerHTML = `<b>DEBUG</b> · FPS ${this.s.fps.toFixed(0)} · sim ${w.perf.avgTickMs.toFixed(2)} ms/tick @${w.balance.sim.hz}Hz · render ${this.s.renderMs.toFixed(2)} ms<br/>
      entities ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · ')} · flocks ${w.clusters.length}<br/>
      tick ${w.tick} · state ${w.hash()} · cmds ${w.commandLog.length} · seed ${w.opts.seed}<br/>
      <span class="legend"><i style="background:#9ff7ff"></i>sheep vector <i style="background:#40e060"></i><i style="background:#ffb020"></i><i style="background:#ff3020"></i>panic <i style="background:#ffd34a"></i>dog influence <i style="background:#ff7ad9"></i>dog target <i style="background:#50a0ff"></i>path <i style="background:#fff"></i>flock cohesion</span><br/>
      <button class="btn small" data-dbg="spawn">+100 SHEEP (STRESS TEST)</button> <button class="btn small" data-dbg="wolf">SPAWN WOLF</button>`;
    this.el.debug.querySelector('[data-dbg="spawn"]')?.addEventListener('click', () => this.s.stressTest(100));
    this.el.debug.querySelector('[data-dbg="wolf"]')?.addEventListener('click', () => this.s.spawnWolf());
  }
  setDebug(on: boolean) { this.el.debug.hidden = !on; }

  // ------------------------------------------------------------------ modals
  modal(html: string, actions: [string, () => void][]) {
    const m = this.el.modal;
    m.innerHTML = `<div class="dialog panel">${html}<div class="actions">${actions.map(([l], i) => `<button class="btn" data-a="${i}">${l}</button>`).join('')}</div></div>`;
    m.hidden = false;
    m.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((b) => b.addEventListener('click', () => actions[+b.dataset.a!][1]()));
    (m.querySelector('[data-a]') as HTMLButtonElement | null)?.focus();
  }
  closeModal() { this.el.modal.hidden = true; this.el.modal.innerHTML = ''; }
  get modalOpen() { return !this.el.modal.hidden; }

  showHelp() {
    const s = this.s;
    const wasPaused = s.paused; s.paused = true;
    this.modal(`<h2>FIELD MANUAL</h2>
      <div class="cols"><div><h4>CONTROLS</h4><ul class="keys">
      <li><kbd>Left-click</kbd> select · <kbd>Drag</kbd> box-select · <kbd>Shift</kbd> add</li>
      <li><kbd>Double-click</kbd> select all of that kind on screen</li>
      <li><kbd>Right-click</kbd> move / context order · <kbd>Shift</kbd>+right-click queue</li>
      <li><kbd>Ctrl</kbd>+<kbd>1-9</kbd> set group · <kbd>1-9</kbd> recall group</li>
      <li><kbd>WASD</kbd>/arrows/screen edge pan · <kbd>Wheel</kbd> zoom · <kbd>Space</kbd> centre</li>
      <li><kbd>G</kbd> open/close gate · <kbd>Esc</kbd> cancel / menu · <kbd>F3</kbd> debug</li></ul></div>
      <div><h4>SHEEPDOG COMMANDS</h4><ul class="keys">${DOG_COMMANDS.map((c) => `<li><kbd>${c.key}</kbd> <b>${c.label}</b> — ${c.tip}</li>`).join('')}</ul></div></div>
      <p class="note">The sheep have minds of their own. Pressure comes from how close the dog is and how fast it approaches. Lie the dog down to calm a running flock.</p>`, [['BACK TO THE FIELD', () => { this.closeModal(); s.paused = wasPaused; }]]);
  }
}

function unitDesc(w: any, item: string): string {
  const B = w.balance;
  const d = B.dogTypes[item], h = B.humanTypes[item], v = B.vehicleTypes[item];
  if (item === 'collie') return 'Precise, calm "eye" and excellent flock control. Moderate stamina.';
  if (item === 'kelpie') return 'Fast, tireless — covers big maps. Rougher on the sheep.';
  if (item === 'aussie') return 'Balanced, strong presence for big flocks; good predator deterrent.';
  if (item === 'guardian') return 'Livestock guardian. Stays with your flock and drives off wolves. Poor herder.';
  if (item === 'shepherd') return 'Calms nearby sheep; dogs near a shepherd are quicker and steadier.';
  if (item === 'farmhand') return 'Scout and saboteur: dismantles undefended enemy outposts and fences.';
  if (item === 'atv') return 'Very fast scout with long sight. Sheep give it a wide berth.';
  if (item === 'tractor') return 'Slow, hefty: park it as a blockade sheep won\'t pass.';
  return (d ?? h ?? v)?.name ?? item;
}
