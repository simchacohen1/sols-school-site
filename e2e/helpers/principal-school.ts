import { type BrowserContext } from '@playwright/test';
import { wire } from './synthetic-site';

// A made-up principal with 12 classes in 6 grades, and one class ("Not Mine") he does not supervise: reading it is refused, like the real rules do.
// Every database read and write is listed in window.__reads / window.__writes. No network, no Firebase, no real class or boy.
export async function principal(context: BrowserContext, type: 'principal' | 'teacher' = 'principal') {
  await wire(context, 'teacher');
  await context.addInitScript((type) => {
    const w = window as any, W = 'b3Games/workspaces/b3-2026';
    const FIRST = ['Avi', 'Berel', 'Chaim', 'Dovid', 'Eli', 'Fishel', 'Gershon', 'Hillel', 'Itche', 'Levi', 'Mendel', 'Moshe', 'Nochum', 'Pinny', 'Shmuel', 'Tzvi', 'Velvel', 'Yossi', 'Zalman', 'Sholom'];
    const LAST = ['Example', 'Sample', 'Demo', 'Pretend', 'Fiction'];
    const db: any = {}, sup: any = {}, ids: string[] = [];
    ['B3 ET', 'B3 WT', 'B4 ET 1', 'B4 ET 2', 'B4 WT', 'B5 ET', 'B5 WT', 'B6 ET', 'B6 WT', 'B7 ET', 'B7 WT', 'B8 ET'].forEach((name, i) => {
      const id = 'k' + i, members: any = {}; ids.push(id);
      for (let n = 0; n < 18 + (i * 5) % 9; n++) members['s' + i + '_' + n] = { name: FIRST[(n + i) % 20] + ' ' + LAST[(n * 3 + i) % 5] + (n > 19 ? ' ' + n : '') };
      if (i < 2) members['twin' + i] = { name: 'Mendel Twin' };
      const grants: any = { 'quiz-center': true, shorashim: true, 'class-activities': true }; if (i !== 6) grants['posuk-practice-scroll'] = true; if (i !== 6 && i !== 11) grants.chazara = true; if (i < 9) grants.homework = true;
      db[`${W}/classes/${id}`] = { name, active: true, members, toolGrants: grants };
      const t = 't' + (i % 7); sup[t] = sup[t] || { name: 'Rabbi ' + ['Aleph', 'Beis', 'Gimmel', 'Dalet', 'Hey', 'Vov', 'Zayin'][i % 7], classIds: {} }; sup[t].classIds[id] = true;
    });
    // Posuk Practice recordings: most boys recorded 45:1-5 last week or this week; every fifth boy is missing some.
    const now = Date.now(), SUBS = 'posukPractice/submissions';
    ids.forEach((id, i) => Object.keys(db[`${W}/classes/${id}`].members).forEach((sid, n) => {
      const mine: any = {};
      for (let v = 1; v < 6; v++) if (n % 5 || v < 3) mine['r' + v] = { id: 'r' + v, selectionKey: 'Vayigash_45_' + v, studentId: sid, sefer: 'Bereishis', parsha: 'Vayigash', perek: 45, startPosuk: v, endPosuk: v, status: (n + v) % 4 ? 'scored' : 'pending', score: (n + v) % 4 ? 7 + (n + v) % 4 : null, submittedAt: now - (v + i % 3) * 86400000, audioStoragePath: 'made-up/' + sid + '/' + v };
      db[`${SUBS}/${sid}`] = mine;
    }));
    // His page "progress by posuk" reads the older per-posuk list. Only Avi in B3 ET (s0_0) has one; every other boy shows "No recordings yet".
    db['posukPractice/attempts/s0_0'] = Object.fromEntries([1, 2, 3].map(v => ['Vayigash_47_' + v, { a1: { timestamp: now - v * 864e5, score: 90, translationScore: 80 } }]));
    db[`${W}/classes/other`] = { name: 'Not Mine', active: true, members: { x1: { name: 'Hidden Boy' } } };
    if (type === 'principal') db[`${W}/teachers/uPrincipal`] = { email: 'principal@example.test', role: 'teacher', accountType: 'principal', active: true, supervisedTeachers: sup, classIds: Object.fromEntries(ids.map(id => [id, true])) };
    const noop = () => {}, reads: string[] = w.__reads = [], writes: string[] = w.__writes = [];
    const at = (p: string): any => { p = p.replace(/^\/|\/$/g, ''); if (p in db) return db[p]; const k = Object.keys(db).find(k => p.startsWith(k + '/')); return k ? p.slice(k.length + 1).split('/').reduce((v: any, s: string) => (v == null ? v : v[s]), db[k]) ?? null : null; };
    const get = async (p: string) => { reads.push(p); if (/\/classes\/?$/.test(p) || /\/classes\/other/.test(p)) throw new Error('permission_denied'); const v = at(p); return { val: () => v, exists: () => v != null, forEach: noop, key: p.split('/').pop(), numChildren: () => 0, child: (c: string) => ({ val: () => v?.[c] ?? null, exists: () => v?.[c] != null }) }; };
    const ref = (p: string): any => { const wr = (k: string) => async () => { writes.push(k + ' ' + p); }; const r: any = {
      child: (c: string) => ref(p + '/' + c), set: wr('set'), update: wr('update'), remove: wr('remove'), push: () => ref(p + '/x'), transaction: wr('transaction'), once: () => get(p), get: () => get(p),
      on: (_e: string, cb: Function, bad?: Function) => { get(p).then(s => cb(s), e => typeof bad === 'function' && bad(e)); return cb; }, off: noop, key: p.split('/').pop(), toString: () => p, onDisconnect: () => ({ remove: noop, set: noop, update: noop, cancel: noop }) };
      ['orderByChild', 'orderByKey', 'orderByValue', 'equalTo', 'limitToLast', 'limitToFirst', 'startAt', 'endAt'].forEach(k => { r[k] = () => r; }); return r; };
    const database: any = Object.assign(() => ({ ref: (p?: string) => ref(p || ''), goOffline: noop, goOnline: noop }), { ServerValue: { TIMESTAMP: 0, increment: () => 0 } });
    w.firebase.database = database; w.firebase.apps[0].database = database;
    const user = { uid: 'uPrincipal', email: 'principal@example.test', displayName: 'Rabbi Principal', getIdToken: async () => 'x', getIdTokenResult: async () => ({ claims: {} }) };
    const access = { authorized: true, role: 'teacher', accountType: type, classIds: ids, supervisedTeachers: type === 'principal' ? sup : undefined, email: user.email };
    const S = w.B3SiteSettings; S.getAccess = () => access; S.onAuthStateChanged = (cb: Function) => { setTimeout(() => cb(user, true, access), 0); return noop; };
  }, type);
}
