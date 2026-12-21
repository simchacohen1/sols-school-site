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
      const rec = (boy: string, key: string, day: string, score: number, posuk: number) => {
        u['posukPractice/submissions/' + boy + '/' + key] = { id: key, studentId: boy, rewardStudentId: rid(boy), status: 'scored', score, submittedAt: at(day, 10), gradedAt: at(day, 18), sefer: 'Bereishis', perek: 23, startPosuk: posuk, endPosuk: posuk };
      };
      rec(a, 'r1', '2026-12-15', 9, 1); rec(a, 'r2', '2026-12-16', 10, 2); rec(a, 'r3', '2026-12-16', 8, 3);
      rec(b, 'r1', '2026-12-15', 7, 1);
      rec(c, 'r1', '2026-12-15', 10, 1);
      rec(d, 'r1', '2026-12-15', 10, 1); rec(d, 'r2', '2026-12-16', 10, 2); rec(d, 'r3', '2026-12-16', 10, 3);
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
    await expect(page.locator('#wpnOut')).toContainText('Class usually did: Tue Dec 15 1, Wed Dec 16 2.');
    const row = (name: string) => page.locator('#wpnOut tr', { hasText: name });
    // A: 90, 100, 80 -> 90%, nothing missed.  B: 70 + two missed on Wednesday -> 23%.  C: absent Wednesday -> 100%, nothing missed.
    await expect(row('Testboy Alef')).toContainText('90%');
    await expect(row('Testboy Alef')).not.toContainText('missed');
    await expect(row('Testboy Beis')).toContainText('23%');
    await expect(row('Testboy Beis')).toContainText('2 missed');
    await expect(row('Testboy Gimmel')).toContainText('100%');
    await expect(row('Testboy Gimmel')).not.toContainText('missed');
    await page.screenshot({ path: path.join(SHOTS, '1-table-missed-recordings-from-attendance.png') });
    // Nothing may overlap (AGENTS.md): the page with the new notes and "missed" tags, at laptop, small laptop and Chromebook sizes.
    const overlapTable = await overlapsAtEverySize(page);
    expect(overlapTable, 'Things overlap on Weekly marks (table):\n  ' + overlapTable.join('\n  ')).toEqual([]);
    await page.setViewportSize({ width: 1366, height: 768 });

    // Breakdown: the missed ones are shown clearly as 0 (present, didn't record), with the comment.
    const i = await page.evaluate(() => [...document.querySelectorAll('#wpnOut tbody tr')].findIndex(tr => /Testboy Beis/.test(tr.textContent || '')));
    await page.locator('button.wpn-score[data-bd="' + i + ':posuk"]').click();
    const bd = page.locator('#wpnBreakdown');
    await expect(bd).toContainText("Did 1 of 3 recordings, which scored 70%. The 2 missed recordings count as 0, so this week's mark is 23%.");
    await expect(bd.locator('tr', { hasText: 'Missed recording' })).toHaveCount(2);
    await expect(bd).toContainText('0 (present, didn\u2019t record)');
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
    expect(posuk.test_name).toBe('Posuk Practice Dec 13-19');
    const form = page.locator('.wpn-form[data-kind="posuk"]');
    await expect(form.locator('select[data-f="type"]')).toHaveValue('quiz');
    await expect(form.locator('input[data-f="test_name"]')).toHaveValue('Posuk Practice Dec 13-19');
    await expect(form.locator('input[data-f="test_name"]')).toHaveAttribute('maxlength', '30');
    await expect(page.locator('.wpn-form[data-kind="chidon"] select[data-f="type"]')).toHaveValue('classwork');
    await expect(page.locator('.wpn-form[data-kind="rashi"] select[data-f="type"]')).toHaveValue('classwork');
    await form.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, '4-posuk-practice-quiz-short-name.png') });
    expect(beis.mark).toBe(23);
    expect(beis.comment).toBe("Did 1 of 3 recordings, which scored 70%. The 2 missed recordings count as 0, so this week's mark is 23%.");
    expect(posuk.students.map((s: any) => s.name).sort()).toEqual(['Testboy Alef', 'Testboy Beis', 'Testboy Daled', 'Testboy Gimmel']);
    for (const s of posuk.students) {
      expect(Buffer.from(s.report_base64, 'base64').subarray(0, 5).toString()).toBe('%PDF-');
      expect(s.report_filename).toBe(s.name + ' - Posuk Practice week of ' + WEEK + '.pdf');
    }
    fs.writeFileSync(path.join(SHOTS, '3-parents-pdf-Testboy-Beis.pdf'), Buffer.from(beis.report_base64, 'base64'));
    const report = await page.evaluate(i => (window as any).__WEEKLY_NIGRI_TEST__.reportOf(i, 'posuk'), i);
    expect(report.rows.filter((r: any) => r.missed).map((r: any) => r.score)).toEqual(['0 (present, didn\u2019t record)', '0 (present, didn\u2019t record)']);

    // The teacher can open the parents' PDF from the breakdown.
    await page.evaluate(() => { const w = window as any; w.__opened = []; w.open = (u: string) => { w.__opened.push(String(u)); return null; }; });
    await page.locator('#wpnBdPdf').click();
    const opened = await page.evaluate(async () => { const u = (window as any).__opened[0] || ''; if (!u) return ''; const b = await (await fetch(u)).blob(); return b.type + ' ' + (await b.slice(0, 5).text()); });
    expect(opened).toBe('application/pdf %PDF-');
    // The send button stays off on staging (nothing goes to Nigri).
    await expect(page.locator('button[data-kind="posuk"]')).toBeDisabled();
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
