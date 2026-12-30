import type { Page } from '@playwright/test';

// What the permanent "may view your SOLS Tools screen" line (activity-share.js) does to a page: shared by the local sweep
// (e2e/steady-notice-page-heights.spec.ts) and the signed-in staging one (e2e-staging/steady-notice-real-pages.spec.ts).
export const STRIP = 26, SLACK = 3;
const CALLS = ['if(topPage)screenNotice.sync();', "if(topPage&&typeof setInterval==='function'){const timer=setInterval(screenNotice.sync,1000);timer?.unref?.()}"];
// activity-share.js with everything in it except the line, for the comparison page.
export function withoutLine(js: string) { for (const c of CALLS) { if (!js.includes(c)) throw new Error('The line is no longer started by: ' + c); js = js.replace(c, ''); } return js; }

export type Look = { line: boolean; cover: string; extra: number; boxes: Record<string, number>; under: string[] };
export const look = (page: Page) => page.evaluate((): Look => {
  const note = document.getElementById('cpMirrorNote'), b = document.body, bodyScrolls = getComputedStyle(document.documentElement).overflowY !== 'visible' && getComputedStyle(b).overflowY !== 'visible', s = bodyScrolls ? b : document.scrollingElement!;
  const boxes: Record<string, number> = {}, under: string[] = [], n = note?.getBoundingClientRect();
  const where = (e: Element) => { const p: string[] = []; for (let x: Element | null = e; x && x !== b; x = x.parentElement) p.unshift(x.id ? '#' + x.id : x.tagName.toLowerCase() + ':' + Array.from(x.parentElement?.children || []).indexOf(x)); return p.join('>'); };
  for (const e of Array.from(b.querySelectorAll('*')) as HTMLElement[]) {
    const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || e.closest('.rr-block')) continue;
    const c = getComputedStyle(e); if (c.visibility === 'hidden') continue;
    if (r.height >= 60 && (/(auto|scroll|hidden)/.test(c.overflowY) || e.style.height || e.style.maxHeight)) boxes[where(e)] = Math.round(r.height);
    // The part of a control that is really drawn: cut by every box that clips it.
    if (n && e.matches('button,a[href],input:not([type=hidden]),select,textarea,summary,[role=button]')) {
      let l = r.left, t = r.top, rr = r.right, bb = r.bottom;
      if (c.position !== 'fixed') for (let p = e.parentElement; p; p = p.parentElement) { const pc = getComputedStyle(p); if (pc.overflowY !== 'visible') { const q = p.getBoundingClientRect(); l = Math.max(l, q.left); t = Math.max(t, q.top); rr = Math.min(rr, q.right); bb = Math.min(bb, q.bottom); } if (pc.position === 'fixed') break; }
      if (Math.min(rr, n.right) - Math.max(l, n.left) > 1 && Math.min(bb, n.bottom) - Math.max(t, n.top) > 1) under.push(where(e) + ' "' + (e.textContent || '').trim().slice(0, 30) + '"');
    }
  }
  const cover = (b.innerText.match(/Please sign in again|Checking your class access|could not be verified/) || [''])[0];
  return { line: !!note, cover, extra: Math.max(0, s.scrollHeight - s.clientHeight), boxes, under };
});

// The line may take only its own height, and may cover nothing.
export function lineProblems(off: Look, on: Look) {
  const out: string[] = [];
  for (const [k, h] of Object.entries(off.boxes)) if (k in on.boxes && h - on.boxes[k] > STRIP + SLACK) out.push(`${k} is ${on.boxes[k]}px tall with the line, ${h}px without`);
  if (on.extra - off.extra > STRIP + SLACK) out.push(`the page is ${on.extra - off.extra}px longer than its room with the line`);
  return out.concat(on.under.map(u => 'the line covers ' + u));
}
