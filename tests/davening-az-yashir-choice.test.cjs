'use strict';
// Davening ET and WT: a second, full Az Yashir recording sits right after the usual one as a choice.
// The usual Az Yashir must stay exactly as it was, and Next / Continue automatically must play only one of the two.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const PAGES = ['davening_student_app_et', 'davening_student_app_wt'];
const ORIGINAL_SHA256 = '4b014e2c3339e7cb7917cf20f47843471f68b946a59ad1726c7ea977837c398a';

function pageScript(dir) {
  const html = fs.readFileSync(path.join(root, dir, 'index.html'), 'utf8');
  const m = html.match(/<script>\s*(const tracks = \[[\s\S]*?)<\/script>/);
  assert.ok(m, dir + ': player script found');
  return m[1];
}

function fakeEl(id) {
  const classes = new Set();
  return {
    id, textContent: '', value: id === 'volume' ? '100' : (id === 'speed' ? '1.3' : ''), checked: id === 'autoNext',
    innerHTML: '', className: '', children: [],
    options: id === 'speed' ? ['0.75', '1', '1.3', '1.5', '2'].map(value => ({ value })) : [],
    classList: { add: c => classes.add(c), remove: c => classes.delete(c), toggle: c => (classes.has(c) ? classes.delete(c) : classes.add(c)), contains: c => classes.has(c) },
    setAttribute() {}, addEventListener() {}, appendChild(c) { this.children.push(c); }, append(...c) { this.children.push(...c); },
  };
}

function runPage(dir, saved = {}) {
  const els = {};
  const store = new Map(Object.entries(saved));
  const audio = Object.assign(fakeEl('audio'), {
    paused: true, ended: false, currentTime: 0, duration: 0, playbackRate: 1, volume: 1, src: '',
    pause() { this.paused = true; }, play() { this.paused = false; return Promise.resolve(); },
  });
  els.audio = audio;
  const document = {
    getElementById: id => (els[id] ||= fakeEl(id)),
    createElement: () => fakeEl(''),
    addEventListener() {}, body: fakeEl('body'), documentElement: {}, activeElement: { tagName: 'BODY' },
  };
  const localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k),
  };
  const window = {};
  const ctx = vm.createContext({ document, localStorage, window, confirm: () => true, setTimeout, clearTimeout, console });
  vm.runInContext(pageScript(dir), ctx);
  return { page: window.__daveningPage, store, els };
}

for (const dir of PAGES) {
  test(dir + ': the usual Az Yashir is unchanged and the full one sits right after it', () => {
    const { page } = runPage(dir);
    const t = page.tracks;
    assert.equal(t.length, 27);
    assert.equal(t[11].file, 'audio/12_vayosha.mp3');
    assert.equal(t[12].name, 'אז ישיר');
    assert.equal(t[12].file, 'audio/13_az_yashir.mp3');
    assert.equal(t[12].page, '39');
    assert.equal(t[13].name, 'אז ישיר (מלא)');
    assert.equal(t[13].file, 'audio/13b_az_yashir_full.mp3');
    assert.equal(t[13].page, '39');
    assert.equal(t[14].file, 'audio/14_yishtabach.mp3');
    assert.equal(t[12].choice, t[13].choice, 'the two are one choice');
    const orig = fs.readFileSync(path.join(root, dir, 'audio', '13_az_yashir.mp3'));
    assert.equal(crypto.createHash('sha256').update(orig).digest('hex'), ORIGINAL_SHA256, 'usual recording file untouched');
    const full = fs.statSync(path.join(root, dir, 'audio', '13b_az_yashir_full.mp3'));
    assert.ok(full.size > 1_000_000, 'full recording is present');
    for (const tr of t) assert.ok(fs.existsSync(path.join(root, dir, tr.file)), tr.file + ' exists');
  });

  test(dir + ': Next and Previous play only one Az Yashir, whichever was picked', () => {
    const { page, els } = runPage(dir);
    const nextBtn = () => { els.nextBtn.onclick(); return page.getIndex(); };
    const prevBtn = () => { els.prevBtn.onclick(); return page.getIndex(); };
    page.load(11, false);
    assert.equal(nextBtn(), 12, 'from Vayosha, Next goes to the usual Az Yashir');
    assert.equal(nextBtn(), 14, 'from the usual Az Yashir, Next skips the full one');
    assert.equal(prevBtn(), 12, 'back from Yishtabach goes to the usual Az Yashir');
    page.load(13, false);
    assert.equal(nextBtn(), 14, 'from the full Az Yashir, Next goes to Yishtabach');
    page.load(13, false);
    assert.equal(prevBtn(), 11, 'from the full Az Yashir, Previous goes to Vayosha');
  });

  test(dir + ': with the usual Az Yashir unticked, the full one is played in its place', () => {
    const inc = Array(27).fill(true); inc[12] = false;
    const key = dir.endsWith('_et') ? 'ET' : 'WT';
    const { page, els } = runPage(dir, { ['daveningIncludedTracks_' + key]: JSON.stringify(inc), ['daveningAzYashirAdded_' + key]: '1' });
    page.load(11, false);
    els.nextBtn.onclick();
    assert.equal(page.getIndex(), 13);
  });

  test(dir + ': saved choices and speeds move once so later parts keep their own', () => {
    const key = dir.endsWith('_et') ? 'ET' : 'WT';
    const pre = key.toLowerCase() + '_speed_track_';
    const old = Array(26).fill(true); old[20] = false; // Shemoneh Esrei was place 20 before
    const saved = { ['daveningIncludedTracks_' + key]: JSON.stringify(old), [pre + '12']: '1.5', [pre + '13']: '2', [pre + '25']: '0.75' };
    const { store } = runPage(dir, saved);
    const inc = JSON.parse(store.get('daveningIncludedTracks_' + key));
    assert.equal(inc.length, 27);
    assert.equal(inc[21], false, 'Shemoneh Esrei stays unticked at its new place');
    assert.equal(inc[13], true, 'the full Az Yashir starts ticked like the usual one');
    assert.equal(store.get(pre + '12'), '1.5', 'usual Az Yashir speed unchanged');
    assert.equal(store.get(pre + '13'), '1.5', 'full Az Yashir starts at the usual one’s speed');
    assert.equal(store.get(pre + '14'), '2', 'Yishtabach keeps its speed');
    assert.equal(store.get(pre + '26'), '0.75', 'last part keeps its speed');
    // Running again must not move anything a second time.
    const again = runPage(dir, Object.fromEntries(store)).store;
    assert.equal(again.get(pre + '14'), '2');
    assert.equal(JSON.parse(again.get('daveningIncludedTracks_' + key))[21], false);
  });
}
