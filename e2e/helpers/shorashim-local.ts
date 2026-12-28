import type { Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { wire } from './synthetic-site';
import { reviewDone } from './shorashim-review-cards';

// Shared by the local Shorashim browser tests: the real student page on an in-memory database (no Firebase, no network), with a made-up boy.
const ROOT = path.resolve(__dirname, '..', '..');

/* words the boy is already learning, so every game has what it needs (odd one out needs look-alikes, a shoresh game needs a word with a shoresh, match needs a pool) */
/* the shoresh games are a mode of their own (owner 2026-12-22): he opens them with the Shoresh games button, after his levels are mastered */
export const isShoresh = (game: string) => game === 'findshoresh' || game === 'spotwords';
export const masteredLevels = (n: number) => { const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'shorashim', 'revamp', 'bank.json'), 'utf8')); return Object.fromEntries(bank.levels.slice(0, n).flatMap((l: any) => l.ids).map((id: string) => [id, { s: 'mastered', right: { heb_to_meaning: 2, meaning_to_heb: 2 }, wrong: {}, rightDays: ['2020-01-01'], recheck: 0, sp: 4, due: '2099-01-01', gap: 30, recent: [], first: '2020-01-01', last: '2020-01-01', lastAct: 'match', m: 1, src: 'new' }])); };
export const hasRoot0 = (B: any) => (e: any) => !!B.rootOfItem({ front: e.he, english: e.en });
export function seedWords(game: string): string[] {
  const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'shorashim', 'revamp', 'bank.json'), 'utf8'));
  const B = require(path.join(ROOT, 'shorashim', 'shoresh-bank.js'));
  if (game === 'round') { const a: any[] = bank.entries; return Array.from(new Set([...bank.levels[0].ids.slice(0, 6), ...a.filter(hasRoot0(B)).slice(0, 4).map(e => e.id), ...a.filter(e => (e.look && e.look.length) || (e.same && e.same.length)).slice(0, 3).map(e => e.id)])) as string[]; }
  if (game === 'intro') return [];   // a brand-new word: the flashcard intro comes first
  const all: any[] = bank.entries;
  if (isShoresh(game)) return [];   // see setUp
  if (game === 'odd') return all.filter(e => (e.look && e.look.length) || (e.same && e.same.length)).slice(0, 6).map(e => e.id);
  return bank.levels[0].ids.slice(0, 8);
}

/* a picture for every word: the first suggestion of the owner's picture page, as if he had approved it */
export function allPics() {
  const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'shorashim', 'revamp', 'bank.json'), 'utf8')), sug = JSON.parse(fs.readFileSync(path.join(ROOT, 'shorashim', 'revamp', 'picture-suggestions.json'), 'utf8')).words, P = require(path.join(ROOT, 'shorashim', 'revamp', 'pics.js'));
  return Object.fromEntries(bank.entries.map((e: any) => [e.id, { url: P.emojiUrl((sug[e.id]?.p || [])[0]) || P.emojiUrl('⭐'), at: 1 }]));
}

export async function setUp(page: Page, context: any, game = '', opts: { words?: Record<string, any>; rounds?: number; met?: string[]; pics?: boolean; cards?: boolean; key?: string } = {}) {
  const seeds = seedWords(game);
  if (isShoresh(game)) opts = { ...opts, words: { ...masteredLevels(4), ...(opts.words || {}) } };
  await wire(context, 'student');
  if (!opts.cards) await page.addInitScript(reviewDone);   // today's review cards are done; cards: true starts with them
  // the two helper scripts the page loads are replaced by what a signed-in boy would have
  await page.route('**/student-class.js*', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FunTorahStudentClass={resolve:async function(){return{classId:"tc",workspaceId:"b3-2026"}}};' }));
  await page.route('**/teacher-account.js*', r => r.fulfill({ contentType: 'text/javascript', body: 'window.B3TeacherAccountReady=Promise.resolve(null);' }));
  // the teacher's open/close gate and the screen-share script need the real server: here the tool is simply open
  await page.route('**/game-gate.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route('**/activity-share.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.addInitScript(({ ids, words, rounds, met, pics, key }: { key: string; ids: string[]; words: Record<string, any>; rounds: number; met: string[] | null; pics: Record<string, any> | null }) => {
    const w = window as any, mem: Record<string, any> = {};
    localStorage.setItem('shorashimRounds:s1', String(rounds || 0)); if (met) localStorage.setItem('shorashimMet:s1', JSON.stringify(met));
    mem['shorashimPath/b3-2026/tc/settings'] = { enabled: true, listKey: key };
    mem['shorashimPath/b3-2026/tc/students/s1/profile'] = { start: 1, startBy: 'test', placedAt: 1 };
    mem['shorashimPath/b3-2026/tc/students/s1/points'] = { total: 9999, unlocked: {} };
    if (pics) mem['shorashimPictures/approved'] = pics;
    ids.forEach(id => { mem['shorashimPath/b3-2026/tc/students/s1/words/' + id] = { s: 'learning', right: {}, wrong: {}, rightDays: [], recheck: 0, sp: 0, due: '2020-01-01', gap: 1, recent: [], first: '2020-01-01', last: '2020-01-01', lastAct: '', m: 0, src: 'new' }; });
    Object.keys(words || {}).forEach(id => { mem['shorashimPath/b3-2026/tc/students/s1/words/' + id] = words[id]; });   // after the plain seeds, so these win
    const get = (p: string) => p.split('/').filter(Boolean).reduce((o: any, k: string) => (o == null ? o : o[k]), (() => { const t: any = {}; Object.keys(mem).forEach(k => { let o = t; const ps = k.split('/'); ps.forEach((s, i) => { if (i === ps.length - 1) o[s] = mem[k]; else o = o[s] = o[s] || {}; }); }); return t; })());
    const snap = (v: any) => ({ val: () => (v === undefined ? null : v), exists: () => v != null, forEach() {}, numChildren: () => 0 });
    const ref = (p: string): any => ({ once: async () => snap(get(p)), set: async (v: any) => { mem[p] = JSON.parse(JSON.stringify(v)); }, update: async (v: any) => { Object.keys(v).forEach(k => { mem[p + '/' + k] = JSON.parse(JSON.stringify(v[k])); }); }, remove: async () => { delete mem[p]; }, transaction: async (fn: any) => { const v = fn(get(p) ?? null); if (v !== undefined) mem[p] = v; return { committed: v !== undefined, snapshot: snap(get(p)) }; }, child: (c: string) => ref(p + '/' + c), on() {}, off() {} });
    w.__mem = mem;   // the in-memory database, for tests that check what was saved
    const fb = w.firebase; const db: any = () => ({ ref: (p?: string) => ref(p || '') });
    db.ServerValue = { TIMESTAMP: 0 }; if (fb) fb.database = db;
    sessionStorage.setItem('b3Games_studentId', 's1'); sessionStorage.setItem('b3Games_studentName', 'Test Student'); sessionStorage.setItem('b3Games_studentClass', 'tc');
  }, { ids: seeds, words: opts.words || {}, rounds: opts.rounds || 0, met: opts.met || null, pics: opts.pics ? allPics() : null, key: opts.key || 'vocab1' });
}
