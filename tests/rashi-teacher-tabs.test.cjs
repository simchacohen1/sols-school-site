// Rashi Letters teacher page: top tabs (To mark · Boys · Letter scores), and inside To mark two sub-tabs (Waiting to mark /
// Marked today) with a short list of names and ONE recording open. Clean cards, instructions collapsed.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const page = fs.readFileSync('rashi-letters/teacher.html', 'utf8').replace(/\r\n/g, '\n');

test('instructions are collapsed behind a small "How marking works" link', () => {
  assert.match(page, /<details class="how-marks"><summary>How marking works<\/summary>/);
});
test('two tabs with counts', () => {
  assert.match(page, /Waiting to mark \(<span id="cntWaiting">/);
  assert.match(page, /Marked today \(<span id="cntMarked">/);
});
test('each card has name, posuk, try number, time, a big Play button, letters, status and a Done button', () => {
  const card = page.slice(page.indexOf('function rashiCardHtml'), page.indexOf('function rashiPlayerHtml'));
  for (const bit of ['rc-name', 'sectionLabel', 'Try #', 'rashiWhen', 'rashiPlayerHtml', 'rashiTextHtml', 'data-field="status"', 'data-done="1"', 'rc-done'])
    assert.ok(card.includes(bit), bit);
  assert.match(page, /class="rc-play"/);
});
test('grading, points and refunds still go through the same server actions', () => {
  for (const a of ["rashi-list-pending", "rashi-letter-marks", "rashi-delete", "rashi-approve", "rashi-letter-stats"]) assert.ok(page.includes(a), a);
});

// ---- One screen, no long lists (AGENTS.md "No long lists"): regression checks so a later change cannot undo them.
test('three top tabs, To mark first and open by default, with a waiting count', () => {
  const at = s => page.indexOf(s);
  assert.match(page, /id="rtTabMark" data-rt="mark"[^>]*aria-selected="true">📝 To mark <span class="rt-badge" id="rtCntMark">/);
  assert.match(page, /id="rtTabBoys" data-rt="boys"[^>]*aria-selected="false">👦 Boys/);
  assert.match(page, /id="rtTabLetters" data-rt="letters"[^>]*aria-selected="false">🔤 Letter scores/);
  assert.ok(at('id="rtTabMark"') < at('id="rtTabBoys"') && at('id="rtTabBoys"') < at('id="rtTabLetters"'));
  assert.match(page, /id="rtPaneBoys"[^>]*hidden>/); assert.match(page, /id="rtPaneLetters"[^>]*hidden>/);
  assert.match(page, /t === 'boys' \? 'boys' : \(t === 'letters' \|\| t === 'scores'\) \? 'letters' : 'mark'/, '?tab= links still work');
});
test('To mark shows a list of names and only ONE recording card at a time, with Next', () => {
  const draw = page.slice(page.indexOf('function drawRecTab'), page.indexOf('async function openRecording'));
  assert.match(draw, /html\+=rashiCardHtml\(sel,/);
  assert.doesNotMatch(draw, /rows\.map\(r=>rashiCardHtml/, 'never a long column of cards again');
  assert.match(draw, /rows\.map\(recQueueItemHtml\)/);
  assert.match(draw, /data-next="1"/);
  assert.match(page, /id="recQueue" class="rec-queue rt-fit"/);
});
test('one Teacher/Student switch; the old "Close practice for students" checkbox is gone', () => {
  assert.equal((page.match(/id="studentViewLink"/g) || []).length, 1);
  assert.match(page, /<span class="on" aria-current="page">Teacher<\/span><a id="studentViewLink"[^>]*>Student<\/a>/);
  assert.doesNotMatch(page, /Student view \(choose/);
  assert.match(page, /#b3ToolVersions\{ display:none!important; \}/, 'the site-wide Teacher version / Student version row is not a second switch here');
  assert.doesNotMatch(page, /lockToggle|lockLabel|Close practice for students|rashiLetters\/settings\/accessLocked/);
});
test('letter scores fit without side-scrolling: "Letters to work on" first, "Show all letters" on request', () => {
  assert.match(page, /let letterTimer=null,letterData=null,letterView='weak';/);
  assert.match(page, /data-ls="weak" aria-pressed="true">Letters to work on/);
  assert.match(page, /data-ls="all" aria-pressed="false">Show all letters/);
  assert.match(page, /#letterHolder\{ overflow-x:hidden; \}/);
  assert.match(page, /#letterHolder table\{ table-layout:fixed; width:100%; \}/);
  assert.doesNotMatch(page, /#letterHolder\{ overflow-x:auto; \}/);
});
test('no page scrolling: list boxes take the height left on the screen', () => {
  assert.match(page, /function fitPanes\(\)\{/);
  for (const id of ['recQueue', 'recList', 'tableHolder', 'earlierList', 'letterHolder']) assert.match(page, new RegExp('id="' + id + '"[^>]*rt-fit'), id);
});
