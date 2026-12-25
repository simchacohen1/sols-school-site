import type { Page } from '@playwright/test';

// The words of the page that lie under ← Back or 🏠 Home (a fixed side menu's logo, for example). Empty = nothing.
export const underBackHome = (page: Page): Promise<string[]> => page.evaluate(() => {
  const nav = document.getElementById('b3BackNav'); if (!nav) return [];
  const buttons = Array.from(nav.children).map(n => n.getBoundingClientRect()), found: string[] = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const host = n.parentElement; if (!host || !n.nodeValue!.trim() || nav.contains(host) || host.closest('script,style,noscript,template,option')) continue;
    if (!host.checkVisibility({ opacityProperty: true, visibilityProperty: true } as any)) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    for (const r of Array.from(range.getClientRects())) if (r.width > 1 && buttons.some(b => Math.min(b.right, r.right) - Math.max(b.left, r.left) > 2 && Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top) > 2)) { found.push(n.nodeValue!.trim().slice(0, 40)); break; }
  }
  return found;
});
