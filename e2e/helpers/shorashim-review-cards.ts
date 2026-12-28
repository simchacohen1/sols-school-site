import type { Browser, BrowserContext } from '@playwright/test';

/* Continue Learning opens the day's review cards first (owner 2026-12-26, phase 2). Tests about the rounds, games and Quick review start as a boy who
   already did today's review; the cards have their own tests (shorashim-cards, shorashim-race-cards). Nothing in the page knows about this: it only
   reads "today's review is finished" from this computer's storage, the way it would be after a real review. */
export const reviewDone = () => {
  const real = Storage.prototype.getItem;
  Storage.prototype.getItem = function (k: string) {
    const v = real.call(this, k); if (v !== null || !String(k).startsWith('shorashimCards:')) return v;
    const S = (window as any).ShorashimStore; return S ? JSON.stringify({ day: S.schoolDay(), queue: [], done: [], seen: [], again: [], tries: {}, checks: 0 }) : v;
  };
};
const wrapped = new WeakSet<Browser>();
/* test.beforeEach(({ browser }) => reviewCardsDone(browser)): every window this test opens has today's review done */
export function reviewCardsDone(browser: Browser) {
  if (wrapped.has(browser)) return; wrapped.add(browser);
  const open = browser.newContext.bind(browser);
  browser.newContext = async (o?: any): Promise<BrowserContext> => { const c = await open(o); await c.addInitScript(reviewDone); return c; };
}
