import { test, expect, type Page } from '@playwright/test';
import { loadCredentials } from './staging-common';
import { A1, A2, buzzCall, dbOp, Show, W } from './gameshow-common';

// Bug reports, 22 Dec 2026: the teacher opened Game Show on "What's open, when", but the class never had the older class tool switch,
// so the server refused the boys' questions and buzzes. A teacher and two boys in such a class: they get the questions, buzz and answer.
// Closed on "What's open, when", or with the new lock off, the server still refuses.
// The new lock is switched on ONLY for this run's own fictional class. Run on GitHub (Staging browser tests).
const SITE = String(process.env.FTT_GSLOCK_PREVIEW || '').replace(/\/$/, '');
const CLASS = process.env.FTT_GSLOCK_CLASS || '';
const TOKEN = String(process.env.ACCESS_TOKEN || '');
const ENABLED = !!SITE && !!TOKEN && !!loadCredentials() && /^TEST-[A-Z0-9-]+$/.test(CLASS) && !['TEST-ALEF', 'TEST-BEIS'].includes(CLASS);
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const SWITCH = `${W}/oneLockSwitch/testClasses/${CLASS}`, REC = `${W}/oneLock/${CLASS}`;
const SCHED = `multiplayerCenter/workspaces/b3-2026/classes/${CLASS}/schedule`, GRANT = `${W}/classes/${CLASS}/toolGrants/game-show`;
const rest = (p: string, method: string, v?: unknown) => fetch(`${DB}/${p}.json?access_token=${encodeURIComponent(TOKEN)}`, { method, ...(v === undefined ? {} : { body: JSON.stringify(v) }) });
const put = async (p: string, v: unknown) => expect((await rest(p, 'PUT', v)).ok, 'saved ' + p.split('/').pop()).toBe(true);
const clear = async () => { for (const p of [SWITCH, REC, SCHED]) await rest(p, 'DELETE'); };
const setGameShow = (on: boolean) => put(REC, { now: { n1: { who: 'class', items: { 'game-show': on }, at: Date.now(), until: Date.now() + 40 * 60000, by: 'Rabbi Test' } }, changed: { at: Date.now(), by: 'Rabbi Test' } });
// A class time running now, so only this class decides for a boy who is also in another test class.
const meetsNow = async () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  const now = Number(p.hour) * 60 + Number(p.minute), hhmm = (m: number) => { m = Math.max(0, Math.min(1439, m)); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  await put(SCHED, { days: { [String(p.weekday).toLowerCase().slice(0, 3)]: { a: { start: hhmm(now - 10), end: hhmm(now + 40) } } } });
};
const questionsCall = (page: Page) => page.evaluate(async () => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/gameShowStudentQuestions', { headers: { Authorization: 'Bearer ' + token } });
  const j = await r.json(); return { status: r.status, questions: (j.questions || []).length };
});
// What the one lock answers this boy, and which of his classes have a class time today (fictional test classes).
const lockSays = async (page: Page) => {
  const r = await page.evaluate(async () => {
    const u = (window as any).firebase.auth().currentUser, claims = (await u.getIdTokenResult()).claims;
    const x = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/oneLockStatus', { method: 'POST', headers: { Authorization: 'Bearer ' + await u.getIdToken(), 'content-type': 'application/json' }, body: '{}' });
    return { classId: claims.b3ClassId, status: x.status, ...(await x.json().catch(() => ({}))) };
  });
  const times: Record<string, unknown> = {};
  for (const c of r.classIds || []) times[c] = (await (await rest(`multiplayerCenter/workspaces/b3-2026/classes/${c}/schedule/days`, 'GET')).json());
  return { classId: r.classId, status: r.status, on: r.on, open: (r.open || []).includes('game-show'), openItems: (r.open || []).length, times };
};
const Q = [{ q: 'Who lived in Sedom?', ans: 'Lot', choices: ['Eliezer', 'Lot', 'Lavan', 'Eisav'], correctIndex: 1 }];

(ENABLED ? test : test.skip)('Game Show opened on "What\'s open, when" works in a class without the older class switch', async ({ browser }) => {
  test.setTimeout(8 * 60 * 1000);
  const show = new Show(browser, CLASS, SITE);
  try {
    await clear();
    await show.open(Q, { multipleChoice: true });
    // Like B6 ET 2 Morning: no older switch, the new lock on, Game Show opened by the teacher.
    await dbOp(show.owner, 'remove', GRANT);
    expect(await dbOp(show.owner, 'get', GRANT)).toBeNull();
    await meetsNow(); await setGameShow(true); await put(SWITCH, true);
    const t = show.teacher;
    const [b1, b2] = [await show.boy(A1), await show.boy(A2)];
    // The lock itself must say open first, so a refusal below can only come from the Game Show server functions.
    for (const b of [b1, b2]) {
      const say = await lockSays(b);
      console.log('LOCK', JSON.stringify(say));
      expect(say.open, 'the lock says Game Show is open for him').toBe(true);
    }
    for (const b of [b1, b2]) expect(await questionsCall(b), 'the server gives him the questions').toEqual({ status: 200, questions: 1 });

    await t.locator('#startGameShowBtn').click();
    for (const b of [b1, b2]) await expect(b.locator('#qtext')).toHaveText(Q[0].q, { timeout: 20000 });
    await b1.waitForTimeout(600);
    await show.shot(b1, 'gslock-1-question-boy');
    await b1.locator('#buzzBtn').click();
    await expect(t.locator('#buzzedName')).toHaveText(A1, { timeout: 20000 });
    await show.shot(t, 'gslock-2-buzz-reached-teacher');
    await b1.locator('#choiceButtons button').nth(1).click();
    await expect(b1.locator('#answerFeedback')).toContainText('Correct!', { timeout: 20000 });
    await expect(b1.locator('#myScore')).toHaveText('10');
    await show.shot(b1, 'gslock-3-answer-saved-boy');

    // Closed by the teacher: his page closes and the server refuses, also when it is asked directly.
    await setGameShow(false);
    await expect.poll(async () => (await questionsCall(b2)).status, { timeout: 30000 }).toBe(403);
    expect(await buzzCall(b2, { action: 'buzz' })).toBe(403);
    await expect(b2.getByText(/closed right now|Locked by your teacher/i).first()).toBeVisible({ timeout: 90000 });
    await show.shot(b2, 'gslock-4-closed-by-teacher-boy');
    // The new lock off: the older class switch decides, as before.
    await setGameShow(true); await rest(SWITCH, 'DELETE');
    await expect.poll(async () => (await questionsCall(b2)).status, { timeout: 30000 }).toBe(403);
  } finally { await clear(); await show.close(); }
});
