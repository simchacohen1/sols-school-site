import { test, expect } from '@playwright/test';
import { loadCredentials } from './staging-common';
import { A1, A2, buzzCall, dbOp, Show } from './gameshow-common';

// The boy who pressed first wins even when his buzz reaches the server second.
const SITE = String(process.env.FTT_GSFAIR_PREVIEW || '').replace(/\/$/, '');
const CLASS = process.env.FTT_GSFAIR_CLASS || '';
const ENABLED = !!SITE && !!loadCredentials() && /^TEST-[A-Z0-9-]+$/.test(CLASS) && !['TEST-ALEF', 'TEST-BEIS'].includes(CLASS);
const Q = Array.from({ length: 14 }, (_, i) => i + 1).map(n => ({ q: `Fair question ${n}?`, ans: 'x' }));

// A wrong winner now and then is exactly the bug, so a retry must not hide it.
test.describe.configure({ retries: 0 });

(ENABLED ? test : test.skip)('Game Show: the earliest press wins, made-up times are refused', async ({ browser }) => {
  test.setTimeout(8 * 60 * 1000);
  const show = new Show(browser, CLASS, SITE);
  try {
    await show.open(Q, {});
    const t = show.teacher;
    const [fast, slow] = await Promise.all([show.boy(A1), show.boy(A2)]);
    const live = () => dbOp(t, 'get', show.live);
    const next = async (n: number) => {
      await t.getByRole('button', { name: 'Next ▶' }).click();
      for (const p of [fast, slow]) await expect(p.locator('#qtext')).toHaveText(Q[n].q);
      await expect.poll(async () => (await live()).buzzedBy ?? null).toBeNull();
      await fast.waitForTimeout(700);
    };
    await t.locator('#startGameShowBtn').click();
    await expect.poll(async () => (await live()).roundActive).toBe(true);
    await fast.waitForTimeout(500);

    // Refused: before the buzzer opened, in the future, not a time.
    const open = (await live()).buzzUnlockAt;
    expect(await buzzCall(fast, { action: 'buzz', pressedAt: open - 1000 }), 'before it opened').toBe(409);
    expect(await buzzCall(fast, { action: 'buzz', pressedAt: Date.now() + 60000 }), 'in the future').toBe(409);
    expect(await buzzCall(fast, { action: 'buzz', pressedAt: 'now' }), 'not a time').toBe(409);
    expect((await live()).buzzedBy ?? null).toBeNull();
    await buzzCall(slow, { action: 'buzz', pressedAt: open - 1000 }); // warms this boy's connection too

    // What the teacher's screen saw, and when, to explain a wrong winner.
    await t.evaluate('window.__seen = []; gameRef.on("value", s => { const v = s.val() || {}; window.__seen.push({ t: Date.now(), pool: v.buzzPool || null, by: v.buzzedBy || null }); })');

    // The slow boy's buzz is held back on its way to the server.
    const sent: Record<string, { at: number; pressedAt: number }> = {};
    const lag = 200;
    const hold = (p: typeof slow, who: string, ms: number) => p.route('**/gameShowStudentAction', async r => {
      if (r.request().method() === 'POST') { if (ms) await new Promise(d => setTimeout(d, ms)); sent[who] = { at: Date.now(), pressedAt: r.request().postDataJSON().pressedAt }; }
      await r.continue();
    });
    await hold(slow, 'slow', lag); await hold(fast, 'fast', 0);
    const wrong: string[] = [];
    const race = async (name: string) => {
      delete sent.slow; delete sent.fast;
      const press = 'document.getElementById("buzzBtn").click(); ({ t: Date.now(), offset: serverOffset })';
      const first = await slow.evaluate(press) as { t: number; offset: number };
      // A real head start. Presses a few milliseconds apart are a tie: the pages' clocks are not that exact.
      await fast.waitForTimeout(50);
      const second = await fast.evaluate(press) as { t: number; offset: number };
      expect(second.t, 'the slow boy really pressed first').toBeGreaterThan(first.t);
      await expect.poll(async () => (await live()).buzzedBy ?? null, { timeout: 20000 }).not.toBeNull();
      const winner = (await live()).buzzedBy;
      await expect.poll(() => !!sent.slow && !!sent.fast).toBe(true);
      const seen = (await t.evaluate('window.__seen.splice(0)') as { t: number; pool: any; by: string | null }[]).filter(x => x.t >= first.t).map(x => ({ ...x, t: x.t - first.t }));
      console.log('RACE', JSON.stringify({ name, winner, realGap: second.t - first.t, clockDifference: second.offset - first.offset, sentGap: sent.fast.pressedAt - sent.slow.pressedAt, slowLeft: sent.slow.at - first.t, fastLeft: sent.fast.at - first.t, seen }));
      expect(sent.slow.at, name + ': his buzz left last').toBeGreaterThan(sent.fast.at);
      const names = seen.map(x => x.by), at = names.findIndex(Boolean);
      if (at >= 0) expect(names.slice(at).every(x => x === winner), name + ': the winner is shown once and stays').toBe(true);
      if (winner !== A2) { wrong.push(name); return; }
      await expect(slow.locator('#status')).toContainText("You're first!");
      await expect(fast.locator('#status')).toContainText(A2 + ' buzzed in first.');
    };
    let n = 1;
    // A fresh page measures the server clock again, so the races do not all rest on one lucky reading.
    const freshClock = async (i: number) => { if (i % 2) return; await slow.reload({ waitUntil: 'domcontentloaded' }); await expect(slow.locator('#qtext')).toContainText('question', { timeout: 60000 }); };
    await next(n++); await race('plain 1');
    await show.shot(slow, 'fair-1-slow-boy-pressed-first-wins'); await show.shot(fast, 'fair-1-fast-boy-pressed-second'); await show.shot(t, 'fair-1-teacher');
    for (let i = 2; i <= 6; i++) { await freshClock(i); await next(n++); await race('plain ' + i); }

    // Same races with "Randomize the winner" on: the teacher screen picks, by press time.
    await dbOp(t, 'update', show.live, { revealDelayOn: true, revealDelaySeconds: 0.1, preferUnanswered: false });
    await expect(t.locator('#revealDelayToggle')).toBeChecked();
    for (let i = 1; i <= 6; i++) { await freshClock(i); await next(n++); await race('teacher-picked ' + i); }
    expect(wrong, 'races the wrong boy won').toEqual([]);

    // A lone buzz still wins, and quickly.
    await dbOp(t, 'update', show.live, { revealDelayOn: false });
    await expect(t.locator('#revealDelayToggle')).not.toBeChecked();
    await next(n++);
    await fast.locator('#buzzBtn').click();
    await expect(t.locator('#buzzedName')).toHaveText(A1, { timeout: 5000 });
  } finally { await show.close(); }
});
