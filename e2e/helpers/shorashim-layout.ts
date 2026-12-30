import type { Page } from '@playwright/test';

// Shared by the local (e2e) and staging (e2e-staging) Shorashim game layout checks.
// Every problem on screen right now: overlaps, cut-off things, scrolling, missing nekudos.
export const problems = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const name = (e: Element) => (e.id ? '#' + e.id : '') + '.' + String((e as HTMLElement).className || e.tagName).split(' ').filter(Boolean).slice(0, 2).join('.');
  const shown = (e: Element) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('.hidden') && !e.closest('[data-overlap-ok]'); };
  const sel = 'button, .choice, .say, .target, .tab, .feedback, .progress, .hud, .qsub, .qtext, .gprompt, .prompt, .racetrack, .lane, .racer, .tracewrap, .trword, .arena, .mgrid, .tfpair, .tfmsg, .fcard, .decobar, .picspot, .side, .sidecard, .tiles, .match .col';
  // a long list scrolls inside its own box: only the part of a row that is really on screen counts, and the box itself must be on screen
  const LISTS = '.knowbox, .allbox, .prlist, .prchips, .prsheets', listOf = (e: Element) => { const l = e.closest(LISTS); return l === e ? null : l; };
  const seen = (e: Element) => { const r = e.getBoundingClientRect(), l = listOf(e); if (!l) return r; const q = l.getBoundingClientRect(), left = Math.max(r.left, q.left), top = Math.max(r.top, q.top); return new DOMRect(left, top, Math.max(0, Math.min(r.right, q.right) - left), Math.max(0, Math.min(r.bottom, q.bottom) - top)); };
  const els = (Array.from(document.querySelectorAll(sel + ', ' + LISTS)).filter(shown) as HTMLElement[]).filter(e => { const r = seen(e); return r.width > 2 && r.height > 2; });
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const a = els[i], b = els[j]; if (a.contains(b) || b.contains(a)) continue;
    if (a.closest('.arena') && b.closest('.arena')) continue;   // targets move around inside their own arena
    const x = seen(a), y = seen(b);
    const w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
    if (w > 3 && h > 3) out.push('OVERLAP ' + name(a) + ' / ' + name(b));
  }
  const iw = innerWidth, ih = innerHeight;
  for (const e of els) {
    const r = seen(e);
    if (r.left < -1 || r.top < -1 || r.right > iw + 1 || r.bottom > ih + 1) out.push('OUTSIDE WINDOW ' + name(e) + ` (${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)})`);
    for (let p = e.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const cs = getComputedStyle(p); if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const q = p.getBoundingClientRect();
      if (r.left < q.left - 1 || r.right > q.right + 1 || r.top < q.top - 1 || r.bottom > q.bottom + 1) { out.push('CUT OFF ' + name(e) + ' by ' + name(p)); break; }
    }
    if (/^(BUTTON|A)$/.test(e.tagName) || e.classList.contains('tab')) { if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'visible') out.push('TEXT CLIPPED ' + name(e)); }
  }
  // nekudos: every Hebrew word on a game screen carries its nekudos (a shoresh shown on its own, like ר־א־ה, has none by nature)
  document.querySelectorAll('#v-q .he, #v-intro .he').forEach(e => {
    if (!shown(e)) return; const t = e.textContent || '', letters = (t.match(/[א-ת]/g) || []).length;
    if (letters >= 2 && !/[ְ-ּׁׂ]/.test(t) && !/־|\./.test(t)) out.push('NO NEKUDOS ' + t);
  });
  const d = document.documentElement, m = document.querySelector('main') as HTMLElement | null;
  if (d.scrollHeight > ih + 1) out.push('PAGE SCROLLS ' + d.scrollHeight + ' > ' + ih);
  if (d.scrollWidth > iw + 1) out.push('PAGE SCROLLS SIDEWAYS');
  if (m && m.scrollHeight > m.clientHeight + 1) out.push('MAIN SCROLLS ' + m.scrollHeight + ' > ' + m.clientHeight);
  const tabs = document.querySelector('.tabs') as HTMLElement | null; if (tabs && tabs.scrollWidth > tabs.clientWidth + 1) out.push('TABS CUT OFF');
  return Array.from(new Set(out));
});

