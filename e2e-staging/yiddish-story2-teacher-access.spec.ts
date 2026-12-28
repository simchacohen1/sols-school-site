import { test } from '@playwright/test';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadCredentials } from './staging-common';
import { teacherAccessFlow } from './yiddish-access-flow';

// Issue 1580: the teacher's open steps alone decide who may use Yiddish Story 2; finishing Story 1 is not needed.
// The real teacher page and the real boys' pages talk here to THIS BRANCH'S server code (backend/functions/yiddish-service/core.cjs), running
// inside the test with made-up records in memory. The deployed staging function has its own spec: yiddish-story2-deployed-function.spec.ts.
const { makeService } = createRequire(path.resolve('package.json'))('./backend/functions/yiddish-service/core.cjs');
const SITE = String(process.env.FTT_YACCESS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/.test(SITE)) throw new Error('FTT_YACCESS_PREVIEW must be a fun-torah-tools-staging preview address.');
const CLASS = String(process.env.FTT_YACCESS_CLASS || '');
const SHOTS = process.env.FTT_YACCESS_SHOTS || path.join('staging-results', 'yaccess-shots');
const credentials = loadCredentials();
const boys = ['A1', 'A2'].map(k => credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name.endsWith(k)));
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !CLASS || !boys[0] || !boys[1] || !owner, 'NOT VERIFIED: needs the staging preview, the run\'s own class and the fictional staging credentials.');
test.setTimeout(5 * 60 * 1000);

test('the teacher opens and closes Story 2; boys with none and part of Story 1 follow it, on the page and on the server', async ({ browser }) => {
  const memory: Record<string, any> = {}, classPath = 'b3Games/workspaces/b3-2026/classes/' + CLASS;
  const classRow: any = memory[classPath] = { active: true, members: {}, toolGrants: {} };
  memory['b3Games/workspaces/b3-2026/teachers/teacher'] = { active: true, classIds: { [CLASS]: true } };
  const service = makeService({
    get: async (p: string) => structuredClone(memory[p] ?? null),
    set: async (p: string, v: any) => { memory[p] = v; },
    tx: async (p: string, f: (v: any) => any) => { const v = f(structuredClone(memory[p] ?? null)); if (v !== undefined) memory[p] = v; },
  }, async () => ({ uid: 'teacher', email: 'teacher@test', email_verified: true }));
  const run = await teacherAccessFlow({ browser, site: SITE, classId: CLASS, shots: SHOTS, boys: boys as any, teacher: owner!, backend: {
    get: async p => structuredClone(memory[p] ?? null),
    set: async (p, v) => { if (p === classPath + '/toolGrants/yiddish') classRow.toolGrants.yiddish = v; else memory[p] = v; },
    addBoy: async (id, name, passcode) => {
      memory['b3Games/students/' + id + '/profile'] = { name, passcode, active: true };
      memory['b3Games/students/' + id + '/memberships'] = { a: { workspaceId: 'b3-2026', classId: CLASS, active: true } };
      classRow.members[id] = { name, active: true };
    },
    attach: async (page, who) => {
      await page.exposeFunction('__realYiddish', async (body: any) => { try { return { value: await service(body, who) }; } catch (e: any) { return { error: String(e.message), status: e.code || 500, details: e.details }; } });
      await page.addInitScript(() => {
        Object.defineProperty(window, 'YiddishStagingFixture', { set() { /* the page's stand-in is not used here */ }, get: () => async (action: string, data: any) => {
          const r = await (window as any).__realYiddish({ action, token: sessionStorage.getItem('yiddishSession'), ...data });
          if (r.error) throw Object.assign(new Error(r.error), { status: r.status, details: r.details });
          return r.value;
        } });
      });
    },
  } });
  await run.close();
});
