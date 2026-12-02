import type { Page } from '@playwright/test';

// Site-wide rule (AGENTS.md "Nothing may overlap"): no visible text, button, link, field, image or icon may sit on top
// of another one. This looks at everything that is drawn in the current window and reports every pair that overlaps.
//
// What counts: buttons, links, fields, images, icons/svg and every line of text, as drawn right now (clipped by scroll
// areas and by the window). What does not count: an element inside another one (a button's own icon and label), the
// same element's own lines, <canvas> and <iframe> (they are drawing surfaces), anything covered by a real dialog or a
// full-window cover (the dialog takes over on purpose), and anything marked data-overlap-ok="reason" (deliberate layering,
// and the reason says why).
export type Overlap = { a: string; b: string; where: string; size: string };

export async function findOverlaps(page: Page, scrolled = false): Promise<Overlap[]> {
  return page.evaluate((scrolled) => {
    const vw = innerWidth, vh = innerHeight;
    type Box = { l: number; t: number; r: number; b: number };
    type Atom = { el: Element; kind: 'text' | 'thing'; box: Box; label: string };
    const THING = 'button,a[href],input:not([type=hidden]),select,textarea,summary,img,svg,[role=button],[role=tab],[role=switch],[role=checkbox],[role=link]';
    const INTERACTIVE = 'button,a[href],input,select,textarea,summary,[role=button],[role=tab],[role=switch],[role=checkbox],[role=link],svg,img,video,canvas,iframe,option';

    const describe = (el: Element, text?: string) => {
      const h = el as HTMLElement;
      const cls = typeof h.className === 'string' && h.className.trim() ? '.' + h.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
      const t = (text ?? (el.getAttribute('aria-label') || (el as HTMLInputElement).value || el.textContent || '')).replace(/\s+/g, ' ').trim().slice(0, 40);
      return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + cls + (t ? ' "' + t + '"' : '');
    };
    const shown = (el: Element) => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse' || Number(s.opacity) < 0.05) return false;
        if ((e as HTMLElement).hidden || e.getAttribute('aria-hidden') === 'true') return false;
        if (e.hasAttribute('data-overlap-ok')) return false;
        // The inside of a closed <details> is not drawn (only its <summary> is).
        if (e.tagName === 'DETAILS' && !(e as HTMLDetailsElement).open && !(el.closest('summary') && el.closest('summary')!.parentElement === e)) return false;
      }
      return true;
    };
    // The part of a box that is really visible: cut by every scrolling or clipping ancestor and by the window.
    const clip = (el: Element, box: Box): Box | null => {
      let b = { ...box };
      for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.overflowX !== 'visible' || s.overflowY !== 'visible' || s.contain.includes('paint') || s.clipPath !== 'none') {
          const r = p.getBoundingClientRect();
          b = { l: Math.max(b.l, r.left), t: Math.max(b.t, r.top), r: Math.min(b.r, r.right), b: Math.min(b.b, r.bottom) };
          if (b.r - b.l < 1 || b.b - b.t < 1) return null;
        }
      }
      b = { l: Math.max(b.l, 0), t: Math.max(b.t, 0), r: Math.min(b.r, vw), b: Math.min(b.b, vh) };
      return b.r - b.l >= 1 && b.b - b.t >= 1 ? b : null;
    };

    // Real dialogs and full-window covers take over on purpose: everything under them is left alone.
    const covers: Element[] = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      if (!(el instanceof HTMLElement)) continue;
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const isDialog = el.matches('dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]');
      const big = r.width * r.height >= vw * vh * 0.8;
      if (isDialog && (s.position === 'fixed' || s.position === 'absolute' || el.matches('dialog[open]'))) covers.push(el);
      else if (big && (s.position === 'fixed' || s.position === 'absolute') && s.pointerEvents !== 'none' && !/^(CANVAS|IFRAME|VIDEO|IMG)$/.test(el.tagName)) {
        const bg = s.backgroundColor;
        const opaque = bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
        if (opaque && !el.querySelector('canvas,iframe,video')) covers.push(el);
      }
    }
    const underCover = (el: Element, box: Box) => {
      if (!covers.length) return false;
      const top = document.elementFromPoint((box.l + box.r) / 2, (box.t + box.b) / 2);
      if (!top) return false;
      return covers.some(c => (c === top || c.contains(top)) && c !== el && !c.contains(el));
    };

    const atoms: Atom[] = [];
    const things = Array.from(document.querySelectorAll(THING)).filter(el => {
      // An icon or image inside a button/link/field is part of that control, not a separate thing.
      for (let p = el.parentElement; p; p = p.parentElement) if (p.matches(INTERACTIVE)) return false;
      return shown(el);
    });
    // A header or footer bar that stays put while the page scrolls under it is not an overlap once the page is scrolled.
    const stays = (el: Element) => {
      for (let p: Element | null = el; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.position === 'sticky' || (s.position === 'fixed' && p.getBoundingClientRect().width >= vw * 0.9)) return true;
      }
      return false;
    };
    for (const el of things) {
      const rects = Array.from(el.getClientRects()); // a link that wraps onto two lines is two boxes, not one big one
      const r = el.getBoundingClientRect();
      if (el.tagName.toLowerCase() === 'svg') {
        // An empty or window-sized svg is a drawing layer (highlights, pointer), not an icon.
        if (r.width * r.height > vw * vh * 0.4 || !el.querySelector('path,circle,rect,line,polyline,polygon,ellipse,text,use,image')) continue;
      }
      if (scrolled && stays(el)) continue;
      for (const q of rects.length ? rects : [r]) {
        const b = clip(el, { l: q.left, t: q.top, r: q.right, b: q.bottom });
        if (!b || underCover(el, b)) continue;
      if (el.tagName === 'INPUT' && ['checkbox', 'radio'].includes((el as HTMLInputElement).type) && r.width < 4) continue; // visually hidden native box
        atoms.push({ el, kind: 'thing', box: b, label: describe(el) });
      }
    }
    // Every drawn line of text that is not inside a control (a control's own words belong to the control).
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      const text = (n.nodeValue || '').trim();
      const parent = n.parentElement;
      if (!text || !parent || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TITLE|OPTION)$/.test(parent.tagName)) continue;
      if (parent.closest(INTERACTIVE) || !shown(parent)) continue;
      const pr = parent.getBoundingClientRect();
      if (pr.width <= 2 || pr.height <= 2) continue; // visually-hidden helper text
      range.selectNodeContents(n);
      for (const r of Array.from(range.getClientRects())) {
        if (r.width < 2 || r.height < 4) continue;
        const b = clip(parent, { l: r.left, t: r.top, r: r.right, b: r.bottom });
        if (!b || underCover(parent, b)) continue;
        if (scrolled && stays(parent)) continue;
        atoms.push({ el: parent, kind: 'text', box: b, label: describe(parent, text) });
      }
    }

    const out: { a: string; b: string; where: string; size: string }[] = [];
    const seen = new Set<string>();
    atoms.sort((x, y) => x.box.l - y.box.l);
    for (let i = 0; i < atoms.length; i++) {
      const A = atoms[i];
      for (let j = i + 1; j < atoms.length; j++) {
        const B = atoms[j];
        if (B.box.l >= A.box.r) break;
        if (A.el === B.el) continue;
        // A control and the pictures drawn inside it are one thing.
        if ((A.kind === 'thing' && A.el.contains(B.el) && B.kind === 'thing') || (B.kind === 'thing' && B.el.contains(A.el) && A.kind === 'thing')) continue;
        const w = Math.min(A.box.r, B.box.r) - Math.max(A.box.l, B.box.l);
        const h = Math.min(A.box.b, B.box.b) - Math.max(A.box.t, B.box.t);
        if (w <= 3 || h <= 3) continue;
        const areaA = (A.box.r - A.box.l) * (A.box.b - A.box.t), areaB = (B.box.r - B.box.l) * (B.box.b - B.box.t);
        if ((w * h) / Math.min(areaA, areaB) < 0.2) continue;
        const key = [A.label, B.label].sort().join(' | ');
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ a: A.label, b: B.label, where: `${Math.round(Math.max(A.box.l, B.box.l))},${Math.round(Math.max(A.box.t, B.box.t))}`, size: `${Math.round(w)}x${Math.round(h)}` });
        if (out.length >= 25) return out;
      }
    }
    return out;
  }, scrolled);
}

// The window sizes every page is checked at.
export const OVERLAP_SIZES = [
  { name: 'laptop', width: 1440, height: 900 },
  { name: 'small-laptop', width: 1280, height: 720 },
  { name: 'chromebook', width: 1366, height: 657 },
] as const;

// Check one loaded page at every size, at the top and at the bottom of the page (a floating button that sits over
// the last lines of a long page only shows when it is scrolled to the end).
export async function overlapsAtEverySize(page: Page) {
  const problems: string[] = [];
  for (const size of OVERLAP_SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.waitForTimeout(250);
    for (const where of ['top', 'bottom'] as const) {
      const scrollable = await page.evaluate((w) => {
        const el = document.scrollingElement || document.documentElement;
        el.scrollTo(0, w === 'top' ? 0 : el.scrollHeight);
        return el.scrollHeight > innerHeight + 4;
      }, where);
      if (where === 'bottom' && !scrollable) continue;
      await page.waitForTimeout(80);
      for (const o of await findOverlaps(page, where === 'bottom')) problems.push(`${size.name} ${size.width}x${size.height} (${where}): ${o.a}  ON  ${o.b}  at ${o.where} (${o.size})`);
    }
  }
  return problems;
}
