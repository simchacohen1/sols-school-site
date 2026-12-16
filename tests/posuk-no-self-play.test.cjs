// Posuk Practice, teacher's Marking tab. RULE: a recording plays only when the teacher presses Play, or while he is in
// Start marking. It used to start by itself: Play waits for the sound link, and that wait was never ended when the card was
// closed, another one was opened or the tab was left, so on a slow connection the recording began later from a card that was
// no longer on the screen. The teacher's live Student Screens also played along when a boy played his own recording.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const html = fs.readFileSync('record_pesukim/teacher.html', 'utf8').replace(/\r\n/g, '\n');

function between(from, to){
  const a = html.indexOf(from), b = html.indexOf(to, a);
  assert.ok(a > 0 && b > a, 'found: ' + from);
  return html.slice(a, b);
}
// One fake recording player. `ready()` is what a slow connection does: the sound arrives a while after the tap.
function fakeAudio(log, name){
  const on = {};
  const a = { name, paused:true, ended:false, readyState:0, currentTime:0, duration:3, playbackRate:1, src:'',
    addEventListener(ev, fn, o){ (on[ev] = on[ev] || []).push({ fn, once:!!(o && o.once) }); },
    removeEventListener(ev, fn){ on[ev] = (on[ev] || []).filter(x => x.fn !== fn); },
    getAttribute(k){ return k === 'src' ? a.src || null : null; },
    fire(ev){ const list = on[ev] || []; on[ev] = list.filter(x => !x.once); list.forEach(x => x.fn()); },
    play(){ a.paused = false; log.push(name); a.fire('play'); return Promise.resolve(); },
    pause(){ a.paused = true; a.fire('pause'); },
    ready(){ a.src = 'https://staging/' + name; a.readyState = 4; a.fire('canplay'); } };
  return a;
}
function fakeCard(audios, parts){
  const el = () => ({ value:'', textContent:'', dataset:{}, setAttribute(){}, addEventListener(){}, classList:{ toggle(){} }, click(){ this.onclick(); } });
  const bits = { '[data-scrub]':el(), '[data-play]':el(), '[data-clock]':el(), '[data-partlabel]':el() };
  const box = { dataset: parts ? { parts:String(parts) } : {}, querySelector: q => q === 'audio' ? audios[0] : bits[q] || null, querySelectorAll: q => q === 'audio' ? audios : [] };
  return { isConnected:true, bits, querySelector: q => q === '[data-player]' ? box : bits[q] || null };
}
function page(){
  const timers = [];
  const ctx = { document:{ querySelectorAll: () => [], body:{ classList:{ remove(){}, add(){} } } }, formatDuration: s => String(Math.round(s)),
    setTimeout: (fn, ms) => { const t = { fn, ms, on:true }; timers.push(t); return t; }, clearTimeout: t => { if(t) t.on = false; } };
  vm.createContext(ctx);
  vm.runInContext(between('let gradeMarking = null;', 'function gradeDaysOf(') + between('let gradeSpeed = 1;', 'function gradePlayerHtml(') + between('function wireChainedPlayer(', 'async function flushGradeSaves('), ctx);
  return { ctx, run: code => vm.runInContext(code, ctx), later: () => timers.filter(t => t.on).forEach(t => { t.on = false; t.fn(); }) };
}
function wired(p, log, name, parts){
  const audios = parts ? Array.from({ length:parts }, (_, i) => fakeAudio(log, name + (i + 1))) : [fakeAudio(log, name)];
  const card = fakeCard(audios, parts);
  p.ctx.wirePlayer(card, { durationMs:3000, partAudio: audios.map(() => ({ durationMs:1000 })) });
  return { card, audios, audio:audios[0] };
}

for(const parts of [0, 2]){
  const kind = parts ? 'a recording in parts' : 'one recording';
  test(kind + ': opening a card plays nothing; a pressed Play starts it once the sound has arrived', () => {
    const p = page(), log = [], a = wired(p, log, 'a', parts);
    a.audio.ready();
    assert.deepEqual(log, [], 'opened, not pressed: silent');
    const b = wired(p, log, 'b', parts);
    b.card._player.autoplay();
    assert.deepEqual(log, []);
    assert.equal(b.card.bits['[data-clock]'].textContent, 'Loading…');
    b.audio.ready();
    assert.deepEqual(log, [b.audio.name]);
    b.audio.pause(); b.audio.fire('canplay');
    assert.equal(log.length, 1, 'a later canplay (seeking, coming back to the tab) never starts it again');
  });
  test(kind + ': closed, replaced or left before the sound arrived = never plays', () => {
    const p = page(), log = [];
    const closed = wired(p, log, 'closed', parts); closed.card._player.autoplay(); p.ctx.cancelGradePlayWait(); closed.audio.ready();
    const gone = wired(p, log, 'gone', parts); gone.card._player.autoplay(); gone.card.isConnected = false; gone.audio.ready();
    const left = wired(p, log, 'left', parts); left.card._player.autoplay(); p.ctx.leaveGradeTab('overview'); left.audio.ready();
    assert.deepEqual(log, []);
    const first = wired(p, log, 'first', parts), second = wired(p, log, 'second', parts);
    first.card._player.autoplay(); second.card._player.autoplay();
    second.audio.ready(); first.audio.ready();
    assert.deepEqual(log, [second.audio.name], 'only the one he pressed last');
  });
  test(kind + ': a pressed Play that takes too long gives up; Start marking keeps waiting', () => {
    const p = page(), log = [], slow = wired(p, log, 'slow', parts);
    slow.card._player.autoplay(); p.later(); slow.audio.ready();
    assert.deepEqual(log, []);
    slow.card.bits['[data-play]'].click();
    assert.equal(log.length, 1, 'pressing Play again plays it');
    p.run('gradeMarking = { card:null, oneTimer:null }');
    const m = wired(p, log, 'marking', parts);
    m.card._player.autoplay(); p.later(); m.audio.ready();
    assert.equal(log[1], m.audio.name);
  });
}
test('the big Play button pressed before the sound link arrived is not lost, and only counts for its own card', () => {
  const p = page(), log = [], a = wired(p, log, 'a');
  a.card.bits['[data-play]'].click(); assert.deepEqual(log, []);
  a.audio.ready(); assert.deepEqual(log, ['a']);
});
test('a recording in parts does not go on to the next part after its card is gone', () => {
  const p = page(), log = [], a = wired(p, log, 'a', 2);
  a.card._player.autoplay(); a.audio.ready(); a.card.isConnected = false; a.audio.fire('ended');
  assert.deepEqual(log, ['a1']);
});
test('leaving the Marking tab ends Start marking, so Space / number keys cannot play or grade a card he cannot see', () => {
  const p = page();
  p.run('gradeMarking = { oneTimer:null }; gradeOnDeleted = () => {}');
  p.ctx.leaveGradeTab('grade'); assert.equal(p.run('!!gradeMarking'), true, 'Marking pressed again: its own reload ends it after the saves');
  p.ctx.leaveGradeTab('overview'); assert.equal(p.run('gradeMarking'), null); assert.equal(p.run('gradeOnDeleted'), null);
  assert.match(between('function markTab(tab){', 'currentTeacherTab = tab;'), /leaveGradeTab\(tab\)/);
});
test('every way out ends the wait, and nothing else on the page may start a recording', () => {
  for(const fn of ['function markingPause(){', 'async function closeGradeOpen(){']) assert.ok(html.includes(fn + '\n  cancelGradePlayWait();'), fn);
  assert.equal(html.split("addEventListener('canplay'").length - 1, 1, 'only playWhenLoaded waits for a recording');
  assert.equal((html.match(/_player\.autoplay\(\)/g) || []).length, 2, 'only Start marking and the Play button');
  assert.match(between('function renderMarking(){', 'function markingPause(){'), /_player\.autoplay\(\)/);
  assert.match(between('async function playGradeItem(', 'async function loadGradeTab('), /_player\.autoplay\(\)/);
  assert.doesNotMatch(html, /<audio[^>]*\sautoplay|\.autoplay\s*=/);
  for(const f of ['grading-queue.js', 'who-recorded.js']) assert.doesNotMatch(fs.readFileSync('record_pesukim/' + f, 'utf8'), /\.play\(|autoplay|new Audio/, f + ' (it hears about new recordings) makes no sound');
});

test('By Posuk: a recording that loads after he left, or after he pressed another boy, stays silent', async () => {
  const log = [], gates = [];
  const ctx = { classPosukData:{ k:{ doneList:[] } }, classPosukRecording: () => [{ path:'x' }], B3PrivateMedia:{ setSource: () => new Promise(r => gates.push(r)) },
    document:{ createElement: () => Object.assign(fakeAudio(log, 'r' + gates.length), { isConnected:true, remove(){} }) } };
  vm.createContext(ctx);
  vm.runInContext(between('let classPosukWanted = null;', '\n</script>'), ctx);
  const btn = () => { const row = { audio:null, querySelector(){ return this.audio; }, appendChild(a){ this.audio = a; } }; return { row, dataset:{}, classList:{ add(){}, remove(){} }, closest: () => row }; };
  const a = btn(), b = btn(), c = btn();
  const pa = ctx.classPosukPlay(a, 'k'), pb = ctx.classPosukPlay(b, 'k');
  gates[1](); await pb; gates[0](); await pa;
  assert.deepEqual(log, ['r1'], 'only the boy pressed last');
  const pc = ctx.classPosukPlay(c, 'k'); c.row.audio.isConnected = false; gates[2](); await pc;
  assert.deepEqual(log, ['r1']);
});
