'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {decide}=require('../teacher-page-guard.js');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');

test('guard: only a signed-in teacher or admin is let in; signed-in anyone else is denied',()=>{
  assert.equal(decide({uid:'t'},true,{role:'teacher'}),'allow');
  assert.equal(decide({uid:'a'},true,{role:'admin'}),'allow');
  assert.equal(decide(null,false,{},{signedOutShow:true}),'signin');   // dashboard only: it just offers the teacher sign-in button
  assert.equal(decide(null,false,{}),'deny');                           // lesson page: nobody signed in is sent home
  assert.equal(decide(null,false,{},{studentTab:true,signedOutShow:true}),'deny');   // student tab: no Firebase user is seen, still denied
  assert.equal(decide({uid:'t'},true,{role:'teacher'},{studentTab:true}),'deny');
  assert.equal(decide({uid:'s'},false,{authorized:false,role:'',classIds:[]}),'deny');          // student
  assert.equal(decide({uid:'s'},true,{role:''}),'deny');
  assert.equal(decide({uid:'t'},false,{actingAsStudent:'x'}),'deny');                           // teacher viewing as a student
  assert.equal(decide({uid:'t'},true,{role:'student'}),'deny');
  assert.equal(decide({uid:'t'},'true',{role:'teacher'}),'deny');                               // must be exactly true
  assert.equal(decide({uid:'t'},true,null),'deny');
});

test('both Class Pointer teacher entries (?dashboard=teacher on the lesson page, ?teacher=1 on the dashboard) carry the guard',()=>{
  const classroom=read('class-pointer-prototype/classroom.html');
  assert.match(classroom,/teacher-page-guard\.js[^>]*data-when="dashboard=teacher"/);
  assert.ok(classroom.indexOf('teacher-page-guard.js')<classroom.indexOf('classroom-gate.js'),'guard loads first');
  assert.match(read('class-pointer-prototype/dashboard.html'),/teacher-page-guard\.js[^>]*data-when="teacher=1" data-signed-out="show"/);
});

test('the lesson host refuses to open without a server-checked teacher session',()=>{
  const js=read('class-pointer-prototype/classroom.js');
  assert.match(js,/!window\.ClassPointerDashboard\|\|window\.B3TeacherGuard\?\.state==='denied'\)throw/);
  assert.doesNotMatch(js,/if\(window\.ClassPointerDashboard\)await window\.ClassPointerDashboard\.ready/);
});

test('the guard fails closed and is never silently skipped for a teacher page',()=>{
  const g=read('teacher-page-guard.js');
  assert.match(g,/visibility:hidden/);
  assert.match(g,/finish\('deny'\)/);
  assert.match(g,/location\.replace/);
});

test('a student tab (sessionStorage marker) is denied before any server answer',()=>{
  const g=read('teacher-page-guard.js');
  assert.match(g,/b3Games_studentId/);
  assert.ok(g.includes("if (studentTab()) { finish('deny'); return; }"));
});

test('Firebase-direct mode: owner, active admin or active teacher in; students, strangers and signed-out out',()=>{
  const {decideFirebase:d}=require('../teacher-page-guard.js');
  const owner=['simcha','5770'].join('')+'@gmail.com';
  assert.equal(d({uid:'o'},{email:owner,email_verified:true},null,null),'allow');
  assert.equal(d({uid:'o'},{email:owner,email_verified:false},null,null),'deny');            // unverified address is not the owner
  assert.equal(d({uid:'a'},{},{active:true},null),'allow');
  assert.equal(d({uid:'a'},{},{active:false},null),'deny');
  assert.equal(d({uid:'t'},{},null,{active:true,classIds:{x:true}}),'allow');
  assert.equal(d({uid:'t'},{},null,{active:false}),'deny');
  assert.equal(d({uid:'s'},{b3StudentId:'s1',b3ClassId:'c'},null,{active:true}),'deny');   // a student token never passes
  assert.equal(d({uid:'x'},{},null,null),'deny');
  assert.equal(d(null,null,null,null,{signedOutShow:true}),'signin');
  assert.equal(d(null,null,null,null),'deny');
  assert.equal(d({uid:'t'},{},null,{active:true},{studentTab:true}),'deny');
});

// Every teacher page. 'settings' pages wait for B3SiteSettings; 'firebase' pages (no B3SiteSettings) check their own token and records.
const GUARDED={
  settings:['admin.html','shorashim/revamp/teacher.html','sols-shoroshim/teacher.html','teacher-home.html','teacher-preview-tool.html','teacher-student-split.html','chayus-meter/teacher.html','chazara/teacher.html','chazara-cycle/teacher.html','class-activities/teacher.html','daily-checklist/teacher.html','follow-teacher/teacher.html','game-show/teacher.html','gematria/teacher.html','halacha/teacher.html','mishnayos/teacher.html','rashi-letters/teacher.html','record-mishnayos/teacher.html','record_pesukim/teacher.html','shorashim/teacher.html','weekly-quiz/teacher.html','word-bank/teacher.html','yiddish/teacher.html'],
  firebase:['student-rewards/teacher.html','class-dashboard/index.html','assignment-center/teacher.html'],
};
test('every teacher page carries the guard, first in <head>, in the right mode',()=>{
  for(const [mode,pages] of Object.entries(GUARDED))for(const p of pages){
    const html=read(p);
    const head=html.slice(html.search(/<head[^>]*>/));
    assert.match(head.slice(0,300).replace(/^<head[^>]*>/,''),/^\s*<script src="(\.\.\/)*teacher-page-guard\.js/,p+' guard must be the first script');
    assert.equal(/data-mode="firebase"/.test(head.slice(0,400)),mode==='firebase',p);
    if(mode==='settings')assert.match(html,/site-settings\.js|teacher-global-bootstrap\.js/,p+' needs B3SiteSettings for the guard');
  }
});
test('no teacher page is left without a guard or a server-checked gate (new teacher*.html must be added to the list)',()=>{
  const listed=new Set([].concat(...Object.values(GUARDED)));
  const known=new Set(['chayus-meter/teacher-preview.html']);   // fictional sample data only
  const found=[];
  (function walk(dir){for(const e of fs.readdirSync(path.join(__dirname,'..',dir),{withFileTypes:true})){
    if(e.name.startsWith('.')||['node_modules','staging-build','preview-pointer-repair','tests','e2e','e2e-staging','vendor','docs'].includes(e.name)||e.name.startsWith('backup-'))continue;
    const rel=dir?dir+'/'+e.name:e.name;
    if(e.isDirectory())walk(rel);else if(/(^|\/)teacher[^/]*\.html$/.test(rel))found.push(rel);}})('');
  for(const f of found)assert.ok(listed.has(f)||known.has(f),f+' is a teacher page without the teacher guard');
});

test('owner-admin.html is owner-only: it shows its area only to the verified owner (own check, no guard)',()=>{
  const html=read('owner-admin.html');
  const flat=html.replace(/\s+/g,' ');
  assert.ok(flat.includes('if(isOwner(user)){ q("gate").classList.add("hidden"); q("ownerArea").classList.remove("hidden")'));
  assert.doesNotMatch(html,/teacher-page-guard/);
});

// Regression (live bug 2026-12-09): admin.html has no B3SiteSettings of its own (it lives in its content frame), so the
// guard never got an answer, failed closed after ~20 s and sent the owner home -> Teacher Home inside Teacher Home.
const fs2 = require('node:fs'), path2 = require('node:path'), vm2 = require('node:vm');
function runGuard(frameApi, attrs) {
  const timers = []; let replaced = '', cls = new Set();
  const frame = frameApi === undefined ? null : { contentWindow: { B3SiteSettings: frameApi } };
  const style = { };
  const doc = {
    currentScript: { getAttribute: k => attrs[k] || null, src: 'http://x/teacher-page-guard.js' },
    documentElement: { classList: { add: c => cls.add(c), remove: c => cls.delete(c) } },
    head: { appendChild() {} }, createElement: () => style, getElementById: id => (id === 'adminFrame' ? frame : null), dispatchEvent() {}
  };
  const win = { document: doc, location: { href: 'http://x/admin.html', replace: u => { replaced = u; } }, sessionStorage: { getItem: () => null }, stop() {}, setInterval: f => { timers.push(f); return timers.length; }, clearInterval() {}, Event: function () {} };
  win.window = win;
  const src = fs2.readFileSync(path2.join(__dirname, '..', 'teacher-page-guard.js'), 'utf8');
  vm2.runInNewContext(src.replace(/\}\)\(typeof window[\s\S]*$/, '})(win);'), { win, URL, module: undefined, Event: win.Event });
  return { tick: () => timers.forEach(f => f()), replaced: () => replaced, pending: () => cls.has('b3-teacher-pending') };
}
test('admin.html: the guard finds B3SiteSettings in the content frame and lets the owner in (no redirect home)', () => {
  const api = { onAuthStateChanged: cb => cb({ uid: 'o' }, true, { role: 'admin' }) };
  const g = runGuard(api, { 'data-signed-out': 'show', 'data-home': 'index.html', 'data-frame': 'adminFrame' });
  g.tick();
  assert.equal(g.replaced(), ''); assert.equal(g.pending(), false);
});
test('admin.html: a student answer through the frame is still sent home', () => {
  const api = { onAuthStateChanged: cb => cb({ uid: 's' }, false, { role: '' }) };
  const g = runGuard(api, { 'data-signed-out': 'show', 'data-home': 'index.html', 'data-frame': 'adminFrame' });
  g.tick();
  assert.match(g.replaced(), /index\.html$/);
});
test('without the frame hook the old page never got an answer (why the owner was sent home)', () => {
  const g = runGuard(undefined, { 'data-signed-out': 'show', 'data-home': 'index.html' });
  for (let i = 0; i < 205; i++) g.tick();
  assert.match(g.replaced(), /index\.html$/);
});
test('every guarded page can reach an answer: B3SiteSettings, Firebase mode, or a named content frame', () => {
  const walk = d => fs2.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (/^(node_modules|\.git|preview-pointer-repair|backup-|\.claude)/.test(e.name) ? [] : walk(path2.join(d, e.name))) : e.name.endsWith('.html') ? [path2.join(d, e.name)] : []);
  const bad = [];
  for (const f of walk(path2.join(__dirname, '..'))) {
    const t = fs2.readFileSync(f, 'utf8'); const m = t.match(/<script src="[^"]*teacher-page-guard\.js[^>]*>/); if (!m) continue;
    const ok = /site-settings\.js/.test(t) || /data-mode="firebase"/.test(m[0]) || /data-frame="/.test(m[0]);
    if (!ok) bad.push(path2.relative(path2.join(__dirname, '..'), f));
  }
  assert.deepEqual(bad, []);
});
test('admin.html names its content frame for the guard, and the frame is B3SiteSettings\' home', () => {
  const h = fs2.readFileSync(path2.join(__dirname, '..', 'admin.html'), 'utf8');
  assert.match(h, /teacher-page-guard\.js[^>]*data-frame="adminFrame"/); assert.match(h, /id="adminFrame"/);
});
