import { test, expect, type Page, type Browser } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { loadCredentials, signInStudent, signInAdult, expectStagingIsolation } from './staging-common';

// Yiddish readers: words are colored by the order of the stories and steps only (issue 1579): green = introduced in an earlier
// story or step, blue = learning now. A teacher with no student session and two boys with opposite progress see the same colors.
// On staging the Yiddish server is stood in for by the page (yiddish/api.js); made-up progress is put in each boy's own tab only.
const SITE = String(process.env.FTT_YVOCAB_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/.test(SITE)) throw new Error('FTT_YVOCAB_PREVIEW must be a fun-torah-tools-staging preview address.');
const RUN_CLASS = String(process.env.FTT_YVOCAB_CLASS || '');
const SHOTS = process.env.FTT_YVOCAB_SHOTS || path.join('staging-results', 'yiddish-story2-vocab-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boys = ['A1', 'A2'].map(k => credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name.endsWith(k)));
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher') || credentials?.adultAccounts.find(a => a.role === 'owner');
test.skip(!boys[0] || !boys[1] || !teacherAccount || !SITE, 'NOT VERIFIED: needs FTT_YVOCAB_PREVIEW and the fictional staging credentials.');
test.use({ viewport: { width: 1366, height: 768 } });
test.setTimeout(240000);

const box: any = { window: {} };
for (const f of ['content.js', 'story2/story.js', 'story2/words.js', 'story2/word-times.js']) vm.runInNewContext(fs.readFileSync(path.join('yiddish', f), 'utf8'), box);
const words1: any[] = box.window.YIDDISH_CONTENT.words, C = box.window.YIDDISH_STORY_2_CONTENT, paras: string[] = box.window.YIDDISH_STORY_2.paras, times = box.window.YIDDISH_STORY_2_WORD_TIMES.paras;
const id = (yi: string) => [...words1, ...C.words].find(w => w.yi === yi).id;
const plain = (s: string) => s.replace(/ײ/g, 'יי').replace(/װ/g, 'וו').replace(/ױ/g, 'וי').replace(/[֑-ׇ]/g, '');

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const VISIBLE = '#text .para:not([hidden]) .vw';
// Every colored word on the screen in order, with its kind: compared between the teacher and the boys.
const colors = (page: Page) => page.$$eval(VISIBLE, a => a.map(e => (e.textContent || '') + ':' + [...e.classList].filter(c => c !== 'vw').join(' ')));
const byWord = (list: string[]) => { const out: Record<string, string[]> = {}; for (const x of list) { const i = x.lastIndexOf(':'), k = plain(x.slice(0, i)); out[k] = [...new Set([...(out[k] || []), x.slice(i + 1)])]; } return out; };
const toWord = (page: Page, word: string) => page.evaluate(w => { const el = [...document.querySelectorAll<HTMLElement>('#text .para:not([hidden]) .vw')].find(e => (e.textContent || '').replace(/[\u0591-\u05C7]/g, '') === w); el?.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior }); }, word);
// The reader itself is on top: no class chooser, lock or other cover over it.
const uncovered = (page: Page, sel: string) => expect.poll(() => page.evaluate(q => ['#text', q].every(x => { const e = document.querySelector(x), r = e?.getBoundingClientRect(); if (!e || !r || !r.width) return false; const top = document.elementFromPoint(r.x + r.width / 2, r.y + Math.min(r.height / 2, 200)); return !!top && (e === top || e.contains(top)); }), sel), { message: 'nothing covers the story', timeout: 30000 }).toBe(true);
const LEGEND = ['Previously introduced', 'Learning now'];
const errors: string[] = [];
// The class's own Story 1 list, as the server gives it to its boys (status) and its teacher (teacherStory1Words): here the teacher took one
// word out. With ?noList=1 the server does not give it, as before pull request 1582 is live.
const REMOVED = 'שיינע', CLASS_WORDS = words1.filter(w => w.yi !== REMOVED).map(w => w.id);
const withClassWords = (list: string[]) => {
  let api: any; const none = () => new URLSearchParams(location.search).get('noList') === '1';
  Object.defineProperty(window, 'YiddishAPI', { configurable: true, get: () => api, set: v => {
    const call = v.call.bind(v); api = v;
    v.call = async (action: string, data: any) => {
      if (action === 'teacherStory1Words') { if (none()) throw new Error('Unknown teacher action.'); return { classId: data.classId, story1Words: list }; }
      const r = await call(action, data); if (action === 'status' && data?.story === 2) { if (none()) delete r.story1Words; else r.story1Words = list; } return r;
    };
  } });
};
const open = async (browser: Browser) => { const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage(); page.on('pageerror', e => errors.push(e.message)); await page.addInitScript(withClassWords, CLASS_WORDS); return page; };
const step2 = async (page: Page, s: number) => { await page.locator('#lessonSelect').selectOption(String(s)); return colors(page); };

async function signInBoy(page: Page, boy: { name: string; passcode: string; classId: string }) {
  if (!RUN_CLASS) return signInStudent(page, boy, SITE);
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + RUN_CLASS.slice(5), exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

test('teacher and two boys with opposite progress see the same curriculum colors in both stories', async ({ browser }) => {
  const [teacher, strong, weak] = [await open(browser), await open(browser), await open(browser)];
  // One boy learned everything; the other was asked every Story 1 word and knows none.
  const saved = [
    { 1: { words: Object.fromEntries(words1.map(w => [w.id, { credits: 2, rounds: 2 }])) }, 2: { words: Object.fromEntries(C.words.map((w: any) => [w.id, { credits: 2, rounds: 2 }])) } },
    { 1: { words: Object.fromEntries(words1.map(w => [w.id, { credits: 0, rounds: 1 }])) }, 2: { words: {} } },
  ];
  const openBoy = async (page: Page, i: number) => {
    await signInBoy(page, boys[i]!);
    await page.evaluate(v => sessionStorage.setItem('yiddishStagingProgress', v), JSON.stringify(saved[i]));
    await page.goto(SITE + '/yiddish/index.html?stagingStory2Open=6', { waitUntil: 'domcontentloaded' });
    await expectStagingIsolation(page);
    await expect(page.locator('#lesson')).toBeVisible({ timeout: 60000 });
  };
  await Promise.all([signInAdult(teacher, teacherAccount!, SITE), openBoy(strong, 0), openBoy(weak, 1)]);

  // ---- Story 2 ----
  await Promise.all([teacher, strong, weak].map(p => p.goto(SITE + '/yiddish/story2/index.html?part=5' + (p === teacher ? '&class=TEST-ALEF' : ''), { waitUntil: 'domcontentloaded' })));
  for (const p of [teacher, strong, weak]) { await expect(p.locator('#lessonCount')).toHaveText('Step 6 of 8', { timeout: 60000 }); await expect(p.locator('#vocabLegend span')).toHaveText(LEGEND); await uncovered(p, '#vocabLegend'); }
  expect(await teacher.evaluate(() => sessionStorage.getItem('yiddishSession')), 'the teacher has no student session').toBeNull();
  for (const p of [strong, weak]) await expect.poll(() => p.$$eval('#lessonSelect option', a => a.map(o => (o as HTMLOptionElement).disabled))).toEqual([false, false, false, false, false, false, true, true]);

  // The teacher's colors switch from the standard list to his class's own list once his sign-in is confirmed.
  await expect.poll(async () => byWord(await colors(teacher))[REMOVED], { message: "taken out of the class's Story 1 lessons: not marked as introduced", timeout: 30000 }).toBeUndefined();
  await expect(teacher.locator('#vocabLegend span')).toHaveText(LEGEND);
  const six = await colors(teacher), words = byWord(six);
  for (const yi of ['נעכטן', 'גוטע']) { expect(C.known[5]).not.toContain(id(yi)); expect(words[yi], yi).toEqual(['earlier']); }   // Story 1, not on the step's review list
  expect(paras.slice(C.steps[5].first, C.steps[5].last + 1).some(t => plain(t).split(/[^א-ת]+/).includes(REMOVED)), 'the removed word is in the text').toBe(true);
  expect(words[REMOVED], 'taken out of the class\'s Story 1 lessons: not marked as introduced').toBeUndefined();
  expect(words['קעניג']).toEqual(['earlier']);                                              // Story 2, step 1
  for (const yi of ['מלכה', 'פאפיר', 'פען', 'מדינה']) expect(words[yi], yi).toEqual(['now']);
  for (const yi of Object.keys(words)) expect([...words1, ...C.words.filter((w: any) => w.step <= 5)].map(w => w.yi)).toContain(yi);   // nothing else is colored
  for (let s = 0; s < 6; s++) { const t = await step2(teacher, s); expect(t.length).toBeGreaterThan(0); expect(await step2(strong, s), 'step ' + (s + 1)).toEqual(t); expect(await step2(weak, s), 'step ' + (s + 1)).toEqual(t); }
  const one = byWord(await step2(teacher, 0));
  expect(one['קעניג']).toEqual(['now']); expect(one['געלט']).toEqual(['earlier']); expect(one['פאפיר']).toBeUndefined(); expect(one['טערקי']).toBeUndefined();
  await toWord(teacher, 'קעניג'); await teacher.waitForTimeout(700); await shot(teacher, 'teacher-story2-step1');
  for (const [p, who] of [[teacher, 'teacher'], [strong, 'boy-who-learned-everything'], [weak, 'boy-who-knows-none-yet']] as [Page, string][]) {
    await step2(p, 5); await toWord(p, 'נעכטן'); await p.waitForTimeout(700); await uncovered(p, '#vocabLegend'); await shot(p, 'story2-step6-' + who);
  }
  await expect(weak.locator('#lessonNext')).toBeDisabled();

  // The original text and every word's time are exactly the same after coloring.
  const now = await teacher.$$eval('#text .para:not(.en)', a => a.map(e => ({ text: e.textContent, times: [...e.querySelectorAll<HTMLElement>('.w')].map(w => [Number(w.dataset.s), Number(w.dataset.e)]) })));
  expect(now.map(x => x.text)).toEqual(paras);
  now.forEach((x, p) => { if (times[p]) expect(x.times, 'paragraph ' + p).toEqual(times[p].t); });

  // The spoken word: solid orange with a ring at its own time, then green again.
  await expect.poll(() => teacher.locator('#audio').evaluate((a: HTMLAudioElement) => a.readyState), { timeout: 60000 }).toBeGreaterThan(0);
  const at = await teacher.evaluate(() => { const v = document.querySelector('.para:not([hidden]) .vw.earlier')!, w = v.closest<HTMLElement>('.w')!; w.id = 'spoken-word'; return (Number(w.dataset.s) + Number(w.dataset.e)) / 2; });
  await teacher.locator('#audio').evaluate((a: HTMLAudioElement, t) => { a.currentTime = t; }, at);
  const spoken = teacher.locator('#spoken-word');
  await expect(spoken).toHaveClass(/\bon\b/, { timeout: 20000 });
  expect(await spoken.evaluate(e => { const v = getComputedStyle(e.querySelector('.vw')!), s = getComputedStyle(e); return [s.backgroundColor, v.backgroundColor, s.boxShadow !== 'none']; })).toEqual(['rgb(255, 176, 32)', 'rgba(0, 0, 0, 0)', true]);
  await spoken.evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior })); await teacher.waitForTimeout(500);
  await shot(teacher, 'teacher-spoken-word');
  await teacher.locator('#audio').evaluate((a: HTMLAudioElement, t) => { a.currentTime = t; }, at + 8);
  await expect(spoken).not.toHaveClass(/\bon\b/, { timeout: 20000 });
  expect(await teacher.evaluate(() => document.scrollingElement!.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
  const [legend, text] = [await teacher.locator('#vocabLegend').boundingBox(), await teacher.locator('#text').boundingBox()];
  expect(legend!.y + legend!.height).toBeLessThanOrEqual(text!.y + 1);

  // The one-time teacher signal answers before his sign-in is ready ("not a teacher"): the class's own list still arrives.
  const early = await teacher.context().newPage(); early.on('pageerror', e => errors.push(e.message)); await early.addInitScript(withClassWords, CLASS_WORDS);
  await early.addInitScript(() => Object.defineProperty(window, 'B3TeacherAccountReady', { configurable: true, get: () => Promise.resolve({ authorized: false }), set: () => {} }));
  await early.goto(SITE + '/yiddish/story2/index.html?part=5&class=TEST-ALEF', { waitUntil: 'domcontentloaded' });
  await expect.poll(async () => { const w = byWord(await colors(early)); return [w[REMOVED], w['קעניג']]; }, { timeout: 45000 }).toEqual([undefined, ['earlier']]);
  await expect(early.locator('#vocabLegend span')).toHaveText(LEGEND); await early.close();

  // The server does not give the class's list: the standard list, and the legend says so, for the teacher and the boys.
  for (const p of [teacher, strong]) {
    await p.goto(SITE + '/yiddish/story2/index.html?part=5&noList=1' + (p === teacher ? '&class=TEST-ALEF' : ''), { waitUntil: 'domcontentloaded' });
    await expect(p.locator('#vocabLegend span')).toHaveText(['Previously introduced (standard word list)', 'Learning now'], { timeout: 60000 });
    await expect.poll(async () => byWord(await colors(p))[REMOVED]).toEqual(['earlier']);
  }
  await uncovered(teacher, '#vocabLegend'); await shot(teacher, 'teacher-class-list-not-known');

  // ---- Story 1 ----
  // Staging has no Yiddish server, so the teacher's lesson settings are answered here with the standard lesson; the rest is the real page.
  await teacher.route(u => u.pathname.endsWith('/yiddish/api.js'), route => route.fulfill({ contentType: 'text/javascript', body: `window.YiddishAPI={async call(action,data){if(action!=='teacherLoad')throw Error('unexpected '+action);const W=window.YIDDISH_CONTENT.words;return {storyGranted:true,storyTimes:null,config:{version:0,unlocked:{[data.classId]:0},sections:[0,1,2,3].map(g=>({start:g*300,end:g===3?1194:(g+1)*300,first:[0,10,17,26][g],last:[9,16,25,35][g],verified:true,words:W.filter(w=>w.group===g).map(w=>w.id)}))}}}};` }));
  const seen: string[][] = [];
  for (const where of ['section=0&part=0', 'section=2&part=1', 'section=1']) {
    const lists: string[][] = [];
    for (const p of [teacher, strong, weak]) {
      await p.goto(SITE + '/yiddish/story.html?' + where + (p === teacher ? '&class=TEST-ALEF' : ''), { waitUntil: 'domcontentloaded' });
      await expect(p.locator('.vw-legend span'), where).toHaveText(LEGEND, { timeout: 60000 });
      await uncovered(p, '.vw-legend');
      lists.push(await colors(p));
    }
    expect(lists[0].length, where).toBeGreaterThan(0);
    expect(lists[1], where).toEqual(lists[0]); expect(lists[2], where).toEqual(lists[0]);
    seen.push(lists[0]);
    // The kind follows the step order: 4 words a step, 2 steps a section.
    const [g, part] = [Number(where.match(/section=(\d)/)![1]), where.match(/part=(\d)/)?.[1]];
    const first = g * 2 + Number(part || 0), last = part === undefined ? g * 2 + 1 : first;
    for (const [yi, kinds] of Object.entries(byWord(lists[0]))) { const k = Math.floor(words1.findIndex(w => w.yi === yi) / 4); expect(k, yi).toBeLessThanOrEqual(last); expect(kinds, yi).toEqual([k >= first ? 'now' : 'earlier']); }
    if (where === 'section=2&part=1') { await teacher.waitForTimeout(700); await shot(teacher, 'teacher-story1-step6'); await shot(weak, 'story1-step6-boy-who-knows-none-yet'); }
  }
  expect(seen[0].every(x => x.endsWith(':now')), 'nothing comes before Story 1, step 1').toBe(true);

  // Reading changed nobody's progress.
  for (const [i, p] of [strong, weak].entries()) expect(JSON.parse(await p.evaluate(() => sessionStorage.getItem('yiddishStagingProgress') || ''))).toEqual(JSON.parse(JSON.stringify(saved[i])));
  expect(errors).toEqual([]);
});

// Only yes/no facts about each sign-in answer and list request; no names, tokens or passcodes.
const traceSignIn = () => {
  const log: string[] = (window as any).__trace = [], t0 = Date.now(), add = (x: string) => log.push(((Date.now() - t0) / 1000).toFixed(1) + 's ' + x);
  let site: any, n = 0;
  Object.defineProperty(window, 'B3SiteSettings', { configurable: true, get: () => site, set: v => {
    site = v; const real = v.onAuthStateChanged; if (!real) return; const listen = real.bind(v);
    v.onAuthStateChanged = (cb: any) => { const me = ++n; add('listener ' + me); return listen((user: any, ok: any, access: any) => { add('answer to ' + me + ': user ' + !!user + ', teacher ' + !!ok); return cb(user, ok, access); }); };
  } });
  addEventListener('unhandledrejection', e => add('unhandled ' + String((e.reason && (e.reason.code || e.reason.name)) || 'error').slice(0, 60)));
};
const traceList = () => {
  const d = Object.getOwnPropertyDescriptor(window, 'YiddishAPI')!;
  Object.defineProperty(window, 'YiddishAPI', { configurable: true, get: d.get, set: v => { d.set!.call(window, v); const call = v.call; v.call = async (a: string, x: any) => { const log = (window as any).__trace; try { const r = await call(a, x); log.push(a + ' ok'); return r; } catch (e: any) { log.push(a + ' failed: ' + String(e.message).slice(0, 80)); throw e; } }; } });
};
test('the teacher gets the class\'s own Story 1 words every time he opens Story 2', async ({ browser }) => {
  const teacher = await open(browser); await teacher.addInitScript(traceSignIn); await teacher.addInitScript(traceList);
  await signInAdult(teacher, teacherAccount!, SITE);
  const bad: string[] = [];
  for (let i = 1; i <= 8; i++) {
    await teacher.goto(SITE + '/yiddish/story2/index.html?part=5&class=TEST-ALEF', { waitUntil: 'domcontentloaded' });
    const good = await expect.poll(async () => { const w = byWord(await colors(teacher).catch(() => [])); return !w[REMOVED] && !!w['קעניג']; }, { timeout: 15000 }).toBe(true).then(() => true, () => false);
    if (!good) bad.push('open ' + i + ': ' + (await teacher.evaluate(() => (window as any).__trace)).join(' | '));
  }
  expect(bad, 'opens that kept the standard list').toEqual([]);
  expect(errors).toEqual([]);
});
