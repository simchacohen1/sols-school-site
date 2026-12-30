import { expect, type Page } from '@playwright/test';

// The Hebrew Tiles window on the teacher's page: 1. Pesukim → 2. Activity → 3. Destination, with the live preview beside every step.
// One place that knows its buttons, for all the whiteboard tests.
export type Activity = 'text' | 'meaning' | 'shoresh';
export type Destination = 'mine' | 'students' | 'list';
const ACTIVITY = { text: 'Show Text', meaning: 'Match the Meaning', shoresh: 'Find the Shoresh' };
const DESTINATION = { mine: 'My Whiteboard', students: 'Student Whiteboards', list: 'Add to Board List' };

// The board, with its answers, that the teacher's page made with exactly these words and boxes, in this order (the test notes what is made
// in window.__made). So it is always the very board that was seen in the preview, or that a boy got.
export type Faces = { words: string[]; boxes: string[] };
export const facesOf = (act: any): Faces => ({ words: act.tiles.map((x: any) => x.text), boxes: act.boxes.map((x: any) => x.label) });
export async function madeWith(t: Page, faces: Faces) {
  const made = await t.evaluate(want => (window as any).__made.filter((m: any) => m.activity && JSON.stringify({ words: m.activity.tiles.map((x: any) => x.text), boxes: m.activity.boxes.map((x: any) => x.label) }) === want).at(-1), JSON.stringify({ words: faces.words, boxes: faces.boxes }));
  expect(made, 'the teacher’s page made this very board').toBeTruthy(); return made;
}

// trop: the window shows trop by itself. Most tests read the plain words, so picking pesukim here takes the ✓ off Show trop, as a teacher
// can; trop:true leaves the window as it is.
export function tilesWindow(t: Page, { trop = false } = {}) {
  const dialog = t.getByRole('dialog', { name: 'Hebrew word tiles' }), picker = dialog.locator('.boards-tiles-pick');
  const nums = picker.getByRole('group', { name: 'Posuk', exact: true }), next = picker.locator('.ht-next'), side = picker.locator('.ht-right');
  const step = (n: number) => picker.locator('.ht-steps li').nth(n - 1).locator('button');
  const w = {
    showNekudos: side.getByLabel('Show nekudos', { exact: true }), showTrop: side.getByLabel('Show trop', { exact: true }),
    dialog, picker, nums, next, side, chips: picker.locator('.boards-src-chip'), editor: picker.locator('.boards-tiles-editor'), shelf: dialog.locator('.ht-shelf'),
    words: picker.locator('.ht-row.he li'), boxes: picker.locator('.ht-row:not(.he) li'), tabs: picker.locator('.ht-tabs button'), count: picker.locator('.ht-count'),
    async open() { if (!await dialog.isVisible()) await t.getByRole('button', { name: /Hebrew tiles/ }).click(); await expect(dialog).toBeVisible(); },
    // Back to step 1, on the pesukim of this perek of Bereishis.
    async perek(perek: number) {
      await expect(dialog).toBeVisible();
      if (await step(1).isEnabled().catch(() => false)) await step(1).click();
      const book = picker.getByRole('group', { name: 'Chumash' }).getByRole('button', { name: 'בראשית', exact: true }), field = picker.locator('.ht-field'), one = picker.getByRole('group', { name: 'Perek' }).getByLabel('Perek ' + perek, { exact: true });
      await expect(book.or(one).or(nums).first()).toBeVisible({ timeout: 30000 });
      if (await nums.isVisible()) { const now = await field.innerText(); if ((await t.evaluate(p => (window as any).ChazaraCycle.hebNum(p), perek)) === now.split('פרק ')[1]?.trim()) return; await field.click(); }
      if (await book.isVisible()) await book.click();
      await one.click(); await expect(nums).toBeVisible({ timeout: 30000 });
    },
    // Exactly these pesukim, in the perek that is open.
    async tap(...want: number[]) {
      if (await step(1).isEnabled().catch(() => false)) await step(1).click();
      await expect(nums).toBeVisible({ timeout: 30000 });
      const clear = picker.getByRole('button', { name: 'Clear', exact: true }); if (await clear.isEnabled()) await clear.click();
      for (const n of want) await nums.getByLabel('Posuk ' + n, { exact: true }).click();
      if (!trop && want.length && await w.showTrop.isVisible() && await w.showTrop.isChecked()) await w.showTrop.click();
    },
    async activity(kind: Activity) {
      if (!await picker.getByRole('radiogroup', { name: 'Activity' }).isVisible()) { if (await step(2).isEnabled().catch(() => false)) await step(2).click(); else await next.click(); }
      await picker.getByRole('radio', { name: ACTIVITY[kind], exact: true }).check(); await expect(next).toBeEnabled({ timeout: 30000 });
    },
    async boards(how: 'together' | 'each') { await picker.getByLabel('How many boards').selectOption(how); },
    // Step 3, with this place chosen. Nothing has happened yet.
    async to(where: Destination) {
      if (!await picker.getByRole('radiogroup', { name: 'Where should it go?' }).isVisible()) await next.click();
      await picker.getByRole('radio', { name: DESTINATION[where], exact: true }).check();
    },
    // The whole way with one activity, up to and with the last button.
    async make(kind: Activity, where: Destination) { await w.activity(kind); await w.to(where); await next.click(); },
    async check(kind: 'meaning' | 'shoresh') { await w.activityOnly(kind); await picker.getByRole('button', { name: /Check words/ }).click(); await expect(w.editor).toBeVisible(); const all = w.editor.getByRole('button', { name: /Show all \d+ words/ }); if (await all.count()) await all.click(); },
    async activityOnly(kind: Activity) { if (!await picker.getByRole('radiogroup', { name: 'Activity' }).isVisible()) await next.click(); await picker.getByRole('radio', { name: ACTIVITY[kind], exact: true }).check(); },
    async keepWords() { await picker.getByRole('button', { name: 'Use these words' }).click(); },
    async preview(): Promise<Faces> { await expect(w.words.first()).toBeVisible(); return { words: await w.words.allInnerTexts(), boxes: await w.boxes.allInnerTexts() }; },
    async back() { await picker.locator('.ht-back').click(); },
    async tryIt() { await picker.getByRole('button', { name: /Try it/ }).click(); },
    async list() { await w.shelf.click(); await expect(picker.getByRole('heading', { name: 'Board List' })).toBeVisible(); },
    // The window fills the screen, nothing scrolls it, and no two things in it touch.
    async clean() {
      return dialog.locator('.boards-tiles-panel').evaluate(e => {
        const r = e.getBoundingClientRect(), bad: string[] = [], own = '.ht-tiles,.ht-pick,.ht-list,.boards-src-text,.boards-tiles-words,.ht-tabs';
        if (e.scrollHeight > e.clientHeight + 1) bad.push('scrolls ' + e.scrollHeight + '>' + e.clientHeight);
        if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) bad.push('off screen');
        for (let x = r.left + 12; x < r.right - 12; x += 40) for (let y = r.top + 12; y < r.bottom - 12; y += 20) { const hit = document.elementFromPoint(x, y); if (!hit || !e.contains(hit)) bad.push(`${x},${y} ${(hit as HTMLElement)?.className || hit?.tagName}`); }
        // On a very short screen many tiles may scroll, in their own box only.
        for (const q of innerHeight < 700 ? ['.ht-left', '.ht-right'] : ['.ht-left', '.ht-right', '.ht-tiles']) for (const x of e.querySelectorAll(q)) if (x.getClientRects().length && x.scrollHeight > x.clientHeight + 1) bad.push(q + ' scrolls ' + x.scrollHeight + '>' + x.clientHeight);
        const seen = [...e.querySelectorAll('button,select,input,canvas,h2,h3,.ht-sum,.ht-count,.ht-only,.ht-where,.ht-row li,.ht-hint')].filter(x => x.getClientRects().length).map(x => ({ x, t: (x.getAttribute('aria-label') || x.textContent || '').slice(0, 30), b: x.getBoundingClientRect() }));
        for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) {
          const a = seen[i], c = seen[j]; if (a.x.contains(c.x) || c.x.contains(a.x) || a.x.closest(own) !== c.x.closest(own)) continue;
          if (a.b.left < c.b.right - 1 && c.b.left < a.b.right - 1 && a.b.top < c.b.bottom - 1 && c.b.top < a.b.bottom - 1) bad.push(a.t + ' / ' + c.t);
        }
        return bad;
      });
    },
  };
  return w;
}
