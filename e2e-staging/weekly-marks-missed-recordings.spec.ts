import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Weekly marks -> Nigri (20 Dec 2026): missed Posuk Practice recordings count as 0, from the site's attendance (Student Rewards),
// and each boy's mark carries a PDF for parents. Runs the REAL page path: the owner opens the page on the staging preview, three
// made-up boys get recordings and attendance written under this run's own unique ids, the page reads them, and the test checks
// the table, the breakdown, the Nigri comment and the PDF. Everything it wrote is deleted at the end (also when it fails).
// Nothing is sent to Nigri: staging has sending switched off, and any request to the Nigri service is blocked here as well.
//   FTT_WMR_PREVIEW = staging preview address, FTT_WMR_CLASS = your own temporary TEST-… class (or the CI run's class)
const SITE = String(process.env.FTT_WMR_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_WMR_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WMR_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_WMR_CLASS must be your own temporary TEST-… class.');
const SHOTS = process.env.FTT_WMR_SHOTS || path.join('staging-results', 'weekly-marks-missed-recordings');
fs.mkdirSync(SHOTS, { recursive: true });
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !CLASS || !owner, 'NOT VERIFIED: set FTT_WMR_PREVIEW, FTT_WMR_CLASS and the fictional staging credentials');
test.setTimeout(5 * 60 * 1000);

const RUN = 'wmr' + Date.now().toString(36);
// Four made-up boys: A and D recorded every day; B was present Wednesday but made no recording; C was absent Wednesday (never counts).
const BOYS = { [RUN + '_a']: 'Testboy Alef', [RUN + '_b']: 'Testboy Beis', [RUN + '_c']: 'Testboy Gimmel', [RUN + '_d']: 'Testboy Daled' };
const WEEK = '2026-12-13';                       // Sun Dec 13 - Sat Dec 19

test('missed recordings count as 0 from attendance, the comment says so, and each boy gets a parents\' PDF', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.route(/nigrisync\.onrender\.com/, route => route.abort());          // never reach Nigri
  // The parsha lookup is mocked (Shabbos 19 Dec 2026 is Vayigash), as the calendar site answers.
  let parsha: string | null = 'Parshas Vayigash', asked = 0;
  await ctx.route('https://www.hebcal.com/**', r => { asked++; return parsha === null ? r.abort() : r.fulfill({ json: { items: parsha ? [{ category: 'parashat', title: parsha, date: '2026-12-19' }] : [] } }); });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  page.on('pageerror', e => console.log('PAGE-JS-ERROR', String(e).slice(0, 300)));
  let seeded = false;
  try {
    await page.addInitScript(() => { (window as any).__WEEKLY_NIGRI_TEST__ = {}; });
    await signInAdult(page, owner!, SITE);
    await page.goto(SITE + '/sync-to-nigri/weekly-marks.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#wpnBox button[data-week]', { timeout: 60000 });

    // Seed this run's boys: recordings (Posuk Practice) and attendance (Student Rewards), under ids no one else uses.
    seeded = true;
    await page.evaluate(async ({ boys, cls }) => {
      const C = (window as any).WeeklyPracticeMarks, db = (window as any).firebase.database();
      const at = (day: string, h: number) => C.nyMidnightMs(day) + h * 3600000, rid = (b: string) => b + '_sr';
      const ids = Object.keys(boys), [a, b, c, d] = ids, u: any = {};
      // score null = sent back for a redo with no grade
      const rec = (boy: string, key: string, day: string, score: number | null, posuk: number, status?: string, hour?: number) => {
        u['posukPractice/submissions/' + boy + '/' + key] = Object.assign({ id: key, studentId: boy, rewardStudentId: rid(boy), status: status || 'scored', submittedAt: at(day, hour || 10), gradedAt: at(day, 18),
          sefer: 'Bereishis', perek: 23, startPosuk: posuk, endPosuk: posuk, posukKeys: ['ChayeiSarah_23_' + posuk] }, score === null ? {} : { score });
      };
      rec(a, 'r1', '2026-12-15', 9, 1); rec(a, 'r2', '2026-12-16', 10, 2); rec(a, 'r3', '2026-12-16', 8, 3);
      // Beis: Tuesday's pasuk, then on Wednesday only an extra pasuk no one else did: Wednesday's 2 pesukim are still missed.
      rec(b, 'r1', '2026-12-15', 7, 1); rec(b, 'r2', '2026-12-16', 10, 9);
      // Gimmel: Tuesday's pasuk sent back for a redo, never recorded again: 0. (Absent Wednesday.)
      rec(c, 'r1', '2026-12-15', null, 1, 'redo');
      // Daled: Tuesday's pasuk sent back for a redo, recorded again on Wednesday (90%): the new one counts.
      rec(d, 'r1', '2026-12-15', null, 1, 'redo'); rec(d, 'r4', '2026-12-16', 9, 1, 'scored', 9); rec(d, 'r2', '2026-12-16', 10, 2); rec(d, 'r3', '2026-12-16', 10, 3);
      const days: any = { [d]: { '2026-12-15': 'present', '2026-12-16': 'present' }, [a]: { '2026-12-15': 'present', '2026-12-16': 'present' }, [b]: { '2026-12-15': 'present', '2026-12-16': 'present' }, [c]: { '2026-12-15': 'present', '2026-12-16': 'absent' } };
      ids.forEach(boy => Object.entries(days[boy]).forEach(([d, st]) => { u['studentRewards/dailyAttendance/' + rid(boy) + '/' + cls + '/' + d] = { status: st, teacherEmail: 'staging-test', savedAt: Date.now() }; }));
      await db.ref().update(u);
      (window as any).eval('studentsMap = ' + JSON.stringify(boys));
    }, { boys: BOYS, cls: CLASS });

    // This browser remembers the OLD default for Posuk Practice (Classwork, saved before 20 Dec 2026): it must not win over Quiz.
    await page.evaluate(() => { const u = (window as any).firebase.auth().currentUser.uid; localStorage.setItem('b3WeeklyNigriChoice:' + u + ':test:posuk', JSON.stringify({ class_section: 'Staging test class', topic: 'Chumash Translation', type: 'classwork' })); });
    // The real page path: choose the week, the page reads the recordings and the attendance.
    await page.locator('#wpnDate').fill(WEEK);
    await page.locator('#wpnDate').dispatchEvent('change');
    const table = page.locator('#wpnOut table').first();
    await expect(table).toContainText('Testboy Beis', { timeout: 60000 });
    await expect(page.locator('#wpnOut')).toContainText('Class recorded: Tue Dec 15 1, Wed Dec 16 2');
    const row = (name: string) => page.locator('#wpnOut tr', { hasText: name });
    // A: 90, 100, 80 -> 90%.  B: 70, extra 100, two missed Wednesday -> 43%.  C: redo never redone -> 0%.  D: redo redone (90), 100, 100 -> 97%.
    await expect(row('Testboy Alef')).toContainText('90%');
    await expect(row('Testboy Alef')).not.toContainText('missed');
    await expect(row('Testboy Beis')).toContainText('43%');
    await expect(row('Testboy Beis')).toContainText('2 missed');
    await expect(row('Testboy Gimmel')).toContainText('0% (1)');
    await expect(row('Testboy Gimmel')).toContainText('1 redo');
    await expect(row('Testboy Gimmel')).not.toContainText('missed');
    await expect(row('Testboy Daled')).toContainText('97%');
    await expect(row('Testboy Daled')).not.toContainText('redo');
    await page.screenshot({ path: path.join(SHOTS, '1-table-missed-recordings-from-attendance.png') });
    // Nothing may overlap (AGENTS.md): the page with the new notes and "missed" tags, at laptop, small laptop and Chromebook sizes.
    const overlapTable = await overlapsAtEverySize(page);
    expect(overlapTable, 'Things overlap on Weekly marks (table):\n  ' + overlapTable.join('\n  ')).toEqual([]);
    await page.setViewportSize({ width: 1366, height: 768 });

    // Breakdown: each missed pasuk is named and shown as 0, with the comment. The extra pasuk does not make up for them.
    const i = await page.evaluate(() => [...document.querySelectorAll('#wpnOut tbody tr')].findIndex(tr => /Testboy Beis/.test(tr.textContent || '')));
    await page.locator('button.wpn-score[data-bd="' + i + ':posuk"]').click();
    const bd = page.locator('#wpnBreakdown');
    await expect(bd).toContainText("Did 2 of 4 recordings, which averaged 85%. The 2 missed recordings count as 0, so this week's mark is 43%.");
    await expect(bd.locator('tr', { hasText: "Missed (present, didn't record)" })).toHaveCount(2);
    await expect(bd).toContainText("Bereishis · Perek 23 · Pasuk 2: Missed (present, didn't record)");
    await expect(bd).toContainText("Bereishis · Perek 23 · Pasuk 3: Missed (present, didn't record)");
    await expect(bd).toContainText('Bereishis · Perek 23 · Pasuk 9');
    await page.screenshot({ path: path.join(SHOTS, '2-breakdown-shows-missed-as-zero.png') });
    // ...and with the breakdown open (the new note and the "Parents' PDF" button next to Close).
    const overlapBreakdown = await overlapsAtEverySize(page);
    expect(overlapBreakdown, 'Things overlap on Weekly marks (breakdown open):\n  ' + overlapBreakdown.join('\n  ')).toEqual([]);
    await page.setViewportSize({ width: 1366, height: 768 });

    // Exactly what would go to Nigri: mark, comment and a real PDF for every boy (sending itself is off on staging).
    const bodies = await page.evaluate(() => (window as any).__WEEKLY_NIGRI_TEST__.bodies());
    const posuk = bodies.find((x: any) => x.kind === 'posuk').body;
    const beis = posuk.students.find((s: any) => s.name === 'Testboy Beis');
    // Posuk Practice goes as a Quiz, with a short name that fits Nigri's 30 letters; the form shows the same.
    expect(posuk.type).toBe('quiz');
    expect(posuk.test_name).toBe('Posuk Practice Vayigash');
    expect(posuk.description).toBe('Posuk Practice average for the week ג׳–ט׳ טבת.');
    expect(posuk.date).toBe('2026-12-18');   // the Date field stays the ordinary Friday date
    const form = page.locator('.wpn-form[data-kind="posuk"]');
    await expect(form.locator('select[data-f="type"]')).toHaveValue('quiz');
    await expect(form.locator('input[data-f="test_name"]')).toHaveValue('Posuk Practice Vayigash');
    await expect(form.locator('input[data-f="test_name"]')).toHaveAttribute('maxlength', '30');
    await expect(page.locator('.wpn-form[data-kind="chidon"] select[data-f="type"]')).toHaveValue('classwork');
    await expect(page.locator('.wpn-form[data-kind="rashi"] select[data-f="type"]')).toHaveValue('classwork');
    await form.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, '4-posuk-practice-quiz-short-name.png') });
    expect(beis.mark).toBe(43);
    expect(beis.comment).toBe("Did 2 of 4 recordings, which averaged 85%. The 2 missed recordings count as 0, so this week's mark is 43%.");
    expect(posuk.students.map((s: any) => s.name).sort()).toEqual(['Testboy Alef', 'Testboy Beis', 'Testboy Daled', 'Testboy Gimmel']);
    for (const s of posuk.students) {
      expect(Buffer.from(s.report_base64, 'base64').subarray(0, 5).toString()).toBe('%PDF-');
      expect(s.report_filename).toBe(s.name + ' - Posuk Practice week of ' + WEEK + '.pdf');
    }
    fs.writeFileSync(path.join(SHOTS, '3-parents-pdf-Testboy-Beis.pdf'), Buffer.from(beis.report_base64, 'base64'));
    const report = await page.evaluate(i => (window as any).__WEEKLY_NIGRI_TEST__.reportOf(i, 'posuk'), i);
    expect(report.rows.filter((r: any) => r.missed).map((r: any) => [r.item, r.score])).toEqual([
      ["Bereishis · Perek 23 · Pasuk 2: Missed (present, didn't record)", '0'], ["Bereishis · Perek 23 · Pasuk 3: Missed (present, didn't record)", '0']]);
    // Redos, in the PDF too: Gimmel's never redone (0), Daled's recorded again (the new 90% counts).
    const idx = (n: string) => page.evaluate(n => [...document.querySelectorAll('#wpnOut tbody tr')].findIndex(tr => tr.textContent!.includes(n)), n);
    const gim = await page.evaluate(i => (window as any).__WEEKLY_NIGRI_TEST__.reportOf(i, 'posuk'), await idx('Testboy Gimmel'));
    expect(gim.rows.map((r: any) => [r.item, r.score])).toEqual([['Bereishis · Perek 23 · Pasuk 1: Sent back for a redo, not redone', '0']]);
    expect(gim.summary[1]).toBe("The 1 recording sent back for a redo and not redone counts as 0, so this week's mark is 0%.");
    const dal = await page.evaluate(i => (window as any).__WEEKLY_NIGRI_TEST__.reportOf(i, 'posuk'), await idx('Testboy Daled'));
    expect(dal.rows.find((r: any) => r.info).score).toBe('Not counted: the new recording counts (90%, Wed Dec 16)');

    // The teacher can open the parents' PDF from the breakdown.
    await page.evaluate(() => { const w = window as any; w.__opened = []; w.open = (u: string) => { w.__opened.push(String(u)); return null; }; });
    await page.locator('#wpnBdPdf').click();
    const opened = await page.evaluate(async () => { const u = (window as any).__opened[0] || ''; if (!u) return ''; const b = await (await fetch(u)).blob(); return b.type + ' ' + (await b.slice(0, 5).text()); });
    expect(opened).toBe('application/pdf %PDF-');
    // The send button stays off on staging (nothing goes to Nigri).
    await expect(page.locator('button[data-kind="posuk"]')).toBeDisabled();

    // The other cases, each on a freshly opened page (an answer is remembered while the page is open).
    const reopen = async () => {
      const before = asked;
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#wpnBox button[data-week]', { timeout: 60000 });
      await page.evaluate(boys => (window as any).eval('studentsMap = ' + JSON.stringify(boys)), BOYS);
      await page.locator('#wpnDate').fill(WEEK);
      await page.locator('#wpnDate').dispatchEvent('change');
      await expect(page.locator('#wpnOut table').first()).toContainText('Testboy Beis', { timeout: 60000 });
      expect(asked).toBeGreaterThan(before);
      return (await page.evaluate(() => (window as any).__WEEKLY_NIGRI_TEST__.bodies())).find((x: any) => x.kind === 'posuk').body;
    };
    parsha = 'Parshas Achrei Mos-Kedoshim';                       // the longest double parsha
    const long = await reopen();
    expect([long.test_name, long.description, long.date]).toEqual(['Posuk Achrei Mos-Kedoshim', 'Posuk Practice average for the week ג׳–ט׳ טבת.', '2026-12-18']);
    await expect(form.locator('input[data-f="test_name"]')).toHaveValue('Posuk Achrei Mos-Kedoshim');
    await form.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, '5-longest-double-parsha.png') });

    // No parsha that week (Yom Tov), then a lookup that fails: no name is made up, the teacher is asked for one and what he types is used.
    for (const none of ['', null]) {
      parsha = none;
      const nb = await reopen();
      expect([nb.test_name, nb.description]).toEqual(['', 'Posuk Practice average for the week ג׳–ט׳ טבת.']);
      await expect(form.locator('.wpn-noname')).toContainText('Please type a name for this mark');
      await expect(form.locator('input[data-f="test_name"]')).toHaveValue('');
    }
    await form.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, '6-no-parsha-teacher-types-the-name.png') });
    await form.locator('input[data-f="test_name"]').fill('Posuk Practice Chanukah');
    expect((await page.evaluate(() => (window as any).__WEEKLY_NIGRI_TEST__.bodies())).find((x: any) => x.kind === 'posuk').body.test_name).toBe('Posuk Practice Chanukah');
    const overlapNoName = await overlapsAtEverySize(page);
    expect(overlapNoName, 'Things overlap on Weekly marks (no name):\n  ' + overlapNoName.join('\n  ')).toEqual([]);
  } finally {
    if (seeded) {
      await page.evaluate(async ({ boys, cls }) => {
        const db = (window as any).firebase.database(), u: any = {};
        Object.keys(boys).forEach(b => { u['posukPractice/submissions/' + b] = null; u['studentRewards/dailyAttendance/' + b + '_sr'] = null; });
        await db.ref().update(u);
        void cls;
      }, { boys: BOYS, cls: CLASS }).catch(e => console.log('CLEANUP FAILED', String(e)));
    }
    await ctx.close();
  }
});
