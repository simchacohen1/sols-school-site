import { test, expect, type Page } from '@playwright/test';
import { loadCredentials } from './staging-common';
import { A1, A2, A3, buzzCall, dbOp, Show } from './gameshow-common';

// Multiple choice: only the question shows until someone buzzes in (boys AND teacher board). Then all see the choices,
// only the boy who buzzed (or his helper) can tap. Read aloud: question first, choices after the buzz. A steal shows them too.
// Needs 3 boys (students=3).
const SITE = String(process.env.FTT_GSCHOICE_PREVIEW || '').replace(/\/$/, '');
const CLASS = process.env.FTT_GSCHOICE_CLASS || '';
const ENABLED = !!SITE && !!loadCredentials() && /^TEST-[A-Z0-9-]+$/.test(CLASS) && !['TEST-ALEF', 'TEST-BEIS'].includes(CLASS);
const Q = [
  { q: 'How many malochim came to Avrohom?', ans: 'Three', choices: ['Two', 'One', 'Three', 'Four'], correctIndex: 2 },
  { q: 'Who lived in Sedom?', ans: 'Lot', choices: ['Eliezer', 'Lot', 'Lavan', 'Eisav'], correctIndex: 1 },
];
const COLORS = ['Red', 'Blue', 'Green', 'Yellow'];

(ENABLED ? test : test.skip)('Game Show: choices appear only after a buzz, on every screen', async ({ browser }) => {
  test.setTimeout(8 * 60 * 1000);
  const show = new Show(browser, CLASS, SITE);
  try {
    await show.open(Q, { multipleChoice: true, readChoices: true });
    const t = show.teacher;
    const boys = await Promise.all([show.boy(A1), show.boy(A2), show.boy(A3)]);
    const [b1, b2, b3] = boys;
    const board = t.locator('#teacherColorChoices');
    const choices = (p: Page) => p.locator('#choiceButtons button');
    const hiddenEverywhere = async (q: typeof Q[0]) => {
      await expect(board).toBeHidden();
      for (const p of boys) { await expect(p.locator('#qtext')).toHaveText(q.q); await expect(choices(p)).toHaveCount(0); }
      for (const p of [t, ...boys]) for (const [i, c] of q.choices.entries()) await expect(p.getByText(`${COLORS[i]}: ${c}`)).toHaveCount(0);
    };
    const shownEverywhere = async (q: typeof Q[0], canTap: Page | null) => {
      const want = q.choices.map((c, i) => `${COLORS[i]}: ${c}`);
      await expect(board.locator('div')).toHaveText(want);
      await expect(board).toBeVisible();
      for (const p of boys) {
        await expect(choices(p)).toHaveText(want);
        for (let i = 0; i < want.length; i++) await (p === canTap ? expect(choices(p).nth(i)).toBeEnabled() : expect(choices(p).nth(i)).toBeDisabled());
        for (let i = 0; i < want.length; i++) await expect(choices(p).nth(i), 'every choice is on screen without scrolling').toBeInViewport({ ratio: 1 });
        expect(await p.evaluate(() => document.documentElement.scrollHeight - innerHeight), 'boy page fits one screen').toBeLessThanOrEqual(1);
      }
    };
    const spoken = () => t.evaluate(() => (window as any).__spoken as string[]);
    const finishReading = () => t.evaluate(() => (window as any).__finish?.());

    // ---- round 1: every boy for himself ----
    // Printed so a failure here can be explained: what the live game says and which code the page runs.
    console.log('BEFORE START', JSON.stringify({ live: await dbOp(t, 'get', show.live), page: await t.evaluate(() => {
      const w = window as any, b = document.getElementById('teacherColorChoices')!;
      return { hidden: b.hidden, boards: document.querySelectorAll('#teacherColorChoices').length, cells: b.children.length, newCode: typeof w.GameShowTeamModeLogic?.choicesOpen, scripts: [...document.scripts].map(x => x.src).filter(x => /game-show\//.test(x)) };
    }) }));
    await expect(board).toBeHidden();
    await t.locator('#startGameShowBtn').click();
    await expect.poll(async () => (await spoken()).length, { timeout: 20000 }).toBe(1);
    expect((await spoken())[0]).toContain(Q[0].q);
    expect((await spoken())[0]).not.toMatch(/Red|Blue|Green|Yellow/);
    await expect(b1.locator('#countdown')).toHaveText('Listen to the question…');
    await hiddenEverywhere(Q[0]);
    await finishReading();
    await expect(b1.locator('#countdown')).toHaveText('');
    await b1.waitForTimeout(600);
    await hiddenEverywhere(Q[0]);
    await show.shot(t, 'choices-1-before-buzz-teacher'); await show.shot(b1, 'choices-1-before-buzz-boy');

    await b1.locator('#buzzBtn').click();
    await expect(t.locator('#buzzedName')).toHaveText(A1, { timeout: 20000 });
    await shownEverywhere(Q[0], b1);
    await expect.poll(async () => (await spoken()).length).toBe(2);
    expect((await spoken())[1]).toMatch(/Red: Two.*Blue: One.*Green: Three.*Yellow: Four/);
    await show.shot(t, 'choices-2-after-buzz-teacher'); await show.shot(b1, 'choices-2-after-buzz-boy-who-buzzed'); await show.shot(b2, 'choices-2-after-buzz-other-boy');
    for (const i of [0, 1, 2, 3]) await expect(board.locator('div').nth(i)).toBeInViewport({ ratio: 1 });

    // Clearing the buzzer hides them again.
    await t.getByRole('button', { name: 'Clear buzzer' }).click();
    await hiddenEverywhere(Q[0]);

    // The tap counts: +10 for the right answer. A boy whose turn it is not is refused by the server.
    await b1.locator('#buzzBtn').click();
    await expect(t.locator('#buzzedName')).toHaveText(A1, { timeout: 20000 });
    const r1 = await dbOp(t, 'get', show.live);
    expect(await buzzCall(b2, { action: 'answer', choice: 2, qIndex: 0, roundToken: r1.roundToken }), 'not his turn').toBe(409);
    await choices(b1).nth(2).click();
    await expect(b1.locator('#answerFeedback')).toContainText('Correct!', { timeout: 20000 });
    await expect(b1.locator('#myScore')).toHaveText('10');
    await expect(t.locator('#answer')).toHaveText('Three');
    await show.shot(b1, 'choices-3-answer-saved-boy'); await show.shot(t, 'choices-3-answer-saved-teacher');

    // ---- round 2: teams. A = A1 + A3, B = A2 ----
    await dbOp(t, 'update', show.live, { teamMode: true, readChoices: false });
    await expect(t.locator('#teamModeToggle')).toBeChecked();
    await t.getByRole('button', { name: 'Next ▶' }).click();
    await hiddenEverywhere(Q[1]);
    await expect(b1.locator('#myTeamLabel')).toContainText('Team A');
    const contestants = (await dbOp(t, 'get', show.live)).contestants;
    const inA = contestants.A === A1 ? b1 : b3, mateA = inA === b1 ? b3 : b1, mateName = inA === b1 ? A3 : A1;
    await inA.waitForTimeout(600);
    await inA.locator('#buzzBtn').click();
    await expect(t.locator('#buzzedName')).toHaveText(contestants.A, { timeout: 20000 });
    await shownEverywhere(Q[1], inA);
    // He asks his teammate; then only the teammate can answer.
    await inA.locator('#helperSelect').selectOption(mateName);
    await inA.locator('#askHelperBtn').click();
    await expect(choices(mateA).first()).toBeEnabled({ timeout: 20000 });
    await shownEverywhere(Q[1], mateA);
    await show.shot(mateA, 'choices-4-helper-can-answer');
    // A wrong answer opens the steal by itself.
    await choices(mateA).nth(0).click();
    await expect.poll(async () => (await dbOp(t, 'get', show.live)).stealTeam, { timeout: 20000 }).toBe('B');
    expect((await dbOp(t, 'get', show.live)).teamScores.A).toBe(-5);
    await shownEverywhere(Q[1], null);
    await show.shot(b2, 'choices-5-steal-open-other-team');
    await b2.locator('#buzzBtn').click();
    await expect(t.locator('#buzzedName')).toHaveText(A2, { timeout: 20000 });
    await shownEverywhere(Q[1], b2);
    await show.shot(b2, 'choices-6-steal-buzzed'); await show.shot(t, 'choices-6-steal-teacher');
    await choices(b2).nth(1).click();
    await expect(b2.locator('#answerFeedback')).toContainText('Correct!', { timeout: 20000 });
    expect((await dbOp(t, 'get', show.live)).teamScores).toEqual({ A: -5, B: 10 });
    await show.shot(t, 'choices-7-steal-won-teacher');
  } finally { await show.close(); }
});
