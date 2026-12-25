import { type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// A local stand-in for the whole site (no network, no Firebase, no real classes), shared by the page sweeps that open
// every page as a signed-in teacher or as a student. Same wiring as e2e/teacher-quick-bar-every-page.spec.ts.
const ROOT = path.resolve(__dirname, '..', '..');
export const BASE = 'https://overlap.test';
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' };
const SKIP_DIR = /^(node_modules|\.git|\.claude|\.github|docs|vendor|e2e|e2e-monitor|tests|test-results|playwright-report|backend|scripts|staging-build|.preview-build|staging-results)$|^preview-|backup/i;

export function pages(dir = ''): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = dir ? dir + '/' + entry.name : entry.name;
    if (entry.isDirectory()) { if (!SKIP_DIR.test(entry.name)) out.push(...pages(rel)); }
    else if (entry.name.endsWith('.html')) out.push(rel);
  }
  return out.sort();
}

export async function wire(context: BrowserContext, role: 'teacher' | 'admin' | 'student') {
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== BASE) {
      // Firebase and other outside scripts are replaced by nothing; the stand-ins below take their place.
      if (/\.js(\?|$)/.test(url.pathname)) return route.fulfill({ contentType: 'text/javascript', body: '' });
      // The activity gate reads the class record over REST: an active class, nothing locked.
      if (/\.json$/.test(url.pathname)) return route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: /\/active\.json$/.test(url.pathname) ? 'true' : 'null' });
      return route.abort();
    }
    const p = decodeURIComponent(url.pathname);
    if (p.endsWith('/site-settings.js') || p.endsWith('/guest-mode.js') || p.startsWith('/vendor/firebase/')) return route.fulfill({ contentType: 'text/javascript', body: '' });
    // Stand-in tool policy: every tool is switched on for the synthetic class.
    if (p.endsWith('/student-tool-policy.js')) return route.fulfill({ contentType: 'text/javascript', body: 'window.B3StudentTools={aliases:function(t){return[t]},granted:function(){return true},allowed:function(){return true},studentActivities:[]};' });
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType: MIME[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
  });
  await context.addInitScript((role) => {
    const w = window as any;
    // The teacher came from the Teacher home with ET in use, but the link names no class.
    try { sessionStorage.setItem('b3Games_studentClass', 'et'); if (role === 'student') { sessionStorage.setItem('b3Games_studentName', 'Test Student'); sessionStorage.setItem('b3Games_studentId', 'test_student'); } } catch (_) {}
    const noop = () => {};
    const classes = { et: { name: 'ET', active: true }, wt: { name: 'WT', active: true } };
    const snap = (p: string) => { const v = /\/classes$/.test(p) ? classes : null; return { val: () => v, exists: () => v !== null, forEach: noop, key: p.split('/').pop(), numChildren: () => 0 }; };
    const ref = (p: string): any => ({
      child: (c: string) => ref(p + '/' + c), set: async () => {}, update: async () => {}, remove: async () => {}, push: () => ref(p + '/x'), transaction: async () => ({}),
      once: async () => snap(p), get: async () => snap(p), on: (_e: string, cb: Function) => { setTimeout(() => cb(snap(p)), 0); return cb; }, off: noop,
      orderByChild: () => ref(p), orderByKey: () => ref(p), orderByValue: () => ref(p), equalTo: () => ref(p), limitToLast: () => ref(p), limitToFirst: () => ref(p), startAt: () => ref(p), endAt: () => ref(p),
      onDisconnect: () => ({ remove: async () => {}, set: async () => {}, update: async () => {}, cancel: async () => {} }), key: 'x', toString: () => p,
    });
    const user = { uid: 'synthetic-teacher', email: 'teacher@example.test', displayName: 'Synthetic Teacher', getIdToken: async () => 'synthetic', getIdTokenResult: async () => ({ claims: role === 'student' ? { b3StudentRole: 'student' } : {} }) };
    const auth: any = { currentUser: user, onAuthStateChanged: (cb: Function) => { setTimeout(() => cb(user), 0); return noop; }, onIdTokenChanged: (cb: Function) => { setTimeout(() => cb(user), 0); return noop; }, signOut: async () => {}, setPersistence: async () => {}, useDeviceLanguage: noop };
    const authFn: any = Object.assign(() => auth, { GoogleAuthProvider: function () { return { setCustomParameters: noop, addScope: noop }; }, Auth: { Persistence: { LOCAL: 'local', SESSION: 'session', NONE: 'none' } } });
    const database: any = Object.assign(() => ({ ref: (p?: string) => ref(p || ''), goOffline: noop, goOnline: noop }), { ServerValue: { TIMESTAMP: 0, increment: () => 0 } });
    const storage: any = () => ({ ref: (p?: string) => ({ ...ref(p || ''), getDownloadURL: async () => '', put: async () => ({}), listAll: async () => ({ items: [], prefixes: [] }) }) });
    const app = { auth: authFn, database, storage, functions: () => ({ httpsCallable: () => async () => ({ data: {} }) }), options: {} };
    w.firebase = { apps: [app], app: () => app, initializeApp: () => app, auth: authFn, database, storage, functions: app.functions };
    w.B3_FIREBASE_CONFIG = {}; w.B3_APP_CONTEXT = { workspaceId: 'b3-2026' };
    const access = role === 'student' ? { authorized: false, role: 'student', classIds: [], email: '' } : { authorized: true, role, classIds: ['et', 'wt'], email: user.email };
    const known: any = {
      workspaceId: 'b3-2026',
      onAuthStateChanged: (cb: Function) => { setTimeout(() => cb(user, true, access), 0); return noop; },
      getActingStudent: () => (role === 'student' ? { id: 'test_student', name: 'Test Student', classId: 'et' } : null), getAccess: () => access, isOwner: () => role === 'admin',
    };
    // Any other helper a page asks for exists and resolves to nothing.
    w.B3SiteSettings = new Proxy(known, { get: (t, k) => (k in t ? t[k] : typeof k === 'string' && k !== 'then' ? async () => null : undefined) });
  }, role);
}
