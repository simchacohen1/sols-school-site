'use strict';
// When the teacher's connection drops, boys see "Waiting for your teacher…" and keep trying. They are never told the
// lesson closed and never sent to the dashboard because of a drop.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype','classroom.js'),'utf8');

test('a missing teacher is "Waiting for your teacher…", never "lesson closed"',()=>{
  assert.doesNotMatch(src,/lesson closed/i);
  assert.match(src,/if\(kind==='peer-unavailable'\)\{scheduleReconnect\(undefined,'Waiting for your teacher…'\);return\}/);
  assert.doesNotMatch(src,/if\(kind==='peer-unavailable'\)\{goWaiting/);
});

test('a drop never redirects to the dashboard; only the teacher saying "ended" or a 10-minute silence does',()=>{
  const calls=src.match(/goWaiting\(/g)||[];
  // definition + 'ended' message + the 10-minute silence
  assert.equal(calls.length,3);
  assert.match(src,/message\.type==='ended'\)\{if\(autoJoin\)\{goWaiting\(/);
  assert.match(src,/const TEACHER_GONE_MS=10\*60\*1000;/);
  assert.match(src,/Date\.now\(\)-waitingSince>TEACHER_GONE_MS\)\{goWaiting\(/);
  // The old "give up after 8 tries" is gone.
  assert.doesNotMatch(src,/reconnectAttempts>8/);
});

test('retries are spread out and the wait clock resets when he is back in',()=>{
  assert.match(src,/reconnectAttempts===1\?base\+Math\.random\(\)\*2500:base\*\(0\.75\+Math\.random\(\)\*0\.5\)/);
  assert.match(src,/function joinSucceeded\(\)\{\s*reconnectAttempts=0;waitingSince=0;/);
});

test('behaviour: 12 retries in a row keep the boy on the page with the waiting message',()=>{
  // Run the real scheduleReconnect with small stand-ins.
  const start=src.indexOf('function scheduleReconnect(');
  const m=/\r?\n\}\r?\n/.exec(src.slice(start));const end=start+m.index+m[0].length;
  const body=src.slice(start,end);
  const shown=[],redirects=[];let timers=0;
  const make=new Function('autoJoin','status','leaveClass','goWaiting','setTimeout','clearTimeout',
    'let stopReconnecting=false,reconnectAttempts=0,reconnectTimer=null,joinTimer=null,waitingSince=0,admitted=false,peer=null;const TEACHER_GONE_MS=10*60*1000;'+body+';return scheduleReconnect;');
  const go=make(true,t=>shown.push(t),()=>{},t=>redirects.push(t),()=>{timers++;return 1},()=>{});
  for(let i=0;i<12;i++)go(undefined,'Waiting for your teacher…');
  assert.equal(redirects.length,0);
  assert.equal(timers,12);
  assert.ok(shown.every(t=>t==='Waiting for your teacher…'));
});

// ---- The boys' background connection (every normal student page) ----
const share=fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype','activity-share.js'),'utf8');
function friendly(){
  const a=share.indexOf("const WAITING_TEACHER=");const b=share.indexOf('function classLink(');
  return new Function(share.slice(a,b)+';return {friendlyLink,tone,WAITING_TEACHER};')();
}
test('every "teacher is not there yet" case reads "Waiting for your teacher…" in amber, never red or "closed"',()=>{
  const {friendlyLink,tone}=friendly();
  for(const raw of ['Can’t connect – your teacher’s lesson is not reachable yet. Trying again.',
    'Can’t connect – your teacher’s page did not answer in time. Trying again.',
    'Can’t connect – your teacher’s page did not accept the connection (your teacher may have refreshed). Trying again.']){
    const said=friendlyLink(raw);
    assert.equal(said,'Waiting for your teacher…');
    assert.equal(tone(said),'#b45309');
  }
  // Real problems stay red and keep their advice.
  assert.equal(tone(friendlyLink('Can’t connect – your teacher removed you from this lesson.')),'#b91c1c');
  assert.match(friendlyLink('Can’t connect – no internet or the school server can’t be reached.'),/no internet/);
  assert.doesNotMatch(share,/lesson (has )?closed/i);
});

test('a boy who is online but cannot reach the teacher, with no other reason, is told he is waiting',()=>{
  const a=share.indexOf('function connAdvice(){');const b=share.indexOf('function showConn(');
  const advice=share.slice(a,b);
  assert.match(advice,/return WAITING_TEACHER;/);
  // The old catch-all red sentence is no longer what this function ends with.
  assert.doesNotMatch(advice.split('presenceFailures>=3')[1]||'',/Can’t reach your teacher’s class right now\. Trying again…/);
});
