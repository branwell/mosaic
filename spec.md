# Mosaic — Specification

This document is authoritative for approved behavior. `README.md` is orientation only; `status.md` holds loose ends. If this document conflicts with the code, the document wins until it is changed deliberately.

## 1. Principles

- **Image Composer, not Photoshop.** The unit of work is a free-floating *sprite* on an infinite canvas, not a layer in a fixed frame. Composition is arrangement.
- **A pixel editor, not a vector tool.** Mosaic edits raster images, as photo editors do. An image's pixels are the content; the canvas, zoom and the screen are only ways of viewing and arranging them. There are no vector shapes, paths or scalable objects: text becomes pixels when placed, and an SVG file is accepted only as a source of an image, drawn as pixels by every operation that produces new pixels. Mosaic follows photo-editor practice (Photoshop, GIMP, Paint Shop Pro), not that of vector or interface-design tools.
- **Originals are never altered.** Every imported or pasted image is kept byte-for-byte. Scale is a display property. Only *crop*, the *region* operations (copy, cut, delete), *replacing a color*, *placing text*, *flatten* and *export* produce new pixels, and they create new assets rather than modifying existing ones.
- **Pixel fidelity.** Mosaic never lowers image quality on its own account, and follows normal image-editor practice. Operations that produce new pixels keep every source pixel the result has room for: pixels are copied 1:1, or enlarged by whole numbers so each becomes an exact block, and any other resampling uses the browser's high-quality filter. Making a sprite smaller on the canvas (scaling, Resize) changes only how it is displayed, never how many pixels it keeps: flatten, export and copy write every pixel of the sharpest sprite. Where Mosaic must discard source detail anyway (a size limit, for example), the status bar warns. Reducing an image's pixel count on purpose would be an explicit command of its own (see Future features).
- **Self-contained files.** A saved `.mmsc` reproduces the canvas exactly, on any machine, with no external references.
- **Local and offline.** No network access beyond the browser talking to the local server on loopback. No outside dependencies at build or run time.
- **Platform-aware shortcuts.** The modifier is ⌘ on macOS and Ctrl elsewhere; this document writes Ctrl. Wheel zooms, right or middle button pans, right-click opens the context menu.
- **Dark theme.** The UI is dark by default, as is traditional for image tools.
- **Consistent UI.** Where it makes sense, the same kind of task uses the same control everywhere, so what is learned once works throughout. Picking a color from the screen always uses the browser's eyedropper (with its magnifier), and choosing a color from the palette always uses the shared color panel (4.12).

## 2. Document model

A *document* is one canvas and everything on it. One document per browser tab.

### 2.1 Entities

**Image** — an immutable asset: the original bytes of a pasted or imported file plus its decoded pixel size.

| Field | Meaning |
|---|---|
| `id` | Unique within the document (random, URL-safe). |
| `ext` | File extension derived from the MIME type: `png`, `jpg`, `gif`, `webp`, `bmp`, `svg`. |
| bytes | The original file contents. Clipboard pastes arrive from Chrome as PNG. |
| `width`, `height` | Natural pixel size of the decoded image. |

**Sprite** — a placed instance of an image.

| Field | Meaning |
|---|---|
| `id` | Unique within the document. |
| `image` | Id of the image it shows. Several sprites may share one image (duplicate, copy/paste). |
| `x`, `y` | Top-left corner in canvas pixels. |
| `w`, `h` | Display size in canvas pixels. May differ from the natural size (scale) or from the crop size (scale of a crop). |
| `crop` | Optional. `{x, y, w, h}` in *source* pixels of the image. Absent means the whole image. Present only while a crop session is open (it may then reach past the image's edges, see Crop), or on sprites saved by earlier versions; Mosaic never saves a crop in progress, since commands apply it first (4.4); Mosaic reads and draws it, and leaving crop mode on such a sprite applies it (see Crop). |
| `group` | Optional. Id of the group the sprite belongs to. |

Z-order is the order of the `sprites` array: later entries draw on top. New sprites are appended (on top).

**Group** — a flat set of sprites that is selected, moved, scaled and aligned as one unit. Groups do not nest. A group is defined by the sprites that reference it; a group with fewer than two members is dissolved. Ungrouping removes the group id from its members.

**Palette** — the document's custom background colors (see 4.12): 20 slots, each an opaque color (`#rrggbb`) or empty. A new document's slots are all empty. Changing a slot makes the document dirty but is not an operation: it is not on the undo stack.

**Text styles** — the document's saved text styles (see 4.13): 10 slots, each empty or a named combination of font, size, color, bold and italic. A new document's slots are all empty. Like the palette, changing a slot makes the document dirty but is not on the undo stack.

### 2.2 Canvas and coordinates

- The canvas is infinite. There is no frame, page or fixed export area.
- Canvas units are pixels. A sprite with `w = 400` occupies 400 screen pixels at 100% zoom (CSS pixels; a 2× display shows each with four device pixels) and renders as 400 pixels wide in any export, unless a sprite with more pixels than canvas pixels raises the render's density (see Flatten and 4.9).
- The view is a zoom factor and a pan offset. Zoom, pan and the window size never affect the document, only how it is displayed.
- Sprites may be anywhere, including far from each other; the exports use the bounding box of their content.

### 2.3 Operations

All operations below are recorded on the undo stack unless stated otherwise.

- **Import** creates an image asset and one sprite at natural size, positioned at the drop point or the center of the view.
- **Move** changes `x`, `y`.
- **Scale** changes `w`, `h`. Proportional by default; stretching one axis requires the Shift modifier. Scaling a group scales all members about the group's bounding box.
- **Resize** sets the selection's display size to a percentage of its original pixels: a sprite at *p*% has `w`, `h` equal to *p*% of its image's natural size (of its `crop` rectangle while one is present), so 100% shows the image's pixels 1:1 and applying the same percentage twice changes nothing further. Any Shift stretch is removed. Each ungrouped sprite keeps its top-left corner. A group scales as one unit about its bounding box's top-left by the factor that brings its bottom-most member (first in the `sprites` array) to the percentage, so its layout is kept. Sizes and positions round to whole pixels and are at least 1 px. The image is not modified.
- **Crop** removes the trimmed parts of the image, and can also extend it: an edge moved past the image's edge adds pixels on that side, filled with the background color (see 4.12) or transparent when the background is transparent. The added area is measured in the image's own pixels, so it has the image's density, and the result is at most 16384 pixels a side. Pixels of the image that are themselves transparent stay transparent. During a crop session the sprite carries a temporary `crop` rectangle; leaving crop mode (other than with Escape) creates a new PNG image holding only the kept pixels at the image's natural resolution, plus any added area, points the sprite at it and clears `crop`. The original image is not modified: other sprites sharing it are unaffected, and undo restores the uncropped sprite. Once applied, trimmed pixels cannot be recovered by re-entering crop mode. The displayed size `w`, `h` is adjusted so that the visible pixels keep their current on-canvas scale. Cropping a JPEG, WebP or SVG yields a PNG, which may be larger.
- **Clear region** (Cut or Delete with a region) gives the sprite a new PNG image of its visible pixels with the region filled with the background color (see 4.12) or, when the background is transparent, made fully transparent, and clears `crop`. The original image is not modified, and undo restores the sprite. Position and size are unchanged.
- **Move region** gives the sprite a new PNG image of its visible pixels in which the region is first cleared as in Clear region, then its original pixels are drawn at the new position as a paste: drawn over what is there, so transparent parts of the moved pixels show the image beneath. Pixels moved past the image's edge are clipped off; the image does not grow. One undo step per drag. The region follows to the new position, clipped to the image. Clears `crop`; the original image is not modified.
- **Replace color** gives the sprite a new PNG image of its visible pixels in which every pixel that matches the *replace* color is recolored with the *with* color, and clears `crop`. With a region, only pixels inside the region change. A pixel matches when it is not fully transparent and each of its red, green and blue values is within the *tolerance* of the replace color's; tolerance is a percentage of the full 0–255 range, so 0% matches the exact color only. A matched pixel takes the with color's red, green and blue and keeps its own alpha, so soft edges stay soft; when the with color is Transparent it becomes fully transparent. Position and size are unchanged. The original image is not modified, and undo restores the sprite. When no pixel would change, nothing happens and no undo step is added.
- **Paste pixels** creates a new sprite from copied region pixels (a new PNG image at the source resolution), placed over the canvas rectangle the region was copied from at the same display scale, appended on top and selected.
- **Place text** creates a new PNG image of the typed text, drawn in one font, size, color, weight (normal or bold) and slant (upright or italic) at true pixel size and trimmed to the drawn pixels, and one sprite at natural size where the text box showed it, appended on top and selected. The text itself is not kept: from then on it is an ordinary image sprite.
- **Place icon** creates a new PNG image of an icon from the icon libraries (see 4.15), drawn at true pixel size so its longest side is the chosen size, keeping the icon's aspect ratio, and in the chosen color: every pixel the icon draws takes that color and keeps its own alpha, so antialiased edges and translucent parts stay soft whatever colors the file used. One sprite at natural size is centered on the view center or the drop point, appended on top and selected. The icon file is not kept: from then on it is an ordinary image sprite.
- **Group / Ungroup** set or clear `group` on the selected sprites.
- **Bring to Front / Send to Back** move the selected sprites (keeping their relative order) to the end or start of the `sprites` array.
- **Align** moves sprites so an edge or center matches the *reference* sprite, which is the first sprite that was selected. Variants: Left, Right, Top, Bottom, Horizontal Center, Vertical Center. Each moves along one axis only.
- **Side by side (horizontal)** keeps the selected sprites in left-to-right order, leaves the leftmost where it is, and slides each of the others so its left edge touches the previous sprite's right edge. Vertical positions are untouched. **Stack (vertical)** is the same for top-to-bottom order. Groups participate as single units by their bounding box.
- **Duplicate** creates copies of the selected sprites sharing the same images, offset by 20 px right and down, appended on top, and selects the copies.
- **Copy / Paste (internal)** copies the selected sprites' records together with the images they show; paste creates copies as Duplicate does, adding those images to the document if it lacks them, so sprites copied before New or Open paste into the new document. Copy also puts the selection on the system clipboard as one PNG, rendered as Export Selection does (at full density, see 4.9), for pasting into other applications.
- **Delete** removes the selected sprites. Images no longer referenced by any sprite are dropped when the document is saved (they stay in memory for undo).
- **Flatten** replaces the selected sprites (two or more, or a group) with one new sprite: a new PNG image whose pixels are the selection rendered as it appears, transparent wherever nothing was drawn, displayed over the selection's bounding box and placed at its top-left. The image keeps the detail of its sharpest sprite: its *density* (image pixels per canvas pixel) is the highest any selected sprite has, rounded up to a whole number and at least 1, so a screenshot resized to 50% flattens at 2× and keeps every pixel. Sprites shown at or below their own size are copied exactly, each source pixel becoming a whole block of the density's size; sprites the user enlarged are resampled at high quality, as they appear on screen. Sprites are placed on whole image pixels. The image is limited to 16384 pixels a side and 64 megapixels; when full detail would exceed that, the density is lowered to fit and the status bar warns that detail was lost. Undo restores the original sprites.
- **Undo / Redo** cover every operation above. The stack is per document and is cleared on New and Open.

Not operations: zoom, pan, selection changes, tool changes, region selection, and entering crop mode are not undoable. Copy changes only the clipboards.

## 3. File format: `.mmsc`

A `.mmsc` file is a ZIP archive. It is the only project format and is self-contained.

```text
document.json       the document (deflate)
images/<id>.<ext>   one entry per image asset, original bytes (stored, no compression)
```

`document.json`:

```json
{
  "version": 1,
  "view": { "zoom": 1, "panX": 0, "panY": 0 },
  "images": [ { "id": "k3f9", "ext": "png", "width": 640, "height": 480 } ],
  "sprites": [
    { "id": "a1", "image": "k3f9", "x": 100, "y": 50, "w": 640, "h": 480 },
    { "id": "a2", "image": "k3f9", "x": 800, "y": 50, "w": 160, "h": 120,
      "crop": { "x": 0, "y": 0, "w": 320, "h": 240 }, "group": "g1" }
  ],
  "palette": [ "#3a6ea5", null, "#c0392b", null, null, null, null, null, null, null,
               null, null, null, null, null, null, null, null, null, null ],
  "textStyles": [ { "name": "Heading", "font": "Georgia", "size": 48, "color": "#ffffff",
                    "bold": true, "italic": false },
                  null, null, null, null, null, null, null, null, null ]
}
```

Rules:
- `version` is an integer; readers refuse a higher version than they know.
- Every `sprites[].image` must name an entry in `images`, and every `images[]` entry must have a file at `images/<id>.<ext>`. Unreferenced images are not written.
- Groups have no record of their own; they exist through `sprites[].group`.
- `view` is restored on open so the user sees what they saved.
- `palette` is optional and written only when at least one slot is filled: an array of 20 entries, each `"#rrggbb"` or `null` for an empty slot. A missing `palette`, or an entry that is not a `#rrggbb` color, reads as empty slots.
- `textStyles` is optional and written only when at least one slot is filled: an array of 10 entries, each `null` for an empty slot or an object with `name` (a string of at most 40 characters), `font` (a label from the Text tool's font list, such as `"Georgia"`), `size` (a positive integer, in pixels), `color` (`"#rrggbb"`), `bold` and `italic` (booleans). A missing `textStyles`, or an entry without a valid `font`, `size` or `color`, reads as empty slots; a missing `bold` or `italic` reads as false. A font not in the list is applied as the default font.
- Only the Go backend reads and writes the archive. The browser exchanges the parts (document plus image blobs) with it over the local API.

### 3.1 Palette file: `.mmscpal`

A palette file holds the custom background colors (see 4.12) on their own, so they can be moved between documents. It is UTF-8 JSON, read and written by the browser alone:

```json
{ "version": 1, "palette": [ "#3a6ea5", null, "#c0392b", null, null, null, null, null, null, null,
                             null, null, null, null, null, null, null, null, null, null ] }
```

- `version` is an integer; readers refuse a higher version than they know.
- `palette` has the same shape as the document's `palette`: one entry per slot, `"#rrggbb"` or `null`, so slot positions are kept. Save always writes all 20 slots.
- On load, entries past the 20th and entries that are not `#rrggbb` colors are dropped and the status bar says how many; a file that is not JSON or lacks `version` and `palette` is refused.

## 4. Interaction model

Shortcuts below are the defaults. They are defined in one data file, `frontend/app/keymap.js`, which maps action names to key strings; editing that file changes the key handler, the menu bar and the context menu together. Shortcuts are written with Ctrl; on macOS the same shortcuts use ⌘ and the menus show ⌘ and ⇧. Browsers reserve a few combinations (Ctrl/⌘+N, T, W), so the file rejects them, and any unknown action, duplicate key or reserved key is reported in the status bar at startup. There is no settings interface; editing the file is the supported way to change bindings.

### 4.0 Tools

The tool palette on the left of the canvas holds one button per tool; the active tool is highlighted. The tool decides what a left press or drag on the canvas does. Panning, zooming, the context menu and crop mode work the same in every tool.

| Tool | Key | Left press or drag |
|---|---|---|
| Select | V | Select, marquee, move and scale, as in 4.1–4.3. Double-click enters crop mode. |
| Region | M | Select a rectangle of pixels in the selected sprite (see 4.11). Scale handles are hidden. |
| Text | T | Open a text box at the click point (see 4.13). Scale handles are hidden. |
| Replace Color | R | Select the clicked sprite (see 4.14). Scale handles are hidden. |
| Icons | I | As Select (handles shown, no crop on double-click); the icon panel is open beside the palette (see 4.15). |

The editor starts with Select. Shift-dragging inside the one selected sprite switches to Region (4.1); a press outside the selected sprite in Region switches back to Select (4.11). Pasting copied pixels and placing text switch to Select so the new sprite can be moved at once. A region is kept when switching between Region and Replace Color, so a color can be replaced inside it.

Below the tools, separated by a line, the palette holds the background color swatch (see 4.12).

### 4.1 Selection

| Gesture | Effect |
|---|---|
| Left-click a sprite | Select it alone. If it is in a group, select the whole group. |
| Shift + left-click | Add to or remove from the selection (whole group if grouped). |
| Shift + left-drag inside the one selected sprite | Switch to the Region tool and draw a region (see 4.11). Applies when exactly one ungrouped sprite is selected and the press starts inside it; a press that moves no more than a few pixels is a Shift-click instead. Starting on a handle still scales. |
| Left-drag on empty canvas | Marquee; sprites whose bounds lie entirely inside the marquee are selected on release, and a group only when all its members do. Shift adds to the existing selection. |
| Left-click empty canvas | Clear selection. |
| Ctrl + A | Select all. |
| Right-click | Context menu; see Arranging. |
| Delete / Backspace | Delete selection. |

The *reference* sprite for alignment is the first sprite added to the current selection. It is drawn with a distinct outline.

### 4.2 Moving and nudging

| Gesture | Effect |
|---|---|
| Left-drag a selected sprite | Move the whole selection. Dragging an unselected sprite selects it first. |
| Arrow keys | Nudge selection 1 px. |
| Shift + arrow keys | Nudge 10 px. |

### 4.3 Scaling

A single selected sprite or group shows eight handles on its bounding box.

| Gesture | Effect |
|---|---|
| Drag a corner handle | Scale proportionally about the opposite corner. |
| Drag an edge handle | Scale proportionally about the opposite edge, keeping the center of that edge. |
| Shift while dragging a handle | Unlock proportions: corners scale freely, edges stretch one axis. |
| Arrange ▸ Resize ▸ 25%, 50%, 100% (Actual Pixels) or 200%, or the context menu | Resize the selection to that percentage of its original pixels (see Resize under Operations). |
| Ctrl + Alt + 5 | Resize the selection to 50%: a Retina screenshot shown at 1x. |
| Arrange ▸ Resize ▸ Custom… | Ask for a percentage from 1 to 1000 in a small dialog, offering the last value used (50 at first); Enter or Resize applies it, Escape or Cancel does nothing. |

Minimum size is 1 px on each axis.

### 4.4 Cropping

Crop mode applies to exactly one ungrouped selected sprite.

| Gesture | Effect |
|---|---|
| Double-click a sprite, Edit ▸ Crop, the context menu, or C | Enter crop mode. The full image is shown dimmed outside the crop rectangle; the crop rectangle has edge and corner handles. |
| Drag a crop handle | Move that edge in source pixels. An edge dragged past the image's edge extends the image (see Crop under Operations); the added area shows the background color, or a checkerboard when the background is transparent, and follows the background if it is changed during the session. Edges keep the crop at least 1 px and at most 16384 px on each axis. |
| Enter or click outside | Leave crop mode and apply the crop: the trimmed pixels are removed and any added area is filled (see Crop under Operations). |
| Any other command (Save, Export, Copy, Duplicate, a menu item…) | Apply the crop first, as Enter does, then run the command. Zoom, Fit All, tool changes and Escape do not apply it. |
| Escape | Leave crop mode, reverting the change made in this crop session. |

### 4.5 Arranging

Menu **Edit** has Cut, Copy and Paste; Cut is enabled only with a region.

Menu **Arrange**: Group (Ctrl+G), Ungroup (Ctrl+Shift+U), Bring to Front (Ctrl+Shift+]), Send to Back (Ctrl+Shift+[), Align Left / Right / Top / Bottom / Horizontal Center / Vertical Center, Side by Side, Stack, Resize ▸ (25%, 50% Ctrl+Alt+5, 100% (Actual Pixels), 200%, Custom…; see 4.3), Flatten (Ctrl+F; the editor takes this key from the browser's Find). Items that need more than one sprite are disabled otherwise.

**Context menu.** A right-click on the canvas that does not pan (less than a few pixels of movement) opens a context menu at the pointer with Cut, Copy, Crop, Duplicate, Delete and all the Arrange items. Right-clicking an unselected sprite selects it first; right-clicking a selected sprite keeps the current selection so the commands apply to all of it. Escape or a click elsewhere closes it.

### 4.6 Clipboard

| Gesture | Effect |
|---|---|
| Ctrl + C | With a region: copy its pixels to the internal clipboard and, as PNG, to the system clipboard. Otherwise copy the selected sprites: their records to the internal clipboard and, as one PNG of the selection as it appears, to the system clipboard. |
| Ctrl + X | With a region: copy it as Ctrl+C does, then clear it to the background color (see 4.12). |
| Ctrl + V | If the system clipboard holds an image that Mosaic itself copied, paste the internal clipboard: copied sprites as Duplicate does, region pixels in place (see Paste pixels). If it holds any other image, import it as a new sprite at the view center. Otherwise, paste the internal clipboard. |
| Ctrl + D | Duplicate selection. |

Mosaic recognises its own copy by pixel size: Chrome re-encodes images it places on the system clipboard, so the bytes differ from what was copied. An outside image of exactly the same size is taken for Mosaic's own.

### 4.7 Navigation

| Gesture | Effect |
|---|---|
| Mouse wheel | Zoom in or out about the pointer. |
| Right-drag or middle-drag | Pan. A right-click without movement opens the context menu instead. |
| Space + left-drag | Pan (alternative). |
| Ctrl + 0 | Reset zoom to 100%. |
| Ctrl + 1 | Fit all sprites in view. |

A zoom readout in the status bar shows the current percentage and offers Reset and Fit All.

Zoom range is 5% to 3200%. The context menu is suppressed on the canvas so right-drag can pan.

### 4.8 Importing

| Gesture | Effect |
|---|---|
| Drop image files from the OS onto the canvas | One sprite per file at the drop point, offset so they do not overlap exactly. |
| File ▸ Import Images (Ctrl+I) | Multi-select file picker; sprites placed at the view center. |
| Ctrl + V with image data | See Clipboard. |

Accepted: any format the browser decodes (PNG, JPEG, GIF first frame, WebP, BMP, SVG). Files that fail to decode are reported in a brief message and skipped.

### 4.9 Files

Menu **File**: New (no shortcut; browsers reserve Ctrl+N), Open (Ctrl+O), Open Recent ▸, Save (Ctrl+S), Save As (Ctrl+Shift+S), Import Images (Ctrl+I), Export PNG (Ctrl+E), Export Selection as PNG (Ctrl+Shift+E).

- Open and Save As use the browser's native file dialogs (`showOpenFilePicker`, `showSaveFilePicker`) with the `.mmsc` type suggested. Save writes to the handle retained from Open or Save As; a never-saved document falls back to Save As.
- Export PNG renders the bounding box of all sprites; Export Selection as PNG renders the bounding box of the selection. Both are transparent where nothing is drawn and go through a save dialog suggesting a `.png` name. They render as Flatten does (see Operations): at the density of the sharpest sprite, so a Retina screenshot resized to 50% exports with all its pixels and 1× sprites beside it become exact blocks, within the same size limit and with the same warning when detail must be lost.
- The document is *dirty* after any undoable operation and clean after Save, Save As, New or Open. Closing or reloading a dirty tab prompts the browser's leave-page warning (its wording is the browser's own). New, Open and Open Recent on a dirty document first ask *Save changes to name.mmsc?* with Save (the default, on Enter), Don't Save and Cancel; Escape cancels. Save saves as Save does, and cancelling its Save As dialog cancels the New or Open as well.
- Open Recent lists the last ten file handles stored in the browser's IndexedDB. Chrome may ask for permission again before reading one. When the chosen file can no longer be found (moved, renamed or deleted), a dialog says *Can't find name.mmsc*, explains that it may have been moved, renamed or deleted, and that it has been removed from Open Recent; OK or Escape closes it. The entry is removed and the current document is unchanged. (The Save changes question, if any, comes first, since the file is only read after it.)
- The window title is `name.mmsc — Mosaic`, with a leading `•` when dirty. The menu bar shows the same `name.mmsc` (with the `•` when dirty) centered.

### 4.10 Undo

Ctrl+Z undo, Ctrl+Y or Ctrl+Shift+Z redo. Unlimited within the session.

### 4.11 Region

A *region* is a rectangle of pixels inside one sprite. It applies to exactly one ungrouped selected sprite, so a sprite must be selected first.

| Gesture (Region tool) | Effect |
|---|---|
| Left-drag inside the region | Move the region's pixels within the image (see Move region). While dragging, the space left behind already shows the background color and the pixels follow the pointer in whole source-pixel steps. The region moves with them. |
| Left-drag elsewhere inside the selected sprite | Draw a new region, replacing any existing one. Edges snap to whole source pixels and clamp to the sprite. |
| Left-click inside the selected sprite | Clear the region. |
| Left press outside the selected sprite | Switch to the Select tool, then act as a Select-tool press: a click on another sprite selects it (Shift adds it), a click on empty canvas clears the selection, a drag on empty canvas draws a marquee. The region is cleared. |
| Escape | Clear the region; a second Escape clears the selection. |
| Ctrl + C, Ctrl + X, Delete / Backspace | Copy, cut, or clear the region to the background color (see Clipboard, Operations and 4.12). The region stays after cut and delete. |

Over the region the cursor is a move cursor; elsewhere in the sprite, a crosshair. The region is drawn as a dashed light line over a solid dark one. It is stored in source pixels relative to the sprite's visible part, so moving, nudging or scaling the sprite keeps it on the same pixels. It disappears when the sprite stops being the only selected sprite, when crop mode is entered, when the tool changes (other than between Region and Replace Color), or when an undo leaves it outside the sprite. The status bar shows its size and position in source pixels.

### 4.12 Background color

The background color is what Cut and Delete leave in a region, and what extending a crop adds. It is an opaque color or *transparent*; there is no partial transparency. It does not affect flatten or the exports, which stay transparent wherever nothing is drawn.

| Gesture | Effect |
|---|---|
| Click the background swatch in the tool palette | Open a small panel beside it: a row with Transparent, White and Black, and below it the document's 20 custom color slots in a grid five wide. Its tooltip names the current color. |
| Click Transparent, White or Black | Set the background and close the panel. |
| Click an empty slot | Open the browser's color picker beside it; the slot fills with the chosen color and the background follows it as it changes. |
| Click a filled slot | Set the background to its color and close the panel. |
| Double-click a filled slot | Open the color picker to change the slot's color; the background follows it as it changes. |
| Click Save Palette (below the slots) | Save the 20 slots to a `.mmscpal` file (see 3.1) through the browser's save dialog, suggesting the document's name. |
| Click Load Palette | Choose a `.mmscpal` file; its colors replace all 20 slots, slot for slot, emptying slots the file leaves empty. Like changing a slot, it makes the document dirty and is not undoable. The background itself is unchanged. |
| Click elsewhere or Escape | Close the panel. |

The panel stays open after Save Palette and Load Palette. The swatch shows the current color, or a checkerboard when transparent; the current choice in the panel is outlined, and an empty slot shows a dashed outline with a plus. A slot can be changed but not emptied. The custom colors are the document's palette (see 2.1) and are saved in `.mmsc` files. The background itself is an editor setting, not part of the document: it is remembered in this browser (local storage) and is not saved in `.mmsc` files. It starts as transparent.

### 4.13 Text

The Text tool adds text as an image. Text is edited only while its box is open; once placed it is pixels like any other sprite.

| Gesture (Text tool) | Effect |
|---|---|
| Left-click on the canvas | Open a text box with its top-left at the click point. A bar above it (below it near the top edge) holds the font, the size, the color, Bold (B), Italic (I) and Styles. |
| Type | Enter starts a new line. The box grows with the text and shows it at the current zoom in the chosen font, size, color, bold and italic. |
| Change font, size or color, or toggle Bold or Italic | Applies to all of the box's text at once. |
| Click Styles | Open or close the styles panel (see below). |
| Click the canvas, click outside the box, Escape, or Ctrl+Enter | Place the text (see Place text) and switch to Select with it selected. A box with no visible characters places nothing. |
| Ctrl shortcuts other than text editing (for example Ctrl+S) | Place the text, then run the shortcut. Undo, redo, cut, copy, paste, select all and delete act on the text in the box. |

Size is in canvas pixels, so text placed at size 32 is 32 pixels tall at 100% zoom however the view is zoomed while typing. Fonts are a fixed list of common families, each with a generic fallback, using what is installed on the machine; because the result is pixels, a placed text looks the same on a machine without that font. Line height is 1.25 times the size. Font, size, color, bold and italic are editor settings remembered in this browser (local storage), not part of the document; they start as the system sans-serif, 32, white, not bold and not italic. Switching to another application while typing keeps the box open.

The styles panel lists the document's 10 text style slots (see 2.1), one per row, on the far side of the bar from the text box. A filled row shows the style's name drawn in its font, color, bold and italic, at its size but no larger than the row, clipped with an ellipsis at the panel's edge, with the size in pixels at the right; a dark color is shown on a light row so it stays readable. An empty row shows a dashed outline and "+ Save current style".

| Gesture (styles panel) | Effect |
|---|---|
| Click an empty row | Save the current font, size, color, bold and italic there and open a name field in the row, filled with a suggested name (font, size, and bold or italic, for example "Georgia 48 bold") and selected. |
| Enter in the name field, or click elsewhere | Keep the name; a blank name keeps the previous one. |
| Escape in the name field | Cancel the naming; for a style just saved, the slot is empty again. |
| Click a filled row | Apply its font, size, color, bold and italic to the text box; the panel closes a moment later. |
| Double-click a filled row | Open the name field to rename it (the first click has already applied the style). |
| Click a row's ↻ button | Replace the style with the current font, size, color, bold and italic, keeping its name. |
| Escape, or click in the text box | Close the panel; the text box stays open. |

A slot can be changed but not emptied, as with the palette. The styles are saved in `.mmsc` files.

### 4.14 Replace color

The Replace Color tool recolors pixels of the one selected ungrouped sprite (see Replace color under Operations). While it is active, a bar at the top-left of the canvas shows the replace color, the with color, the tolerance and the Replace button.

| Gesture (Replace Color tool) | Effect |
|---|---|
| Left-click a sprite | Select it alone (its whole group if grouped). The tool does not move or scale sprites. |
| Left-click empty canvas | Clear the selection. |
| Click the Replace swatch | Open the browser's eyedropper, with its magnifier; the color clicked becomes the replace color. It picks the color as shown on screen, from anywhere on screen. Escape cancels it. |
| Click the With swatch | Open a color panel below it with Transparent, White and Black, then the document's 20 custom color slots, which work as in the background panel (4.12): a click on a filled slot uses its color, a click on an empty slot or a double-click on a filled one opens the color picker to set that slot, and the with color follows the picker. |
| Drag the Tolerance slider | Set the tolerance, 0 to 100%; the value shows beside the slider. |
| Click Replace All, or Enter | Replace color in the selected sprite. The button reads *Replace in Region* while a region exists. It is disabled unless exactly one ungrouped sprite is selected and a replace color is set. The status bar reports how many pixels changed, or that none matched. |
| Click elsewhere or Escape | Close the color panel. |

The swatches show their colors, a checkerboard for Transparent, and a dashed outline with a plus while no replace color is set. The replace color, the with color and the tolerance are editor settings remembered in this browser (local storage), separate from the background color and not part of the document. They start as no replace color, Transparent and 10%. The replace color comes only from the eyedropper; there is no palette for it. The with color's custom slots are the document's one palette (see 2.1), shared with the background panel.

### 4.15 Icons

The Icons tool opens a panel docked between the tool palette and the canvas, listing the icon libraries: a **Favorites** section first, then one section per library. On the canvas the tool acts as Select, so a placed icon can be moved and scaled without switching tools.

A library is a folder of SVG files inside the *icons folder*, which sits beside the frontend and travels with the application (its location is a server flag; see the runbook). Each top-level folder is one library, named after the folder with its words capitalized (`phosphor-fill` shows as "Phosphor Fill"); every SVG file below it, at any depth, belongs to it, sorted by path. Hidden files and folders and non-SVG files (a library's LICENSE, for example) are ignored. Libraries are used as their authors ship them; no manifest is needed.

| Gesture (Icons tool) | Effect |
|---|---|
| Select the Icons tool | Open the panel and re-read the icons folder. Switching to another tool closes it. |
| Type in the search box | Show only icons whose file name contains the text, in every section, with matching sections expanded and sections without matches hidden. |
| Click a section header | Collapse or expand it. Favorites starts expanded and libraries collapsed; the choice is remembered in this browser. |
| Click an icon | Place it at the view center (see Place icon) and select it. The icon selection in the panel is cleared. |
| Drag an icon onto the canvas | Over the canvas, a translucent ghost of the icon with a dashed outline follows the pointer, at the chosen size and color and the current zoom, centered where a drop would place it; the browser's own drag image is hidden, since it cannot show the size. Dropping places the icon exactly over the ghost. Leaving the canvas or pressing Escape removes the ghost. |
| Click an icon's star | Add it to the end of Favorites, or remove it. The star shows on hover, and stays shown, filled, on favorites. |
| Ctrl/⌘-click an icon | Add it to or remove it from the icon selection, without placing it. |
| Shift-click an icon | Select the range from the last Ctrl-clicked or clicked icon in the same section. |
| Click Delete, or press Delete or Backspace in the panel | Ask "Remove *n* icons?"; on Remove, move the selected icons out of their libraries (see below). The button reads *Delete n* for more than one icon and is disabled when none is selected. |
| Escape in the panel | Clear the icon selection. |
| Click Refresh | Re-read the icons folder, picking up SVG files added or removed outside Mosaic. |
| Size field | The longest side of the next placed icon in canvas pixels, 4 to 1000. |
| Click 16, 32, 48 or 64 beside it | Set the size to that preset. The preset matching the current size is highlighted. |
| Color swatch | Open the color panel below it with White, Black and the document's 20 custom color slots, which work as in the background panel (4.12). There is no Transparent. |

Size and color are editor settings remembered in this browser (local storage), not part of the document; they start as 48 and white. Like text, a placed icon is pixels: enlarging it afterwards blurs, so place it again at the larger size instead.

**Favorites** are saved in the icons folder as `favorites.json`, in the order they were added, so they travel with the folder rather than staying in one browser:

```json
{ "version": 1, "favorites": [ "lucide/house.svg", "phosphor-fill/heart-fill.svg" ] }
```

Paths are relative to the icons folder, with `/` separators. Readers refuse a higher version than they know, and drop entries that are not icon paths or name icons that no longer exist.

**Deleting** an icon moves its file to the hidden `.deleted` folder inside the icons folder, at the same relative path (replacing an earlier deleted copy), and removes it from Favorites. It can be recovered by moving the file back. Favorites and deletion change files, not the document: they are not undoable and do not mark the document dirty.

**Icon files are only loaded as images.** The panel shows them with `<img>`, and placing parses the file into an XML document that is never attached to the page, sets its width and height, and draws it as an image. Nothing in an SVG file (script, event handlers, external references) can run or fetch, and the backend serves the files without parsing them.

## 5. User interface

- Full-window layout: a menu bar on top (File, Edit, Arrange, View, with the document's file name centered), a narrow tool palette down the left edge (tools, then the background color swatch), the icon panel beside it while the Icons tool is active (4.15), the canvas filling the remainder, and a one-line status bar at the bottom (zoom readout, selection summary, transient messages).
- Dark theme throughout, defined as CSS custom properties in `frontend/shared/styles.css`. Canvas background is a dark neutral; a subtle dot grid marks canvas pixels at 100% and scales with zoom.
- Selected sprites show a thin accent outline; the reference sprite's outline is thicker. Handles are small filled squares.
- Groups are outlined as one bounding box when selected.
- Transient errors (decode failure, save failure) appear in the status bar for a few seconds; nothing modal. The exceptions are questions that need an answer (Save changes, Resize Custom…) and a missing recent file (4.9), which changes the recent list and so is acknowledged with OK.

## 6. Local API

Served by the Go binary alongside the static files. Loopback only. Every response, static or API, carries the header `X-Mosaic: 1` so a starting instance can recognise a running one.

| Method and path | Request | Response |
|---|---|---|
| `POST /api/pack` | `multipart/form-data`: field `document` (JSON text) and one or more `image` file parts named `<id>.<ext>` | `application/octet-stream`: the `.mmsc` bytes |
| `POST /api/unpack` | body: `.mmsc` bytes | JSON `{ "document": <document.json>, "images": { "<id>.<ext>": "<base64>" } }` |
| `GET /api/icons` | none | JSON *listing*: `{ "libraries": [ { "id": "<folder>", "name": "<display name>", "icons": [ "<path>", … ] } ], "favorites": [ "<path>", … ] }`, libraries sorted by name, only those with at least one icon |
| `POST /api/icons/delete` | JSON `{ "paths": [ "<path>", … ] }` | the new listing |
| `PUT /api/icons/favorites` | JSON `{ "favorites": [ "<path>", … ] }` | the new listing |
| `GET /icons/<path>` | none | the SVG file, as stored |

Errors return a plain-text message with status 400 (bad input) or 500. The backend validates the document's `version` and that images and sprites agree, and does not otherwise interpret the document.

An icon `<path>` is relative to the icons folder, `/`-separated, inside a library folder, ends in `.svg`, and has no empty, `.` or `..` segment, no segment starting with `.`, and no `\` or `:`. A request naming any other path is refused with 400 before anything changes; `/icons/` answers 404 for anything that is not an icon path, so it serves no directory listings, favorites, licenses or deleted files. Icon files are sent with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'` and `X-Content-Type-Options: nosniff`, so an SVG opened directly in a tab cannot run script either. A missing icons folder lists no libraries.

## 7. Code organization

```text
backend/main.go       flags (-addr, -frontend, -icons), static file servers, API mount
backend/api/          HTTP handlers; translate between HTTP and mmsc or icons
backend/mmsc/         Pack and Unpack; the only code that knows the archive layout
backend/icons/        icon libraries folder: listing, icon path validation, soft delete, favorites file
icons/                the icon libraries: one folder of SVG files per library, favorites.json
frontend/index.html   page shell: menu bar, canvas, status bar
frontend/app/main.js      wiring, keyboard shortcuts, menu actions
frontend/app/document.js  model (images, sprites, groups), mutations, undo/redo, dirty flag
frontend/app/view.js      canvas rendering, zoom/pan transform, hit-testing, handle geometry
frontend/app/tools.js     pointer interactions: select, marquee, move, scale, crop, pan
frontend/app/arrange.js   align, side by side, stack, z-order, group/ungroup
frontend/app/raster.js    render sprites to an offscreen canvas and encode PNG (flatten, exports, crop, region pixels, color replace, text, icons)
frontend/app/region.js    region geometry and the region operations (copy, clear, paste pixels)
frontend/app/text.js      the Text tool's text box and options; places text as a new image sprite
frontend/app/replace.js   the Replace Color tool's bar and settings; the replace color operation
frontend/app/icons.js     the Icons tool's panel (libraries, favorites, search, curation) and placing icons
frontend/app/colorpanel.js the color panel shared by the background swatch, the Replace Color tool and the Icons tool
frontend/app/files.js     import (paste, drop, picker), open/save via File System Access API, palette files, recent files, API calls
frontend/app/menu.js      menu bar, context menu, status bar and the dialogs (Save changes, Resize, message, confirm)
frontend/app/keymap.js    the shortcut table: action name -> key string(s); the one file to edit for bindings
frontend/app/keys.js      key-string normalizing, event naming, display formatting, keymap validation
frontend/shared/styles.css dark theme tokens and layout
```

The document module has no DOM or canvas dependency. The view converts between screen and canvas coordinates; everything else works in canvas pixels.

## 8. Design decisions

- **Free sprites on an infinite canvas, no frame.** Matches Image Composer's working style and the owner's description. Exports use the content bounding box, so no frame is needed.
- **Go backend, stdlib only.** Needed for ZIP packing without a browser library, and it serves the page on loopback so the File System Access API has a secure context. It owns the `.mmsc` format so the browser never parses archives.
- **Name: Mosaic, extension `.mmsc`.** Renamed from imbrica (extension `.imbr`) on 2026-11-21, before any release. Files saved as `.imbr` were prototype files only; nothing reads them under the old name.
- **ZIP for `.mmsc`.** Canonical container for compound documents (`.docx`, `.sketch`, `.epub`), inspectable by renaming, keeps images byte-identical. Chosen over base64-in-JSON for size and inspectability, and over a project folder because one file is self-contained and the user chooses where it goes.
- **Chrome/Edge required.** Only the File System Access API gives a real Save As dialog and write-back to the same file from a web page. Safari and a desktop wrapper (for example Wails) are future options that reuse the same frontend.
- **Default port 47615, with ordered fallback.** An uncommon port below the macOS ephemeral range (49152 and up) rarely collides. When it is busy, the server first checks whether the holder is Mosaic (by its `X-Mosaic` header) and, if so, reports the address and exits rather than running twice. Otherwise it tries the next nine ports in order. Ordered rather than random fallback keeps the origin, and with it the browser's per-origin Open Recent list, stable from run to run. An explicit `-addr` is used exactly, since the user chose it. Chosen 2026-11-21.
- **Crop can extend the image.** Agreed 2026-11-28. Dragging a crop edge outward grows the image, filled with the background color, as Photoshop's crop tool does; it is part of Crop rather than a separate Canvas Size command because the gesture is the same one. The fill follows the background color like Cut and Delete, so transparent extends with transparency. The added area is in the image's own pixels so a Retina image stays at its density (Pixel fidelity). The 16384 px limit matches flatten's. Because a crop in progress could now reach outside its image, which `.mmsc` files have never held, commands apply an open crop first, as an open text box is placed before a shortcut runs; this also keeps a half-finished crop out of saved files, and the format is unchanged.
- **Destructive crop, applied on leaving crop mode.** Replaced non-destructive crop (a stored source rectangle) on 2026-11-21 at the owner's request: cropping should actually remove the cropped parts. Like flatten, it creates a new image rather than editing the original, so originals stay byte-for-byte and undo works. The new image is always PNG: lossless, at the cost of larger files than a JPEG source; re-encoding as JPEG would degrade quality on every crop. The `crop` field stays readable so sprites saved with a stored crop still open correctly.
- **Resize by percentage of original pixels.** Agreed 2026-11-27 for Retina screenshots, which arrive at twice their on-screen size. The percentage is of the image's real pixels rather than the current size, so 50% always gives 1x however the sprite was dragged, and repeating it is harmless. Like drag scaling it changes only the display size, so the original is kept; flatten, export and copy still write all its pixels (changed 2026-11-28 from exporting at the new size, under Pixel fidelity). Presets and Custom… live in an Arrange ▸ Resize submenu, also in the context menu. The 50% shortcut is Ctrl+Alt+5 because ⌘⇧5 is the macOS screenshot key. The top-left corner stays fixed so screenshots lined up by their corners stay lined up. Submenus shift up or open leftward when they would leave the window, since the context menu is often near its bottom edge.
- **Flat groups, ungroup to edit.** Simplest model that supports "move and align these as one."
- **Marquee selects only fully enclosed sprites.** Changed 2026-11-24 at the owner's request from selecting every sprite the marquee touches. On a crowded canvas, touching selects too much; enclosure lets a drag pick out exactly the sprites meant. A group is selected only when the marquee encloses all of it, consistent with groups acting as one unit.
- **Reference sprite = first selected.** More predictable than bounding-box alignment when snapping one image to another.
- **Pixel fidelity; flatten at the sharpest sprite's density.** Agreed 2026-11-28 at the owner's request: Mosaic's code must not degrade images, and must warn where it cannot avoid it. Flatten used to render one image pixel per canvas pixel, which halved the detail of Retina screenshots resized to 50% (their images keep every pixel and look sharp on a 2× screen until flattened). It now renders at the highest density in the selection, rounded up to a whole number so that 1× sprites become exact pixel blocks rather than blurred, at the cost of a larger PNG. Whole-number enlargement without smoothing applies only to sprites at or below their own size, so a sprite the user enlarged keeps the smooth look it has on screen. Every resampling draw, on screen and in renders, uses high-quality smoothing instead of the browser's default low quality. The flattened sprite's display size is unchanged; Resize 100% (Actual Pixels) then shows it at its full density. Export and the system-clipboard copy follow the same rule; they first wrote one pixel per canvas pixel, which the owner rejected: Mosaic is a pixel editor, display size must not decide how many pixels are kept, and photo editors lose detail only on an explicit resample. Design tools that export at a chosen scale (1×, 2×) were considered and set aside as vector-oriented.
- **Undo by snapshot.** Each operation snapshots the sprite and image-metadata arrays (small records; pixel data is never copied). Flatten is undoable because originals stay in memory until the document is saved and closed.
- **Scale proportional by default, Shift to distort.** Image composition rarely wants distortion.
- **Front/Back only.** Forward/Backward stepping deferred until needed.
- **Right-click is both pan and menu.** Distinguished by movement: a press that moves more than a few pixels pans, a still press opens the context menu on release. Keeps one-handed navigation without losing the menu.
- **Shortcuts are stored as Ctrl and displayed per platform.** The key handler accepts Ctrl or ⌘ for every shortcut, so the same tables serve both platforms.
- **Shortcuts live in a data file, not in the menu code.** `keymap.js` is a plain object so it can later become the default layer under a user override (a JSON file or browser storage) if a settings interface is wanted. Menus reference actions only and look their keys up. It is a JavaScript module rather than JSON because it needs no fetch at startup and allows a comment beside each binding. Invalid entries are skipped and reported while the rest of the map loads, so a typo never stops the editor.
- **Tool palette with Select and Region tools.** Added 2026-11-21 so pixel-level actions have a home without overloading the Select tool's gestures; further tools join the palette. Crop stays a mode entered from any tool rather than becoming a tool. Tools have single-letter shortcuts (V, M), following image-editor convention.
- **Region inside one selected sprite, rectangle only.** The owner's choice: a region is "part of an image", so a sprite is selected first. A region spanning several sprites (copying a composite) and other shapes (ellipse, lasso) are not planned now. Cut and delete produce a new PNG with an alpha channel, so cleared pixels are transparent whatever the source format; like crop, they never modify the original image.
- **Background color for cleared regions, transparent by default.** Added 2026-11-21 so it is visible and chosen what Cut and Delete leave behind. It is an editor setting kept in browser storage, like the active tool, rather than a document property, so the `.mmsc` format is unchanged and one choice carries across documents. Opaque or transparent only; the native color input has no alpha, and partial transparency was not asked for. It does not apply to flatten or export, whose empty areas stay transparent.
- **Custom background colors are saved with the document.** Agreed 2026-11-26. The single custom color became a palette of 20 slots so colors chosen for a composition can be reused and travel with its file. The palette is an optional `document.json` field, so the format version stays 1 and the backend, which does not interpret it, is unchanged; files from earlier versions open with an empty palette. The selected background stays an editor setting, as above. Palette changes mark the document dirty but are not undoable, because the color picker reports every intermediate color while it is dragged. A filled slot is used with a click and changed with a double-click, so choosing a saved color does not open the picker; the panel waits a moment before closing after a click so the second click of a double-click can land.
- **Palette files are Mosaic JSON (`.mmscpal`).** Agreed 2026-11-26, with Save Palette and Load Palette in the background panel. Chosen over the GIMP `.gpl` format, which other image tools read, because it keeps slot positions, including gaps, exactly as the document does. Loading replaces every slot rather than merging, as the owner asked. The file is read and written in the browser, since it is plain JSON and needs no packing; the backend is not involved. The file dialogs use their own remembered start folder, separate from documents.
- **Shift-drag inside the selected sprite starts a region; pressing outside it returns to Select.** Agreed 2026-11-21. The owner first asked for pressing Shift alone to switch tools; that would break Shift-click and Shift-marquee additive selection whenever a sprite is selected, so the switch happens on a Shift-drag that starts inside the one selected sprite, which had no useful meaning before. A Shift-click there still removes it from the selection. Returning to Select on any press outside the selected sprite keeps Shift-click and Shift-marquee working from the Region tool as well.
- **Moving region pixels commits on every drag.** Added 2026-11-21. Each drag is one undo step that writes a new image, rather than a floating selection held until deselected; simpler, and nothing is lost between drags because the region follows the pixels. Pixels are clipped at the image edge, keeping the move "within the image", and land as a paste (composited over) so it matches Paste.
- **Region copy goes to the system clipboard too**, so pixels can be pasted into other applications. Pasting back into Mosaic places the pixels where they were copied from.
- **Sprite copy goes to the system clipboard too.** Agreed 2026-11-24. Copying sprites used to fill only the internal clipboard, so an older image left on the system clipboard (a screenshot, say) won the next paste. Copy now also writes the selection as one PNG: other applications receive the combined image, and Mosaic recognises its own copy and pastes the separate sprites. Whatever was copied last wins, as users expect.
- **Ask to save, not to discard.** Agreed 2026-11-25. Replacing a dirty document asks "Save changes?" with Save, Don't Save and Cancel, the convention of desktop editors, instead of the browser's two-button "Discard unsaved changes?" confirm, which could not offer to save. It is an HTML `<dialog>` styled with the theme, since the browser's built-in prompts have only OK and Cancel. The leave-page warning on closing the tab stays the browser's, as pages cannot change it.
- **Text becomes an image when placed.** Agreed 2026-11-21: the owner does not need to edit text after placing it. Drawing it into a PNG leaves the document model, the `.mmsc` format and the backend unchanged, makes every existing operation work on text, and makes the file independent of installed fonts. The cost is that placed text cannot be edited, and scaling it up blurs like any image. Fonts come from a fixed list rather than the machine's full font list, which would need a permission prompt (Local Font Access API).
- **Saved text styles live in the document, named; bold and italic join the options.** Agreed 2026-12-06. Ten slots, each a named font, size, color, bold and italic, kept in an optional `textStyles` field of `document.json` so they travel with the file like the palette; the format version stays 1 and the backend is unchanged. Browser storage was set aside because it is per browser and per port. The owner asked for a name drawn in the style itself, so the slots are a list of rows in a panel rather than swatches in the bar, and long names are clipped to the panel. Bold and italic were added at the same time, moving them out of future features, since a saved style should capture them; they are drawn with the font's own bold and italic. A style names its font by the font list's label rather than its CSS family list, so a file stays readable and survives a change to a fallback list. Applying is a click and renaming a double-click, as with the palette; replacing a style with the current options has its own button, because the first click of a double-click would already have applied the style and overwritten the current options. Changes are dirty but not undoable, like the palette.
- **Replace Color is a tool with an eyedropper.** Agreed 2026-11-28. The color to replace is picked with an eyedropper from the Replace swatch, which has no palette (the owner's choice, 2026-11-28); matching an image's exact color from a palette is impractical with JPEG noise and smoothed edges, so the palette serves only the with color. It is the browser's own eyedropper (the EyeDropper API in Chrome and Edge), the one the color picker uses, for consistency and for its magnifier. A first version read the sprite's source pixel under a click on the canvas, which is exact; the browser's eyedropper reads the screen, so near edges, at zooms other than 100%, or on wide-gamut displays it may return a slightly different color, which the tolerance absorbs. It is a tool rather than a menu dialog because sampling is a canvas gesture, and a later local replace becomes a second click mode of the same tool. Tolerance is included from the start, since an exact match leaves a fringe of near-matching pixels; it is a per-channel limit so its effect is predictable. Matched pixels keep their alpha so smoothed edges against transparency stay smooth. Transparent is offered as a with color, which removes a flat background. Replace All covers the visible image or, when a region exists, only the region, which is why the region survives switching between the Region and Replace Color tools. Like Cut and Delete it creates a new PNG rather than editing the original, so the `.mmsc` format is unchanged. The color panel is shared with the background swatch, so both use the same custom slots.
- **Icons are libraries of plain SVG files, placed as pixels.** Agreed 2026-11-29 for composing iOS and web UI mockups. Existing open icon sets are used as their authors ship them, one folder per library, browsed draw.io-style with a Favorites section on top; no icon library code, font or package is involved, only SVG files, which the owner accepted as data rather than a dependency. The first libraries are Lucide (ISC) and Phosphor regular and fill (MIT), each folder keeping its LICENSE; SF Symbols was set aside because Apple's license does not allow redistributing it. Like text, an icon becomes a PNG when placed, so the document model, the `.mmsc` format and every operation are unchanged, and the size is chosen before placing so the icon is drawn sharp. Recoloring by keeping each pixel's alpha and replacing its color works for fill, stroke and `currentColor` icons alike and keeps duotone icons' translucency; multicolor icons become one color. The icons folder is served by the Go binary because a page cannot list a folder by itself; a folder picker in the browser was considered and set aside because nothing would ship with the application. Favorites live in the icons folder, not browser storage, because the application is curated on one machine and used on another, and browser storage is per browser and per port. Deleting moves files to a hidden `.deleted` folder rather than erasing them, because curation deletes many icons at once and the standard library cannot reach the system trash on every platform; these are the backend's first writes to disk, confined to the icons folder by path validation. The panel is tied to the tool, not docked permanently, so the canvas keeps its width. While an icon is dragged, the canvas shows it at its placed size (added 2026-11-30 at the owner's request: the browser's drag image has a fixed size and ignores zoom, so the size could only be judged after dropping); the icon is rendered once when the drag starts and the drop uses that same rendering. Size presets 16, 32, 48 and 64 match common UI icon sizes. SVG files are only ever loaded as images, which is what makes an icon file inert.
- **No rotation yet.** Rotation complicates crop, alignment and flatten; deferred as a future feature.

## 9. Future features

Not in scope now; listed so they are not implemented by accident and so costly-to-reverse choices keep them possible.

- Rotation (90° steps and free) and flip
- Opacity per sprite
- Snapping and smart guides while dragging
- Editable text (kept as text after placing); alignment and per-character styling; choosing from every installed font
- Text style files for moving styles between documents, as `.mmscpal` does for colors; emptying a text style slot
- Pixel editing beyond crop, region clear and color replace (effects, adjustments)
- An explicit Image Size command that resamples an image to fewer (or more) pixels, for when a smaller file is wanted
- Local color replace: a click recolors only the connected area within tolerance of the clicked pixel (flood fill); a magic-wand selection of such an area
- Region shapes other than rectangles (ellipse, lasso); regions spanning several sprites; resizing a region's outline after drawing it, or moving the outline without its pixels; nudging region pixels with the arrow keys; a floating selection that stays separate until committed
- Bring Forward / Send Backward
- Nested groups; editing inside a group without ungrouping
- Safari support; desktop packaging (for example Wails) with `.mmsc` file association
- Single-binary distribution with the frontend embedded
