// The Replace Color tool: a bar over the canvas with the replace color, the
// with color, the tolerance and the Replace button, and the replace color
// operation itself. The replace color is picked with the browser's
// eyedropper. The colors and tolerance are editor settings kept in this
// browser, not in the document.

import { replaceColorPixels } from './raster.js';
import { visibleSource } from './region.js';
import { createColorPanel } from './colorpanel.js';

const SETTINGS_KEY = 'mosaic.replace';
const DEFAULTS = { from: null, to: null, tolerance: 10 }; // to: null is Transparent
const HEX = /^#[0-9a-f]{6}$/i;

// Give sprite s a new image in which the pixels of `area` (source pixels
// relative to its visible part; the whole of it when null) that match `from`
// are recolored to `to`. Colors are '#rrggbb', `to` null for transparent;
// tolerance is a percentage. One undo step; none when no pixel changes.
// Returns the number of pixels changed.
export function replaceColor(doc, s, area, from, to, tolerance) {
  const b = visibleSource(doc, s);
  const r = replaceColorPixels(doc.images.get(s.image), b, area || { x: 0, y: 0, w: b.w, h: b.h },
    hexToRgb(from), to && hexToRgb(to), Math.round(tolerance * 255 / 100));
  if (r.count === 0) return 0;
  const imageId = doc.addImage({ ext: 'png', width: b.w, height: b.h, blob: r.blob, drawable: r.canvas });
  doc.commit(() => { s.image = imageId; delete s.crop; });
  return r.count;
}

// tools: the tools object (active tool and region); status: the status bar.
export function attachReplaceTool({ doc, tools, status, canvas }) {
  const bar = document.getElementById('replace-options');
  const fromButton = document.getElementById('replace-from');
  const toButton = document.getElementById('replace-to');
  const toleranceIn = document.getElementById('replace-tolerance');
  const toleranceOut = document.getElementById('replace-tolerance-value');
  const runButton = document.getElementById('replace-run');

  let settings = loadSettings();

  // The replace color comes only from the image; the palette is for the with color.
  const toPanel = createColorPanel({
    doc, title: 'With', transparent: true,
    current: () => settings.to, onChoose: c => set({ to: c }), onDone: () => canvas.focus(),
  });

  // The browser's eyedropper, the same one its color picker uses. It must be
  // opened from the click itself.
  fromButton.addEventListener('click', () => {
    toPanel.close();
    if (!window.EyeDropper) { status.message('The eyedropper needs Chrome or Edge', { error: true }); return; }
    new EyeDropper().open().then(r => {
      const c = toHex(r.sRGBHex);
      if (c) set({ from: c });
    }, () => { /* cancelled */ }).finally(() => canvas.focus());
  });
  toButton.addEventListener('click', () => toPanel.toggle(toButton, 'below'));
  toleranceIn.addEventListener('input', () => set({ tolerance: Number(toleranceIn.value) }));
  toleranceIn.addEventListener('change', () => canvas.focus());
  runButton.addEventListener('click', () => { run(); canvas.focus(); });

  function set(patch) {
    settings = { ...settings, ...patch };
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* not remembered */ }
    show();
  }

  // The one selected ungrouped sprite, the target of Replace.
  function target() {
    const sel = doc.selectedSprites();
    return sel.length === 1 && !sel[0].group ? sel[0] : null;
  }

  function show() {
    const active = tools.tool === 'replace';
    bar.hidden = !active;
    if (!active) { toPanel.close(); return; }
    // No replace color shows as an empty slot; a with color of null is Transparent.
    showSwatch(fromButton, settings.from, `Replace: ${settings.from || 'none'}. Click to pick a color with the eyedropper`);
    fromButton.dataset.empty = String(!settings.from);
    showSwatch(toButton, settings.to, `With: ${settings.to || 'transparent'}`);
    toButton.dataset.transparent = String(!settings.to);
    toleranceIn.value = String(settings.tolerance);
    toleranceOut.textContent = settings.tolerance + '%';
    runButton.textContent = tools.region ? 'Replace in Region' : 'Replace All';
    runButton.disabled = !target() || !settings.from;
    toPanel.refresh();
  }
  doc.onChange(show);

  function run() {
    const s = target();
    if (!s || !settings.from) return;
    const r = tools.region;
    const n = replaceColor(doc, s, r && r.id === s.id ? r : null, settings.from, settings.to, settings.tolerance);
    status.message(n ? `Replaced ${n.toLocaleString()} pixel${n === 1 ? '' : 's'}` : 'No pixels matched the replace color');
  }

  return { run };
}

function showSwatch(b, color, title) {
  if (color) b.style.setProperty('--swatch', color); else b.style.removeProperty('--swatch');
  b.title = title;
}

function loadSettings() {
  try {
    const v = JSON.parse(localStorage.getItem(SETTINGS_KEY));
    const from = HEX.test(v?.from) ? v.from : DEFAULTS.from;
    const to = HEX.test(v?.to) ? v.to : DEFAULTS.to;
    const tolerance = Number.isInteger(v?.tolerance) && v.tolerance >= 0 && v.tolerance <= 100 ? v.tolerance : DEFAULTS.tolerance;
    return { from, to, tolerance };
  } catch { return { ...DEFAULTS }; }
}

const hexToRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

// The eyedropper's color as '#rrggbb'. Chrome gives '#rrggbb'; the
// specification also allows 'rgb(r, g, b)'.
function toHex(c) {
  if (HEX.test(c)) return c.toLowerCase();
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c);
  return m ? '#' + m.slice(1, 4).map(v => Number(v).toString(16).padStart(2, '0')).join('') : null;
}
