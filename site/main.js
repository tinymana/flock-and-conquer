// FLOCK & CONQUER website. No build step: plain JS reading devnotes.json.
const el = (tag, attrs = {}, ...children) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  for (const c of children) n.append(c);
  return n;
};
const TAG_LABEL = { new: 'New', improved: 'Improved', fixed: 'Fixed', fix: 'Fixed' };
const norm = (t) => (t === 'fix' ? 'fixed' : t);
function formatDate(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

async function loadNotes() {
  const list = document.getElementById('notes');
  try {
    const res = await fetch('devnotes.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.statusText);
    const { notes } = await res.json();
    list.replaceChildren(...notes.map((note) =>
      el('article', { class: 'note', id: `v${note.version}` },
        el('div', { class: 'note-head' }, el('span', { class: 'note-ver' }, `v${note.version}`), el('h3', {}, note.title), el('time', { datetime: note.date }, formatDate(note.date))),
        el('ul', {}, ...note.items.map((it) => el('li', { 'data-tag': norm(it.tag) }, el('span', { class: `tag ${norm(it.tag)}` }, TAG_LABEL[it.tag] ?? it.tag), it.text))),
      )));
    const latest = notes[0];
    if (latest) document.getElementById('latest-version').replaceChildren(el('a', { href: `#v${latest.version}` }, `Latest: v${latest.version}, ${latest.title}`));
  } catch {
    list.replaceChildren(el('p', { class: 'fineprint' }, 'Dev notes could not be loaded.'));
  }
}

function setupFilters() {
  const chips = document.querySelectorAll('.note-filters .chip');
  chips.forEach((chip) => chip.addEventListener('click', () => {
    chips.forEach((c) => c.classList.toggle('on', c === chip));
    const tag = chip.dataset.tag;
    document.querySelectorAll('.note').forEach((note) => {
      let any = false;
      note.querySelectorAll('li').forEach((li) => { const show = tag === 'all' || li.dataset.tag === tag; li.hidden = !show; any ||= show; });
      note.hidden = !any;
    });
  }));
}

// "Play here" loads the game in a frame only when asked, so the page stays fast.
function setupGame() {
  const panel = document.getElementById('play');
  const frameBox = panel.querySelector('.game-frame');
  const open = () => {
    if (matchMedia('(pointer: coarse)').matches) { location.href = 'play/'; return; }
    if (!frameBox.querySelector('iframe')) {
      const f = el('iframe', { src: 'play/', title: 'Flock & Conquer', allow: 'fullscreen', allowfullscreen: '' });
      frameBox.append(f);
      f.addEventListener('load', () => f.focus());
    }
    panel.hidden = false;
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  document.getElementById('play-here').addEventListener('click', open);
  document.getElementById('close-game').addEventListener('click', () => { frameBox.replaceChildren(); panel.hidden = true; document.getElementById('top').scrollIntoView({ behavior: 'smooth' }); });
  document.getElementById('fullscreen').addEventListener('click', () => { (frameBox.requestFullscreen ?? frameBox.webkitRequestFullscreen)?.call(frameBox); frameBox.querySelector('iframe')?.focus(); });
  if (location.hash === '#play') open();
}

setupGame();
setupFilters();
loadNotes();
