// Commands that rearrange sprites: group, z-order, align, side by side,
// resize, duplicate, delete and flatten. Each is one undo step.

import { newId } from './document.js';
import { renderFull, toPngBlob, decodeImage } from './raster.js';

const DUPLICATE_OFFSET = 20;

export function groupSelected(doc) {
  if (doc.selectionUnits().length < 2) return;
  doc.commit(() => {
    const gid = newId();
    for (const s of doc.selectedSprites()) s.group = gid;
  });
}

export function ungroupSelected(doc) {
  if (!doc.selectedSprites().some(s => s.group)) return;
  doc.commit(() => { for (const s of doc.selectedSprites()) delete s.group; });
}

// Resize the selection to a percentage of its original pixels (100 shows the
// image's pixels 1:1). Each unit keeps its top-left corner. A group scales as
// one unit by the factor that brings its bottom-most member to the percentage,
// so its layout is kept. Sizes and positions round to whole pixels, as drag
// scaling does.
export function resizeSelected(doc, percent) {
  const units = doc.selectionUnits();
  if (units.length === 0 || !(percent > 0)) return;
  const p = percent / 100;
  doc.commit(() => {
    for (const u of units) {
      const first = doc.sprites.find(s => u.sprites.includes(s));
      const src = first.crop || doc.images.get(first.image);
      const fx = p * (src.w ?? src.width) / first.w;
      const fy = p * (src.h ?? src.height) / first.h;
      const { x: ox, y: oy } = u.rect;
      for (const s of u.sprites) {
        s.x = Math.round(ox + (s.x - ox) * fx);
        s.y = Math.round(oy + (s.y - oy) * fy);
        s.w = Math.max(1, Math.round(s.w * fx));
        s.h = Math.max(1, Math.round(s.h * fy));
      }
    }
  });
}

export function bringToFront(doc) {
  if (doc.selection.size === 0) return;
  doc.commit(() => {
    const sel = doc.selectedSprites();
    doc.sprites = [...doc.sprites.filter(s => !doc.selection.has(s.id)), ...sel];
  });
}

export function sendToBack(doc) {
  if (doc.selection.size === 0) return;
  doc.commit(() => {
    const sel = doc.selectedSprites();
    doc.sprites = [...sel, ...doc.sprites.filter(s => !doc.selection.has(s.id))];
  });
}

function moveUnit(unit, dx, dy) {
  for (const s of unit.sprites) { s.x += dx; s.y += dy; }
}

// mode: left | right | top | bottom | hcenter | vcenter. The first-selected
// sprite's unit is the reference and does not move.
export function align(doc, mode) {
  const units = doc.selectionUnits();
  if (units.length < 2) return;
  const ref = units[0].rect;
  doc.commit(() => {
    for (const u of units.slice(1)) {
      const r = u.rect;
      let dx = 0, dy = 0;
      switch (mode) {
        case 'left': dx = ref.x - r.x; break;
        case 'right': dx = (ref.x + ref.w) - (r.x + r.w); break;
        case 'top': dy = ref.y - r.y; break;
        case 'bottom': dy = (ref.y + ref.h) - (r.y + r.h); break;
        case 'hcenter': dx = (ref.x + ref.w / 2) - (r.x + r.w / 2); break;
        case 'vcenter': dy = (ref.y + ref.h / 2) - (r.y + r.h / 2); break;
      }
      moveUnit(u, Math.round(dx), Math.round(dy));
    }
  });
}

// axis 'x': side by side left to right; 'y': stacked top to bottom. Keeps the
// existing order, leaves the first unit in place, closes the gaps.
export function pack(doc, axis) {
  const units = doc.selectionUnits();
  if (units.length < 2) return;
  const size = axis === 'x' ? 'w' : 'h';
  const sorted = [...units].sort((a, b) => a.rect[axis] - b.rect[axis]);
  doc.commit(() => {
    let edge = sorted[0].rect[axis] + sorted[0].rect[size];
    for (const u of sorted.slice(1)) {
      const d = Math.round(edge - u.rect[axis]);
      moveUnit(u, axis === 'x' ? d : 0, axis === 'x' ? 0 : d);
      edge += u.rect[size];
    }
  });
}

// Insert copies of the given sprite records on top, offset, and select them.
// Groups are re-keyed so copies form their own groups.
// images: the records' image assets, added when the document lacks them
// (records copied from a document since replaced by New or Open).
export function pasteRecords(doc, records, images = []) {
  if (records.length === 0) return;
  for (const im of images) if (!doc.images.has(im.id)) doc.addImage(im);
  doc.commit(() => {
    const groups = new Map();
    const ids = [];
    for (const r of records) {
      const copy = { ...r, id: newId(), x: r.x + DUPLICATE_OFFSET, y: r.y + DUPLICATE_OFFSET };
      if (copy.crop) copy.crop = { ...copy.crop };
      if (copy.group) {
        if (!groups.has(copy.group)) groups.set(copy.group, newId());
        copy.group = groups.get(copy.group);
      }
      doc.sprites.push(copy);
      ids.push(copy.id);
    }
    doc.dissolveSmallGroups();
    doc.selection = new Set(ids);
  });
}

export function duplicateSelected(doc) {
  pasteRecords(doc, doc.selectedSprites());
}

export function deleteSelected(doc) {
  if (doc.selection.size === 0) return;
  doc.commit(() => doc.removeSprites([...doc.selection]));
}

export function nudgeSelected(doc, dx, dy) {
  if (doc.selection.size === 0) return;
  doc.commit(() => { for (const s of doc.selectedSprites()) { s.x += dx; s.y += dy; } });
}

// Replace the selection with one sprite holding its rendered pixels.
// Flatten at the density of the sharpest sprite so no source pixel is lost.
// Returns a warning when the size limit forced a lower density, else null.
export async function flattenSelected(doc) {
  const sel = doc.selectedSprites();
  if (sel.length < 2) return null;
  const rendered = renderFull(doc, sel, 'Flatten');
  if (!rendered) return null;
  const { box } = rendered;
  const blob = await toPngBlob(rendered.canvas);
  const decoded = await decodeImage(blob);
  const imageId = doc.addImage({ ext: 'png', width: decoded.width, height: decoded.height, blob, drawable: decoded.drawable });
  doc.commit(() => {
    const ids = new Set(sel.map(s => s.id));
    const topIndex = Math.max(...sel.map(s => doc.indexOf(s.id)));
    const sprite = { id: newId(), image: imageId, x: box.x, y: box.y, w: box.w, h: box.h };
    const below = doc.sprites.slice(0, topIndex).filter(s => !ids.has(s.id));
    const above = doc.sprites.slice(topIndex + 1).filter(s => !ids.has(s.id));
    doc.sprites = [...below, sprite, ...above];
    doc.dissolveSmallGroups();
    doc.selection = new Set([sprite.id]);
  });
  return rendered.warning;
}
