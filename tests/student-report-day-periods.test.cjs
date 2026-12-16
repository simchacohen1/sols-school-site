'use strict';
// Student Report "Today" and "Yesterday". Synthetic data only: made-up students and quizzes.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const P=require('../student-report/period.js');
const H=require('../student-report/quiz-history.js');
const html=fs.readFileSync(path.join(__dirname,'..','student-report','index.html'),'utf8');
const iso=ms=>new Date(ms).toISOString();

test('the Time period list has Today and Yesterday and keeps the other choices',()=>{
 const list=html.match(/<select id="period">([\s\S]*?)<\/select>/)[1];
 assert.deepEqual([...list.matchAll(/value="([^"]+)"[^>]*>([^<]+)</g)].map(m=>[m[1],m[2]]),
  [['0','All time'],['30','Last 30 days'],['14','Last 14 days'],['7','Last 7 days'],['yesterday','Yesterday'],['today','Today']]);
 assert.match(list,/value="7" selected/);
});

test('Today and Yesterday are whole New York days, also late in the evening when UTC is already tomorrow',()=>{
 const now=Date.parse('2026-12-17T02:00:00Z'); // 9 pm on Dec 16 in New York
 const t=P.range('today','Today',now),y=P.range('yesterday','Yesterday',now);
 assert.equal(iso(t.since),'2026-12-16T05:00:00.000Z');assert.equal(iso(t.until),'2026-12-17T05:00:00.000Z');
 assert.equal(iso(y.since),'2026-12-15T05:00:00.000Z');assert.equal(y.until,t.since,'no gap and no overlap');
 assert.equal(t.day,'2026-12-16');assert.equal(t.fileDay,'2026-12-16');assert.equal(y.fileDay,'2026-12-15');
 assert.equal(t.label,'Today – Wed, Dec 16, 2026');assert.equal(y.label,'Yesterday – Tue, Dec 15, 2026');
 assert.equal(P.within(t,t.since),true);assert.equal(P.within(t,t.since-1),false);assert.equal(P.within(y,t.since),false);assert.equal(P.within(t,0),false);
});

test('days are 23 and 25 hours long when the clock changes',()=>{
 const hours=(now)=>{const r=P.range('today','Today',Date.parse(now));return (r.until-r.since)/3600000};
 assert.equal(hours('2026-03-08T16:00:00Z'),23);
 assert.equal(hours('2026-11-01T16:00:00Z'),25);
 const y=P.range('yesterday','Yesterday',Date.parse('2026-03-09T16:00:00Z'));
 assert.equal(y.day,'2026-03-08');assert.equal(iso(y.since),'2026-03-08T05:00:00.000Z');assert.equal(iso(y.until),'2026-03-09T04:00:00.000Z');
});

test('the older choices still count back from now, with no end',()=>{
 const now=Date.parse('2026-12-16T19:00:00Z'),r=P.range('7','Last 7 days',now);
 assert.equal(r.since,now-7*86400000);assert.equal(r.until,0);assert.equal(r.day,'');assert.equal(r.phrase,'last 7 days');
 assert.deepEqual([P.range('0','All time',now).since,P.range('0','All time',now).until],[0,0]);
});

test('a tool that saves only the last time: used, not used, or not known',()=>{
 const now=Date.parse('2026-12-16T19:00:00Z'),t=P.range('today','Today',now),y=P.range('yesterday','Yesterday',now);
 assert.equal(P.dayUse(t,now),'used');assert.equal(P.dayUse(t,t.since-1),'none');assert.equal(P.dayUse(t,0),'none');
 assert.equal(P.dayUse(y,t.since-1),'used');assert.equal(P.dayUse(y,now),'unknown','used again today: yesterday cannot be known');assert.equal(P.dayUse(y,y.since-1),'none');
});

test('quizzes for one day: given that day or worked on that day, with only that day\'s attempts',()=>{
 const now=Date.parse('2026-12-16T19:00:00Z'),D=86400000,T=P.range('today','Today',now),Y=P.range('yesterday','Yesterday',now);
 const qs=[{q:'One?',choices:['A','B'],correctIndex:0},{q:'Two?',choices:['A','B'],correctIndex:1}];
 const L=(title,at,x)=>({classId:'sc',deliveryType:'anytime',createdAt:at,startedAt:at,quizSnapshot:{title,questions:qs.map(q=>({...q,q:title+q.q}))},...x});
 const ok=at=>({choiceIndex:0,correct:true,submittedAt:at}),no=at=>({choiceIndex:1,correct:false,submittedAt:at});
 const root={
  launches:{
   weekAgo:L('Old, finished today',now-7*D),
   gaveY:L('Given yesterday',now-D),
   gaveT:L('Given today',now-3600000),
   older:L('Old, untouched',now-5*D),
   base:L('Retaken',now-6*D,{attemptGroupId:'base'}),
   again:{...L('Retaken',now-1800000),attemptGroupId:'base',retakeOf:'base',attemptNumber:2,targetStudents:{s:true}}
  },
  responses:{weekAgo:{s:{0:ok(now-2*D),1:ok(now)}},base:{s:{0:no(now-6*D),1:no(now-6*D)}},again:{s:{0:ok(now),1:ok(now)}}},
  completions:{weekAgo:{s:{completedAt:now}},base:{s:{completedAt:now-6*D}},again:{s:{completedAt:now}}}
 };
 const of=R=>H.buildHistory({root,studentId:'s',classId:'sc',since:R.since,until:R.until});
 const t=of(T),y=of(Y);
 assert.deepEqual(t.quizzes.map(q=>q.title).sort(),['Given today','Old, finished today','Retaken']);
 assert.equal(t.quizzes.find(q=>q.title==='Retaken').attempts.length,1,'the first try, six days ago, is not part of today');
 assert.equal(t.summary.avg,100);assert.equal(t.summary.completed,2);assert.equal(t.worked,true);
 assert.deepEqual(y.quizzes.map(q=>q.title),['Given yesterday']);
 assert.equal(y.summary.completed,0);assert.equal(y.summary.avg,null);assert.equal(y.worked,false,'given is not the same as used');
});

test('practice quizzes follow the chosen day',()=>{
 const now=Date.parse('2026-12-16T19:00:00Z'),T=P.range('today','Today',now),Y=P.range('yesterday','Yesterday',now);
 const raw={a:{createdAt:now,questionCount:2,correct:1},b:{createdAt:now-86400000,questionCount:2,correct:2}};
 assert.deepEqual(H.practiceRows(raw,T.since,T.until).map(p=>p.id),['a']);
 assert.deepEqual(H.practiceRows(raw,Y.since,Y.until).map(p=>p.id),['b']);
});
