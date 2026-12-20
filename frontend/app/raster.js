// Rendering sprites to pixels: the on-screen view (drawSprite), and flatten,
// the PNG exports and the system-clipboard copy (renderFull).

import { rectOf, unionRect } from './document.js';

export function drawSprite(ctx, doc, sprite) {
  const image = doc.images.get(sprite.image);
  if (!image) return;
  const c = sprite.crop;
  if (c) ctx.drawImage(image.drawable, c.x, c.y, c.w, c.h, sprite.x, sprite.y, sprite.w, sprite.h);
  else ctx.drawImage(image.drawable, sprite.x, sprite.y, sprite.w, sprite.h);
}

// Integer bounding box that fully contains the sprites.
export function pixelBox(sprites) {
  const r = unionRect(sprites.map(rectOf));
  if (!r) return null;
  const x = Math.floor(r.x), y = Math.floor(r.y);
  return { x, y, w: Math.max(1, Math.ceil(r.x + r.w) - x), h: Math.max(1, Math.ceil(r.y + r.h) - y) };
}

// Largest image a render may produce, per side and in total. Well inside
// Chrome's canvas limits, and still quick to encode as PNG.
export const MAX_RENDER_SIDE = 16384;
export const MAX_RENDER_PIXELS = 64 * 1024 * 1024;

const EPS = 1e-6;

// The visible source rectangle of a sprite's image.
function sourceOf(doc, s) {
  const image = doc.images.get(s.image);
  return image && (s.crop || { x: 0, y: 0, w: image.width, h: image.height });
}

// Image pixels per canvas pixel needed to keep every source pixel of the
// sprites: the densest sprite's (a screenshot resized to 50% has 2), rounded
// up to a whole number, at least 1, and lowered if the render of `box` would
// pass the size limits. `wanted` is the density before that limit.
export function renderDensity(doc, sprites, box) {
  let d = 1;
  for (const s of sprites) {
    const c = sourceOf(doc, s);
    if (c) d = Math.max(d, c.w / s.w, c.h / s.h);
  }
  const wanted = Math.ceil(d - EPS);
  const fit = Math.floor(Math.min(MAX_RENDER_SIDE / box.w, MAX_RENDER_SIDE / box.h, Math.sqrt(MAX_RENDER_PIXELS / (box.w * box.h))));
  return { density: Math.max(1, Math.min(wanted, fit)), wanted };
}

// Render the given sprites (in the order given, which should be z order) onto
// a transparent canvas covering their bounding box at `density` image pixels
// per canvas pixel. Each sprite is placed on whole image pixels. A sprite
// enlarged only by the density (shown at or below its own size) is copied
// exactly, each source pixel becoming a whole block; any other resampling is
// high quality. `lost` counts sprites drawn with fewer pixels than their
// source has, which discards detail.
export function renderSprites(doc, sprites, density = 1) {
  const box = pixelBox(sprites);
  if (!box) return null;
  const k = density;
  const canvas = new OffscreenCanvas(box.w * k, box.h * k);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  let lost = 0;
  for (const s of sprites) {
    const image = doc.images.get(s.image);
    if (!image) continue;
    const c = sourceOf(doc, s);
    const x1 = Math.round((s.x - box.x) * k), y1 = Math.round((s.y - box.y) * k);
    const w = Math.max(1, Math.round((s.x + s.w - box.x) * k) - x1);
    const h = Math.max(1, Math.round((s.y + s.h - box.y) * k) - y1);
    const kx = w / c.w, ky = h / c.h;
    const own = s.w <= c.w + EPS && s.h <= c.h + EPS;
    ctx.imageSmoothingEnabled = !(own && Number.isInteger(kx) && Number.isInteger(ky));
    if (kx < 1 - EPS || ky < 1 - EPS) lost++;
    ctx.drawImage(image.drawable, c.x, c.y, c.w, c.h, x1, y1, w, h);
  }
  return { canvas, box, density: k, lost };
}

// Render sprites as flatten, export and copy do: at the density that keeps
// every pixel of the sharpest sprite, within the size limit. `warning` says
// what detail was lost when the limit forced a lower density, else null.
export function renderFull(doc, sprites, what) {
  const box = pixelBox(sprites);
  if (!box) return null;
  const { density, wanted } = renderDensity(doc, sprites, box);
  const r = renderSprites(doc, sprites, density);
  r.warning = r.lost
    ? `${what} lowered the resolution of ${r.lost} sprite${r.lost === 1 ? '' : 's'}: full detail needs ${wanted}× (over ${MAX_RENDER_SIDE} px a side or 64 megapixels); used ${density}×`
    : null;
  return r;
}

// Cut a source-pixel rectangle out of an image at its natural resolution.
// The rectangle may reach past the image's edges (an extending crop): that
// area is filled with `fill` (a CSS color), or left transparent when it is
// null. The pixels are drawn synchronously, so the canvas can be used as a
// drawable at once; the PNG bytes follow as a promise.
export function cropPixels(image, c, fill = null) {
  const canvas = new OffscreenCanvas(c.w, c.h);
  const ctx = canvas.getContext('2d');
  // The part of the rectangle that lies on the image.
  const x1 = Math.max(0, c.x), y1 = Math.max(0, c.y);
  const x2 = Math.min(image.width, c.x + c.w), y2 = Math.min(image.height, c.y + c.h);
  const onImage = x2 > x1 && y2 > y1;
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, c.w, c.h);
    // The image's own transparent pixels stay transparent.
    if (onImage) ctx.clearRect(x1 - c.x, y1 - c.y, x2 - x1, y2 - y1);
  }
  if (onImage) ctx.drawImage(image.drawable, x1, y1, x2 - x1, y2 - y1, x1 - c.x, y1 - c.y, x2 - x1, y2 - y1);
  return { canvas, blob: toPngBlob(canvas) };
}

// The visible source rectangle `base` of an image, with rectangle `r`
// (relative to base) made transparent, or filled with `fill` (a CSS color)
// when one is given.
export function clearPixels(image, base, r, fill = null) {
  const canvas = clearedCanvas(image, base, r, fill);
  return { canvas, blob: toPngBlob(canvas) };
}

// As clearPixels, without encoding: for previews.
export function clearedCanvas(image, base, r, fill = null) {
  const canvas = new OffscreenCanvas(base.w, base.h);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image.drawable, base.x, base.y, base.w, base.h, 0, 0, base.w, base.h);
  ctx.clearRect(r.x, r.y, r.w, r.h);
  if (fill) { ctx.fillStyle = fill; ctx.fillRect(r.x, r.y, r.w, r.h); }
  return canvas;
}

// As clearPixels, then the region's original pixels drawn over the result at
// offset dx, dy (source pixels). Pixels moved past the edge are clipped.
export function movePixels(image, base, r, dx, dy, fill = null) {
  const canvas = clearedCanvas(image, base, r, fill);
  canvas.getContext('2d').drawImage(image.drawable, base.x + r.x, base.y + r.y, r.w, r.h, r.x + dx, r.y + dy, r.w, r.h);
  return { canvas, blob: toPngBlob(canvas) };
}

// The visible source rectangle `base` of an image with the pixels inside
// `area` (relative to base) that match `from` recolored to `to` (see
// recolor). Returns the number of pixels changed, plus the canvas and its
// PNG bytes when that is not zero.
export function replaceColorPixels(image, base, area, from, to, tolerance) {
  const canvas = new OffscreenCanvas(base.w, base.h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image.drawable, base.x, base.y, base.w, base.h, 0, 0, base.w, base.h);
  const data = ctx.getImageData(area.x, area.y, area.w, area.h);
  const count = recolor(data.data, from, to, tolerance);
  if (count === 0) return { count };
  ctx.putImageData(data, area.x, area.y);
  return { canvas, blob: toPngBlob(canvas), count };
}

// Recolor RGBA pixel data in place. A pixel matches when it is not fully
// transparent and each of r, g, b is within `tolerance` (0–255) of `from`
// ([r, g, b]). A match takes the r, g, b of `to` and keeps its alpha, or
// becomes fully transparent when `to` is null. Returns how many pixels
// actually changed.
export function recolor(px, from, to, tolerance) {
  const [fr, fg, fb] = from;
  let count = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    if (Math.abs(px[i] - fr) > tolerance || Math.abs(px[i + 1] - fg) > tolerance || Math.abs(px[i + 2] - fb) > tolerance) continue;
    if (!to) { px[i + 3] = 0; count++; continue; }
    if (px[i] === to[0] && px[i + 1] === to[1] && px[i + 2] === to[2]) continue;
    px[i] = to[0]; px[i + 1] = to[1]; px[i + 2] = to[2];
    count++;
  }
  return count;
}

// Draw text in one style onto a canvas fitted to its ink, plus a pixel of
// margin for antialiasing. The text's layout starts at (0, 0): line i fills
// y from i * size * lineHeight, with the glyphs centered in the line as CSS
// places them, so the result lands where the text box showed it. Returns the
// canvas, its PNG bytes, and the canvas's offset (x, y) from the layout
// origin; null if nothing would be drawn.
export function renderText(text, { font, size, color, bold = false, italic = false }, lineHeight) {
  const spec = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px ${font}`;
  const probe = new OffscreenCanvas(1, 1).getContext('2d');
  probe.font = spec;
  const lh = size * lineHeight;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const lines = text.split('\n').map((line, i) => {
    const m = probe.measureText(line);
    const baseline = i * lh + (lh - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent;
    if (line.trim()) {
      x1 = Math.min(x1, -m.actualBoundingBoxLeft);
      x2 = Math.max(x2, m.actualBoundingBoxRight);
      y1 = Math.min(y1, baseline - m.actualBoundingBoxAscent);
      y2 = Math.max(y2, baseline + m.actualBoundingBoxDescent);
    }
    return { line, baseline };
  });
  if (x1 === Infinity) return null;
  const x = Math.floor(x1) - 1, y = Math.floor(y1) - 1;
  const canvas = new OffscreenCanvas(Math.ceil(x2) + 1 - x, Math.ceil(y2) + 1 - y);
  const ctx = canvas.getContext('2d');
  ctx.font = spec;
  ctx.fillStyle = color;
  for (const l of lines) ctx.fillText(l.line, -x, l.baseline - y);
  return { canvas, blob: toPngBlob(canvas), x, y };
}

// Draw an icon (a decoded SVG, already sized to w×h) in one color: every
// pixel it draws takes the color and keeps its own alpha, so antialiased
// edges and translucent parts stay as they are whatever colors the file used.
export function renderIcon(drawable, w, h, color) {
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(drawable, 0, 0, w, h);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  return { canvas, blob: toPngBlob(canvas) };
}

export function toPngBlob(canvas) {
  return canvas.convertToBlob({ type: 'image/png' });
}

// Decode image bytes into something drawImage accepts, plus its natural size.
// Goes through an <img> so every format the browser knows (including SVG)
// works the same way.
export function decodeImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (img.naturalWidth === 0 || img.naturalHeight === 0) reject(new Error('image has no size'));
      else resolve({ drawable: img, width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('cannot decode image')); };
    img.src = url;
  });
}
