'use strict';
// The natural male voice (owner, 23 Dec 2026): Shorashim and Class Activities read English with the Game Show's voice, each word is
// made once and kept, the backup is a natural voice, and the browser's robotic default is never used.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const core = require('../backend/functions/spoken-word-core.cjs');
const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
const until = async ok => { for (let i = 0; i < 400 && !ok(); i++) await tick(5); };   // a slow computer gets up to 2 seconds; the check after it still decides
const AUDIO = 'A'.repeat(400), BOY = { uid: 'u1', b3StudentId: 'boy1' };

function memory(start = {}) {
  const data = { ...start };
  return { data, get: async p => data[p] ?? null, set: async (p, v) => { data[p] = v; },
    tx: async (p, fn) => { const next = fn(data[p] ?? null); if (next === undefined) return { committed: false }; if (next === null) delete data[p]; else data[p] = next; return { committed: true }; } };
}

test('server: a word is made once, then everyone gets the saved one, and only the new one uses the allowance', async () => {
  const store = memory(); let made = [];
  const say = (text, lease) => core.speak({ text, token: BOY, store, lease, wait: () => tick(1), make: async t => { made.push(t); await tick(5); return AUDIO; } });
  const both = await Promise.all([say('saw / appeared', 'a'), say('saw / appeared', 'b')]);
  assert.deepEqual(both.map(r => r.audioContent), [AUDIO, AUDIO]);
  assert.equal((await say('saw, appeared', 'c')).made, false);
  assert.deepEqual(made, ['saw, appeared.']);
  assert.equal(store.data['b3Private/paidApiUsage/speech'].monthCount, 1);
  assert.equal(store.data['b3Private/paidApiUsage/speech'].monthChars, 13);
});

test('server: a failed word is not kept, so the next press tries again', async () => {
  const store = memory();
  await assert.rejects(core.speak({ text: 'Land', token: BOY, store, lease: 'a', make: async () => { throw new Error('down'); } }), /down/);
  assert.equal(store.data[core.ROOT + core.clipKey('Land')], undefined);
  assert.equal((await core.speak({ text: 'Land', token: BOY, store, lease: 'b', make: async () => AUDIO })).made, true);
});

test('server: English only, short only, and only our boys and teachers', async () => {
  for (const bad of ['', '   ', '...', null, 7, 'אֶרֶץ', 'Land אֶרֶץ', 'x'.repeat(301)]) assert.throws(() => core.cleanText(bad), e => e.code === 400, String(bad));
  const say = (token, store, staging) => core.speak({ text: 'Land', token, store, staging, lease: 'a', make: async () => AUDIO });
  await assert.rejects(say({ uid: 'stranger', email: 'x@y.z', email_verified: true }, memory()), e => e.code === 403);
  await assert.rejects(say({ uid: 't', email: 'owner@funtorahtools-staging.test', email_verified: true }, memory()), e => e.code === 403, 'the staging owner is nobody on live');
  assert.ok(await say({ uid: 't1' }, memory({ 'b3Games/workspaces/b3-2026/teachers/t1': { active: true } })));
  await assert.rejects(say({ uid: 't1' }, memory({ 'b3Games/workspaces/b3-2026/teachers/t1': { active: false } })), e => e.code === 403);
});

test('server: the same male voice as the Game Show, no key in the code, live and staging copies the same', () => {
  assert.ok(read('backend/functions/index.js').includes('"' + core.VOICE + '"'), 'same voice as synthesizeSpeech');
  for (const f of ['spoken-word-core.cjs', 'spoken-word.js', 'class-activities-voice.cjs', 'class-activities-voice-frame.js', 'class-activity-serve.js', 'paid-api-core.cjs'])
    assert.equal(read('backend/functions-staging/' + f), read('backend/functions/' + f), f);
  for (const d of ['functions', 'functions-staging']) assert.match(read(`backend/${d}/index.js`), /^exports\.spokenWord ?= ?require\('\.\/spoken-word'\)\.spokenWord;/m);
  assert.doesNotMatch(read('backend/functions/spoken-word.js'), /api[_-]?key|AIza|sk-/i);
});

/* ---- the page ---- */
function page({ voices = [], server, signedIn = true, saved = {} } = {}) {
  const log = { fetches: 0, clips: [], browser: [], cancelled: 0 };
  class Audio { play() { const a = this; if (a.src.startsWith('data:audio/mpeg')) { log.clips.push(a.src); setTimeout(() => a.onended && a.onended(), 2); } return Promise.resolve(); } pause() {} }
  class Utterance { constructor(t) { this.text = t; } }
  const box = { match: async k => (k in saved ? { text: async () => saved[k] } : undefined), put: async (k, r) => { saved[k] = r.body; } };
  const window = { Audio, SpeechSynthesisUtterance: Utterance, location: { origin: 'https://sols.tools' },
    speechSynthesis: { getVoices: () => voices, cancel() { log.cancelled++; }, speak(u) { log.browser.push(u); setTimeout(() => u.onend && u.onend(), 2); } },
    Response: class { constructor(b) { this.body = b; } }, caches: { open: async () => box }, document: { dispatchEvent() {} }, CustomEvent: class {},
    firebase: { auth: () => ({ currentUser: signedIn ? { getIdToken: async () => 'token' } : null }) },
    fetch: async (u, o) => { if (o.method !== 'POST') return {}; log.fetches++; return server ? server(JSON.parse(o.body).text) : { ok: true, json: async () => ({ audioContent: 'QUJD' }) }; } };
  // the waits are 50 times shorter here
  vm.runInNewContext(read('shared/natural-voice.js'), { window, setTimeout: (f, ms) => setTimeout(f, ms / 50), clearTimeout, Promise, Date, String, JSON, encodeURIComponent, Array, Error });
  return { V: window.SolsVoice, log, saved };
}
const v = (name, lang = 'en-US') => ({ name, lang });
const DAVID = v('Microsoft David - English (United States)'), ZIRA = v('Microsoft Zira - English (United States)');
const GUY = v('Microsoft Guy Online (Natural) - English (United States)'), JENNY = v('Microsoft Jenny Online (Natural) - English (United States)');

test('page: the server voice plays, and the next press (also after a reload) needs no server', async () => {
  const p = page({ voices: [GUY] });
  assert.equal(await p.V.speak('Land'), 'played'); assert.equal(await p.V.speak('Land'), 'played');
  assert.equal(p.log.fetches, 1); assert.equal(p.log.clips.length, 2); assert.equal(p.log.browser.length, 0);
  const again = page({ saved: p.saved }); assert.equal(await again.V.speak('Land'), 'played'); assert.equal(again.log.fetches, 0);
});

test('page: if the server fails or is slow, or nobody is signed in, the natural male voice of the browser speaks', async () => {
  const slow = () => new Promise(r => setTimeout(() => r({ ok: true, json: async () => ({ audioContent: 'QUJD' }) }), 120));
  for (const o of [{ server: async () => ({ ok: false, status: 503 }) }, { server: async () => { throw new Error('offline'); } }, { server: slow }, { signedIn: false }]) {
    const p = page({ voices: [DAVID, JENNY, GUY], ...o });
    assert.equal(await p.V.speak('Land'), 'played'); assert.equal(p.log.browser[0].voice, GUY); assert.equal(p.log.clips.length, 0);
  }
});

test('page: never the robotic default: it waits for a slow server, or stays silent and shows 🔇', async () => {
  const slow = page({ voices: [DAVID, ZIRA], server: () => new Promise(r => setTimeout(() => r({ ok: true, json: async () => ({ audioContent: 'QUJD' }) }), 90)) });
  assert.equal(await slow.V.speak('Land'), 'played'); assert.equal(slow.log.clips.length, 1); assert.equal(slow.log.browser.length, 0);
  const down = page({ voices: [DAVID, ZIRA], server: async () => ({ ok: false, status: 503 }) });
  const b = { textContent: '🔊', innerHTML: '🔊', title: '' };
  assert.equal(await down.V.speak('Land', { buttons: [b] }), 'none'); assert.equal(b.innerHTML, '🔇'); assert.equal(down.log.browser.length, 0);
  await tick(80); assert.equal(b.innerHTML, '🔊');
});

test('page: the voice choice puts a natural man first, on every browser', () => {
  const { V } = page(); const UK = v('Google UK English Male', 'en-GB'), US = v('Google US English');
  assert.equal(V.pick([DAVID, US, UK]), UK); assert.equal(V.pick([JENNY, GUY]), GUY); assert.equal(V.pick([DAVID, JENNY]), JENNY);
  assert.equal(V.pick([GUY, v('Microsoft Andrew Online (Natural) - English (United States)')]).name.includes('Andrew'), true);
  assert.equal(V.pick([DAVID, ZIRA]), null); assert.equal(V.pick([v('Microsoft Avri Online (Natural)', 'he-IL')]), null); assert.equal(V.pick([]), null);
});

test('page: a new press stops the word before it, and Hebrew is never sent', async () => {
  const p = page(); const first = p.V.speak('Land'), second = p.V.speak('Water');
  assert.deepEqual(await Promise.all([first, second]), ['stopped', 'played']); assert.equal(p.log.clips.length, 1);
  assert.equal(await p.V.speak('אֶרֶץ'), 'none'); assert.equal(p.log.fetches, 2);
});

/* ---- Class Activities ---- */
function activity() {
  const sent = [], native = [], heard = []; let onMessage;
  class Utterance extends EventTarget { constructor(t) { super(); this.text = t; this.lang = ''; this.volume = 1; } }
  const parent = { postMessage: m => sent.push(m) };
  class Synth { speak(u) { native.push(u.text); setTimeout(() => u.dispatchEvent(new Event('end')), 2); } cancel() { native.push('cancel'); } pause() {} resume() {} get speaking() { return false; } }
  const window = { parent, speechSynthesis: new Synth(), SpeechSynthesisUtterance: Utterance, Event, document: { documentElement: { lang: 'en' } },
    setTimeout: (f, ms) => setTimeout(f, ms / 50), clearTimeout, addEventListener: (_, f) => { onMessage = f; } };
  vm.runInNewContext(read('backend/functions/class-activities-voice-frame.js'), { window, Object, String });
  const say = (t, lang) => { const u = new Utterance(t); if (lang) u.lang = lang; for (const k of ['start', 'end', 'error']) u.addEventListener(k, () => heard.push(k + ':' + t)); window.speechSynthesis.speak(u); };
  return { S: window.speechSynthesis, say, sent, native, heard, reply: (id, phase, source = parent) => onMessage({ source, data: { type: 'sols-voice-said', id, phase } }) };
}

test('activity: English goes to the page around it in order, with its start and end events; Hebrew stays with the browser', async () => {
  const a = activity(); a.say('Land'); a.say('ארץ', 'he-IL'); a.say('Water');
  assert.equal(a.sent.length, 1); assert.equal(a.sent[0].text, 'Land'); assert.equal(a.S.speaking, true); assert.equal(a.S.pending, true);
  a.reply(1, 'end', {}); assert.deepEqual(a.heard, [], 'only the page around it is believed');
  a.reply(1, 'heard'); a.reply(1, 'start'); a.reply(1, 'end'); await until(() => a.sent.length > 1);
  assert.deepEqual(a.native, ['ארץ']); assert.equal(a.sent[1].text, 'Water');
  a.reply(2, 'heard'); a.reply(2, 'end'); assert.equal(a.S.speaking, false);
  assert.deepEqual(a.heard, ['start:Land', 'end:Land', 'end:ארץ', 'end:Water']);
});

test('activity: cancel stops the page, and a page that never answers leaves the browser speaking', async () => {
  const a = activity(); a.say('Land'); a.S.cancel(); await until(() => a.heard.length);
  assert.equal(a.sent.at(-1).op, 'stop'); assert.deepEqual(a.heard, ['error:Land']);
  const b = activity(); b.say('Land'); await until(() => b.heard.length); assert.deepEqual(b.native, ['Land']); assert.deepEqual(b.heard, ['end:Land']);
});

test('activity: the served page gets the voice first, the saved file and the locks stay the same', () => {
  const { inject, snippet } = require('../backend/functions/class-activities-voice.cjs');
  const html = '<!doctype html><html><head><title>x</title></head><body>hi</body></html>', out = inject(Buffer.from(html));
  assert.equal(out.replace(snippet(), ''), html); assert.ok(out.includes('<head><script data-b3-voice="1">'));
  for (const bare of ['<p>x</p>', '<html><body>x</body></html>', '<!doctype html><p>x']) assert.equal(inject(bare).replace(snippet(), ''), bare);
  assert.match(read('backend/functions/class-activities-core.cjs'), /connect-src 'none'/);
  assert.doesNotMatch(read('backend/functions/class-activities-voice-frame.js'), /fetch\(|XMLHttpRequest|localStorage/);
});

test('activity page: hears only its own activity, and always says "end"', async () => {
  const context = { window: {} }; vm.runInNewContext(read('class-activities/voice.js'), { ...context, Number });
  const told = [], said = []; let on; const box = { postMessage: m => told.push(m.id + m.phase) }; let stops = 0;
  const h = context.window.ClassActivitiesVoice.attach({ frame: { contentWindow: box }, win: { addEventListener: (_, f) => { on = f; }, removeEventListener() {} },
    voice: { warm() {}, stop() { stops++; }, speak: async t => { said.push(t); return 'none'; } } });
  on({ source: {}, data: { type: 'sols-voice', op: 'say', id: 1, text: 'no' } }); on({ source: box, data: { type: 'sols-voice', op: 'say', id: 2, text: 'Land' } });
  await tick(2); assert.deepEqual(said, ['Land']); assert.deepEqual(told, ['2heard', '2end']); h.detach(); assert.equal(stops, 1);
});

test('no page speaks with the browser default any more, and both load the shared voice before they use it', () => {
  for (const f of ['shorashim/app.js', 'shorashim/revamp/games.js', 'class-activities/voice.js']) assert.doesNotMatch(read(f), /SpeechSynthesisUtterance|speechSynthesis/, f);
  for (const [f, user] of [['shorashim/index.html', '<script src="app.js'], ['shorashim/revamp/index.html', '<script src="app.js'], ['class-activities/view.html', '<script src="voice.js']]) {
    const s = read(f), i = s.indexOf('shared/natural-voice.js?v='); assert.ok(i > 0 && i < s.indexOf(user), f);
  }
});

/* The part of the Shorashim page that speaks, with a stand-in for each of the two voices. */
function shorashimPage(voices) {
  const src = read('shorashim/revamp/app.js'), from = src.indexOf('  function hush()'), to = src.indexOf('  const ent = ', from);
  assert.ok(from > 0 && to > from);
  const log = [], S = { now: null, getVoices: () => voices, speak(u) { S.now = u; log.push('he:' + u.text + ':' + u.voice.name); }, cancel() { const u = S.now; S.now = null; if (u) { log.push('he-stop'); if (u.onend) u.onend(); } } };
  function Utterance(text) { this.text = text; }
  const SolsVoice = { warm() {}, stop() { log.push('en-stop'); }, speak(t) { log.push('en:' + t); } };
  const window = { SolsVoice, speechSynthesis: S, SpeechSynthesisUtterance: Utterance };
  const api = vm.runInNewContext('(() => {' + src.slice(from, to) + '; return { speak, sayWord }; })()', { window, SpeechSynthesisUtterance: Utterance, esc: x => x, document: { addEventListener() {}, querySelectorAll: () => [] } });
  return { ...api, log, S, done() { const u = S.now; S.now = null; u.onend(); } };
}
const HEB = [{ lang: 'he-IL', name: 'Hila' }];

test('Shorashim: a new word is Hebrew, then English; the English that was playing stops before the Hebrew starts', () => {
  const p = shorashimPage(HEB); p.speak('Water'); p.log.length = 0;
  p.sayWord('ארץ', 'Land'); assert.deepEqual(p.log, ['en-stop', 'he:ארץ:Hila']);
  p.done(); assert.equal(p.log.at(-1), 'en:Land');
});

test('Shorashim: an English word tapped during the Hebrew stops it, and the old English does not come after it', () => {
  const p = shorashimPage(HEB); p.sayWord('ארץ', 'Land'); p.log.length = 0;
  p.speak('Water'); assert.deepEqual(p.log, ['en-stop', 'he-stop', 'en:Water']);
});

test('Shorashim: without a Hebrew voice only the English is read, and the only browser speech in the page is that Hebrew', () => {
  const p = shorashimPage([{ lang: 'en-US', name: 'Robot' }]); p.sayWord('ארץ', 'Land'); assert.deepEqual(p.log.filter(x => !/stop/.test(x)), ['en:Land']);
  const src = read('shorashim/revamp/app.js'); assert.equal(src.split('new SpeechSynthesisUtterance(').length - 1, 1); assert.match(src, /new SpeechSynthesisUtterance\(he\); h\.lang = voice\.lang; h\.voice = voice/);
});

test('activity: only a served activity gets the voice; a teacher tool, a missing page and the sending itself stay as they were', () => {
  const module = { exports: {} }, seen = [];
  const need = f => ({ 'firebase-functions/v2/https': { onRequest: (o, fn) => fn }, './class-activities': { classActivityServe: (req, res) => { seen.push(req.path); return res.status(req.code || 200).send('<html><head></head>hi</html>'); } },
    './class-activities-voice.cjs': require('../backend/functions/class-activities-voice.cjs') }[f]);
  vm.runInNewContext(read('backend/functions/class-activity-serve.js'), { require: need, exports: module.exports, module });
  const ask = (path, code) => { const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, send(b) { (this.sent = this.sent || []).push(b); return this; } }; module.exports.classActivityServe({ path, code }, res); assert.equal(res.sent.length, 1); return res.sent[0]; };
  const { snippet } = require('../backend/functions/class-activities-voice.cjs');
  assert.equal(ask('/a/ad_12345678'), '<html><head>' + snippet() + '</head>hi</html>');
  for (const same of [ask('/a/lb_1234567890123456'), ask('/a/ad_12345678', 404), ask('/else')]) assert.equal(same, '<html><head></head>hi</html>');
  assert.equal(seen.length, 4);
});

test('live deploy: the voice touches classActivityServe and spokenWord only, no other function', () => {
  const { parseIndex, closure } = require('../scripts/plan-live-functions.cjs'), root = path.join(__dirname, '..');
  const own = ['class-activity-serve.js', 'class-activities-voice.cjs', 'class-activities-voice-frame.js', 'spoken-word.js', 'spoken-word-core.cjs'].map(f => 'backend/functions/' + f);
  const using = parseIndex(read('backend/functions/index.js')).entries.filter(e => [...closure(e.module, root)].some(f => own.includes(f))).map(e => e.name).sort();
  assert.deepEqual(using, ['classActivityServe', 'spokenWord']);
  const inside = f => /onRequest\(\{([^}]*)\}/.exec(f.slice(f.indexOf('exports.classActivityServe')))[1].replace(/\s/g, '');
  assert.equal(inside(read('backend/functions/class-activity-serve.js')), inside(read('backend/functions/class-activities.js')), 'same size and limits as before');
});
