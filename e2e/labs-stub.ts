import type { Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// My lab (labs/manage.html) with this branch's own files, a pretend sign-in and a pretend teacherLabs server. No network, no Firebase.
export const SITE = 'https://labs.test';
const LABS = path.resolve(__dirname, '..', 'labs');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
export type Sent = { action: string; id?: string; name?: string; classIds?: string[]; html?: string };

export async function openMyLab(page: Page, tools: any[] = []) {
  const sent: Sent[] = [], outside: string[] = [];
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (/teacherLabs$/.test(url.pathname)) {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const body = route.request().postDataJSON() as Sent;
      if (body.action === 'mine') return route.fulfill({ headers, json: { lab: 'test', tools, classes: [{ id: 'c1', name: 'Test class' }], maxBytes: 5 * 1024 * 1024 } });
      sent.push(body);
      return route.fulfill({ headers, json: { id: body.id || 'lb_new' } });
    }
    if (url.origin !== SITE) { outside.push(url.href); return route.abort(); }
    const file = path.join(LABS, url.pathname.replace(/^\/labs\//, ''));
    if (url.pathname.startsWith('/labs/') && file.startsWith(LABS + path.sep) && fs.existsSync(file)) return route.fulfill({ contentType: TYPES[path.extname(file)] || 'text/plain', body: fs.readFileSync(file) });
    if (/firebase-app-compat/.test(url.pathname)) return route.fulfill({ contentType: 'text/javascript', body: "window.firebase={apps:[1],auth:function(){return{currentUser:{getIdToken:function(){return Promise.resolve('test')}}}}};" });
    return route.fulfill({ contentType: url.pathname.endsWith('.js') ? 'text/javascript' : 'text/plain', body: '' });
  });
  await page.goto(SITE + '/labs/manage.html');
  await page.locator('#app').waitFor();
  await page.waitForLoadState('networkidle');
  return { sent, outside };
}
