// Story 2 (Living Dream) on the Yiddish backend: open for the steps the teacher opened (Story 1 need not be finished),
// its own progress and settings paths, teacher-opened stages, Story 1 words as review.
const test=require('node:test'),assert=require('node:assert/strict');
const {makeService,defaults}=require('../backend/functions/yiddish-service/core.cjs');
const story2=require('../backend/functions/yiddish-service/story2.json');
const words1=require('../backend/functions/yiddish-service/words.json');
const RID=n=>'12345678-1234-1234-1234-'+String(n).padStart(12,'0');
function setup(classId='alpha'){
 const config=defaults();config.unlocked=classId==='et'?{et:4,wt:0}:{[classId]:4};config.sections.forEach(s=>s.verified=true);
 const data={['b3Games/students/s1/profile']:{name:'Test Boy',passcode:'1234',active:true},['b3Games/students/s1/memberships']:{a:{workspaceId:'b3-2026',classId,active:true}},['b3Games/workspaces/b3-2026/classes/'+classId]:{active:true,members:{s1:{name:'Test Boy',active:true}},toolGrants:{yiddish:true}},[classId==='et'?'yiddishPrivate/config':'yiddishPrivate/classes/b3-2026/'+classId+'/config']:config,'b3Games/siteSettings':{classAccess:{et:{mode:'open'}}},['b3Games/workspaces/b3-2026/teachers/teacher']:{active:true,classIds:{[classId]:true}}};
 if(classId!=='et')data['b3Games/workspaces/b3-2026/contentGrants/'+classId+'/yiddishWineMerchant']=true;
 const store={get:async p=>structuredClone(data[p]??null),set:async(p,v)=>data[p]=v,tx:async(p,f)=>{const v=f(structuredClone(data[p]??null));if(v!==undefined)data[p]=v}};
 return {data,classId,service:makeService(store,async t=>t==='owner'?{uid:'owner',email:'simcha5770@gmail.com',email_verified:true}:{uid:'teacher',email:'teacher@test',email_verified:true})};
}
const p1Path=x=>x.classId==='et'?'yiddishPrivate/students/s1':'yiddishPrivate/classes/b3-2026/'+x.classId+'/students/s1';
const p2Path=x=>x.classId==='et'?'yiddishPrivate/story2/students/s1':'yiddishPrivate/classes/b3-2026/'+x.classId+'/story2/students/s1';
async function login(x){return (await x.service({action:'login',studentId:'s1',classId:x.classId,pin:'1234'})).token}
function finishStory1(x){const w={};for(const v of words1)w[v.id]={credits:1,rounds:1,lastSeen:1};x.data[p1Path(x)]={words:w,lastActive:1}}
async function openStory2(x,steps){const teacher=x.classId==='et'?'owner':'teacher';return x.service({action:'teacherSetUnlock',story:2,idToken:teacher,classId:x.classId,track:x.classId,steps})}

test('Story 2 data: 8 stages of 4 new words, none from Story 1',()=>{
 assert.equal(story2.steps.length,8);assert.equal(story2.words.length,32);
 assert.equal(story2.sections.length,4);story2.sections.forEach(s=>assert.equal(s.words.length,8));
 const yi1=new Set(words1.map(w=>w.yi));for(const w of story2.words)assert.ok(!yi1.has(w.yi),w.yi+' is a Story 1 word');
 const ids1=new Set(words1.map(w=>w.id));for(const k of story2.known)for(const id of k)assert.ok(ids1.has(id));
});
// Issue 1580: the teacher's open steps alone decide. Finishing Story 1 is reported, never needed.
const PROGRESS={none:()=>{},partial:x=>{finishStory1(x);for(const w of words1.slice(5))delete x.data[p1Path(x)].words[w.id]},complete:finishStory1};
for(const classId of ['alpha','et'])for(const [name,practiced] of Object.entries(PROGRESS))test(`${classId}, Story 1 practice ${name}: steps 0, 1, N and N+1 follow the teacher only`,async()=>{
 const x=setup(classId),token=await login(x);practiced(x);const before=structuredClone(x.data[p1Path(x)]);
 const start=(group,part)=>x.service({action:'start',token,story:2,group,part}),status=()=>x.service({action:'status',token,story:2});
 let st=await status();assert.equal(st.locked,true);assert.equal(st.story1Done,name==='complete');
 assert.equal((await x.service({action:'status',token})).story2Open,false);
 await assert.rejects(start(0,0),e=>e.code===403&&/has not opened Story 2/.test(e.message));
 await openStory2(x,1);
 st=await status();assert.equal(st.locked,false);assert.equal(st.config.unlockedSteps[classId],1);assert.equal((await x.service({action:'status',token})).story2Open,true);
 assert.ok((await start(0,0)).round);
 await assert.rejects(start(0,1),e=>e.code===403&&/not open yet/.test(e.message));
 await assert.rejects(start(0,undefined),e=>e.code===403,'a whole section with a closed step in it');
 await openStory2(x,3);
 assert.ok((await start(1,0)).round);assert.ok((await start(0,undefined)).round);await assert.rejects(start(1,1),e=>e.code===403);await assert.rejects(start(2,0),e=>e.code===403);
 assert.deepEqual(x.data[p1Path(x)],before,'Story 1 progress is not touched');
});
test('closing refuses new practice, answers and Story Detective; opening again goes on where he was',async()=>{
 const x=setup(),token=await login(x);await openStory2(x,2);
 const {round}=await x.service({action:'start',token,story:2,group:0,part:1});
 const answer=n=>x.service({action:'answer',token,story:2,roundId:round.id,index:0,answer:round.question.wordId,requestId:RID(n)});
 const detective=paragraph=>x.service({action:'storyAnswer',token,story:2,group:0,paragraph,wrongCount:0,position:1,total:4,requestId:RID(50+paragraph)});
 await openStory2(x,1);
 await assert.rejects(answer(1),/closed this step/);await assert.rejects(detective(3),e=>e.code===403);assert.deepEqual(await detective(2),{ok:true});
 assert.equal((await x.service({action:'status',token,story:2})).round,null);
 await openStory2(x,0);
 await assert.rejects(answer(1),e=>e.code===403);await assert.rejects(detective(2),e=>e.code===403);
 assert.equal((await x.service({action:'status',token,story:2})).locked,true);
 await openStory2(x,2);
 assert.equal((await x.service({action:'status',token,story:2})).round.id,round.id);assert.equal((await answer(1)).correct,true);
});
test('a boy in two classes gets each class\'s own open steps; other boys, classes and guests are refused',async()=>{
 const x=setup();
 x.data['b3Games/students/s1/memberships'].b={workspaceId:'b3-2026',classId:'beta',active:true};
 x.data['b3Games/workspaces/b3-2026/classes/beta']=structuredClone(x.data['b3Games/workspaces/b3-2026/classes/alpha']);
 x.data['yiddishPrivate/classes/b3-2026/beta/config']={...structuredClone(x.data['yiddishPrivate/classes/b3-2026/alpha/config']),unlocked:{beta:4}};
 x.data['b3Games/workspaces/b3-2026/contentGrants/beta/yiddishWineMerchant']=true;
 await openStory2(x,2);
 const [a,b]=[await login(x),await login({...x,classId:'beta'})],start=(token,part)=>x.service({action:'start',token,story:2,group:0,part});
 assert.ok((await start(a,1)).round);await assert.rejects(start(b,0),e=>e.code===403);
 assert.equal((await x.service({action:'status',token:b,story:2})).locked,true);
 // The teacher of alpha cannot open steps for beta, and a class in the request does not change whose steps count.
 await assert.rejects(x.service({action:'teacherSetUnlock',story:2,idToken:'teacher',classId:'beta',track:'beta',steps:8}),e=>e.code===403);
 await assert.rejects(x.service({action:'start',token:b,classId:'alpha',story:2,group:0,part:0}),e=>e.code===403);
 for(const token of [undefined,'','f'.repeat(48)])await assert.rejects(x.service({action:'status',token,story:2}),e=>e.code===401);
 // The other locks still win over open steps: tool off for him, class without the story, membership ended.
 x.data['b3Games/workspaces/b3-2026/contentGrants/alpha/yiddishWineMerchant']=false;await assert.rejects(start(a,0),e=>e.code===403);
 x.data['b3Games/workspaces/b3-2026/contentGrants/alpha/yiddishWineMerchant']=true;assert.ok((await start(a,0)).round);
 x.data['b3Games/siteSettings'].siteEnabled=false;await assert.rejects(start(a,0),e=>e.code===403);x.data['b3Games/siteSettings'].siteEnabled=true;
 x.data['b3Games/workspaces/b3-2026/classes/alpha'].members.s1.active=false;await assert.rejects(start(a,0),e=>e.code===403);
});
test('a Story 2 round has the 4 new words plus known Story 1 words as review, and saves apart from Story 1',async()=>{
 const x=setup(),token=await login(x);finishStory1(x);await openStory2(x,8);
 const before=structuredClone(x.data[p1Path(x)]);
 const {round}=await x.service({action:'start',token,story:2,group:0,part:0});
 const saved=x.data[p2Path(x)].round,ids=saved.items.map(i=>i.wordId);
 assert.equal(ids.length,8);
 for(const id of story2.sections[0].words.slice(0,4))assert.ok(ids.includes(id),'new word in round');
 for(const id of story2.known[0])assert.ok(ids.includes(id),'known Story 1 word is review');
 let r=round,n=0;
 while(!r.finished){const res=await x.service({action:'answer',token,story:2,roundId:r.id,index:r.index,answer:r.question.wordId,requestId:RID(++n)});assert.equal(res.correct,true);r=res.round}
 const p2=x.data[p2Path(x)].words;for(const id of ids)assert.equal(p2[id].credits,1);
 assert.deepEqual(x.data[p1Path(x)],before,'Story 1 progress is unchanged');
 const st=await x.service({action:'status',token,story:2});assert.equal(st.progress[ids[0]].credits,1);assert.ok(st.story1Progress[words1[0].id]);
});
test('Story 2 practice choices come from both stories and never repeat the answer',async()=>{
 const x=setup(),token=await login(x);finishStory1(x);await openStory2(x,8);
 await x.service({action:'start',token,story:2,group:3,part:1});
 const all=new Set([...words1,...story2.words].map(w=>w.id));
 for(const item of x.data[p2Path(x)].round.items){assert.equal(item.choices.length,4);assert.equal(new Set(item.choices).size,4);assert.ok(item.choices.includes(item.wordId));item.choices.forEach(c=>assert.ok(all.has(c)))}
});
test('Story 1 practice is unchanged and does not touch Story 2',async()=>{
 const x=setup(),token=await login(x);
 const {round}=await x.service({action:'start',token,group:0,part:0});
 assert.ok(round);assert.equal(x.data[p2Path(x)],undefined);
 for(const item of x.data[p1Path(x)].round.items)item.choices.forEach(c=>assert.ok(words1.some(w=>w.id===c),'Story 1 choices are Story 1 words'));
});
test('Story Detective answers for Story 2 are kept with Story 2',async()=>{
 const x=setup(),token=await login(x);finishStory1(x);await openStory2(x,2);
 await x.service({action:'storyAnswer',token,story:2,group:0,paragraph:3,wrongCount:0,position:1,total:4,requestId:RID(1)});
 assert.equal(x.data[p2Path(x)].storyDetective.sections['0'].answers,1);
 await assert.rejects(x.service({action:'storyAnswer',token,story:2,group:0,paragraph:30,wrongCount:0,position:1,total:4,requestId:RID(2)}),/Invalid/);
});
test('teacher Story 2 settings: own path, valid steps only, Story 1 settings untouched, shown in teacherLoad',async()=>{
 const x=setup(),c1=structuredClone(x.data['yiddishPrivate/classes/b3-2026/alpha/config']);
 await assert.rejects(openStory2(x,9),/valid number/);
 await assert.rejects(x.service({action:'teacherSetUnlock',story:2,idToken:'teacher',classId:'alpha',track:'beta',steps:1}),/selected class/);
 await openStory2(x,3);
 assert.deepEqual(x.data['yiddishPrivate/classes/b3-2026/alpha/story2/config'],{version:0,unlockedSteps:{alpha:3}});
 assert.deepEqual(x.data['yiddishPrivate/classes/b3-2026/alpha/config'],c1);
 await assert.rejects(x.service({action:'teacherSetUnlock',story:2,idToken:'teacher',classId:'alpha',track:'alpha',steps:5,expectedSteps:1}),/another session/);
 const load=await x.service({action:'teacherLoad',idToken:'teacher',classId:'alpha'});
 assert.equal(load.story2.config.unlockedSteps.alpha,3);assert.ok(load.story2.students.s1);
});
test('B3 ET/WT classes use the legacy Story 2 paths, one track at a time',async()=>{
 const x=setup('et'),token=await login(x);finishStory1(x);
 await x.service({action:'teacherSetUnlock',story:2,idToken:'owner',classId:'et',track:'wt',steps:2});
 assert.deepEqual(x.data['yiddishPrivate/story2/config'].unlockedSteps,{et:0,wt:2});
 await openStory2(x,1);
 assert.deepEqual(x.data['yiddishPrivate/story2/config'].unlockedSteps,{et:1,wt:2});
 await x.service({action:'start',token,story:2,group:0,part:0});
 assert.ok(x.data['yiddishPrivate/story2/students/s1'].round);
});
test('the class\'s own Story 1 words go to its boys and its teacher alike, without students or progress; other teachers are refused',async()=>{
 const x=setup(),token=await login(x),cfg=x.data['yiddishPrivate/classes/b3-2026/alpha/config'],removed=cfg.sections[1].words.pop();
 const ids=cfg.sections.flatMap(s=>s.words),st=await x.service({action:'status',token,story:2});
 assert.ok(!ids.includes(removed));assert.deepEqual(st.story1Words,ids);
 finishStory1(x);assert.deepEqual((await x.service({action:'status',token,story:2})).story1Words,ids,'his progress changes nothing');
 assert.deepEqual(await x.service({action:'teacherStory1Words',idToken:'teacher',classId:'alpha'}),{classId:'alpha',story1Words:ids});
 await assert.rejects(x.service({action:'teacherStory1Words',idToken:'teacher',classId:'beta'}),e=>e.code===403);
 await assert.rejects(x.service({action:'teacherStory1Words',idToken:'teacher',classId:'et'}),e=>e.code===403);
 assert.equal((await x.service({action:'teacherLoad',idToken:'teacher',classId:'alpha'})).story2.teacherOnly,true);
});
