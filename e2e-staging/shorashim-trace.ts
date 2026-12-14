import type { Page } from '@playwright/test';

/* trace the ksav letters the way a boy must: each stroke from its number, along its guide, in order (the dots are only shown) */
export async function traceIt(p: Page) {
  const ok = await p.waitForFunction(() => !!(window as any).__shorashimTrace && (window as any).__shorashimTrace.plan, null, { timeout: 4000 }).then(() => true, () => false);   // the card may already be gone (it moves on by itself)
  if (!ok) return;
  const strokes: { x: number; y: number }[][] = await p.evaluate(() => {
    const t = (window as any).__shorashimTrace, ink = document.getElementById('trInk') as HTMLCanvasElement | null;
    if (!t || !t.plan || !ink || (t.finished && t.finished())) return [];   // the card finished or moved on between the two checks
    const r = ink.getBoundingClientRect();
    return t.plan().flat().map((s: any[]) => s.map(q => ({ x: r.left + q.x * r.width / t.width, y: r.top + q.y * r.height / t.height })));
  });
  for (const s of strokes) {
    if (!(await p.locator('#trInk').count())) return;
    await p.mouse.move(s[0].x, s[0].y); await p.mouse.down(); for (const q of s) await p.mouse.move(q.x, q.y, { steps: 3 }); await p.mouse.up();
  }
}
