// The Icon tool: a panel of icon libraries (folders of SVG files served from
// the icons folder) with a Favorites section on top. An icon is placed by
// drawing it at the chosen size and color into a new PNG image; like text,
// it is an ordinary image sprite from then on.
//
// Safety: icon files are only ever loaded as images (<img>, drawImage) or
// parsed into an inert XML document to set their size, never inserted into
// the page as markup, so nothing in an SVG file can run.

import { decodeImage, renderIcon } from './raster.js';
import { createColorPanel } from './colorpanel.js';

const SETTINGS_KEY = 'mosaic.icon';
const EXPANDED_KEY = 'mosaic.icon.expanded';
const DEFAULTS = { size: 48, color: '#ffffff' };
const MIN_SIZE = 4, MAX_SIZE = 1000;
const HEX = /^#[0-9a-f]{6}$/i;
const FAVORITES = ':favorites'; // section id; cannot clash with a folder name
const DRAG_TYPE = 'application/x-mosaic-icon';
const PRESET_SIZES = [16, 32, 48, 64];

// The browser's drag image cannot follow the chosen size or the zoom, so it
// is replaced by this transparent pixel and the canvas shows a ghost instead.
const BLANK = new Image();
BLANK.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const iconUrl = p => '/icons/' + p.split('/').map(encodeURIComponent).join('/');
const iconName = p => p.slice(p.lastIndexOf('/') + 1).replace(/\.svg$/i, '');

// tools: the tools object; status: the status bar; confirm(title, text, ok):
// resolves true when the user agrees.
export function attachIconTool({ doc, view, tools, status, confirm, canvas }) {
  const panel = document.getElementById('icon-panel');
  const search = document.getElementById('icon-search');
  const sizeIn = document.getElementById('icon-size');
  const presets = document.getElementById('icon-size-presets');
  const colorButton = document.getElementById('icon-color');
  const refreshButton = document.getElementById('icon-refresh');
  const deleteButton = document.getElementById('icon-delete');
  const list = document.getElementById('icon-sections');

  let settings = loadSettings();
  let expanded = loadExpanded();
  let libraries = [];   // [{ id, name, icons: [path] }]
  let favorites = [];   // [path], in their saved order
  let selected = new Set();
  let anchor = null;    // { section, path } for Shift-click ranges
  let active = false;
  // An icon being dragged from the panel: its path, its rendering (a promise,
  // started when the drag starts) and, once rendered and over the canvas,
  // the point it would be dropped at.
  let drag = null;

  const colorPanel = createColorPanel({
    doc, title: 'Icon color',
    current: () => settings.color, onChoose: c => set({ color: c }),
  });

  sizeIn.min = MIN_SIZE;
  sizeIn.max = MAX_SIZE;
  sizeIn.value = settings.size;
  sizeIn.addEventListener('input', () => {
    const v = Math.round(Number(sizeIn.value));
    if (v >= MIN_SIZE && v <= MAX_SIZE) set({ size: v });
  });
  sizeIn.addEventListener('change', () => { sizeIn.value = settings.size; });
  for (const n of PRESET_SIZES) {
    const b = document.createElement('button');
    b.textContent = String(n);
    b.dataset.size = String(n);
    b.title = `${n} px`;
    presets.append(b);
  }
  presets.addEventListener('click', e => {
    const b = e.target.closest('button[data-size]');
    if (!b) return;
    set({ size: Number(b.dataset.size) });
    sizeIn.value = settings.size;
  });
  colorButton.addEventListener('click', () => colorPanel.toggle(colorButton, 'below'));
  refreshButton.addEventListener('click', () => load());
  deleteButton.addEventListener('click', () => deleteSelected());

  let searchTimer = 0;
  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 120);
  });

  function set(patch) {
    settings = { ...settings, ...patch };
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* not remembered */ }
    showColor();
  }

  function showColor() {
    colorButton.style.setProperty('--swatch', settings.color);
    colorButton.title = `Color: ${settings.color}`;
    colorPanel.refresh();
    for (const b of presets.children) b.setAttribute('aria-pressed', String(Number(b.dataset.size) === settings.size));
  }

  // ---- showing the panel with the tool ----

  doc.onChange(() => {
    const now = tools.tool === 'icon';
    if (now === active) return;
    active = now;
    panel.hidden = !now;
    if (now) load(); else colorPanel.close();
  });

  // ---- server ----

  async function request(url, init) {
    const res = await fetch(url, init);
    if (!res.ok) throw new Error((await res.text()).trim() || `${res.status} ${res.statusText}`);
    return res.json();
  }

  function apply(listing) {
    libraries = listing.libraries;
    favorites = listing.favorites;
    const known = new Set(libraries.flatMap(l => l.icons));
    selected = new Set([...selected].filter(p => known.has(p)));
    render();
  }

  async function load() {
    try {
      apply(await request('/api/icons'));
    } catch (err) {
      status.message('Could not list icons: ' + err.message, { error: true });
    }
  }

  async function saveFavorites(next) {
    const before = favorites;
    favorites = next;
    render();
    try {
      apply(await request('/api/icons/favorites', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ favorites: next }),
      }));
    } catch (err) {
      favorites = before;
      render();
      status.message('Could not save favorites: ' + err.message, { error: true });
    }
  }

  function toggleFavorite(path) {
    saveFavorites(favorites.includes(path) ? favorites.filter(p => p !== path) : [...favorites, path]);
  }

  async function deleteSelected() {
    const paths = [...selected];
    if (!paths.length) return;
    const what = paths.length === 1 ? iconName(paths[0]) : `${paths.length} icons`;
    const ok = await confirm(`Remove ${what}?`,
      'Removed icons are moved to the .deleted folder inside the icons folder, where they can be recovered by hand.', 'Remove');
    if (!ok) return;
    try {
      apply(await request('/api/icons/delete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paths }),
      }));
      selected.clear();
      render();
      status.message(`Removed ${what}`);
    } catch (err) {
      status.message('Could not remove icons: ' + err.message, { error: true });
    }
  }

  // ---- rendering the sections ----

  function sections() {
    return [
      { id: FAVORITES, name: 'Favorites', icons: favorites },
      ...libraries,
    ];
  }

  function render() {
    const q = search.value.trim().toLowerCase();
    const favs = new Set(favorites);
    list.replaceChildren();
    if (!libraries.length) {
      list.append(note('No icon libraries. Add folders of SVG files to the icons folder, then Refresh.'));
    }
    for (const sec of sections()) {
      if (sec.id !== FAVORITES && !libraries.length) continue;
      const icons = q ? sec.icons.filter(p => iconName(p).toLowerCase().includes(q)) : sec.icons;
      if (q && !icons.length) continue;
      const open = q ? true : expanded.has(sec.id);

      const header = document.createElement('button');
      header.className = 'icon-section-header';
      header.dataset.section = sec.id;
      header.setAttribute('aria-expanded', String(open));
      const label = document.createElement('span');
      label.textContent = sec.name;
      const count = document.createElement('span');
      count.className = 'icon-section-count';
      count.textContent = String(icons.length);
      header.append(label, count);
      list.append(header);

      if (!open) continue;
      if (!icons.length) {
        list.append(note(sec.id === FAVORITES ? 'Click an icon\'s star to add it here.' : 'No icons.'));
        continue;
      }
      const grid = document.createElement('div');
      grid.className = 'icon-grid';
      grid.dataset.section = sec.id;
      for (const p of icons) grid.append(cell(p, favs.has(p)));
      list.append(grid);
    }
    deleteButton.disabled = selected.size === 0;
    deleteButton.textContent = selected.size > 1 ? `Delete ${selected.size}` : 'Delete';
  }

  function cell(path, favorite) {
    const c = document.createElement('div');
    c.className = 'icon-cell';
    c.dataset.path = path;
    c.tabIndex = -1;
    c.draggable = true;
    c.title = iconName(path);
    c.setAttribute('aria-selected', String(selected.has(path)));
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.alt = '';
    img.draggable = false;
    img.src = iconUrl(path);
    const star = document.createElement('button');
    star.className = 'icon-star';
    star.setAttribute('aria-pressed', String(favorite));
    star.title = favorite ? 'Remove from Favorites' : 'Add to Favorites';
    star.textContent = '★';
    c.append(img, star);
    return c;
  }

  function note(text) {
    const n = document.createElement('div');
    n.className = 'icon-note';
    n.textContent = text;
    return n;
  }

  // ---- gestures ----

  list.addEventListener('click', e => {
    const header = e.target.closest('.icon-section-header');
    if (header) {
      const id = header.dataset.section;
      if (expanded.has(id)) expanded.delete(id); else expanded.add(id);
      saveExpandedSet(expanded);
      render();
      return;
    }
    const c = e.target.closest('.icon-cell');
    if (!c) return;
    const path = c.dataset.path;
    const section = c.parentElement.dataset.section;
    if (e.target.closest('.icon-star')) { toggleFavorite(path); return; }
    if (e.metaKey || e.ctrlKey) {
      if (selected.has(path)) selected.delete(path); else selected.add(path);
      anchor = { section, path };
      render();
    } else if (e.shiftKey && anchor?.section === section) {
      const paths = [...c.parentElement.children].map(el => el.dataset.path);
      const [a, b] = [paths.indexOf(anchor.path), paths.indexOf(path)].sort((x, y) => x - y);
      if (a >= 0) for (const p of paths.slice(a, b + 1)) selected.add(p);
      render();
    } else {
      selected.clear();
      anchor = { section, path };
      render();
      place(path, view.center());
    }
  });

  list.addEventListener('dragstart', e => {
    const c = e.target.closest('.icon-cell');
    if (!c) return;
    e.dataTransfer.setData(DRAG_TYPE, c.dataset.path);
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setDragImage(BLANK, 0, 0);
    const d = { path: c.dataset.path, at: null, icon: null };
    d.ready = renderAt(d.path, settings);
    d.ready.then(icon => { d.icon = icon; showGhost(); }, () => {});
    drag = d;
  });
  // A drag that ends without a drop on the canvas (Escape, dropped elsewhere).
  list.addEventListener('dragend', () => { drag = null; showGhost(); });

  // The ghost: the rendered icon, centered on the pointer exactly as a drop
  // there would place it.
  function showGhost() {
    const g = drag?.icon && drag.at ? { drawable: drag.icon.canvas, ...placeRect(drag.icon, drag.at) } : null;
    if (g || view.overlay.ghost) { view.overlay.ghost = g; view.render(); }
  }

  // Delete removes the selected icons; Escape clears the icon selection.
  // Both stay inside the panel instead of acting on the canvas.
  panel.addEventListener('keydown', e => {
    if (e.target instanceof HTMLInputElement) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected.size) {
      e.preventDefault();
      e.stopPropagation();
      deleteSelected();
    } else if (e.key === 'Escape' && selected.size) {
      e.stopPropagation();
      selected.clear();
      render();
    }
  });

  // ---- placing ----

  // Place an icon centered on canvas point `at`. `ready` is its rendering
  // when one was started already (a drag), so the drop matches the ghost.
  async function place(path, at, ready = renderAt(path, settings)) {
    try {
      const icon = await ready;
      const imageId = doc.addImage({ ext: 'png', width: icon.w, height: icon.h, blob: icon.blob, drawable: icon.canvas });
      doc.commit(() => {
        const s = doc.addSprite({ image: imageId, ...placeRect(icon, at) });
        doc.setSelection([s.id]);
      });
      canvas.focus();
    } catch (err) {
      status.message(`Could not place ${iconName(path)}: ${err.message}`, { error: true });
    }
  }

  showColor();
  render();

  // Called by the canvas's drag and drop handlers with canvas points.
  return {
    isIconDrag: () => drag !== null,
    dragOver(at) { if (drag) { drag.at = at; showGhost(); } },
    dragLeave() { if (drag) { drag.at = null; showGhost(); } },
    // Places the dragged icon and returns true; false for any other drop.
    drop(at) {
      if (!drag) return false;
      const { path, ready } = drag;
      drag = null;
      showGhost();
      place(path, at, ready);
      return true;
    },
  };
}

// Render an icon at the size and color of `settings`: { w, h, canvas, blob }.
async function renderAt(path, { size, color }) {
  const { w, h, blob } = await sizedSvg(path, size);
  const d = await decodeImage(blob);
  return { w, h, ...renderIcon(d.drawable, w, h, color) };
}

// Where an icon centered on canvas point `at` goes, on whole pixels.
function placeRect(icon, at) {
  return { x: Math.round(at.x - icon.w / 2), y: Math.round(at.y - icon.h / 2), w: icon.w, h: icon.h };
}

// The icon's SVG text with its width and height set so its longest side is
// `size` pixels, keeping the aspect ratio of its viewBox (or of its own
// width and height). The browser then draws it sharp at exactly that size.
// The XML document is inert: it is never attached to the page.
async function sizedSvg(path, size) {
  const res = await fetch(iconUrl(path));
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const xml = new DOMParser().parseFromString(await res.text(), 'image/svg+xml');
  const svg = xml.documentElement;
  if (svg.localName !== 'svg' || xml.getElementsByTagName('parsererror').length) throw new Error('not an SVG file');

  const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const hasViewBox = vb.length === 4 && vb[2] > 0 && vb[3] > 0;
  let aw = hasViewBox ? vb[2] : parseFloat(svg.getAttribute('width'));
  let ah = hasViewBox ? vb[3] : parseFloat(svg.getAttribute('height'));
  const hasSize = aw > 0 && ah > 0;
  if (!hasSize) aw = ah = 1;
  const w = aw >= ah ? size : Math.max(1, Math.round(size * aw / ah));
  const h = ah >= aw ? size : Math.max(1, Math.round(size * ah / aw));

  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));
  // Without a viewBox, new width and height would crop instead of scale.
  if (!hasViewBox && hasSize) svg.setAttribute('viewBox', `0 0 ${aw} ${ah}`);
  const blob = new Blob([new XMLSerializer().serializeToString(xml)], { type: 'image/svg+xml' });
  return { w, h, blob };
}

function loadSettings() {
  try {
    const v = JSON.parse(localStorage.getItem(SETTINGS_KEY));
    const size = Number.isInteger(v?.size) && v.size >= MIN_SIZE && v.size <= MAX_SIZE ? v.size : DEFAULTS.size;
    const color = HEX.test(v?.color) ? v.color : DEFAULTS.color;
    return { size, color };
  } catch { return { ...DEFAULTS }; }
}

// Which sections are expanded; Favorites starts expanded, libraries collapsed.
function loadExpanded() {
  try {
    const v = JSON.parse(localStorage.getItem(EXPANDED_KEY));
    if (Array.isArray(v)) return new Set(v.filter(x => typeof x === 'string'));
  } catch { /* default */ }
  return new Set([FAVORITES]);
}

function saveExpandedSet(set) {
  try { localStorage.setItem(EXPANDED_KEY, JSON.stringify([...set])); } catch { /* not remembered */ }
}
