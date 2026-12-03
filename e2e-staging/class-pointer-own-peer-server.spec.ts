import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Class Pointer with our own PeerJS server (peer.sols.tools) and Cloudflare relay.
// Three runs in the session's OWN temporary class (scripts/staging-test-class.mjs):
//   1. our server healthy: teacher and student both connect through peer.sols.tools
//   2. our server unreachable: both fall back to 0.peerjs.com and still connect
//   3. our server healthy but direct connections forbidden (relay only): the student still connects through the Cloudflare relay
//   FTT_OWNPEER_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_OWNPEER_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_OWNPEER_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_OWNPEER_SHOTS || path.join('staging-results', 'own-peer-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
const studentAccount = credentials?.studentAccounts.find(a => a.classId === 'TEST-ALEF' && a.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount?.uid || !studentAccount, 'Needs FTT_OWNPEER_PREVIEW and the fictional staging credentials file.');
test.setTimeout(240000);

let CLASS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();

test.beforeAll(() => {
  CLASS = helper('create', '--name', 'own-peer', '--student', 'test_student_alef', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!;
});
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

type Mode = 'ours' | 'fallback' | 'relay-only';
async function newPage(browser: Browser, width: number, height: number, mode: Mode, sockets: string[]) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  if (mode === 'fallback') await ctx.route('https://peer.sols.tools/**', route => route.abort());
  if (mode === 'relay-only') {
    // Forbid direct connections: the browser may only use relay servers.
    await ctx.addInitScript(() => {
      const Orig = window.RTCPeerConnection;
      (window as any).RTCPeerConnection = function (cfg: any, ...rest: any[]) { return new Orig({ ...(cfg || {}), iceTransportPolicy: 'relay' }, ...rest); } as any;
      (window as any).RTCPeerConnection.prototype = Orig.prototype;
      (window as any).RTCPeerConnection.generateCertificate = (Orig as any).generateCertificate;
    });
  }
  const page = await ctx.newPage();
  page.on('websocket', ws => sockets.push(ws.url()));
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}

// teacherMode / studentMode default to `mode`. A split (teacher on one service, student on the other) must still connect:
// the student tries the other service when it cannot find the teacher.
async function run(browser: Browser, mode: Mode, expectHost: string, split?: { teacher: Mode; student: Mode; hosts: string[] }) {
  const sockets: string[] = [];
  const teacher = await newPage(browser, 1400, 900, split ? split.teacher : mode === 'relay-only' ? 'ours' : mode, sockets);
  const student = await newPage(browser, 1100, 850, split ? split.student : mode, sockets);

  await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });

  await student.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(student.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await student.locator('#studentNameInput').fill(studentAccount!.name);
  await student.locator('#classPinInput').fill(studentAccount!.passcode);
  await student.locator('#studentSignInBtn').click();
  const pick = student.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(student.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(student.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await expect(teacher.getByText(/^[1-9]\d* of \d+ joined/)).toBeVisible({ timeout: 120000 });
  await shot(teacher, mode + '-teacher-student-joined');
  await shot(student, mode + '-student-connected');

  const peerSockets = sockets.filter(u => /peerjs|peer\.sols\.tools/.test(u));
  expect(peerSockets.length, 'signalling sockets opened: ' + sockets.join(' | ')).toBeGreaterThan(0);
  if (split) for (const h of split.hosts) expect(peerSockets.some(u => u.includes(h)), 'a signalling socket on ' + h + ': ' + peerSockets.join(' | ')).toBe(true);
  else for (const u of peerSockets) expect(u).toContain(expectHost);
  await expect(teacher.locator('#error')).toBeHidden();
  return { teacher, student };
}

test('our server healthy: teacher and student connect through peer.sols.tools', async ({ browser }) => {
  const { teacher } = await run(browser, 'ours', 'peer.sols.tools');
  const opts = await teacher.evaluate(() => (window as any).ClassPointerPeerOptions());
  expect(opts.host).toBe('peer.sols.tools');
  expect(JSON.stringify(opts.config.iceServers)).toContain('turns:turn.cloudflare.com');
});

test('our server unreachable: both fall back to 0.peerjs.com and still connect', async ({ browser }) => {
  await run(browser, 'fallback', '0.peerjs.com');
});

// The live failure of 2 Dec: the teacher and the student were on DIFFERENT services and the student never found the teacher.
test('split: teacher on the free service, student on ours: the student still finds the teacher', async ({ browser }) => {
  await run(browser, 'ours', 'peer.sols.tools', { teacher: 'fallback', student: 'ours', hosts: ['0.peerjs.com', 'peer.sols.tools'] });
});
test('split: teacher on ours, student on the free service: the student still finds the teacher', async ({ browser }) => {
  await run(browser, 'ours', 'peer.sols.tools', { teacher: 'ours', student: 'fallback', hosts: ['0.peerjs.com', 'peer.sols.tools'] });
});

test('relay only (no direct connection allowed): the student still connects through the Cloudflare relay', async ({ browser }) => {
  await run(browser, 'relay-only', 'peer.sols.tools');
});
