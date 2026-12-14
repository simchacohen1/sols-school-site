'use strict';
// Class Pointer: (1) Send to class from the teacher's own whiteboard, and (2) the lesson ending for everyone when the teacher
// goes back to "What are you teaching from?". These pin what the pages do; the full behaviour was run on staging.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = f => fs.readFileSync(path.join(__dirname, '..', 'class-pointer-prototype', f), 'utf8').replace(/\r\n/g, '\n');
const boards = read('student-boards.js'), saved = read('saved-work.js'), dash = read('teacher-dashboard.js'),
  room = read('classroom.js'), share = read('activity-share.js'), annotate = read('classroom-annotate.js');

test('send: each picture send has its own id, so a resend arrives and a reconnect does not save twice', () => {
  assert.match(boards, /const id=\/\^\[A-Za-z0-9_-\]\{8,48\}\$\/\.test\(String\(raw\.id\|\|''\)\)\?String\(raw\.id\):'';/);
  assert.match(boards, /return\{kind:'image',data:raw\.data,(\.\.\.\(box\?\{box\}:\{\}\),)?\.\.\.\(id\?\{id\}:\{\}\)/);
  assert.match(boards, /sendActivity\(\{kind:'image',data:made\.data,box:made\.box,id:newSendId\(\),subject:extra\.subject/);
  assert.match(boards, /keepTeacherCopy\?\.\(\{kind:'image',data:activity\.data,\.\.\.\(activity\.box\?\{box:activity\.box\}:\{\}\),id:activity\.id,/);
  assert.match(saved, /const key=\/\^\[A-Za-z0-9_-\]\{8,48\}\$\/\.test\(String\(activity\.id\|\|''\)\)\?'id:'\+activity\.id:copyKey\(activity\.data\);/);
});

test('send: the teacher is told it is not sent yet, what was sent, who was left out, and when nothing was sent', () => {
  assert.match(boards, /B\.status\('Not sent yet\. Press ✓ Send to all boards to send this to every student\.'\)/);
  assert.match(boards, /closePreview\(\);B\.status\('Nothing was sent\.'\)/);
  assert.match(boards, /'Sent to '\+got\+' of '\+here\.length\+' student'/);
  assert.match(boards, /'Not sent to '\+skipped\.slice\(0,5\)\.map\(m=>m\.name\)\.join\(', '\)/);
  assert.match(boards, /const here=admitted\(\),skipped=here\.filter\(m=>excluded\(m,'boards'\)\|\|isBlocked\(m\)\)/);
});

test('send: a full My files says the copy was NOT saved, and stays on screen long enough to read', () => {
  assert.match(saved, /so your copy was NOT saved\. Delete a file in 📂 My files, then ask your teacher to send it again\.',15000\)/);
  assert.match(saved, /setTimeout\(\(\)=>node\.remove\(\),ms\|\|5000\)/);
});

test('send: back on My screen a whiteboard goes back to the pen, so a drawing there draws', () => {
  assert.match(annotate, /event\.detail==='teach'\)FA\.select\(teacher&&B\.lessonKind\?\.\(\)==='whiteboard'\?\(canSelect\(\)\?'select':'pen'\):'pointer'\)/);
  assert.doesNotMatch(annotate, /Back on My screen the toolbar starts on the Pointer/);
});

test('session: leaving the whiteboard clears the old status line', () => {
  assert.match(dash, /if\(wasLive&&!isLive\)\{const line=\$\('connectionStatus'\);if\(line\)line\.textContent='Nothing is shown to students right now\. Pick what to teach from\.'\}/);
  assert.match(dash, /const changed=wasLive!==isLive;wasLive=isLive;/);
});

test('session: the joined count says when nothing is shown', () => {
  // A shared Interactive is shown too (2026-12-14).
  assert.match(dash, /idle=!!stage&&!docOpen\(\)&&!sharingScreen\(\)&&!interactiveShared\(\)&&!document\.body\.classList\.contains\('boards-on'\)/);
  assert.match(dash, /\(idle&&inClass\?' · nothing shown':''\)/);
});

test('session: a student sees a clear "Waiting for your teacher" screen, and is never left on "Reconnecting…"', () => {
  assert.match(room, /if\(!isTeacher\)\{const waiting=\$\('placeholder'\);if\(waiting\)waiting\.textContent='Waiting for your teacher…/);
  assert.match(room, /status\('Waiting for your teacher…'\)/);
  assert.doesNotMatch(room, /Teaching screen paused/);
  assert.match(share, /if\(lessonRetries>=6\)\{lessonStatus\.textContent='Waiting for your teacher… Nothing is showing right now\. Press Back to Activity to keep working; the lesson comes back by itself\.';return\}/);
});

test('versions: the changed scripts have new cache versions', () => {
  const html = read('classroom.html');
  const want = { 'student-boards': '20261129-slides1', 'saved-work': '20261127-pc1', 'classroom-annotate': '20261126-zn1', classroom: '20261127-zv1', 'teacher-dashboard': '20261126-idle1', 'activity-share': '20261127-rt1' };
  // Each script has a dated version (the date moves on whenever the script changes).
  for (const f of Object.keys(want)) assert.match(html, new RegExp(f + '\\.js\\?v=\\d{8}-\\w+'), f);
  assert.match(html, /teacher-dashboard\.css\?v=\d{8}-\w+/);
  for (const page of ['chazara/index.html', 'chavrusa/index.html', 'gematria/index.html', 'halacha/index.html', 'shorashim/index.html'])
    assert.match(fs.readFileSync(path.join(__dirname, '..', page), 'utf8'), /activity-share\.js\?v=\d{8}-\w+/, page);
});

// ---------- black / blue screen and the connection signs ----------
const css = read('teacher-dashboard.css');

test('black screen: the lesson shows by itself; with no picture the window never sits dark and empty (it closes), and never shows only dots', () => {
  const has = (text, why) => assert.ok(share.includes(text), why || text);
  has('lessonStage.append(lessonVideo,lessonWait,markLayer,pointerLayer,hitLayer)');
  has("track.readyState==='live'&&lessonVideo.readyState>=2&&!lessonVideo.paused", 'a picture counts only when it is really playing');
  // 1. no Show Lesson button to press: the picture is started for the student
  has("lessonVideo.srcObject=media;lessonStatus.textContent='Your teacher’s lesson';tryPlay();");
  assert.ok(!share.includes('Press Show Lesson to view your teacher'));
  has("if(admitted&&lessonActive&&!userClosed){lessonOverlay.style.display='flex'", 'a picture arrives: the window opens by itself, unless the student chose Back to Activity');
  has('if(lessonVideo.srcObject&&lessonVideo.paused)tryPlay();', 'retried every second');
  has("error.name==='NotAllowedError'", 'only a real refusal counts; a replaced picture is ignored');
  has('Tap to show your teacher’s lesson', 'if a browser really refuses, the whole screen says what to do');
  has("for(const type of ['pointerdown','keydown','touchend'])document.addEventListener(type", 'the first tap anywhere starts it');
  // 2. nothing to show: the window closes completely
  has('const NO_PICTURE_CLOSE_MS=8000;');
  has("if(!presentationView&&Date.now()-overlayShownAt>NO_PICTURE_CLOSE_MS){lessonOverlay.style.display='none';reopen.style.display='none';overlayShownAt=0}");
  // 3. never a dark screen with only dots
  has('showLayers(false);');
  has("function showLayers(on){const v=on?'':'none';markLayer.style.display=v;pointerLayer.style.display=v;hitLayer.style.display=v}");
  has("userClosed=true;lessonOverlay.style.display='none'", 'the student chose Back to Activity');
});

test('connection: the student pings every 4 seconds and shows Reconnecting… or Weak connection', () => {
  assert.match(share, /conn\.send\(\{type:'ping',t:Date\.now\(\),rtt,weak:connState!=='ok'\}\)/);
  assert.match(share, /if\(!conn\.open\|\|age>12000\)showConn\('reconnecting'\);\s*else if\(rtt>2000\|\|age>7000\)showConn\('weak'\)/);
  assert.match(share, /banner\('Weak connection','#b45309'\)/);
  // ONE small banner: nothing for normal connecting (5 s hold-off), never a second element, gone the moment he is connected.
  assert.match(share, /const BANNER_DELAY=5000/);
  assert.equal((share.match(/createElement\('div'\)[^;]*fttConnectionSign|bannerEl\.id='fttConnectionSign'/g) || []).length, 1, 'exactly one banner element is ever created');
  assert.doesNotMatch(share, /fttClassLinkStatus/);
  assert.match(share, /if\(kind==='ok'\)banner\(null\)/);
  assert.match(share, /if\(state==='ok'\)banner\(null\)/);
  assert.match(share, /stuck\?connAdvice\(\)/, 'a stuck sign gives a reason and what to do');
  assert.match(share, /connTick=later\([\s\S]*?,3000\);connTick\?\.unref\?\.\(\)/, 'the sign\'s refresh timer never keeps a test process alive');
  // Boys never read technical words: the full text stays in the console for support only.
  const advice = share.slice(share.indexOf('function connAdvice'), share.indexOf('function showConn'));
  const friendly = share.slice(share.indexOf('function friendlyLink'), share.indexOf('function classLink'));
  assert.doesNotMatch(advice + friendly, /peerjs|port 443|school network may block/i);
  assert.match(share, /else if\(kind==='bad'\)\{const plain=friendlyLink\(text\);banner\(plain,tone\(plain\)\)\}/);
  assert.match(share, /document\.addEventListener\('visibilitychange',\(\)=>\{if\(document\.visibilityState==='visible'\)reconnectNow\(\)\}\)/, 'a tab that wakes up checks its connection at once');
  assert.match(share, /if\(message\.type==='pong'\)\{if\(Number\.isFinite\(message\.t\)\)\{rtt=Math\.max\(0,Date\.now\(\)-message\.t\);lastPong=Date\.now\(\)\}return\}/);
  assert.match(share, /window\.addEventListener\('offline',\(\)=>\{if\(latestSession\)showConn\('reconnecting'\)\}\)/);
  // When the internet returns he rejoins at once: no waiting out a retry timer, and a dead connection is replaced.
  assert.match(share, /window\.addEventListener\('online',reconnectNow\)/);
  assert.match(share, /function rebuildPresence\(\)\{const old=presenceConn;presenceConn=null;try\{old\?\.close\(\)\}catch\{\}stopHeartbeat\(\);presenceFailures=0;presenceDelay=0;schedulePresence\(300\+Math\.floor\(Math\.random\(\)\*REJOIN_SPREAD_MS\)\)\}/, 'rebuilds at once, spread over a few seconds so a whole class does not arrive together');
  assert.match(share, /if\(conn&&conn\.open\)\{[\s\S]*?lastPong<asked\)rebuildPresence\(\)\},3000\)/, 'a connection that looks fine must prove it within 3 seconds');
  assert.match(share, /if\(age>20000&&gap<9000\)\{rebuildPresence\(\);return\}/, 'no answer for 20 seconds: replace it (but never because a sleeping tab was slow)');
  assert.match(share, /presenceDelay=Math\.min\(presenceFailures>8\?60000:15000,\(presenceDelay\|\|2000\)\*2\)/, 'waits between tries stay short for the first few minutes');
  assert.doesNotMatch(share, /if\(\+\+presenceFailures>6\)return/, 'a poor connection no longer gives up for good');
});

test('connection: the teacher answers the ping and the roster carries it to the weak-connection dot', () => {
  assert.match(room, /if\(message\.type==='ping'\)\{[\s\S]*?member\.lastPing=Date\.now\(\);[\s\S]*?connection\.send\(\{type:'pong',t:message\.t\}\)/);
  assert.match(room, /lastPing:m\.lastPing\|\|0,rtt:m\.rtt\|\|0,weak:m\.weak===true/);
  assert.match(room, /lastPing:p\.lastPing\|\|0,rtt:p\.rtt\|\|0,weak:p\.weak===true/);
  assert.match(dash, /const link=m\?\.admitted\?linkState\(m\):'';/);
  assert.match(dash, /el\('span','cp-weak cp-weak-'\+link\)/);
  assert.match(css, /\.cp-weak-weak\{background:#f59e0b/);
  assert.match(css, /\.cp-weak-lost\{background:#dc2626/);
});

test('connection: the dot is orange for a weak link, red for no signal, and absent for pages that send no heartbeat', () => {
  const src = dash.slice(dash.indexOf('function linkState(m){'), dash.indexOf('setInterval(()=>{if(!document.hidden&&(R()'));
  const linkState = new Function(src + '\nreturn linkState;')();
  const now = Date.now();
  assert.equal(linkState({}), '', 'an older student page sends no heartbeat: no dot');
  assert.equal(linkState({ lastPing: now - 3000, rtt: 200, weak: false }), '');
  assert.equal(linkState({ lastPing: now - 3000, rtt: 2200, weak: false }), 'weak', 'slow answers');
  assert.equal(linkState({ lastPing: now - 3000, rtt: 0, weak: true }), 'weak', 'the student reports a bad link');
  assert.equal(linkState({ lastPing: now - 25000, rtt: 100, weak: false }), 'lost', 'nothing for 25 seconds');
});

test('reconnect: an attempt that never opens or is never admitted is retried, a whole class does not rejoin in lock-step, and a watchdog catches the rest', () => {
  // 12-boy stability check: after a whole-class Wi-Fi blip every boy sat on "Can't reach your teacher's class" for 2+ minutes,
  // with no retry timer running, because a connection that never opened never reported a failure.
  assert.match(share, /const REJOIN_SPREAD_MS=2500,OPEN_WAIT_MS=12000,ADMIT_WAIT_MS=15000/);
  assert.match(share, /const openTimer=later\(\(\)=>\{if\(presenceConn===conn&&!conn\.open\)\{presenceConn=null;try\{conn\.close\(\)\}catch\{\}[\s\S]*?retryPresence\(\)\}\},OPEN_WAIT_MS\)/, 'a connection that does not open in 12 s is retried');
  assert.match(share, /conn\.on\('open',\(\)=>\{cancelLater\(openTimer\)/, 'the timer is cancelled when it opens');
  assert.match(share, /later\(\(\)=>\{if\(presenceConn===conn&&!admitted\)\{presenceConn=null;try\{conn\.close\(\)\}catch\{\}retryPresence\(\)\}\},ADMIT_WAIT_MS\)/, 'open but never admitted is retried too');
  assert.match(share, /schedulePresence\(jittered\(presenceDelay\)\)/, 'retry delays vary so boys do not retry in lock-step');
  assert.match(share, /function jittered\(ms\)\{return Math\.round\(ms\*\(0\.75\+Math\.random\(\)\*0\.5\)\)\}/);
  assert.match(share, /if\(Date\.now\(\)-connectingSince>30000&&!\(presenceConn&&presenceConn\.open&&admitted\)\)rebuildPresence\(\)/, 'watchdog: 30 s without a working connection starts over');
  assert.match(share, /\},10000\);watchdog\?\.unref\?\.\(\)/, 'the watchdog timer is unref-ed so a test process (and CI) can exit');
  assert.match(share, /if\(message\.type==='present'\)\{noteReached\(room\);admitted=true;connectingSince=0;/);
});
