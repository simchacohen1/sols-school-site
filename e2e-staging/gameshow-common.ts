import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, watchPage } from './staging-common';

// Shared by the Game Show browser tests: a real teacher screen and real boys' screens in the run's own temporary class.
export const W = 'b3Games/workspaces/b3-2026';
export const OUT = process.env.FTT_SHOT_DIR || path.join('staging-results', 'gameshow');
export const A1 = 'Test Student A1', A2 = 'Test Student A2', A3 = 'Test Student A3';

export const dbOp = (page: Page, op: 'get' | 'set' | 'update' | 'remove', p: string, value?: any) => page.evaluate(async ({ op, p, value }) => {
  const r = (window as any).firebase.database().ref(p);
  if (op === 'get') return (await r.once('value')).val();
  if (op === 'set') return r.set(value);
  if (op === 'update') return r.update(value);
  return r.remove();
}, { op, p, value });

export const buzzCall = (page: Page, body: any) => page.evaluate(async body => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/gameShowStudentAction', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return r.status;
}, body);

export class Show {
  ctxs: BrowserContext[] = []; problems: string[] = []; owner!: Page; teacher!: Page;
  creds = loadCredentials()!;
  // site = the branch's own preview (the shared SITE is the main staging address, which runs main's code).
  constructor(private browser: Browser, public cls: string, private site: string) {
    if (!/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(site)) throw new Error('must be a fun-torah-tools-staging address'); fs.mkdirSync(OUT, { recursive: true }); }
  get live() { return `questionSets/classes/${this.cls}/live`; }
  get set() { return `questionSets/classes/${this.cls}/set`; }
  async page() {
    const c = await this.browser.newContext({ viewport: { width: 1366, height: 768 } });
    this.ctxs.push(c);
    // A stand-in voice: remembers what is read aloud and "finishes" when the test says so.
    await c.addInitScript(() => {
      const w = window as any; w.__spoken = [];
      const voice = { speak(u: any) { w.__spoken.push(u.text); w.__finish = () => u.onend && u.onend(); }, cancel() {}, getVoices: () => [], speaking: false };
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: voice });
      w.SpeechSynthesisUtterance = class { text: string; constructor(t: string) { this.text = t; } };
    });
    const p = await c.newPage();
    await watchPage(p);
    p.on('pageerror', e => this.problems.push('error: ' + String(e.stack || e.message).slice(0, 400)));
    p.on('requestfailed', q => { if (/\.js(\?|$)/.test(q.url())) this.problems.push('script not loaded: ' + q.url().split('?')[0] + ' ' + q.failure()?.errorText); });
    await p.route('**/synthesizeSpeech', r => r.abort());
    return p;
  }
  async open(questions: any[], settings: any) {
    const adult = (f: (a: any) => boolean) => this.creds.adultAccounts.find(f)!;
    this.owner = await this.page();
    await signInAdult(this.owner, adult(a => a.role === 'owner'), this.site);
    await this.owner.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
    await dbOp(this.owner, 'set', `${W}/classes/${this.cls}/toolGrants/game-show`, true);
    await dbOp(this.owner, 'set', this.set, { title: 'Temp Game Show', questions });
    await dbOp(this.owner, 'set', this.live, { qIndex: 0, revealDelayOn: false, buzzerDelayOn: false, ...settings });
    this.teacher = await this.page();
    await signInAdult(this.teacher, adult(a => a.role === 'teacher' && a.classId === 'TEST-ALEF'), this.site);
    await this.teacher.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
    await this.teacher.goto(`${this.site}/game-show/teacher.html?class=${this.cls}`, { waitUntil: 'domcontentloaded' });
    const ready = (ms: number) => expect(this.teacher.locator('#qtext')).toContainText(questions[0].q, { timeout: ms });
    await ready(30000).catch(async () => {
      // Seen now and then, on main's code too: the teacher page stays blank. Say why, then reload once.
      console.log('TEACHER PAGE BLANK', JSON.stringify({ problems: this.problems, page: await this.teacher.evaluate(() => {
        const has = (n: string) => { try { return (0, eval)('typeof ' + n); } catch (e) { return String(e); } };
        return { state: document.readyState, link: document.getElementById('studentLinkText')?.textContent, passwordShown: document.getElementById('lockPassword')?.style.display !== 'none',
          firebase: has('firebase'), db: has('db'), gameRef: has('gameRef'), setRef: has('setRef'), questions: has('questions'), settings: has('B3SiteSettings'), apps: (window as any).firebase?.apps?.length };
      }) }));
      await this.teacher.reload({ waitUntil: 'domcontentloaded' });
      await ready(60000);
    });
    await expect(this.teacher.locator('#lockOverlay')).toBeHidden({ timeout: 30000 });
  }
  async boy(name: string) {
    const acct = this.creds.studentAccounts.find(s => s.name === name)!;
    const p = await this.page();
    await p.goto(this.site + '/', { waitUntil: 'domcontentloaded' });
    await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
    await p.locator('#studentNameInput').fill(acct.name);
    await p.locator('#classPinInput').fill(acct.passcode);
    await p.locator('#studentSignInBtn').click();
    const mine = p.getByRole('button', { name: `Temp Test ${this.cls.slice(5)}`, exact: true });
    await mine.or(p.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 }).catch(() => undefined);
    if (await mine.isVisible().catch(() => false)) await mine.click();
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
    await p.goto(`${this.site}/game-show/player.html?class=${this.cls}`, { waitUntil: 'domcontentloaded' });
    await expect(p.locator('#signedInName')).toContainText(name, { timeout: 60000 });
    return p;
  }
  shot(p: Page, name: string) { return p.screenshot({ path: path.join(OUT, name + '.png') }); }
  async close() {
    if (this.owner) for (const p of [this.set, this.live, `${W}/classes/${this.cls}/toolGrants/game-show`]) await dbOp(this.owner, 'remove', p).catch(() => undefined);
    for (const c of this.ctxs) await c.close().catch(() => undefined);
  }
}
