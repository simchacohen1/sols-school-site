'use strict';
// Student Report: every number follows the chosen period, and Shorashim minutes count only real practice. Synthetic data only.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const P=require('../student-report/period.js');
const S=require('../student-report/shorashim.js');
const A=require('../shorashim/revamp/active-time.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const NOW=Date.parse('2026-12-17T02:00:00Z'),DAY=86400000; // 9 pm on Dec 16 in New York
const week=P.range('7','Last 7 days',NOW),all=P.range('0','All time',NOW),today=P.range('today','Today',NOW);

test('the reported bug: all-time minutes and games never show as this week',()=>{
 const old={lastActive:NOW-8*DAY,totalActiveSeconds:126*60,gamesPlayed:17,cards:{a:{learnedAt:NOW-8*DAY},b:{learnedAt:NOW-20*DAY}},stats:{daily:{'2026-12-08':{a:30,r:20,s:900}}}};
 assert.equal(S.sum(old,null,week),null,'nothing in the last 7 days');
 const a=S.sum(old,null,all);assert.equal(a.games,17);assert.equal(S.minutes(a.secs),126);assert.equal(a.cards,2);
});

test('a period adds up only its own days, from the older and the new Shorashim page',()=>{
 const old={lastActive:NOW-3*DAY,totalActiveSeconds:6000,gamesPlayed:4,cards:{a:{learnedAt:NOW-3*DAY},b:{learnedAt:NOW-30*DAY}},stats:{daily:{'2026-12-13':{a:10,r:8,s:300},'2026-12-08':{a:99,r:99,s:9999}}}};
 const neu={profile:{lastActive:NOW,totalActiveSeconds:800},daily:{'2026-12-16':{done:20,right:15,seconds:600},'2026-12-14':{done:5,right:5,seconds:200}},
  words:{w1:{s:'mastered',masteredOn:'2026-12-16',src:'new'},w2:{s:'mastered',masteredOn:'2026-12-14',src:'placed'},w3:{s:'learning'},w4:{s:'mastered',masteredOn:'2026-12-01',src:'new'}}};
 const w=S.sum(old,neu,week);
 assert.deepEqual([w.secs,w.answers,w.right,w.recent,w.mastered],[1100,35,28,1,1]);
 assert.deepEqual(w.all,{cards:2,mastered:3,games:4,secs:6800});assert.equal(w.last,NOW);assert.equal(w.partial,false);
 const t=S.sum(old,neu,today);assert.deepEqual([t.secs,t.answers,t.right,t.recent,t.mastered,t.use],[600,20,15,0,1,'used']);
 assert.equal(S.sum(old,null,P.range('30','Last 30 days',NOW)).partial,true,'days before Nov 29 have no minutes saved, and the report says so');
 assert.equal(S.sum({},{},week),null);assert.equal(S.sum(null,null,all),null);
});

test('the report page has no unlabeled running total next to a period',()=>{
 const html=read('student-report/index.html');
 assert.doesNotMatch(html,/minutes of study/);assert.doesNotMatch(html,/games played'/);
 assert.match(html,/'shorashimPath\/'\+WS\+'\/'\+c\.id\+'\/students\/'\+id/,'reads the page the boys really use');
 assert.match(html,/<b>All time<\/b>/);
});

function clockAt(){let t=0;const c=A.create(()=>t);return {c,go(s){t+=s*1000}}}
test('an open tab nobody touches stops counting after 30 seconds',()=>{
 const {c,go}=clockAt();c.touch();go(3600);assert.equal(c.take(),30);go(3600);assert.equal(c.take(),0);
 c.touch();go(10);c.touch();assert.equal(c.take(),10,'the hour away is not added when he comes back');
});
test('steady practice counts in full, with no seconds lost between answers',()=>{
 const {c,go}=clockAt();let got=0;for(let i=0;i<100;i++){go(2.5);c.touch();got+=c.take()}assert.equal(got,250);
});
test('a hidden tab counts nothing, and time before a round starts is dropped',()=>{
 const {c,go}=clockAt();go(5);c.setVisible(false);go(20);c.touch();go(5);c.setVisible(true);go(5);assert.equal(c.take(),10);
 go(20);c.reset();go(4);assert.equal(c.take(),4);
});
test('the new Shorashim page uses only the active clock, also in the level tests',()=>{
 const app=read('shorashim/revamp/app.js');
 assert.doesNotMatch(app,/lastTick|elapsed\(|startedAt/);
 assert.equal(app.match(/st\.tot\.seconds = Math\.min\(86400, st\.tot\.seconds \+/g).length,app.match(/st\.tot\.seconds \+ (clock\.take\(\)|d)\)/g).length);
 const page=read('shorashim/revamp/index.html');assert.ok(page.indexOf('active-time.js')>0&&page.indexOf('active-time.js')<page.indexOf('"app.js'));
});
