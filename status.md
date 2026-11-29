# Status — working notes

Possible bugs, loose ends, and things noticed but not fixed. Not a source of requirements; see `spec.md`.

## Loose ends

- **Not yet verified by hand in a real browser session:** Open, Save, Save As, Export and Open Recent all need user-gesture file dialogs, which the headless check cannot drive. Everything up to the dialog (packing, unpacking, PNG rendering) is covered by the automated check and the Go tests. First manual run should walk the smoke test in `runbook.md`, especially the save, inspect and reopen loop.
- **No automated frontend tests in the repo.** The prototype was checked with ad hoc headless Chrome scripts that were not kept. Adding a test tool needs approval (see `AGENTS.md`).
- **`keymap.js` and `spec.md` disagree.** `keymap.js` has zoom in and out bindings (`Ctrl+=`, `Ctrl+-`) that §4.7 doesn't list. Awaiting a decision on which is correct. (The crop key mismatch was settled as `C` on 2026-11-21.)
- **Paste from the system clipboard** relies on the browser firing a `paste` event while the canvas has focus; verified in principle only. Click the canvas once after loading if Ctrl+V seems dead.
- **Recent files** store `FileSystemFileHandle`s in IndexedDB; Chrome may re-prompt for permission on first use after a restart. A missing file is reported and removed when chosen (checked headless with a browser-private file deleted after adding it); not yet checked by hand with a real file moved or deleted in Finder.
- **Undo stack is unbounded.** Snapshots are small (sprite records only), but a very long session with thousands of edits will grow memory. Cap it if that becomes real.
- **Held arrow keys** create one undo step per repeat. Coalescing nudges into a single step would be friendlier.
- **Single-binary distribution:** the frontend is served from disk via `-frontend`. Embedding it with `embed` is a future step (listed in `spec.md`).
- **Stray `go.mod` at the repository root** (`module github.com/branwell/mosaic`, `go 1.27.4`). It governs no code: `backend/` is its own module and all imports use `mosaic/...`. It is not in the layout in `AGENTS.md`. Probably left by an accidental `go mod init`; awaiting a decision to delete it.

- **Region tool checked headless only.** Region clear, copy geometry, undo, Escape, the background fill, and drawing and moving a region with synthesized mouse events were verified in headless Chrome. Not yet checked by hand: the system clipboard write (region and sprite copy) (Chrome may ask for clipboard permission), paste-in-place after a region copy.
- **Text tool checked headless only.** Opening the box, placing on click, Escape, empty text, undo, the paste guard, and that the placed image lands where the box showed the text (Georgia, Impact) were verified in headless Chrome. Opening, typing, using the size field and placing were also verified with real (trusted) mouse and key input over the DevTools protocol, after synthetic events had missed a bug where the canvas took focus from the new box. Not yet checked by hand: the native color picker and font dropdown keeping the box open, and Ctrl shortcuts placing the text first.
- **Save changes dialog checked headless only.** Opening it from Ctrl+O on a dirty document, its title, Save focused by default, Escape and Cancel keeping the document, shortcuts being ignored while it is open, and Don't Save going on to Open were verified with trusted input over the DevTools protocol. Not yet checked by hand: choosing Save, then completing or cancelling the Save As dialog before New or Open goes on.
- **Resize checked headless only.** The Arrange and context-menu Resize submenus, Ctrl+Alt+5, the Custom… dialog (Enter, Escape, remembered value) and undo were verified with trusted input over the DevTools protocol. Not yet checked by hand: Ctrl+Alt+5 against the macOS and Windows keyboard layouts in use (AltGr layouts send Ctrl+Alt).
- **Own-copy detection on paste is by size.** An outside image with exactly the size of the last copy (region or sprites) is pasted as Mosaic's internal clipboard instead of imported (spec §4.6). Rare; a better signal would need clipboard read permission.

- **Background palette not yet checked in a browser.** The 20 custom color slots (spec §4.12) were syntax-checked only. To check by hand: the picker opening beside an empty slot, the background following it, a click on a filled slot using it, a double-click editing it, the title gaining `•` after a slot change, the palette surviving Save and reopen, and Save Palette and Load Palette through the real file dialogs.

- **Replace Color tool checked headless only.** With trusted input over the DevTools protocol: the R key and tool button, the Replace swatch opening the browser's eyedropper (with a stand-in, since headless Chrome cannot show it), the With panel, Escape, tolerance 0% and 10%, alpha kept on soft pixels, Replace All and Enter, undo, no undo step when nothing matches, the region kept across Region and Replace Color and limiting the replace, and the background panel after it moved into the shared color panel module (open, slot click). Not yet checked by hand: picking with the real eyedropper and its magnifier, the picked color matching the image at 100% zoom (it reads the screen), the native color picker from a slot in the With or background panel, and large photos (the replace runs on the main thread and may pause briefly on very large images).

- **Flatten, export and copy at full density checked headless only.** A 1-pixel checkerboard resized to 50% and flattened with a 1× sprite came out pixel-exact at 2×, the 1× sprite as exact 2×2 blocks; the size limit lowered the density and warned; undo restored the sprites. Export's render and the system-clipboard copy came out at the same 2× size. Not yet checked by hand: real Retina screenshots through flatten, Export (the save dialog) and pasting a copy into another application, and how long encoding a large render takes (2× has 4× the pixels).

- **Extending crop checked headless only.** Dragging the east and west crop edges past the image, the blue and transparent fills, the image's own transparent pixel kept, density (a 50% image grew by 2 image pixels per canvas pixel), Escape, undo, Copy applying an open crop first, and zoom keeping it open were verified with trusted input. Not yet checked by hand: how the checkerboard preview looks, and Save applying an open crop (needs the file dialog).

## Possible bugs

(none known)
