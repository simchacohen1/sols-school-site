/* Resizable, collapsible sidebars (owner sidebar, Owner Admin menu, Student Rewards menu, Admin menu).
 *
 *   B3Resizable.attach(sidebarElement, { key, def, min, max, collapsedW, dark, onChange })
 *
 * - Drag the sidebar's right edge to make it wider or narrower (arrow keys work on the edge too).
 * - The "« Collapse" button at the bottom turns it into an icons-only strip; the same button opens it again.
 * - The chosen width and collapsed state are remembered per sidebar (localStorage, per browser).
 * - The sidebar must not scroll itself (overflow visible): the drag edge sits on its right edge. Put the scrolling in an inner element.
 * - B3Resizable.iconize(root) splits each button's text into an icon part and a label part so collapsed mode can show icons only.
 * Nothing here touches data or sign-in; it only changes how a menu is laid out.
 */
(function (root) {
  'use strict';
  const doc = root.document;
  const CSS = '' +
    '.b3-rs-handle{position:absolute;top:0;bottom:0;right:-5px;width:10px;cursor:col-resize;z-index:30;touch-action:none}' +
    '.b3-rs-handle::after{content:"";position:absolute;top:0;bottom:0;left:4px;width:2px;background:transparent;transition:background .15s}' +
    '.b3-rs-handle:hover::after,.b3-rs-handle:focus-visible::after,.b3-rs-handle.drag::after{background:#3b82f6}' +
    '.b3-rs-handle:focus-visible{outline:none}' +
    'body.b3-rs-dragging{cursor:col-resize!important;user-select:none!important}' +
    'body.b3-rs-dragging iframe{pointer-events:none!important}' +
    '.b3-rs-toggle{display:block;width:100%;border:0;border-top:1px solid rgba(148,163,184,.35);background:transparent;color:inherit;font:700 13px/1.2 system-ui,sans-serif;text-align:left;padding:11px 16px;cursor:pointer;opacity:.85;flex:none}' +
    '.b3-rs-toggle:hover{opacity:1;background:rgba(148,163,184,.18)}' +
    '.b3-rs-toggle:focus-visible{outline:3px solid #60a5fa;outline-offset:-3px}' +
    '.b3-collapsed .b3-rs-toggle{text-align:center;padding-left:0;padding-right:0}' +
    '.b3-collapsed .b3-lb,.b3-collapsed .b3-hide-collapsed{display:none!important}' +
    '.b3-ic{display:inline-block;min-width:1.4em;text-align:center;margin-right:.55em}.b3-ic-fb{display:none}.b3-collapsed .b3-ic-fb{display:inline-block}' +
    '.b3-collapsed .b3-ic{margin-right:0;min-width:0;width:100%;font-size:1.25em}' +
    '@media(max-width:760px){.b3-rs-handle{display:none}}';

  function ensureStyle() {
    if (!doc || doc.getElementById('b3ResizableStyle')) return;
    const s = doc.createElement('style');
    s.id = 'b3ResizableStyle';
    s.textContent = CSS;
    doc.head.appendChild(s);
  }

  function read(key) {
    try { const v = JSON.parse(root.localStorage.getItem('b3Sidebar:' + key) || 'null'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; }
  }
  function write(key, value) {
    try { root.localStorage.setItem('b3Sidebar:' + key, JSON.stringify(value)); } catch (_) { /* private window: the width just is not remembered */ }
  }
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  // Split "🏫 Schools" into an icon part and a label part. A button with no leading emoji gets its first letter as the icon.
  function iconize(rootEl, selector) {
    if (!rootEl) return;
    const sel = selector || 'button:not(.b3-rs-toggle),a';
    rootEl.querySelectorAll(sel).forEach(el => {
      if (el.dataset.b3Ic === '1') return;
      if (el.children.length) {
        // A button with a small caption under its name (the Admin menu): only the first text piece becomes icon + label; the caption hides when collapsed.
        const node = Array.prototype.find.call(el.childNodes, n => n.nodeType === 3 && n.textContent.trim());
        if (!node) return;
        const t = node.textContent.trim();
        const mm = t.match(/^((?:\p{Extended_Pictographic}|️|‍)+)\s*(.*)$/u);
        const ic = doc.createElement('span'); ic.className = mm ? 'b3-ic' : 'b3-ic b3-ic-fb'; ic.setAttribute('aria-hidden', 'true'); ic.textContent = mm ? mm[1] : t.charAt(0).toUpperCase();
        const lb = doc.createElement('span'); lb.className = 'b3-lb'; lb.textContent = mm ? mm[2] : t;
        Array.prototype.forEach.call(el.children, c => c.classList.add('b3-lb'));
        el.dataset.b3Ic = '1';
        el.title = el.title || lb.textContent;
        node.replaceWith(ic, lb);
        return;
      }
      const text = (el.textContent || '').trim();
      if (!text) return;
      const m = text.match(/^((?:\p{Extended_Pictographic}|️|‍)+)\s*(.*)$/u);
      const icon = m ? m[1] : text.charAt(0).toUpperCase();
      const label = m ? m[2] : text;
      el.dataset.b3Ic = '1';
      el.title = el.title || label;
      el.textContent = '';
      const a = doc.createElement('span'); a.className = m ? 'b3-ic' : 'b3-ic b3-ic-fb'; a.setAttribute('aria-hidden', 'true'); a.textContent = icon;
      const b = doc.createElement('span'); b.className = 'b3-lb'; b.textContent = label;
      el.append(a, b);
    });
  }

  function attach(el, opts) {
    if (!doc || !el || el.dataset.b3Rs === '1') return null;
    ensureStyle();
    el.dataset.b3Rs = '1';
    const o = Object.assign({ key: 'sidebar', def: 224, min: 150, max: 480, collapsedW: 60, dark: false, onChange: null }, opts || {});
    const saved = read(o.key);
    const state = { w: clamp(Number(saved.w) || o.def, o.min, o.max), collapsed: saved.c === true };

    const handle = doc.createElement('div');
    handle.className = 'b3-rs-handle';
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('aria-label', 'Resize menu (drag, or use the left and right arrow keys)');
    handle.tabIndex = 0;
    const toggle = doc.createElement('button');
    toggle.type = 'button';
    toggle.className = 'b3-rs-toggle';
    el.append(toggle, handle);

    function apply(persist) {
      const w = state.collapsed ? o.collapsedW : state.w;
      el.style.width = w + 'px';
      el.classList.toggle('b3-collapsed', state.collapsed);
      toggle.textContent = state.collapsed ? '»' : '« Collapse menu';
      toggle.title = state.collapsed ? 'Open the menu' : 'Collapse the menu to icons';
      toggle.setAttribute('aria-expanded', state.collapsed ? 'false' : 'true');
      handle.setAttribute('aria-valuenow', String(Math.round(w)));
      if (typeof o.onChange === 'function') o.onChange(w, state.collapsed);
      if (persist) write(o.key, { w: state.w, c: state.collapsed });
    }
    toggle.onclick = () => { state.collapsed = !state.collapsed; apply(true); };
    handle.ondblclick = () => { state.collapsed = !state.collapsed; apply(true); };

    handle.addEventListener('pointerdown', e => {
      e.preventDefault();
      const startX = e.clientX, startW = state.collapsed ? o.collapsedW : state.w;
      try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      handle.classList.add('drag');
      doc.body.classList.add('b3-rs-dragging');
      const move = ev => {
        const w = startW + (ev.clientX - startX);
        if (w < o.min - 40) { state.collapsed = true; }
        else { state.collapsed = false; state.w = clamp(w, o.min, o.max); }
        apply(false);
      };
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
        handle.classList.remove('drag');
        doc.body.classList.remove('b3-rs-dragging');
        apply(true);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });
    handle.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const step = e.shiftKey ? 48 : 16, dir = e.key === 'ArrowRight' ? 1 : -1;
      state.collapsed = false;
      state.w = clamp(state.w + dir * step, o.min, o.max);
      apply(true);
    });

    apply(false);
    return { state, apply, destroy() { handle.remove(); toggle.remove(); el.style.width = ''; el.classList.remove('b3-collapsed'); delete el.dataset.b3Rs; } };
  }

  const api = { attach, iconize, read, write };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.B3Resizable = api;
})(typeof window === 'undefined' ? globalThis : window);
