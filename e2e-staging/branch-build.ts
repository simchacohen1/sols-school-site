import type { Browser, BrowserContext } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';

// Staging allows about 50 preview channels. When they are all taken, a spec can still test ITS OWN branch: give the run the main staging
// address as preview_url, and this test's browsers get every page file from this checkout's own staging build (the same packaging as a
// preview). Only the test's browsers see it: nothing is deployed, the shared staging site is not changed. Data and functions are staging's.
const MAIN = 'https://fun-torah-tools-staging.web.app';
const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', woff2: 'font/woff2', mp3: 'audio/mpeg' };
export async function branchBuild(browser: Browser, site: string): Promise<Browser> {
  if (site !== MAIN) return browser;   // a preview: it already is the branch
  const root = path.resolve('staging-build');
  const text = await (await fetch(MAIN + '/staging/firebase-config.generated.js')).text(), m = /Object\.freeze\((\{.*?\})\)/.exec(text);
  const cfg = m && JSON.parse(m[1]);
  if (!cfg || cfg.projectId !== 'fun-torah-tools-staging') throw new Error('could not read the staging settings');
  fs.rmSync(root, { recursive: true, force: true });
  execFileSync(process.execPath, ['staging/package-site.cjs', process.cwd(), root], { env: { ...process.env, B3_STAGING_FIREBASE_API_KEY: cfg.apiKey, B3_STAGING_FIREBASE_AUTH_DOMAIN: cfg.authDomain, B3_STAGING_FIREBASE_DATABASE_URL: cfg.databaseURL, B3_STAGING_FIREBASE_PROJECT_ID: cfg.projectId, B3_STAGING_FIREBASE_STORAGE_BUCKET: cfg.storageBucket, B3_STAGING_FIREBASE_MESSAGING_SENDER_ID: cfg.messagingSenderId, B3_STAGING_FIREBASE_APP_ID: cfg.appId } });
  if (/b3-games/i.test(fs.readFileSync(path.join(root, 'firebase-config.js'), 'utf8'))) throw new Error('the build does not point at staging');
  const newContext = async (o?: Parameters<Browser['newContext']>[0]): Promise<BrowserContext> => {
    const c = await browser.newContext({ ...o, serviceWorkers: 'block' });
    await c.route(MAIN + '/**', route => {
      const p = decodeURIComponent(new URL(route.request().url()).pathname), file = path.join(root, p.endsWith('/') ? p + 'index.html' : p);
      if (p.startsWith('/__/')) return route.fallback();
      if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: 'not in this build' });
      return route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file).slice(1)] || 'application/octet-stream', headers: { 'cache-control': 'no-store' } });
    });
    return c;
  };
  return new Proxy(browser, { get: (t, k) => { if (k === 'newContext') return newContext; const v = Reflect.get(t, k, t); return typeof v === 'function' ? v.bind(t) : v; } });
}
