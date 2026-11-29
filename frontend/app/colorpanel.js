// A color panel opened from a swatch: fixed choices (Transparent when
// offered, White, Black), the document's custom color slots, and optional
// buttons below. Used by the background swatch and the Replace Color tool.
//
// A click on a fixed choice or a filled slot chooses its color. A click on an
// empty slot, or a double-click on a filled one, opens the browser's color
// picker to set that slot; the chosen color follows the picker as it changes.

import { PALETTE_SIZE } from './document.js';

// Clicks within this long of each other are a double-click; a click on a
// filled slot waits this long before closing the panel so a second click can
// still land and edit the slot instead.
const DOUBLE_CLICK_MS = 300;

// doc          the document whose palette fills the slots
// title, hint  text at the top of the panel; hint is optional
// transparent  offer Transparent among the fixed choices
// current()    the color chosen now ('#rrggbb', or null for transparent), outlined in the panel
// onChoose(c)  a color was chosen: '#rrggbb', or null for transparent
// onDone()     the panel closed after a choice or Escape
// buttons      [{ label, title, onClick }] shown below the slots
export function createColorPanel({ doc, title, hint = '', transparent = false, current, onChoose, onDone = () => {}, buttons = [] }) {
  const el = div('swatch-panel');
  el.hidden = true;
  el.append(div('swatch-panel-title', title));
  if (hint) el.append(div('swatch-panel-hint', hint));

  const choices = div('swatch-choices');
  const fixed = [...(transparent ? [['transparent', 'Transparent']] : []), ['#ffffff', 'White'], ['#000000', 'Black']];
  for (const [c, name] of fixed) {
    const b = swatch();
    b.dataset.color = c;
    b.title = name;
    if (c !== 'transparent') b.style.setProperty('--swatch', c);
    b.addEventListener('click', () => { onChoose(colorOf(b)); close(); onDone(); });
    choices.append(b);
  }

  const grid = div('swatch-grid');
  for (let i = 0; i < PALETTE_SIZE; i++) {
    const b = swatch();
    b.dataset.slot = String(i);
    grid.append(b);
  }

  // The color input behind every slot: invisible, moved into the slot being
  // edited so the browser's picker opens beside it.
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.className = 'swatch-picker';
  picker.tabIndex = -1;
  picker.setAttribute('aria-hidden', 'true');

  el.append(choices, grid);
  if (buttons.length) {
    const row = div('swatch-panel-buttons');
    for (const { label, title: tip, onClick } of buttons) {
      const b = document.createElement('button');
      b.textContent = label;
      b.title = tip;
      b.addEventListener('click', onClick);
      row.append(b);
    }
    el.append(row);
  }
  el.append(picker);
  document.body.append(el);

  let editing = -1;  // slot the picker is filling, or -1
  let closeTimer = 0;
  let anchor = null; // the swatch that opened the panel

  function editSlot(i, slot) {
    editing = i;
    picker.value = doc.palette[i] || current() || '#808080';
    slot.append(picker);
    try { picker.showPicker(); } catch { picker.click(); }
  }

  grid.addEventListener('click', e => {
    const slot = e.target.closest('[data-slot]');
    if (!slot || e.target === picker) return;
    const i = Number(slot.dataset.slot);
    clearTimeout(closeTimer);
    if (!doc.palette[i] || e.detail >= 2) { editSlot(i, slot); return; }
    onChoose(doc.palette[i]);
    closeTimer = setTimeout(() => { close(); onDone(); }, DOUBLE_CLICK_MS);
  });
  picker.addEventListener('input', () => {
    if (editing < 0) return;
    doc.setPaletteColor(editing, picker.value);
    onChoose(picker.value);
  });
  picker.addEventListener('change', () => { editing = -1; });

  document.addEventListener('pointerdown', e => {
    if (!el.hidden && !el.contains(e.target) && !anchor?.contains(e.target)) close();
  });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !el.hidden) { close(); onDone(); e.stopImmediatePropagation(); }
  }, true);

  function refresh() {
    const now = current();
    for (const b of choices.children) b.setAttribute('aria-checked', String(colorOf(b) === now));
    for (const b of grid.children) {
      const c = doc.palette[Number(b.dataset.slot)];
      b.dataset.empty = String(!c);
      if (c) b.style.setProperty('--swatch', c); else b.style.removeProperty('--swatch');
      b.setAttribute('aria-checked', String(c !== null && c === now));
      b.title = c ? `${c}: click to use, double-click to change` : 'Empty: click to choose a color';
    }
  }
  // The palette belongs to the document: slot changes, New and Open show here.
  doc.onChange(() => { if (!el.hidden) refresh(); });

  // Open beside the anchor ('right') or under it ('below').
  function open(a, placement = 'right') {
    anchor = a;
    const r = a.getBoundingClientRect();
    el.style.setProperty('--x', (placement === 'below' ? r.left : r.right + 10) + 'px');
    el.style.setProperty('--y', (placement === 'below' ? r.bottom + 6 : r.top) + 'px');
    refresh();
    el.hidden = false;
  }

  function close() {
    clearTimeout(closeTimer);
    el.hidden = true;
  }

  return {
    get isOpen() { return !el.hidden; },
    open,
    close,
    toggle(a, placement) { if (el.hidden) open(a, placement); else close(); },
    refresh,
  };
}

const colorOf = b => (b.dataset.color === 'transparent' ? null : b.dataset.color);

function div(className, text = '') {
  const d = document.createElement('div');
  d.className = className;
  d.textContent = text;
  return d;
}

function swatch() {
  const b = document.createElement('button');
  b.className = 'swatch';
  return b;
}
