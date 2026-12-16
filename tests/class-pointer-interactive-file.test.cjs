'use strict';
// 15 Dec 2026: a big activity goes up once as a compressed copy and each boy downloads it, instead of the teacher's computer sending it
// once per boy. A boy who cannot download it must still get it in pieces over the lesson.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const zlib = require('node:zlib');
const vm = require('node:vm');
const Core = require('../class-pointer-prototype/interactive-core.js');
const Saved = require('../class-pointer-prototype/saved-work-core.js');
const read = p => fs.readFileSync(__dirname + '/../' + p, 'utf8').replace(/\r\n/g, '\n');
const mode = read('class-pointer-prototype/interactive-mode.js'), view = read('class-pointer-prototype/interactive-view.js'), saved = read('class-pointer-prototype/saved-work.js');
const pic = n => 'data:image/png;base64,' + Buffer.from(Uint8Array.from({ length: 3000 }, (_, i) => (i * n) % 251)).toString('base64');
const good = { u: 'https://firebasestorage.googleapis.com/v0/b/x/o/y?alt=media&token=1', h: 'a'.repeat(64), n: 5000 };

test('only an address in our own storage, with a fingerprint and a sensible size, is downloaded', () => {
  assert.deepEqual(Core.cleanLink({ ...good, extra: 1 }), good);
  for (const bad of [null, 'x', { ...good, u: 'https://evil.example/v0/b/' }, { ...good, u: 'https://firebasestorage.googleapis.com.evil.example/v0/b/' }, { ...good, h: 'short' }, { ...good, n: 0 }, { ...good, n: 1e9 }]) assert.equal(Core.cleanLink(bad), null);
});

test('watching: pictures that are in the file travel as short marks and come back exactly', () => {
  const a = pic(3), b = pic(7), other = pic(11), html = `<img src="${a}"><style>i{background:url(${b})}</style><img src="${a}">`;
  const pictures = Core.picturesOf(html); assert.deepEqual(pictures, [a, b]);
  const text = JSON.stringify([{ type: 2, src: a, css: `url("${b}")`, mine: other, say: 'b3pic:other:0:' }]), small = Core.squeeze(text, pictures, 'id-1');
  assert.ok(small.length < text.length / 2); assert.ok(small.includes(other), 'a picture that is not in the file is sent as it is');
  assert.equal(Core.unsqueeze(small, pictures, 'id-1'), text);
  assert.equal(Core.unsqueeze(small, pictures, 'id-2'), small, 'only marks of this activity');
});

test('the copy never shows in My files, is not counted, and is deleted with its activity', () => {
  const name = Saved.objectName(Saved.copyId('3f0c9d4e-aaaa-bbbb-cccc-1234567890ab'), 'json');
  assert.equal(Saved.isHidden(name), true); assert.equal(Saved.isHidden('3f0c9d4e.json'), false); assert.equal(Saved.isHidden('ftt-prefs.json'), true);
  assert.equal(Saved.fileFromMetadata({ name, customMetadata: { kind: 'copy' } }), null);
  assert.equal((saved.match(/Core\.isHidden\(/g) || []).length, 3); assert.match(mode, /!SWC\(\)\.isHidden\(ref\.name\)/);
  assert.match(saved, /file\.kind==='interactive'\)await folder\.child\(Core\.objectName\(Core\.copyId\(file\.id\),'json'\)\)\.delete\(\)/);
});

// The boy's real download code.
async function boy(respond, caches) {
  const asked = [], v = { id: 'a1', name: 'Workbook', shown: false, waiting: {}, lastAt: 0 };
  const from = view.indexOf('  async function unpackText('), a = view.slice(from, view.indexOf('  const sendTeacher=', from));
  const b = view.slice(view.indexOf('  // ---------- The file ----------'), view.indexOf('  // ---------- Does he really see it? ----------'));
  const online = { on: true };
  const box = vm.createContext({ Core, window: { crypto: globalThis.crypto }, crypto: globalThis.crypto, AbortController, DecompressionStream, CompressionStream, TextDecoder, Response, Blob, Uint8Array, Date, Math, Error, setInterval, clearInterval, setTimeout, clearTimeout, console,
    fetch: respond, caches, here: 'https://sols.tools/class-pointer-prototype/interactive-view.js', URL, v, sendTeacher: m => { if (online.on) asked.push({ ...m }); return online.on; } });
  vm.runInContext("let view=v;const MAX_MESSAGE=12000000,STALL_MS=300;\n" + a + b + '\nglobalThis.api={getFile,noFile,askPieces}', box);
  return { v, asked, online, ...box.api };
}
const html = '<h1>Workbook</h1>' + pic(3), gz = zlib.gzipSync(html);

test('boy: downloads, checks the fingerprint, and needs no second download', async () => {
  let n = 0; const link = { u: good.u, h: await Core.fingerprint(html), n: gz.length };
  const b = await boy(async () => { n++; return new Response(gz); });
  assert.equal(await b.getFile(b.v, link), html); assert.equal(await b.getFile(b.v, link), html); assert.equal(n, 1); assert.equal(b.v.pct, undefined);
});

test('boy: a wrong file, a blocked address and a stalled download all end, and he asks for it over the lesson until that gets through', async () => {
  const link = { u: good.u, h: await Core.fingerprint(html), n: gz.length };
  const stalled = (u, o) => Promise.resolve(new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(gz.subarray(0, 10))); o.signal.addEventListener('abort', () => c.error(Error('aborted'))); } })));
  for (const respond of [async () => new Response(zlib.gzipSync('other')), async () => new Response('no', { status: 403 }), async () => { throw Error('blocked'); }, stalled]) {
    const b = await boy(respond); await assert.rejects(b.getFile(b.v, link));
    b.online.on = false; b.noFile(b.v); assert.equal(b.asked.length, 0);
    b.online.on = true; b.askPieces(b.v); b.askPieces(b.v);
    assert.deepEqual(b.asked, [{ type: 'ia-resync', id: 'a1', nofile: true }]);
  }
});

test('teacher: a boy who could not download it is put on pieces at once; a page from before this never gets a link', () => {
  assert.match(mode, /noFile=message\.nofile===true&&!!who&&!fast\.no\.has\(who\);if\(noFile\)fast\.no\.add\(who\)/);
  assert.match(mode, /if\(!noFile&&Date\.now\(\)-r<5000\)return/);
  assert.match(mode, /byFile=e=>!!fast\.link&&e\.parts===true&&!fast\.no\.has/);
  assert.match(mode, /until:copy\?Date\.now\(\)\+COPY_WAIT_MS:0/, 'the boys never wait for the copy longer than this');
});

test('teacher: My files is full: the copy the boys are downloading stays until the activity is closed', () => {
  assert.match(mode, /if\(opts\.hold\|\|active\(\)&&state\.copyId===opts\.id\)orphans\.add\(opts\.id\);else dropCopy\(opts\.id\)/);
  assert.match(mode, /if\(orphans\.delete\(state\.copyId\)\)dropCopy\(state\.copyId\);/);
});

test('boy: the next lesson needs no download, wherever the same activity comes from; only the last few are kept', async () => {
  const held = new Map(), caches = { open: async () => ({ match: async k => held.has(k) ? new Response(held.get(k)) : undefined, put: async (k, r) => { held.delete(k); held.set(k, new Uint8Array(await r.arrayBuffer())); }, keys: async () => [...held.keys()], delete: async k => held.delete(k) }) };
  let n = 0; const serve = async () => { n++; return new Response(gz); }, h = await Core.fingerprint(html), later = () => new Promise(r => setTimeout(r, 20));
  const first = await boy(serve, caches); await first.getFile(first.v, { u: good.u, h, n: gz.length }); await later();
  const next = await boy(serve, caches); assert.equal(await next.getFile(next.v, { u: good.u + '&another=1', h, n: gz.length }), html); assert.equal(n, 1);
  held.set([...held.keys()][0], new Uint8Array(zlib.gzipSync('spoiled')));
  const spoiled = await boy(serve, caches); assert.equal(await spoiled.getFile(spoiled.v, { u: good.u, h, n: gz.length }), html); assert.equal(n, 2, 'a spoiled copy is not used');
  await later();
  for (let i = 0; i < 7; i++) { const x = 'activity ' + i, z = zlib.gzipSync(x), b = await boy(async () => new Response(z), caches); await b.getFile(b.v, { u: good.u, h: await Core.fingerprint(x), n: z.length }); await later(); }
  assert.equal(held.size, 5);
});

test('boy: the saved My files copy itself is used, checked the same way, and kept for the next lesson', async () => {
  const file = Buffer.from(Core.savedFile('Workbook "א"', html)), h = await Core.fingerprint(html), link = Core.cleanLink({ u: good.u, h, n: file.length, saved: true });
  assert.equal(link.saved, true);
  const held = new Map(), caches = { open: async () => ({ match: async k => held.has(k) ? new Response(held.get(k)) : undefined, put: async (k, r) => { held.set(k, new Uint8Array(await r.arrayBuffer())); }, keys: async () => [...held.keys()], delete: async k => held.delete(k) }) };
  const a = await boy(async () => new Response(file), caches); assert.equal(await a.getFile(a.v, link), html); await new Promise(r => setTimeout(r, 30));
  const b = await boy(async () => { throw Error('no download needed'); }, caches); assert.equal(await b.getFile(b.v, link), html);
  const bad = await boy(async () => new Response('{"version":1}')); await assert.rejects(bad.getFile(bad.v, link));
});

test('teacher: opening from My files uploads nothing', () => {
  const fn = mode.slice(mode.indexOf('  async function savedLink('), mode.indexOf('  async function makeCopy('));
  assert.match(fn, /getDownloadURL\(\)/); assert.doesNotMatch(fn, /\.put\(|updateMetadata|fastCopy|makeCopy/);
  const open = mode.slice(mode.indexOf('  async function openSaved('), mode.indexOf('// ---------- The lesson area'));
  assert.match(open, /copy=savedCopy\(file\.id,saved\.html\)/); assert.doesNotMatch(open, /fastCopy/);
});
