'use strict';
// The teacher's laptop wakes up: reconnect at once, and do not drop every boy for the silence that happened during the sleep.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype','classroom.js'),'utf8');

function slice(from,to){const a=src.indexOf(from),b=src.indexOf(to,a);assert.ok(a>=0&&b>a,'found '+from);return src.slice(a,b)}

test('source: the sweep notices a long gap (sleep) and wakes up before judging anyone',()=>{
  assert.match(src,/if\(now-lastSweepAt>12000\)teacherWoke\(\);/);
  // the wake handling comes before the two drop loops
  const sweep=slice('if(isTeacher&&typeof setInterval===\'function\')setInterval(()=>{','},5000);');
  assert.ok(sweep.indexOf('teacherWoke()')<sweep.indexOf('dropPresence(m)'));
  assert.match(src,/document\.addEventListener\('resume',teacherWoke\)/);
  for(const type of ['visibilitychange','focus','online','pageshow'])assert.ok(src.includes("'"+type+"'"),type);
  assert.match(src,/kind==='unavailable-id'/);
});

function harness({disconnected=false,socketState=1,pings={}}={}){
  const code=slice('function teacherReconnectNow(force){','if(isTeacher){');
  const log=[];
  const peer={destroyed:false,disconnected,socket:{_socket:{readyState:socketState}},
    disconnect(){this.disconnected=true;log.push('disconnect')},reconnect(){this.disconnected=false;log.push('reconnect')}};
  const presence=new Map(Object.entries(pings).map(([k,v])=>[k,{lastPing:v}]));
  const members=new Map();
  const env=new Function('isTeacher','started','peer','presence','members','console',
    'let teacherWakes=0,teacherReconnects=0,lastSweepAt=0;'+code+';return {teacherReconnectNow,teacherWoke,state:()=>({teacherWakes,teacherReconnects})};');
  return {api:env(true,true,peer,presence,members,{info(){}}),peer,presence,log};
}

test('waking up: a link that survived the sleep is left alone (it still holds the boys\' waiting requests)',()=>{
  const h=harness({socketState:1});
  h.api.teacherWoke();
  assert.deepEqual(h.log,[]);
  assert.equal(h.api.state().teacherWakes,1);
});

test('waking up: a dead link is replaced at once (disconnect, whose handler reconnects, not a second reconnect)',()=>{
  const h=harness({socketState:3});
  h.api.teacherWoke();
  assert.deepEqual(h.log,['disconnect']);
});

test('waking up: a link already known to be down is reconnected immediately',()=>{
  const h=harness({disconnected:true});
  h.api.teacherWoke();
  assert.deepEqual(h.log,['reconnect']);
});

test('a tab switch or the internet coming back reconnects only when the link is really down',()=>{
  const ok=harness({socketState:1});ok.api.teacherReconnectNow(false);assert.deepEqual(ok.log,[]);
  const closed=harness({socketState:3});closed.api.teacherReconnectNow(false);assert.deepEqual(closed.log,['disconnect']);
});

test('waking up gives every connected boy a fresh "last heard" time, so a 75 s sleep does not drop the class',()=>{
  const long=Date.now()-75000;
  const h=harness({pings:{a:long,b:long,c:0}});
  h.api.teacherWoke();
  const now=Date.now();
  assert.ok(now-h.presence.get('a').lastPing<2000);
  assert.ok(now-h.presence.get('b').lastPing<2000);
  assert.equal(h.presence.get('c').lastPing,0);   // never pinged: left alone
});

test('the teacher stamps "I am alive" the moment his connection is back, and waiting boys retry on that stamp',()=>{
  const share=fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype','activity-share.js'),'utf8');
  const session=fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype','dashboard-session.js'),'utf8');
  assert.match(session,/pulse\(\)\{return beatNow\?beatNow\(\):Promise\.resolve\(\)\}/);
  assert.match(session,/heartbeatTimer\?\.unref\?\.\(\);beatNow=beat;/);
  assert.match(src,/if\(isTeacher&&started\)\{try\{void window\.ClassPointerDashboard\?\.pulse\?\.\(\)\}catch\{\}\}/);
  // A boy waiting on a long retry delay retries within a couple of seconds (spread) when the stamp changes; never when he is already in.
  assert.match(share,/next\.lastSeenAt!==lastStampAt&&!admitted&&presenceTimer&&presenceDelay>3000\)\{presenceDelay=2000;schedulePresence\(300\+Math\.floor\(Math\.random\(\)\*REJOIN_SPREAD_MS\)\)\}/);
});

test('a real silent boy is still dropped by the sweep (after the grace) and counted',()=>{
  assert.match(src,/sweepDrops\+\+;try\{m\.connection\.close\(\)\}catch\{\}dropPresence\(m\)/);
  assert.match(src,/ClassPointerTeacherDebug=\(\)=>\(\{[^}]*sweepDrops,teacherWakes,teacherReconnects\}\)/);
});
