import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { judgeAdminItem } from './admin-frame-judge.cjs';
import { loadCredentials, signInAdult, FORBIDDEN_HOSTS } from './staging-common';

// STABILITY CRAWL (report only, never changes data): opens every teacher page, every Admin sidebar item and every student page
// on a staging preview as the fictional owner, teacher and boy, and writes what it saw to stability-crawl.json:
// HTTP status, script errors, console errors, failed requests, empty pages, "something went wrong" text, page scrolling,
// controls that appear twice with the same label, and a screenshot.
// It clicks nothing that saves. It only opens pages and sidebar items.
const SITE = String(process.env.FTT_CRAWL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CRAWL_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_CRAWL_CLASS || 'TEST-ALEF');
if (/^TEST-(BEIS)$/.test(CLASS)) throw new Error('not the shared BEIS class');
const creds = loadCredentials();
const owner = creds?.adultAccounts.find(a => a.role === 'owner');
const teacher = creds?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const boy = creds?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
test.skip(!SITE || !owner || !teacher || !boy, 'NOT RUN: needs FTT_CRAWL_PREVIEW and the staging credentials.');
test.setTimeout(60 * 60 * 1000);

const SHOTS = process.env.FTT_CRAWL_SHOTS || path.join('staging-results', 'crawl');
fs.mkdirSync(SHOTS, { recursive: true });
const out: any = { site: SITE, generated: new Date().toISOString(), pages: [] as any[], sidebar: [] as any[], notes: [] as string[] };
const RUN_ID = Date.now();
const save = () => { if (out.pages.length || out.sidebar.length) fs.writeFileSync(path.join(SHOTS, `stability-crawl-${RUN_ID}.json`), JSON.stringify(out, null, 1)); };
test.afterAll(() => save());

const q = (p: string) => p + (p.includes('?') ? '&' : '?') + 'class=' + CLASS;
const TEACHER_PAGES = [
  'teacher-home.html', 'admin.html', 'owner-admin.html', 'class-dashboard/index.html', 'class-pointer-prototype/dashboard.html?dashboard=teacher',
  'class-pointer-prototype/classroom.html?dashboard=teacher', 'multiplayer/index.html', 'class-activities/teacher.html', 'student-rewards/teacher.html',
  'weekly-quiz/teacher.html', 'chazara/teacher.html', 'game-show/teacher.html', 'gematria/teacher.html', 'halacha/teacher.html',
  'record_pesukim/teacher.html', 'record_pesukim/progress.html', 'rashi-letters/teacher.html', 'shorashim/teacher.html', 'word-bank/teacher.html',
  'yiddish/teacher.html', 'follow-teacher/teacher.html', 'student-report/index.html', 'school-usage-report/index.html', 'bug-reports/index.html',
  'teacher-student-split.html', 'teacher-preview-tool.html', 'whats-new/index.html', 'name-picker/index.html', 'work-timer/index.html',
  'davening_student_app_et/index.html', 'davening_student_app_wt/index.html', 'assignment-center/teacher.html', 'sync-to-nigri/index.html',
  'class-gallery/index.html', 'activity-history/index.html', 'daily-checklist/index.html', 'chavrusa/index.html', 'chayus-meter/index.html',
  'kriah-assessment/index.html', 'sefer-hamitzvos/index.html', 'hebrew-reading-validation/index.html',
];
const STUDENT_PAGES = [
  'index.html', 'multiplayer/index.html', 'multiplayer/game.html', 'multiplayer/playground.html', 'multiplayer/ice.html', 'class-activities/index.html',
  'student-rewards/index.html', 'student-rewards/student.html', 'weekly-quiz/index.html', 'weekly-quiz/practice.html', 'chazara/index.html',
  'game-show/player.html', 'gematria/index.html', 'halacha/index.html', 'record_pesukim/student.html', 'rashi-letters/student.html', 'shorashim/index.html',
  'word-bank/index.html', 'yiddish/index.html', 'yiddish/story.html', 'name-picker/index.html', 'work-timer/index.html', 'class-gallery/index.html',
  'class-pointer-prototype/student-view.html', 'class-pointer-prototype/index.html', 'davening_student_app_et/index.html', 'davening_student_app_wt/index.html',
  'assignment-center/student.html', 'daily-checklist/index.html', 'chavrusa/index.html', 'kriah-assessment/index.html', 'my-island/index.html', 'sols-shoroshim/index.html',
  'sefer-hamitzvos/index.html', 'chossid-lamdan.html', 'student-report/index.html',
];

async function visit(ctx: BrowserContext, who: string, rel: string) {
  const page = await ctx.newPage();
  const rec: any = { who, page: rel, errors: [] as string[], consoleErrors: [] as string[], badRequests: [] as string[] };
  page.on('pageerror', e => rec.errors.push(String(e.message).slice(0, 200)));
  page.on('console', m => { if (m.type() === 'error') { const t = m.text(); if (!/favicon|Failed to load resource.*(font|gstatic|googleapis)/i.test(t)) rec.consoleErrors.push(t.slice(0, 200)); } });
  page.on('response', r => {
    const s = r.status(); const u = r.url();
    if (s >= 400 && !FORBIDDEN_HOSTS.some(h => u.includes(h)) && !/google|gstatic|favicon/i.test(u)) rec.badRequests.push(`${s} ${u.split('?')[0].replace(SITE, '')}`.slice(0, 200));
  });
  try {
    const resp = await page.goto(`${SITE}/${rel}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    rec.status = resp?.status();
    await page.waitForLoadState('load', { timeout: 20000 }).catch(() => undefined);
    await page.waitForTimeout(3500);
    rec.finalPath = page.url().replace(SITE, '').slice(0, 160);
    Object.assign(rec, await page.evaluate(() => {
      const vis = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); const s = getComputedStyle(e as HTMLElement); return r.width > 2 && r.height > 2 && s.visibility !== 'hidden' && s.display !== 'none'; };
      const text = (document.body.innerText || '').replace(/\s+/g, ' ').trim();
      const labels: Record<string, number> = {};
      document.querySelectorAll('button, a[href], [role=button], summary').forEach(e => {
        if (!vis(e)) return;
        const l = ((e as HTMLElement).innerText || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 50);
        if (l.length > 1) labels[l] = (labels[l] || 0) + 1;
      });
      const dup = Object.entries(labels).filter(([, n]) => n > 1).map(([l, n]) => `${l} x${n}`);
      // Where each repeated label really is, so a hidden or off-screen copy is not mistaken for a visible duplicate.
      const dupDetail: any[] = [];
      document.querySelectorAll('button, a[href], [role=button], summary').forEach(e => {
        if (!vis(e)) return;
        const l = ((e as HTMLElement).innerText || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 50);
        if (!(labels[l] > 1) || !/Fun Torah|Teacher Center|Teacher Home|Class Activities|Back|←/i.test(l)) return;
        const r = (e as HTMLElement).getBoundingClientRect(); const cs = getComputedStyle(e as HTMLElement);
        let hiddenAncestor = ''; for (let p: Element | null = e.parentElement; p; p = p.parentElement) { const c = getComputedStyle(p); if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity === 0) { hiddenAncestor = p.id || p.className || p.tagName; break; } }
        dupDetail.push({ l, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), opacity: cs.opacity, hiddenAncestor, id: e.id, parent: ((e.parentElement && (e.parentElement.id || e.parentElement.className)) || '').toString().slice(0, 40) });
      });
      return {
        title: document.title, textLength: text.length, textStart: text.slice(0, 160),
        scrollsPx: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
        errorText: (text.match(/(something went wrong|unexpected error|is not defined|cannot read|undefined|NaN|permission[_ ]denied|failed to load|could not load|not available)[^.]{0,80}/ig) || []).slice(0, 4),
        duplicateLabels: dup.slice(0, 12), dupDetail, iframes: document.querySelectorAll('iframe').length,
      };
    }));
    await page.screenshot({ path: path.join(SHOTS, `${who}-${rel.replace(/[^a-z0-9]+/gi, '_').slice(0, 70)}.png`) }).catch(() => undefined);
  } catch (e: any) { rec.errors.push('VISIT FAILED: ' + String(e.message).split('\n')[0].slice(0, 200)); }
  await page.close().catch(() => undefined);
  out.pages.push(rec); save();
}

async function newCtx(browser: any) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  ctx.on('page', p => p.on('dialog', d => d.dismiss().catch(() => undefined)));
  return ctx;
}

test('teacher: every teacher page', async ({ browser }) => {
  const ctx = await newCtx(browser); const p = await ctx.newPage();
  await signInAdult(p, teacher!, SITE); await p.waitForTimeout(3000); await p.close();
  for (const rel of TEACHER_PAGES) await visit(ctx, 'teacher', rel.startsWith('teacher-home') ? rel : q(rel));
  await ctx.close();
});

test('owner: every teacher page and every Admin sidebar item', async ({ browser }) => {
  const ctx = await newCtx(browser); const p = await ctx.newPage();
  await signInAdult(p, owner!, SITE); await p.waitForTimeout(3000);
  await p.goto(`${SITE}/teacher-home.html`, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(6000);
  // Each Admin sidebar item must show ITS OWN page (heading/text it is named for), never Teacher Home inside itself and never a second sidebar.
  const ADMIN = ['Owner Admin', 'Class Access', 'Students & passcodes', 'Class Activities', 'Games & tools defaults', 'School usage report', 'Bug reports', 'Student ideas'].map(title => ({ title }));
  const navSel = 'nav[aria-label="Teacher Home and Admin"]';
  const failures: string[] = [];
  const navLabels = await p.locator(`${navSel} button, ${navSel} a`).evaluateAll(els => els.map(e => ((e as HTMLElement).innerText || '').replace(/\s+/g, ' ').trim()));
  out.notes.push('owner sidebar controls: ' + navLabels.join(' | '));
  const seen: Record<string, number> = {}; navLabels.forEach(l => { seen[l] = (seen[l] || 0) + 1; });
  const dupNav = Object.entries(seen).filter(([, c]) => c > 1).map(([l, c]) => `${l} x${c}`);
  if (dupNav.length) out.notes.push('DUPLICATE sidebar entries: ' + dupNav.join(', '));
  for (const item of ADMIN) {
    const rec: any = { label: item.title, errors: [] as string[] };
    await p.goto(`${SITE}/teacher-home.html`, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(5000);
    const h = (e: Error) => rec.errors.push(String(e.message).slice(0, 160)); p.on('pageerror', h);
    const bad: string[] = []; const rh = (r: any) => { if (r.status() >= 400 && !/google|gstatic|favicon/i.test(r.url())) bad.push(`${r.status()} ${r.url().split('?')[0].replace(SITE, '')}`); }; p.on('response', rh);
    try {
      await p.locator(`${navSel} button, ${navSel} a`).filter({ hasText: item.title }).first().click({ timeout: 10000 }); await p.waitForTimeout(5000);
      Object.assign(rec, await p.evaluate(() => {
        const look = (doc: Document, depth: number): any => {
          const text = (doc.body?.innerText || '').replace(/\s+/g, ' ').trim();
          const heads = [...doc.querySelectorAll('h1,h2,h3,[role=heading]')].filter(e => (e as HTMLElement).offsetWidth > 0).map(e => (e as HTMLElement).innerText.trim()).filter(Boolean).slice(0, 6);
          const navs = [...doc.querySelectorAll('nav[aria-label="Teacher Home and Admin"]')].filter(e => (e as HTMLElement).offsetWidth > 0).length;
          const frames = depth < 3 ? [...doc.querySelectorAll('iframe')].filter(f => (f as HTMLElement).offsetWidth > 50).map(f => { try { return { src: (f.getAttribute('src') || '').slice(0, 90), ...look(f.contentDocument!, depth + 1) }; } catch (_) { return { src: 'cross-origin' }; } }) : [];
          return { path: doc.location.pathname, textStart: text.slice(0, 200), text, heads, navs, nestedTeacherHome: /Choose a class or open one of the tools/i.test(text) || /teacher-home\.html$/.test(doc.location.pathname), frames };
        };
        const top = look(document, 0); const frames = top.frames as any[];
        const total = (a: any): number => (a.navs || 0) + (a.frames || []).reduce((n: number, f: any) => n + total(f), 0);
        return { sidebarsVisible: total(top), frames };
      }));
      failures.push(...judgeAdminItem(item.title, rec.frames || [], rec.sidebarsVisible));
      const trim = (f: any) => { f.text = String(f.text || '').slice(0, 300); (f.frames || []).forEach(trim); }; (rec.frames || []).forEach(trim);
      await p.screenshot({ path: path.join(SHOTS, `owner-sidebar-${item.title.replace(/[^a-z0-9]+/gi, '_').slice(0, 30)}.png`) });
    } catch (e: any) { rec.errors.push('CLICK FAILED: ' + String(e.message).split('\n')[0].slice(0, 160)); failures.push(`${item.title}: could not click it`); }
    rec.badRequests = bad.slice(0, 10); p.off('pageerror', h); p.off('response', rh);
    out.sidebar.push(rec); save();
  }
  out.notes.push('ADMIN SIDEBAR FAILURES: ' + (failures.length ? failures.join(' || ') : 'none')); save();
  await p.close();
  for (const rel of TEACHER_PAGES) await visit(ctx, 'owner', rel.startsWith('teacher-home') ? rel : q(rel));
  await ctx.close();
  expect(failures, 'Admin sidebar items must each show their own page').toEqual([]);
});

test('boy: every student page', async ({ browser }) => {
  const ctx = await newCtx(browser); const p = await ctx.newPage();
  await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await p.locator('#studentNameInput').fill(boy!.name); await p.locator('#classPinInput').fill(boy!.passcode); await p.locator('#studentSignInBtn').click();
  // A boy who is in several classes (leftover temporary test classes on staging) is asked which class: pick Test Class Alef.
  await p.getByRole('button', { name: /Test Class Alef/i }).click({ timeout: 15000 }).catch(() => undefined);
  await p.locator('#studentBar').waitFor({ state: 'visible', timeout: 60000 });
  await p.waitForTimeout(3000);
  await p.screenshot({ path: path.join(SHOTS, 'boy-home.png') }); await p.close();
  for (const rel of STUDENT_PAGES) await visit(ctx, 'boy', rel);
  await ctx.close();
});
