import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs/promises';

const fixture = {
  schools: { north: { name: 'Fictional North' }, south: { name: 'Fictional South' } },
  classes: {
    alpha: { name: 'Room Alpha', schoolId: 'north', toolGrants: { 'weekly-quiz': true, yiddish: false } },
    beta: { name: 'Room Beta', schoolId: 'north', toolGrants: { halacha: true } },
    retired: { name: 'Room Retired', schoolId: 'north', active: false, toolGrants: { gematria: true } },
    gamma: { name: 'Room Gamma', schoolId: 'south', toolGrants: { yiddish: true } }
  },
  teacherInvites: {
    teacher_example_test: { name: 'Ari, Fictional', email: 'teacher@example.test', schoolId: 'north', active: true, classIds: { alpha: true, beta: true, retired: true } },
    bina_example_test: { name: 'Bina Fictional', email: 'bina@example.test', schoolId: 'south', active: true, classIds: { gamma: true } },
    carmi_example_test: { name: 'Carmi Fictional', email: 'carmi@example.test', active: false }
  }
};
const origin = 'https://tool-overview.test';
const C = 'b3Games/workspaces/b3-2026/classes/';

async function openAdministration(page: Page, email: string, emailVerified: boolean, hash = '') {
  const reads: string[] = [];
  const errors: string[] = [];
  const writes: Record<string, unknown>[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.exposeFunction('recordRead', (path: string) => { reads.push(path); });
  await page.exposeFunction('recordWrite', (json: string) => { writes.push(JSON.parse(json)); });
  await page.route('https://www.gstatic.com/**', route => route.fulfill({ body: '' }));
  await page.route(origin + '/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes('/vendor/firebase/')) return route.fulfill({ contentType: 'text/javascript', body: '' }); // pages load our own copy first
    if (path === '/firebase-config.js') {
      // Run the real Owner Admin page against a fictional workspace. Writes are only recorded, never sent anywhere.
      return route.fulfill({ contentType: 'text/javascript', body: `
        const user = ${JSON.stringify({ email, emailVerified })};
        const fixture = ${JSON.stringify(fixture)};
        const auth = { currentUser: null, onAuthStateChanged(callback) { this.callback = callback; callback(null); },
          signInWithPopup() { this.currentUser = user; return this.callback(user); } };
        window.firebase = {
          apps: [{}], auth: Object.assign(() => auth, { GoogleAuthProvider: class {} }),
          database: () => ({ ref: path => ({
            async update(updates) { await window.recordWrite(JSON.stringify(updates)); },
            async once() {
              await window.recordRead(path);
              // A single class (.../classes/<id>) is readable; the whole classes node is not, like the hardened rules.
              const parts = path.split('/');
              if (parts[parts.length - 1] === 'classes') throw new Error('permission_denied at /' + path);
              const value = parts[parts.length - 2] === 'classes' ? fixture.classes[parts[parts.length - 1]] : fixture[parts[parts.length - 1]];
              return { val: () => value || null };
            }
          }) })
        };
        // Owner Admin signs in through the shared B3SiteSettings.signInWithGoogle() (via teacher-signin.js).
        window.B3SiteSettings = { signInWithGoogle: async () => { await auth.signInWithPopup(); return user; } };
      ` });
    }
    if (path === '/owner-admin.html') {
      const html = await fs.readFile('owner-admin.html', 'utf8');
      return route.fulfill({ contentType: 'text/html', body: html.replaceAll('simcha5770@gmail.com', 'owner@example.test') });
    }
    if (path.endsWith('.js')) {
      return route.fulfill({ contentType: 'text/javascript', body: await fs.readFile('.' + path) });
    }
    return route.fulfill({ status: 204 });
  });
  await page.goto(origin + '/owner-admin.html?embedded=1' + hash);
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  return { reads, errors, writes };
}

test('By teacher: alphabetical list, grouped switches, a switch saves at once with Undo and skips retired classes', async ({ page }) => {
  const { reads, errors, writes } = await openAdministration(page, 'owner@example.test', true);
  await page.getByRole('button', { name: 'Tool access overview' }).click();

  const list = page.locator('#taTeacherList');
  await expect(list.locator('.ta-item')).toHaveCount(3);
  expect(await list.locator('.ta-item').evaluateAll(els => els.map(e => e.firstChild!.textContent))).toEqual(['Ari, Fictional', 'Bina Fictional', 'Carmi Fictional']);
  await expect(page.locator('#taTeacherDetail h3')).toHaveText('Ari, Fictional');
  await expect(page.locator('#taTeacherDetail')).toContainText('Room Retired');
  await expect(page.locator('#toolAccessHelp')).toContainText('Tools are granted per class');

  // Three groups, in this order, and tools are alphabetical inside each group.
  expect(await page.locator('#taTeacherDetail .ta-group h4').allTextContents()).toEqual(['Learning tools', 'Games', 'Class tools']);
  for (const group of await page.locator('#taTeacherDetail .ta-group').all()) {
    const names = await group.locator('.ta-sw .nm').evaluateAll(els => els.map(e => e.firstChild!.textContent!));
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  }
  await expect(page.getByRole('switch', { name: 'Quiz Center for Ari, Fictional' })).toHaveAttribute('aria-checked', 'mixed');
  // His two active classes differ (Quiz Center only in Alpha, Halacha only in Beta): said clearly, retired class listed apart.
  await expect(page.locator('.ta-diff')).toContainText('His classes differ in 2 tools: Halacha, Quiz Center');
  await expect(page.locator('.ta-classes')).toContainText('Room Alpha');
  await expect(page.locator('.ta-classes')).toContainText('Not active: Room Retired');
  await expect(page.getByRole('switch', { name: 'Quiz Center in Room Alpha for Ari, Fictional' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('switch', { name: 'Quiz Center in Room Beta for Ari, Fictional' })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('switch', { name: 'Gematria for Ari, Fictional' })).toHaveAttribute('aria-checked', 'false');

  // Flip Gematria on: saved at once (no confirm), written to Ari's two ACTIVE classes only, with Saved + Undo.
  page.on('dialog', d => { throw new Error('a single switch must not ask first: ' + d.message()); });
  await page.getByRole('switch', { name: 'Gematria for Ari, Fictional' }).click();
  await expect(page.locator('#toolAccessUndoBar')).toContainText('Saved');
  await expect(page.getByRole('switch', { name: 'Gematria for Ari, Fictional' })).toHaveAttribute('aria-checked', 'true');
  expect(writes).toEqual([{ [C + 'alpha/toolGrants/gematria']: true, [C + 'beta/toolGrants/gematria']: true }]);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('#toolAccessUndoBar')).toContainText('Undone');
  await expect(page.getByRole('switch', { name: 'Gematria for Ari, Fictional' })).toHaveAttribute('aria-checked', 'false');
  expect(writes[1]).toEqual({ [C + 'alpha/toolGrants/gematria']: null, [C + 'beta/toolGrants/gematria']: null });

  // A teacher with no active classes cannot be switched.
  await list.getByText('Carmi Fictional').click();
  await expect(page.getByRole('switch', { name: 'Halacha for Carmi Fictional' })).toBeDisabled();

  // Search and school filter.
  await page.getByRole('searchbox', { name: 'Search teachers' }).fill('BINA');
  await expect(list.locator('.ta-item')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Search teachers' }).clear();
  await page.getByRole('combobox', { name: 'Filter by school' }).selectOption('south');
  await expect(list.locator('.ta-item')).toHaveCount(1);
  await expect(list).toContainText('Bina Fictional');

  // Classes are read one by one (IDs come from the teacher invitations); the whole classes node is never read.
  expect(reads.map(path => /\/classes\/[^/]+$/.test(path) ? 'classes/' + path.split('/').pop() : path.split('/').pop()))
    .toEqual(['teacherInvites', 'classes/alpha', 'classes/beta', 'classes/retired', 'classes/gamma', 'schools', 'students']);
  expect(errors).toEqual([]);
});

test('By teacher: a small per-class switch changes one class only; a mixed main switch gives the tool to all classes', async ({ page }) => {
  const { writes } = await openAdministration(page, 'owner@example.test', true);
  await page.getByRole('button', { name: 'Tool access overview' }).click();
  page.on('dialog', d => { throw new Error('a switch must not ask first: ' + d.message()); });
  const main = page.getByRole('switch', { name: 'Yiddish for Ari, Fictional', exact: true });
  await expect(main).toHaveAttribute('aria-checked', 'false');

  await page.getByRole('switch', { name: 'Yiddish in Room Beta for Ari, Fictional' }).click();
  await expect(page.locator('#toolAccessUndoBar')).toContainText('Room Beta');
  expect(writes).toEqual([{ [C + 'beta/toolGrants/yiddish']: true }]);
  await expect(main).toHaveAttribute('aria-checked', 'mixed');
  await expect(page.getByRole('switch', { name: 'Yiddish in Room Alpha for Ari, Fictional' })).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('.ta-diff')).toContainText('Yiddish');

  // Mixed -> one click gives it to every active class (only Alpha still needs it).
  await main.click();
  expect(writes[1]).toEqual({ [C + 'alpha/toolGrants/yiddish']: true });
  await expect(main).toHaveAttribute('aria-checked', 'true');
  // On for all -> one click takes it from every class.
  await main.click();
  expect(writes[2]).toEqual({ [C + 'alpha/toolGrants/yiddish']: false, [C + 'beta/toolGrants/yiddish']: false });
  await expect(main).toHaveAttribute('aria-checked', 'false');

  // A teacher with one active class has no per-class switches (the main switch is the class).
  await page.locator('[data-pick-teacher="bina_example_test"]').click();
  await expect(page.locator('.ta-cls')).toHaveCount(0);
  await expect(page.locator('.ta-diff')).toHaveCount(0);
});

test('By tool: every teacher alphabetical with a switch; Give to all / Remove from all confirm first', async ({ page }) => {
  const { errors, writes } = await openAdministration(page, 'owner@example.test', true);
  await page.getByRole('button', { name: 'Tool access overview' }).click();
  await page.getByRole('tab', { name: 'By tool' }).click();

  await page.locator('[data-pick-tool="yiddish"]').click();
  await expect(page.locator('#taToolHead h3')).toHaveText('Yiddish');
  const names = page.locator('#taToolTeachers .ta-sw .nm');
  expect(await names.evaluateAll(els => els.map(e => e.firstChild!.textContent))).toEqual(['Ari, Fictional', 'Bina Fictional', 'Carmi Fictional']);
  await expect(page.getByRole('switch', { name: 'Yiddish for Bina Fictional' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('switch', { name: 'Yiddish for Ari, Fictional' })).toHaveAttribute('aria-checked', 'false');

  // Cancelling the confirm changes nothing.
  page.once('dialog', d => { expect(d.message()).toContain('Give Yiddish to all 3 teachers listed?'); void d.dismiss(); });
  await page.getByRole('button', { name: 'Give to all' }).click();
  expect(writes).toEqual([]);

  page.once('dialog', d => { void d.accept(); });
  await page.getByRole('button', { name: 'Give to all' }).click();
  await expect(page.locator('#toolAccessUndoBar')).toContainText('Saved');
  expect(writes).toEqual([{ [C + 'alpha/toolGrants/yiddish']: true, [C + 'beta/toolGrants/yiddish']: true }]);
  await expect(page.getByRole('switch', { name: 'Yiddish for Ari, Fictional' })).toHaveAttribute('aria-checked', 'true');

  page.once('dialog', d => { expect(d.message()).toContain('Remove Yiddish from all 3 teachers listed?'); void d.accept(); });
  await page.getByRole('button', { name: 'Remove from all' }).click();
  await expect(page.getByRole('switch', { name: 'Yiddish for Bina Fictional' })).toHaveAttribute('aria-checked', 'false');
  expect(writes[1]).toEqual({ [C + 'alpha/toolGrants/yiddish']: false, [C + 'beta/toolGrants/yiddish']: false, [C + 'gamma/toolGrants/yiddish']: false });

  // The tool search narrows the left list.
  await page.getByRole('searchbox', { name: 'Search tools' }).fill('halac');
  await expect(page.locator('#taToolList .ta-item')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('Bulk: tick teachers and tools, confirm, Turn on / Turn off, Saved with Undo', async ({ page }) => {
  const { writes, errors } = await openAdministration(page, 'owner@example.test', true);
  await page.getByRole('button', { name: 'Tool access overview' }).click();
  await page.getByRole('tab', { name: 'Bulk' }).click();
  const on = page.getByRole('button', { name: 'Turn on' }), off = page.getByRole('button', { name: 'Turn off' });
  await expect(on).toBeDisabled();
  await expect(off).toBeDisabled();

  // Teachers alphabetical; search + school filter; Select all takes the listed ones.
  expect(await page.locator('#taBulkTeachers .ta-check span').evaluateAll(els => els.map(e => e.firstChild!.textContent))).toEqual(['Ari, Fictional', 'Bina Fictional', 'Carmi Fictional']);
  await page.getByRole('searchbox', { name: 'Search teachers to change' }).fill('bina');
  await expect(page.locator('#taBulkTeachers .ta-check')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Search teachers to change' }).clear();
  await page.getByRole('button', { name: 'Select all' }).first().click();
  await expect(page.locator('#taBulkTeacherCount')).toHaveText('3 teachers ticked');
  // Tools grouped; search narrows; tick two.
  expect(await page.locator('#taBulkTools .ta-group h4').allTextContents()).toEqual(['Learning tools', 'Games', 'Class tools']);
  await page.getByRole('searchbox', { name: 'Search tools to change' }).fill('yidd');
  await page.getByRole('checkbox', { name: 'Yiddish' }).check();
  await page.getByRole('searchbox', { name: 'Search tools to change' }).fill('gemat');
  await page.getByRole('checkbox', { name: 'Gematria' }).check();
  await page.getByRole('searchbox', { name: 'Search tools to change' }).clear();
  await expect(page.locator('#taBulkToolCount')).toHaveText('2 tools ticked');
  await expect(page.locator('#taBulkSummary')).toHaveText('2 tools for 3 teachers');
  await expect(on).toBeEnabled();

  // Cancel: nothing is written.
  page.once('dialog', d => { expect(d.message()).toContain('Give 2 tools to 3 teachers?'); void d.dismiss(); });
  await on.click();
  expect(writes).toEqual([]);
  // Confirm: one save for all their ACTIVE classes (the retired class is skipped, classes that already have it are untouched).
  page.once('dialog', d => { void d.accept(); });
  await on.click();
  await expect(page.locator('#toolAccessUndoBar')).toContainText('Saved');
  expect(writes).toEqual([{
    [C + 'alpha/toolGrants/gematria']: true, [C + 'beta/toolGrants/gematria']: true, [C + 'gamma/toolGrants/gematria']: true,
    [C + 'alpha/toolGrants/yiddish']: true, [C + 'beta/toolGrants/yiddish']: true
  }]);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('#toolAccessUndoBar')).toContainText('Undone');
  expect(writes[1]).toEqual({
    [C + 'alpha/toolGrants/gematria']: null, [C + 'beta/toolGrants/gematria']: null, [C + 'gamma/toolGrants/gematria']: null,
    [C + 'alpha/toolGrants/yiddish']: false, [C + 'beta/toolGrants/yiddish']: null
  });

  // Turn off asks too, and the ticks stay for the next action.
  page.once('dialog', d => { expect(d.message()).toContain('Remove 2 tools from 3 teachers?'); void d.dismiss(); });
  await off.click();
  await page.getByRole('button', { name: 'Clear' }).first().click();
  await expect(on).toBeDisabled();
  expect(errors).toEqual([]);
});

test('Download CSV is kept', async ({ page }) => {
  await openAdministration(page, 'owner@example.test', true);
  await page.getByRole('button', { name: 'Tool access overview' }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('tool-access-overview.csv');
  const lines = (await fs.readFile((await download.path())!, 'utf8')).split('\r\n');
  expect(lines[0]).toContain('Name,School,Classes,');
  expect(lines[1]).toContain('"Ari, Fictional",Fictional North,"Room Alpha, Room Beta, Room Retired"');
  expect(lines).toHaveLength(5);
});

for (const [width, height] of [[1366, 768], [1280, 720], [1024, 700]] as const) {
  test(`one screen at ${width}x${height}: no page scrolling, no sideways scrolling, nothing sticking out`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openAdministration(page, 'owner@example.test', true);
    await page.getByRole('button', { name: 'Tool access overview' }).click();
    for (const tab of ['By teacher', 'By tool', 'Bulk']) {
      await page.getByRole('tab', { name: tab }).click();
      const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight }));
      expect(m.sw).toBeLessThanOrEqual(m.cw);
      expect(m.sh).toBeLessThanOrEqual(m.ch);
      const out = await page.evaluate(() => {
        const card = document.getElementById('toolAccessCard')!.getBoundingClientRect();
        return [...document.querySelectorAll('#toolAccessCard button, #toolAccessCard input, #toolAccessCard select')]
          .filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > card.right + 1 || r.left < card.left - 1); }).length;
      });
      expect(out).toBe(0);
    }
  });
}

for (const [email, verified] of [['teacher@example.test', true], ['owner@example.test', false]] as const) {
  test(`overview rejects ${verified ? 'a teacher' : 'an unverified owner email'}`, async ({ page }) => {
    const { reads, errors } = await openAdministration(page, email, verified, '#tool-access-overview/');
    await expect(page.locator('#gateMsg')).toContainText('This Google account is not');
    await expect(page.locator('#toolAccessCard')).toBeHidden();
    await expect(page.locator('#taTeacherList .ta-item')).toHaveCount(0);
    expect(reads).toEqual([]);
    expect(errors).toEqual([]);
  });
}
