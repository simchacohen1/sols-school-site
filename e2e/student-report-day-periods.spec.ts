import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Student Report "Today" and "Yesterday": the real page with a fake in-memory Firebase and made-up boys. The clock is fixed at
// 9 pm New York time on Dec 16 2026 (already Dec 17 in UTC), so a day cut at the wrong midnight fails here.
const root = process.cwd();
const NOW = Date.parse('2026-12-17T02:00:00Z');
const at = (ny: string) => Date.parse(ny + '-05:00');
const T = { early: at('2026-12-16T00:30:00'), noon: at('2026-12-16T12:00:00'), y: at('2026-12-15T13:00:00'), yLate: at('2026-12-15T23:30:00'), old: at('2026-12-10T12:00:00') };
const qs = [{ q: 'One?', choices: ['A', 'B'], correctIndex: 0 }, { q: 'Two?', choices: ['A', 'B'], correctIndex: 1 }];
const L = (title: string, when: number) => ({ classId: 'sc', deliveryType: 'anytime', started: true, createdAt: when, startedAt: when, quizSnapshot: { title, questions: qs.map(q => ({ ...q, q: title + ' ' + q.q })) } });
const R = (i: number, ok: boolean, when: number) => ({ choiceIndex: ok ? qs[i].correctIndex : 1 - qs[i].correctIndex, correct: ok, submittedAt: when });
const ev = (posuk: number, when: number) => ({ reviewApplied: true, perek: 18, posuk, createdAt: when });

const DB = {
  posukPractice: {
    attempts: { ari: { perek18_posuk1: { a: { timestamp: T.old, hebrewFinalScore: 100 }, b: { timestamp: T.early, hebrewFinalScore: 60 } }, perek18_posuk2: { a: { timestamp: T.yLate, hebrewFinalScore: 100 }, b: { timestamp: T.y, hebrewFinalScore: 80 } } } },
    chazara: { students: { ari: { goal: 10, reviews: { '18:1': { count: 6, lastAt: T.noon } } } }, events: { ari: { e1: ev(1, T.noon), e2: ev(1, T.early), e3: ev(2, T.noon), e4: ev(1, T.y), e5: ev(1, T.old) } } },
    shorashimLearning: { classes: { sc: { students: { ari: {
      lastActive: T.noon, totalActiveSeconds: 6000, gamesPlayed: 4, cards: { x: { learnedAt: T.noon }, y: { learnedAt: T.y }, z: { learnedAt: T.old } },
      stats: { daily: { '2026-12-16': { a: 12, r: 9, s: 300 }, '2026-12-15': { a: 4, r: 4, s: 120 } } },
    } } } } },
  },
  rashiLetters: { progress: { ari: { currentUnitIndex: 2, lastActive: T.noon, units: { zayin_letter: { attempts: 10, correct: 9 } } }, ben: { currentUnitIndex: 1, lastActive: T.y, units: {} } } },
  b3Games: {
    workspaces: { 'b3-2026': { classes: { sc: {
      name: 'Synthetic Class', active: true,
      toolGrants: Object.fromEntries(['posuk-practice-scroll', 'chazara', 'shorashim', 'rashi-letters', 'gematria', 'halacha', 'weekly-quiz'].map(k => [k, true])),
      members: { ari: { name: 'Ari Synthetic', active: true }, ben: { name: 'Ben Synthetic', active: true }, dov: { name: 'Dov Synthetic', active: true } },
    } } } },
    students: { ari: { halacha: { siman1: { updatedAt: T.old, state: { a_done: true } } } } },
  },
  b3Quiz: {
    classes: { sc: {
      launches: { old: L('Week Ago Quiz', T.old), yes: L('Yesterday Quiz', T.y), tod: L('Today Quiz', T.noon) },
      responses: { old: { ari: { 0: R(0, true, T.old), 1: R(1, true, T.noon) } }, yes: { ari: { 0: R(0, true, T.y), 1: R(1, false, T.y) } } },
      completions: { old: { ari: { completedAt: T.noon, correct: 2, total: 2 } }, yes: { ari: { completedAt: T.y, correct: 1, total: 2 } } },
    } },
    practiceAttempts: { ari: { p1: { createdAt: T.noon, quizType: 'todaypractice', questionCount: 2, correct: 1, results: [] }, p2: { createdAt: T.y, quizType: 'yesterdaypractice', questionCount: 2, correct: 2, results: [] } } },
  },
};

async function open(page: any, access: any = { authorized: true, role: 'teacher', classIds: ['sc'] }) {
  const errors: string[] = [];
  page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.clock.setFixedTime(new Date(NOW));
  // Fake PDF and ZIP libraries; every piece of text drawn into a PDF is kept, so the PDF's contents can be checked.
  await page.addInitScript(() => {
    const h = window as any; h.__pdfText = [];
    const draw = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (this: any, t: string, ...a: any[]) { h.__pdfText.push(String(t)); return (draw as any).call(this, t, ...a); } as any;
    h.jspdf = { jsPDF: class { addImage() {} addPage() {} output() { return new TextEncoder().encode('%PDF').buffer; } } };
    h.JSZip = class { f: any = {}; file(n: string, d: any) { this.f[n] = typeof d === 'string' ? d : 'pdf'; } async generateAsync() { return new Blob([JSON.stringify(this.f)]); } };
  });
  const firebase = `(function(){const DB=${JSON.stringify(DB)};const read=p=>{let v=DB;for(const k of p.split('/').filter(Boolean))v=v&&typeof v==='object'?v[k]:undefined;return v===undefined?null:JSON.parse(JSON.stringify(v))};
    window.firebase={apps:[],initializeApp(){this.apps.push({})},database(){return{ref:p=>({once:async()=>({val:()=>read(p)})})}},auth(){return{}}};})();`;
  await page.route(/gstatic\.com/, (r: any) => r.fulfill({ contentType: 'text/javascript', body: /firebase-app-compat/.test(r.request().url()) ? firebase : '' }));
  await page.route('https://report.test/**', (r: any) => {
    const rel = new URL(r.request().url()).pathname;
    const stub: Record<string, string> = {
      '/firebase-config.js': 'window.B3_FIREBASE_CONFIG={};', '/yiddish/api.js': '',
      '/site-settings.js': `window.B3SiteSettings={workspaceId:'b3-2026',signInWithGoogle(){},onAuthStateChanged(cb){setTimeout(()=>cb({uid:'synthetic_teacher',getIdToken:async()=>'x'},true,${JSON.stringify(access)}),0)}};`,
    };
    if (rel in stub) return r.fulfill({ contentType: 'text/javascript', body: stub[rel] });
    const file = path.resolve(root, '.' + rel);
    if (!file.startsWith(root) || !fs.existsSync(file)) return r.fulfill({ status: 404, body: '' });
    r.fulfill({ contentType: rel.endsWith('.html') ? 'text/html' : 'text/javascript', body: fs.readFileSync(file) });
  });
  await page.goto('https://report.test/student-report/index.html?class=sc');
  await expect(page.locator('#rows .name').first()).toBeVisible();
  return errors;
}
async function download(page: any, click: () => Promise<void>) {
  const [d] = await Promise.all([page.waitForEvent('download'), click()]);
  return { name: d.suggestedFilename() as string, text: fs.readFileSync(await d.path(), 'utf8') };
}
const csvRow = (text: string, line: number) => text.replace(/^﻿/, '').split('\r\n')[line].slice(1, -1).split('","');
const asObject = (text: string, row: number) => { const h = csvRow(text, 0), v = csvRow(text, row); return Object.fromEntries(h.map((k, i) => [k, v[i]])); };

test('class view and class CSV follow Today, then Yesterday', async ({ page }) => {
  const errors = await open(page);
  const cells = (name: string) => page.locator('#rows tr', { hasText: name }).locator('td');
  await page.locator('#period').selectOption('today');
  await expect(cells('Ari')).toContainText([/5 of 7 tools used today/, /./, /1 try today.*1 posuk/, /3 chazaras today.*2 pesukim/, /1 new card today.*12 answers · 5 min/, /✓ Used today.*all time: unit 3/, /—/, /—.*all time: 1 \//, /100%.*1 of 2 completed today/]);
  await expect(cells('Ben').nth(5)).toContainText('—');
  await expect(cells('Ben').nth(5)).toContainText('all time: unit 2');
  await expect(page.locator('#summary .stat').nth(0)).toContainText('1 / 3');
  await expect(page.locator('#summary .stat').nth(0)).toContainText('Active today');
  await expect(page.locator('#summary .stat').nth(1)).toContainText('3');
  await expect(page.locator('#summary .stat').nth(3)).toContainText('Ben, Dov');
  await expect(page.locator('#periodNote')).toContainText('Today – Wed, Dec 16, 2026');

  let csv = await download(page, () => page.locator('#csv').click());
  expect(csv.name).toBe('student-report-Synthetic-Class-2026-12-16.csv');
  let ari = asObject(csv.text, 1); const l = 'Today – Wed, Dec 16, 2026';
  expect([ari[`Posuk tries (${l})`], ari[`Chazaras (${l})`], ari[`Shorashim answers (${l})`], ari[`Rashi used (${l})`], ari['Rashi unit (all time)'], ari[`Halacha used (${l})`], ari[`Quizzes completed (${l})`]]).toEqual(['1', '3', '12', 'Yes', '3', 'No', '1']);

  await page.locator('#period').selectOption('yesterday');
  await expect(cells('Ari')).toContainText([/4 of 7 tools used yesterday/, /./, /2 tries yesterday.*1 posuk · 1 read at 100%/, /1 chazara yesterday/, /1 new card yesterday.*4 answers · 2 min/, /Not known yesterday/, /—/, /—/, /50%.*1 of 1 completed yesterday/]);
  await expect(cells('Ben').nth(5)).toContainText('✓ Used yesterday');
  await expect(page.locator('#summary .stat').nth(0)).toContainText('2 / 3');
  await expect(page.locator('#summary .stat').nth(3)).toContainText('Dov');
  csv = await download(page, () => page.locator('#csv').click());
  expect(csv.name).toBe('student-report-Synthetic-Class-2026-12-15.csv');
  ari = asObject(csv.text, 1); const ly = 'Yesterday – Tue, Dec 15, 2026';
  expect([ari[`Posuk tries (${ly})`], ari[`Chazaras (${ly})`], ari[`Rashi used (${ly})`]]).toEqual(['2', '1', 'Not known']);

  // The older choices are unchanged.
  await page.locator('#period').selectOption('7');
  await expect(cells('Ari').nth(2)).toContainText('2 of 2 pesukim read at 100%');
  await expect(cells('Ari').nth(5)).toContainText('Unit 3 / 9');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('one boy: report, his CSV and his quiz PDF follow the chosen day', async ({ page }) => {
  const errors = await open(page);
  await page.locator('#period').selectOption('today');
  await page.getByRole('button', { name: 'Ari Synthetic' }).click();
  const rep = page.locator('#report'), quizzes = page.locator('.qsec .tablebox').first();
  await expect(rep.locator('.rhead')).toContainText('Report for Today – Wed, Dec 16, 2026');
  await expect(rep.locator('.tool', { hasText: 'Posuk Practice' })).toContainText('1 try today on 1 posuk');
  await expect(rep.locator('.tool', { hasText: 'Rashi Letters' })).toContainText('✓ Used today');
  await expect(rep.locator('.tool', { hasText: 'Gematria' })).toContainText('Nothing today');
  await expect(quizzes).toContainText('Week Ago Quiz');   // given last week, finished today
  await expect(quizzes).toContainText('Today Quiz');
  await expect(quizzes).not.toContainText('Yesterday Quiz');
  await expect(page.locator('.qsec')).toContainText('todaypractice');
  await expect(page.locator('.qsec')).not.toContainText('yesterdaypractice');

  let csv = await download(page, () => page.locator('#studentCsv').click());
  expect(csv.name).toBe('quiz-history-Ari-Synthetic-2026-12-16.csv');
  expect(csv.text).toContain('"Posuk Practice","Perek 18:1"');
  expect(csv.text).not.toContain('"Posuk Practice","Perek 18:2"');
  expect(csv.text).toContain('"Rashi Letters","Used today?","Yes"');
  expect(csv.text.match(/"Chazara \(each one today\)"/g)).toHaveLength(3);
  expect(csv.text).not.toContain('Yesterday Quiz');

  const pdf = async () => { await page.evaluate(() => { (window as any).__pdfText = []; }); await download(page, () => page.locator('#quizPdfBtn').click()); return page.evaluate(() => (window as any).__pdfText.join('\n')); };
  let text = await pdf();
  expect(text).toContain('Today – Wed, Dec 16, 2026'); expect(text).toContain('Today Quiz'); expect(text).not.toContain('Yesterday Quiz');

  await page.locator('#period').selectOption('yesterday');
  await expect(rep.locator('.rhead')).toContainText('Report for Yesterday – Tue, Dec 15, 2026');
  await expect(quizzes).toContainText('Yesterday Quiz');
  await expect(quizzes).not.toContainText('Today Quiz');
  await expect(rep.locator('.tool', { hasText: 'Rashi Letters' })).toContainText('Not known for yesterday');
  text = await pdf();
  expect(text).toContain('Yesterday Quiz'); expect(text).not.toContain('Week Ago Quiz');
  csv = await download(page, () => page.locator('#studentCsv').click());
  expect(csv.name).toContain('2026-12-15'); expect(csv.text).toContain('yesterdaypractice'); expect(csv.text).not.toContain('todaypractice');
  expect(errors).toEqual([]);
});

test('class quiz ZIP and Whole school export follow the chosen day', async ({ page }) => {
  const errors = await open(page, { authorized: true, role: 'admin' });
  await page.locator('#period').selectOption('yesterday');
  const zip = await download(page, () => page.locator('#classQuizzesZip').click());
  expect(zip.name).toBe('quiz-reports-Synthetic-Class-2026-12-15.zip');
  const text = await page.evaluate(() => (window as any).__pdfText.join('\n'));
  expect(text).toContain('Yesterday Quiz'); expect(text).not.toContain('Today Quiz');
  const all = await download(page, () => page.locator('#schoolExport').click());
  expect(all.name).toBe('whole-school-export-Yesterday-Tue-Dec-15-2026-2026-12-15.zip');
  const files = JSON.parse(all.text);
  expect(files['All-students-Yesterday-Tue-Dec-15-2026.csv']).toContain('Posuk tries (Yesterday – Tue, Dec 15, 2026)');
  expect(errors).toEqual([]);
});
