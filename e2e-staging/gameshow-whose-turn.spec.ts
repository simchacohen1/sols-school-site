import { test, expect } from '@playwright/test';
import { loadCredentials } from './staging-common';
import { A1, A2, A3, dbOp, Show } from './gameshow-common';

// Team mode (owner 2026-12-23, from the class transcripts): every boy sees his team, who is up and when his own turn comes; a boy who cannot buzz is told
// why; a right answer gives the team 10, and the teacher's button never adds another 10 without asking. Needs 3 boys (students=3).
const SITE = String(process.env.FTT_GSTURN_PREVIEW || '').replace(/\/$/, '');
const CLASS = process.env.FTT_GSTURN_CLASS || '';
const ENABLED = !!SITE && !!loadCredentials() && /^TEST-[A-Z0-9-]+$/.test(CLASS) && !['TEST-ALEF', 'TEST-BEIS'].includes(CLASS);
const Q = [1, 2, 3].map(n => ({ q: `Question number ${n}: who lived in Sedom?`, ans: 'Lot', choices: ['Eliezer', 'Lot', 'Lavan', 'Eisav'], correctIndex: 1 }));

(ENABLED ? test : test.skip)('Game Show team mode: whose turn it is, and 10 points once', async ({ browser }) => {
  test.setTimeout(8 * 60 * 1000);
  const show = new Show(browser, CLASS, SITE);
  try {
    await show.open(Q, { multipleChoice: true, teamMode: true, readChoices: false });
    const t = show.teacher, boys: Record<string, any> = {};
    for (const n of [A1, A2, A3]) boys[n] = await show.boy(n);
    await expect(t.locator('#teamModeToggle')).toBeChecked(); await expect(t.locator('.score-btn')).toHaveText(['+10', '−5']);
    // Team A = A1 and A3, Team B = A2
    for (const [n, team] of [[A1, 'A'], [A2, 'B'], [A3, 'A']]) await expect(boys[n].locator('#turnLine')).toContainText(`You are on Team ${team}.`, { timeout: 20000 });
    const live = () => dbOp(t, 'get', show.live);
    const fits = async (when: string) => { for (const n of [A1, A2, A3]) for (const size of [{ width: 1024, height: 768 }, { width: 1280, height: 720 }, { width: 1366, height: 768 }]) {
      const p = boys[n]; await p.setViewportSize(size); await p.waitForTimeout(150);
      const bad = await p.evaluate(() => {
        const seen = Array.from(document.querySelectorAll('#qnum, #qtext, #turnLine, .buzz-wrap, #countdown, #choiceButtons button, #answerFeedback')).filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && !!e.textContent!.trim(); }), hits: string[] = [];
        seen.forEach((a, i) => seen.slice(i + 1).forEach(b => { const x = a.getBoundingClientRect(), y = b.getBoundingClientRect(); if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1) hits.push((a.id || a.className) + ' / ' + (b.id || b.className)); }));
        return { hits, down: Math.max(0, document.documentElement.scrollHeight - innerHeight - 1) };
      });
      expect(bad, `${when}, ${n}, ${size.width}`).toEqual({ hits: [], down: 0 });
    } };

    await t.locator('#startGameShowBtn').click();
    await expect.poll(async () => (await live()).roundActive, { timeout: 20000 }).toBe(true);
    const c = (await live()).contestants, waiting = [A1, A2, A3].find(n => n !== c.A && n !== c.B)!;
    await expect(boys[c.A].locator('#turnLine')).toHaveText(`Your turn! You are on Team A. You play against ${c.B}.`); await expect(boys[c.B].locator('#turnLine')).toContainText('Your turn!');
    await expect(boys[c.A].locator('#buzzBtn')).not.toHaveClass(/buzz-locked/);
    await expect(boys[waiting].locator('#turnLine')).toHaveText(`You are on Team A. This round: ${c.A} (Team A) vs ${c.B} (Team B).`);
    await expect(boys[waiting].locator('#countdown')).toHaveText(`Only ${c.A} and ${c.B} can buzz now. You are next!`); await expect(boys[waiting].locator('#buzzBtn')).toHaveClass(/buzz-locked/);
    await fits('before the buzz'); await show.shot(boys[c.A], 'turn-1-boy-whose-turn-it-is'); await show.shot(boys[waiting], 'turn-1-boy-who-waits');

    // a miss opens the steal: only the other team's boy, and everyone can read it
    await boys[c.A].waitForTimeout(600); await boys[c.A].locator('#buzzBtn').click(); await expect(t.locator('#buzzedName')).toHaveText(c.A, { timeout: 20000 });
    await boys[c.A].locator('#choiceButtons button').nth(0).click();
    await expect(boys[c.B].locator('#turnLine')).toHaveText('Steal! You are on Team B. It is your turn.', { timeout: 20000 }); await expect(boys[waiting].locator('#turnLine')).toContainText(`Steal: it is ${c.B}'s turn, for Team B.`);
    await fits('steal'); await show.shot(boys[c.B], 'turn-2-steal-your-turn'); await show.shot(boys[waiting], 'turn-2-steal-boy-who-waits');
    await boys[c.B].waitForTimeout(600); await boys[c.B].locator('#buzzBtn').click(); await expect(t.locator('#buzzedName')).toHaveText(c.B, { timeout: 20000 });
    await boys[c.B].locator('#choiceButtons button').nth(1).click(); await expect(boys[c.B].locator('#answerFeedback')).toContainText('Correct!', { timeout: 20000 });
    expect((await live()).teamScores).toEqual({ A: -5, B: 10 });
    await expect(t.locator('#teamModeSummary')).toContainText('Points were added by themselves.'); await fits('after the answer'); await show.shot(t, 'turn-3-teacher-points-already-added');

    // the teacher presses +10 out of habit: he is asked, and No keeps it at 10
    let asked = ''; t.once('dialog', (d: any) => { asked = d.message(); return d.dismiss(); });
    await t.locator('.score-btn').first().click(); await t.waitForTimeout(1500);
    expect(asked).toContain('already added by themselves'); expect((await live()).teamScores, 'not 20').toEqual({ A: -5, B: 10 });
    t.once('dialog', (d: any) => d.accept()); await t.locator('.score-btn').first().click();
    await expect.poll(async () => (await live()).teamScores.B, { timeout: 10000 }).toBe(20);

    // the next round: the boy who was told "You are next!" really is up
    await t.getByRole('button', { name: 'Next ▶' }).click();
    await expect(boys[waiting].locator('#turnLine')).toContainText('Your turn!', { timeout: 20000 }); await show.shot(boys[waiting], 'turn-4-he-is-up-now');
    expect(show.problems.filter(p => /team-modes|player\.html/.test(p))).toEqual([]);
  } finally { await show.close(); }
});
