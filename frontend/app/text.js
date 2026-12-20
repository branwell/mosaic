// The Text tool's editor: a text box over the canvas with font, size, color,
// bold and italic options, and the document's saved text styles. When the box
// loses focus the text is drawn into a new PNG image and placed as an
// ordinary sprite; text is never kept as text.

import { renderText } from './raster.js';
import { TEXT_STYLE_SLOTS, TEXT_STYLE_NAME_MAX } from './document.js';

// Fonts installed on the machine, each with a generic fallback. The pixels
// are baked in on placing, so a font missing elsewhere does not matter.
// Saved styles name a font by its label.
const FONTS = [
  ['Sans-serif', 'system-ui, sans-serif'],
  ['Serif', 'serif'],
  ['Monospace', 'ui-monospace, monospace'],
  ['Arial', 'Arial, sans-serif'],
  ['Helvetica', 'Helvetica, Arial, sans-serif'],
  ['Verdana', 'Verdana, sans-serif'],
  ['Google Sans', '"Google Sans", sans-serif'],
  ['Roboto', 'Roboto, sans-serif'],
  ['Trebuchet MS', '"Trebuchet MS", sans-serif'],
  ['Georgia', 'Georgia, serif'],
  ['Times New Roman', '"Times New Roman", Times, serif'],
  ['Courier New', '"Courier New", monospace'],
  ['Impact', 'Impact, sans-serif'],
];
const STYLE_KEY = 'mosaic.text';
const DEFAULT_STYLE = { font: FONTS[0][1], size: 32, color: '#ffffff', bold: false, italic: false };
const MIN_SIZE = 4, MAX_SIZE = 1000;
const LINE_HEIGHT = 1.25; // multiple of the size; the box and the raster use the same value
const CAPTION_MAX_SIZE = 18; // captions in the styles panel are drawn no larger than this
const DOUBLE_CLICK_MS = 300;  // a click on a style waits this long before closing the panel

const labelOf = family => (FONTS.find(f => f[1] === family) || FONTS[0])[0];
const familyOf = label => FONTS.find(f => f[0] === label)?.[1];

export function attachTextEditor({ doc, view, onPlaced = () => {} }) {
  const box = document.getElementById('text-editor');
  const input = document.getElementById('text-input');
  const fontSel = document.getElementById('text-font');
  const sizeIn = document.getElementById('text-size');
  const colorIn = document.getElementById('text-color');
  const boldBtn = document.getElementById('text-bold');
  const italicBtn = document.getElementById('text-italic');
  const stylesBtn = document.getElementById('text-styles-button');
  const panel = document.getElementById('text-styles');

  let style = loadStyle();
  let at = null; // canvas point of the text's top-left while the box is open

  for (const [label, family] of FONTS) fontSel.add(new Option(label, family));
  sizeIn.min = MIN_SIZE;
  sizeIn.max = MAX_SIZE;
  showStyle();

  function showStyle() {
    fontSel.value = style.font;
    sizeIn.value = style.size;
    colorIn.value = style.color;
    boldBtn.setAttribute('aria-pressed', String(style.bold));
    italicBtn.setAttribute('aria-pressed', String(style.italic));
  }

  function setStyle(patch) {
    style = { ...style, ...patch };
    try { localStorage.setItem(STYLE_KEY, JSON.stringify(style)); } catch { /* not remembered */ }
    layout();
  }

  fontSel.addEventListener('change', () => { setStyle({ font: fontSel.value }); input.focus(); });
  sizeIn.addEventListener('input', () => {
    const v = Math.round(Number(sizeIn.value));
    if (v >= MIN_SIZE && v <= MAX_SIZE) setStyle({ size: v });
  });
  sizeIn.addEventListener('change', () => { sizeIn.value = style.size; });
  colorIn.addEventListener('input', () => setStyle({ color: colorIn.value }));
  for (const [btn, key] of [[boldBtn, 'bold'], [italicBtn, 'italic']]) {
    btn.addEventListener('click', () => { setStyle({ [key]: !style[key] }); showStyle(); input.focus(); });
  }

  // Follow zoom and pan while the box is open.
  doc.onChange(() => layout());

  function layout() {
    if (!at) return;
    const p = view.toScreen(at.x, at.y);
    box.style.setProperty('--x', p.x + 'px');
    box.style.setProperty('--y', p.y + 'px');
    box.style.setProperty('--text-font', style.font);
    box.style.setProperty('--text-size', style.size * view.zoom + 'px');
    box.style.setProperty('--text-line', String(LINE_HEIGHT));
    box.style.setProperty('--text-color', style.color);
    box.classList.toggle('text-bold-on', style.bold);
    box.classList.toggle('text-italic-on', style.italic);
    box.classList.toggle('options-below', p.y < 40);
    fit();
  }

  // Grow the box to its content, with room for the caret.
  function fit() {
    input.style.width = '0';
    input.style.height = '0';
    input.style.width = input.scrollWidth + Math.ceil(style.size * view.zoom * 0.3) + 'px';
    input.style.height = input.scrollHeight + 'px';
  }
  input.addEventListener('input', fit);

  input.addEventListener('keydown', e => {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      e.stopPropagation();
      commit();
      view.canvas.focus();
    }
  });

  // Focus leaving the box and its options places the text. Leaving the
  // browser window does not: focus comes back to the box on return.
  box.addEventListener('focusout', () => {
    setTimeout(() => {
      if (at && document.hasFocus() && !box.contains(document.activeElement)) commit();
    }, 0);
  });

  // ---- saved styles panel ----
  // Rows are rebuilt after every change; whatever had focus is removed with
  // them, so each change moves focus back into the box at once, before the
  // focusout check above would place the text.

  let closeTimer = 0;
  let renaming = -1; // slot whose name field is open, or -1
  let isNew = false; // the slot being named was empty a moment ago

  stylesBtn.addEventListener('click', () => {
    if (panel.hidden) openPanel(); else closePanel();
    input.focus();
  });
  input.addEventListener('pointerdown', () => closePanel());

  // Escape closes the panel before it would place the text.
  box.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || panel.hidden || renaming >= 0) return;
    e.preventDefault();
    e.stopPropagation();
    closePanel();
    input.focus();
  }, true);

  function openPanel() {
    renaming = -1;
    render();
    panel.hidden = false;
    stylesBtn.setAttribute('aria-expanded', 'true');
  }

  function closePanel() {
    clearTimeout(closeTimer);
    renaming = -1;
    panel.hidden = true;
    stylesBtn.setAttribute('aria-expanded', 'false');
  }

  // The current options as a saved style, named.
  function currentAsSaved(name) {
    return { name, font: labelOf(style.font), size: style.size, color: style.color, bold: style.bold, italic: style.italic };
  }

  function defaultName() {
    return [labelOf(style.font), style.size, style.bold && 'bold', style.italic && 'italic'].filter(Boolean).join(' ');
  }

  function render() {
    panel.replaceChildren();
    for (let i = 0; i < TEXT_STYLE_SLOTS; i++) panel.append(row(i));
    const name = panel.querySelector('.text-style-name');
    if (name) { name.focus(); name.select(); }
  }

  function row(i) {
    const s = doc.textStyles[i];
    const el = document.createElement('div');
    el.className = 'text-style-row';

    if (i === renaming) {
      const name = document.createElement('input');
      name.className = 'text-style-name';
      name.maxLength = TEXT_STYLE_NAME_MAX;
      name.value = s.name;
      name.setAttribute('aria-label', 'Style name');
      let done = false;
      const finish = keep => {
        if (done) return;
        done = true;
        if (keep) doc.setTextStyle(i, { ...s, name: name.value.trim() || s.name });
        else if (isNew) doc.setTextStyle(i, null);
        renaming = -1;
      };
      name.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        finish(e.key === 'Enter');
        render();
        input.focus();
      });
      // Clicking elsewhere keeps the name typed so far. Only this row is
      // rebuilt, so a click on another row still lands.
      name.addEventListener('blur', () => {
        if (done) return;
        finish(true);
        if (el.isConnected) el.replaceWith(row(i));
      });
      el.append(name);
      return el;
    }

    if (!s) {
      const b = document.createElement('button');
      b.className = 'text-style-empty';
      b.textContent = '+ Save current style';
      b.title = 'Save the current font, size, color, bold and italic here';
      b.addEventListener('click', () => {
        doc.setTextStyle(i, currentAsSaved(defaultName()));
        renaming = i;
        isNew = true;
        render();
      });
      el.append(b);
      return el;
    }

    const apply = document.createElement('button');
    apply.className = 'text-style-apply';
    apply.title = `${s.name}: ${[s.font, s.size, s.bold && 'bold', s.italic && 'italic'].filter(Boolean).join(' ')}. Double-click to rename`;
    const cap = document.createElement('span');
    cap.className = 'text-style-caption';
    cap.textContent = s.name;
    cap.style.setProperty('--cap-font', familyOf(s.font) || DEFAULT_STYLE.font);
    cap.style.setProperty('--cap-size', Math.min(s.size, CAPTION_MAX_SIZE) + 'px');
    cap.style.setProperty('--cap-color', s.color);
    cap.classList.toggle('bold', s.bold);
    cap.classList.toggle('italic', s.italic);
    const size = document.createElement('span');
    size.className = 'text-style-size';
    size.textContent = String(s.size);
    apply.append(cap, size);
    apply.classList.toggle('on-light', isDark(s.color));
    apply.addEventListener('click', () => {
      applySaved(s);
      clearTimeout(closeTimer);
      closeTimer = setTimeout(() => { closePanel(); input.focus(); }, DOUBLE_CLICK_MS);
    });
    apply.addEventListener('dblclick', () => {
      clearTimeout(closeTimer);
      renaming = i;
      isNew = false;
      render();
    });

    const update = document.createElement('button');
    update.className = 'text-style-update';
    update.textContent = '↻';
    update.title = 'Replace with the current font, size, color, bold and italic, keeping the name';
    update.addEventListener('click', () => {
      doc.setTextStyle(i, currentAsSaved(s.name));
      render();
      input.focus();
    });

    el.append(apply, update);
    return el;
  }

  function applySaved(s) {
    const size = Math.min(MAX_SIZE, Math.max(MIN_SIZE, s.size));
    setStyle({ font: familyOf(s.font) || DEFAULT_STYLE.font, size, color: s.color, bold: s.bold, italic: s.italic });
    showStyle();
  }

  // ---- open and place ----

  function open(cp) {
    at = { x: Math.round(cp.x), y: Math.round(cp.y) };
    input.value = '';
    closePanel();
    box.hidden = false;
    layout();
    input.focus();
  }

  function commit() {
    if (!at) return;
    const origin = at, text = input.value;
    at = null;
    input.value = '';
    closePanel();
    box.hidden = true;
    if (text.trim()) place(text, origin);
  }

  function place(text, origin) {
    const r = renderText(text, style, LINE_HEIGHT);
    if (!r) return;
    const { canvas, blob } = r;
    const imageId = doc.addImage({ ext: 'png', width: canvas.width, height: canvas.height, blob, drawable: canvas });
    doc.commit(() => {
      const s = doc.addSprite({ image: imageId, x: origin.x + r.x, y: origin.y + r.y, w: canvas.width, h: canvas.height });
      doc.setSelection([s.id]);
    });
    onPlaced();
  }

  return {
    get isOpen() { return at !== null; },
    contains: el => box.contains(el),
    open,
    commit,
  };
}

// True for colors too dark to read on the dark theme's panel.
function isDark(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lum = 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  return lum < 80;
}

function loadStyle() {
  try {
    const v = JSON.parse(localStorage.getItem(STYLE_KEY));
    const font = FONTS.some(f => f[1] === v?.font) ? v.font : DEFAULT_STYLE.font;
    const size = Number.isInteger(v?.size) && v.size >= MIN_SIZE && v.size <= MAX_SIZE ? v.size : DEFAULT_STYLE.size;
    const color = /^#[0-9a-f]{6}$/i.test(v?.color) ? v.color : DEFAULT_STYLE.color;
    return { font, size, color, bold: v?.bold === true, italic: v?.italic === true };
  } catch { return { ...DEFAULT_STYLE }; }
}
