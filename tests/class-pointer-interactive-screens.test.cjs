'use strict';
// Student Screens while every boy has his own copy of a big Interactive (2026-12-16, the Chayei Sarah workbook, 4.3 MB). Every tile
// stayed on "Connecting to their page…": the boy's page sent the workbook's whole file inside its picture, went over the size limit,
// started over, and so on for ever. And his page cannot see into the locked frame, so the frame must record itself.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Core = require('../class-pointer-prototype/interactive-core.js');
const read = p => fs.readFileSync(__dirname + '/../class-pointer-prototype/' + p, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function boyPage() {
  const records = [], sent = [];
  const el = () => ({ nodeType: 1, style: {}, appendChild() {}, remove() {}, setAttribute() {}, getAttribute() {} }), body = el();
  const window = { rrweb: { record(o) { records.push(o); return () => {}; } }, addEventListener() {} }; window.parent = window;
  const document = { currentScript: { src: 'https://sols.tools/class-pointer-prototype/live-mirror-student.js' }, body, documentElement: body, head: body, createElement: el, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const ctx = { window, document, URL, JSON, setTimeout, clearTimeout, setInterval, clearInterval, console, Promise };
  vm.createContext(ctx); vm.runInContext(read('live-mirror-student.js'), ctx);
  return { records, sent, api: window.ClassPointerLiveMirrorStudent };
}
const frameNode = file => ({ type: 2, tagName: 'iframe', attributes: { id: 'cpIaOwnFrame', sandbox: 'allow-scripts', srcdoc: file }, childNodes: [] });
const file = 'W'.repeat(4300000);

test('a 4.3 MB own copy: the picture is sent, without the workbook file, and does not start over', async () => {
  const p = boyPage();
  await p.api.ask('light', m => p.sent.push(m));
  p.records[0].emit({ type: 4, timestamp: 1, data: {} });
  p.records[0].emit({ type: 2, timestamp: 1, data: { node: { type: 0, childNodes: [{ type: 2, tagName: 'div', attributes: {}, childNodes: [frameNode(file)] }] } } });
  await sleep(700);
  const text = p.sent.map(m => m.d).join('');
  assert.equal(p.records.length, 1, 'not started over');
  assert.match(text, /cpIaOwnFrame/, 'the picture went out');
  assert.ok(text.length < 5000, 'without the file: ' + text.length);
  p.api.off();
});

test('a copy opened while the teacher is already watching: its file is not sent either', async () => {
  const p = boyPage();
  await p.api.ask('light', m => p.sent.push(m));
  p.records[0].emit({ type: 3, timestamp: 1, data: { source: 0, adds: [{ parentId: 1, nextId: null, node: frameNode(file) }], attributes: [{ id: 5, attributes: { srcdoc: file, title: 'x' } }] } });
  await sleep(700);
  const text = p.sent.map(m => m.d).join('');
  assert.match(text, /cpIaOwnFrame/); assert.match(text, /"title":"x"/); assert.doesNotMatch(text, /srcdoc/);
  p.api.off();
});

// The boy's real labsCode / mirrorText, with the files of this folder.
function helper(fails) {
  const view = read('interactive-view.js'), a = view.indexOf('  async function labsCode(){'), b = view.indexOf('  // His own answers, through the server only', a);
  const asked = [];
  const fetchFile = async href => { const name = new URL(href).pathname; asked.push(name); if (fails && name.includes(fails)) return { ok: false }; return { ok: true, text: async () => fs.readFileSync(__dirname + '/..' + name, 'utf8') }; };
  const run = new Function('window', 'script', 'here', 'fetch', 'URL', 'let labsText=null;' + view.slice(a, b) + ';return labsCode().then(()=>labsText)');
  return { asked, text: run({ B3LabBridge: {}, B3LabFollow: {} }, () => {}, 'https://sols.tools/class-pointer-prototype/interactive-view.js', fetchFile, URL) };
}

test('his copy carries the recorder that Class Activities have, after the answer helper; the frame stays locked', async () => {
  const text = await helper().text;
  const lab = text.indexOf('solsLab'), rr = text.indexOf('rrweb'), rec = text.indexOf('b3-mirror-ask');
  assert.ok(lab >= 0 && rr > lab && rec > rr, 'helper, then rrweb, then the recorder');
  new vm.Script(text);   // the joined code is one valid script
  const html = Core.buildSrcdoc('<html><head></head><body>hi</body></html>', { agent: text, session: 's1' });
  assert.equal((html.match(/<\/script>/gi) || []).length, 2, 'nothing in it ends the script early');
  assert.equal(Core.SANDBOX, 'allow-scripts');
});

test('the recorder cannot be loaded: his copy still opens', async () => {
  const text = await helper('rrweb.umd').text;
  assert.match(text, /solsLab/); assert.doesNotMatch(text, /b3-mirror-ask/);
});
