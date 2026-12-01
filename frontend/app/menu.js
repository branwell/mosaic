// Menu bar and status bar DOM. Menus are built from a declarative list so
// main.js owns the actions and the shortcut table in one place.

// Fill a dropdown element with items. Items are {label, shortcut?, action?,
// enabled?: () => bool, submenu?: () => items | Promise<items>} or 'sep'.
function fillItems(dd, items, { run, close, formatShortcut }) {
  dd.replaceChildren();
  for (const it of items) {
    if (it === 'sep') {
      const sep = document.createElement('div');
      sep.className = 'separator';
      dd.appendChild(sep);
      continue;
    }
    const row = document.createElement('div');
    row.className = 'item';
    const label = document.createElement('span');
    label.textContent = it.label;
    row.appendChild(label);
    if (it.shortcut) {
      const sc = document.createElement('span');
      sc.className = 'shortcut';
      sc.textContent = formatShortcut(it.shortcut);
      row.appendChild(sc);
    }
    if (it.empty) row.classList.add('empty');
    if (it.enabled && !it.enabled()) row.setAttribute('aria-disabled', 'true');
    if (it.submenu) {
      row.classList.add('has-submenu');
      const sub = document.createElement('div');
      sub.className = 'dropdown';
      row.appendChild(sub);
      row.addEventListener('mouseenter', () => fitSubmenu(sub));
      Promise.resolve(it.submenu()).then(subItems => {
        fillItems(sub, subItems.length ? subItems : [{ label: 'No recent files', empty: true }], { run, close, formatShortcut });
      });
    } else if (it.action) {
      row.addEventListener('click', () => { close(); run(it.action); });
    }
    dd.appendChild(row);
  }
}

// Keep an open submenu inside the window: shift it up when it would run off
// the bottom, and open it to the left when it would run off the right.
function fitSubmenu(sub) {
  const margin = 4;
  sub.style.top = '';
  sub.classList.remove('flip-left');
  const r = sub.getBoundingClientRect();
  if (r.height === 0) return; // not shown
  const over = r.bottom - (window.innerHeight - margin);
  if (over > 0) sub.style.top = `${sub.offsetTop - Math.min(over, r.top - margin)}px`;
  if (r.right > window.innerWidth - margin) sub.classList.add('flip-left');
}

export function createMenuBar(container, menus, run, { formatShortcut = s => s } = {}) {
  let openEl = null;

  function close() {
    if (openEl) { openEl.classList.remove('open'); openEl = null; }
  }

  function open(el, spec) {
    close();
    el.classList.add('open');
    openEl = el;
    fillItems(el.querySelector(':scope > .dropdown'), spec.items, { run, close, formatShortcut });
  }

  for (const spec of menus) {
    const el = document.createElement('div');
    el.className = 'menu';
    el.textContent = spec.label;
    const dd = document.createElement('div');
    dd.className = 'dropdown';
    el.appendChild(dd);
    el.addEventListener('pointerdown', e => {
      if (e.target !== el) return;
      e.preventDefault();
      if (openEl === el) close(); else open(el, spec);
    });
    el.addEventListener('pointerenter', () => { if (openEl && openEl !== el) open(el, spec); });
    container.appendChild(el);
  }

  document.addEventListener('pointerdown', e => { if (!container.contains(e.target)) close(); });
  window.addEventListener('blur', close);

  return { close };
}

// A context menu shown at a page position. `items` may be a function so the
// list is evaluated (and enabled states computed) each time it opens.
export function createContextMenu(items, run, { formatShortcut = s => s } = {}) {
  const el = document.createElement('div');
  el.className = 'dropdown context';
  document.body.appendChild(el);

  const close = () => el.classList.remove('open');

  function open(x, y) {
    fillItems(el, typeof items === 'function' ? items() : items, { run, close, formatShortcut });
    el.classList.add('open');
    const margin = 4;
    el.style.left = Math.max(margin, Math.min(x, window.innerWidth - el.offsetWidth - margin)) + 'px';
    el.style.top = Math.max(margin, Math.min(y, window.innerHeight - el.offsetHeight - margin)) + 'px';
  }

  document.addEventListener('pointerdown', e => { if (!el.contains(e.target)) close(); });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && el.classList.contains('open')) { close(); e.stopImmediatePropagation(); }
  }, true);
  window.addEventListener('blur', close);

  return { open, close, isOpen: () => el.classList.contains('open') };
}

// The "Save changes?" dialog. ask(name) resolves to 'save', 'discard' or
// 'cancel'; Escape cancels.
// A notice the user acknowledges with OK (or Escape).
export function createMessageDialog(el) {
  const title = el.querySelector('.dialog-title');
  const text = el.querySelector('.dialog-text');
  return {
    show(heading, body) {
      title.textContent = heading;
      text.textContent = body;
      el.showModal();
      return new Promise(resolve => el.addEventListener('close', resolve, { once: true }));
    },
  };
}

// A yes/no question. ask(heading, body, okLabel) resolves true for the OK
// button, false for Cancel or Escape.
export function createConfirmDialog(el) {
  const title = el.querySelector('.dialog-title');
  const text = el.querySelector('.dialog-text');
  const ok = el.querySelector('button[value="ok"]');
  return {
    ask(heading, body, okLabel = 'OK') {
      title.textContent = heading;
      text.textContent = body;
      ok.textContent = okLabel;
      el.returnValue = '';
      el.showModal();
      return new Promise(resolve => {
        el.addEventListener('close', () => resolve(el.returnValue === 'ok'), { once: true });
      });
    },
  };
}

export function createSaveDialog(el) {
  const title = el.querySelector('.dialog-title');
  return {
    ask(name) {
      title.textContent = `Save changes to ${name}.mmsc?`;
      el.returnValue = '';
      el.showModal();
      return new Promise(resolve => {
        el.addEventListener('close', () => resolve(el.returnValue || 'cancel'), { once: true });
      });
    },
  };
}

// Asks for a resize percentage. Resolves the number, or null when cancelled.
// The input's min and max (index.html) bound what is accepted.
export function createResizeDialog(el) {
  const input = el.querySelector('input');
  el.querySelector('button[value="cancel"]').addEventListener('click', () => el.close('cancel'));
  return {
    ask(initial) {
      input.value = String(initial);
      el.returnValue = '';
      el.showModal();
      input.select();
      return new Promise(resolve => {
        el.addEventListener('close', () => {
          const v = Number(input.value);
          resolve(el.returnValue === 'ok' && v >= Number(input.min) && v <= Number(input.max) ? v : null);
        }, { once: true });
      });
    },
  };
}

export function createStatusBar({ zoomValue, selectionInfo, message }) {
  let timer = null;
  return {
    setZoom(zoom) { zoomValue.textContent = Math.round(zoom * 100) + '%'; },
    setSelection(text) { selectionInfo.textContent = text; },
    message(text, { error = false, ms = 4000 } = {}) {
      clearTimeout(timer);
      message.textContent = text;
      message.classList.toggle('error', error);
      timer = setTimeout(() => { message.textContent = ''; message.classList.remove('error'); }, ms);
    },
  };
}
