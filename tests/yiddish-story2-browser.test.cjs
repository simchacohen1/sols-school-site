// Browser test for Story 2 (Living Dream) on the Yiddish student and teacher pages.
// Runs the real yiddish/index.html (its <header> and <main>, real CSS and scripts) in Chromium against the real
// backend logic (core.cjs) with a fake store. No Firebase, no network, fictional student only.
// Run: node scripts/pw-lock.cjs run <name> -- node --test tests/yiddish-story2-browser.test.cjs
//      (with NODE_PATH and PLAYWRIGHT_BROWSERS_PATH pointing at D:/GitHub/_pwtools).
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('@playwright/test');
const {blockLiveNetwork}=require('./helpers/block-live-network.cjs');
const {makeService,defaults}=require('../backend/functions/yiddish-service/core.cjs');
const story2=require('../backend/functions/yiddish-service/story2.json');
const words1=require('../backend/functions/yiddish-service/words.json');
const ROOT=path.join(__dirname,'..');
const SHOTS=process.env.YIDDISH_SHOTS||'';

function backend({finished=false,story2Steps=0}={}){
 const config=defaults();config.unlocked={alpha:4};config.unlockedSteps={alpha:8};config.sections.forEach(s=>s.verified=true);
 const data={'b3Games/students/s1/profile':{name:'Test Boy',passcode:'1234',active:true},'b3Games/students/s1/memberships':{a:{workspaceId:'b3-2026',classId:'alpha',active:true}},'b3Games/workspaces/b3-2026/classes/alpha':{active:true,members:{s1:{name:'Test Boy',active:true}},toolGrants:{yiddish:true}},'yiddishPrivate/classes/b3-2026/alpha/config':config,'b3Games/workspaces/b3-2026/contentGrants/alpha/yiddishWineMerchant':true,'b3Games/workspaces/b3-2026/teachers/teacher':{active:true,classIds:{alpha:true}}};
 if(finished){const w={};words1.forEach((v,i)=>w[v.id]={credits:i<10?2:1,rounds:1,lastSeen:1});data['yiddishPrivate/classes/b3-2026/alpha/students/s1']={words:w,lastActive:1}}
 if(story2Steps)data['yiddishPrivate/classes/b3-2026/alpha/story2/config']={version:0,unlockedSteps:{alpha:story2Steps}};
 const store={get:async p=>structuredClone(data[p]??null),set:async(p,v)=>{data[p]=v},tx:async(p,f)=>{const v=f(structuredClone(data[p]??null));if(v!==undefined)data[p]=structuredClone(v)}};
 return {data,service:makeService(store,async()=>({uid:'teacher',email:'teacher@test',email_verified:true}))};
}
const between=(html,a,b)=>html.slice(html.indexOf(a),html.indexOf(b)+b.length);
function studentHtml(){
 const html=fs.readFileSync(path.join(ROOT,'yiddish/index.html'),'utf8');
 const css=[...html.matchAll(/<link rel="stylesheet" href="((?:style|library)\.css[^"]*)">/g)].map(m=>`<link rel="stylesheet" href="/yiddish/${m[1]}">`).join('');
 const scripts=[...html.matchAll(/<script src="((?:content|story2\/story|story2\/words|story2\/activities|app|friends-race)\.js[^"]*)"><\/script>/g)].map(m=>`<script src="/yiddish/${m[1]}"></script>`).join('');
 const stub=`<script>window.YiddishAPI={ready:Promise.resolve(),async call(action,data={}){const r=await window.__service(action,{...data,token:sessionStorage.getItem('yiddishSession')});if(r.ok)return r.body;const e=Error(r.error);e.status=r.status;throw e}};</script>`;
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${css}</head><body class="student-page lib">${between(html,'<header>','</header>')}${between(html,'<main>','</main>')}${stub}${scripts}</body></html>`;
}
function teacherHtml(){
 const html=fs.readFileSync(path.join(ROOT,'yiddish/teacher.html'),'utf8');
 const stub=`<script>window.B3SiteSettings={onAuthStateChanged(cb){setTimeout(()=>cb({getIdToken:async()=>'teacher'},true))},signInWithGoogle:async()=>{},signOut(){}};
  window.YiddishAPI={async call(action,data){const r=await window.__service(action,data);if(r.ok)return r.body;const e=Error(r.error);e.status=r.status;e.details=r.details||null;throw e}};history.replaceState(null,'','?class=alpha');</script>`;
 return `<!doctype html><html><head><meta charset="utf-8"></head><body>${between(html,'<main>','</main>')}${stub}<script src="/yiddish/content.js"></script><script src="/yiddish/story2/words.js"></script><script src="/yiddish/teacher.js"></script></body></html>`;
}
async function openPage(browser,svc,which,{width=1366,height=768}={}){
 const ctx=await browser.newContext({viewport:{width,height}});const page=await ctx.newPage();await blockLiveNetwork(page);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.exposeFunction('__service',async(action,data)=>{try{return {ok:true,body:await svc.service({...data,action})}}catch(e){return {ok:false,status:e.code||500,error:e.message,details:e.details}}});
 await page.route('https://yiddish.test/**',route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/yiddish/index.html')return route.fulfill({contentType:'text/html',body:studentHtml()});
  if(u.pathname==='/yiddish/teacher.html')return route.fulfill({contentType:'text/html',body:teacherHtml()});
  const file=path.join(ROOT,decodeURIComponent(u.pathname));
  if(/\.mp3$/.test(u.pathname)||!fs.existsSync(file))return route.fulfill({status:404,body:''});
  const type=u.pathname.endsWith('.css')?'text/css':u.pathname.endsWith('.js')?'text/javascript':'application/octet-stream';
  return route.fulfill({contentType:type,body:fs.readFileSync(file)});
 });
 await page.route(/fonts\.(googleapis|gstatic)\.com/,r=>r.fulfill({status:204,body:''}));
 if(which==='student'){
  const {token}=await svc.service({action:'login',studentId:'s1',classId:'alpha',pin:'1234'});
  await page.addInitScript(t=>{sessionStorage.setItem('yiddishSession',t);sessionStorage.setItem('yiddishSessionClass','alpha');sessionStorage.setItem('b3Games_studentClass','alpha')},token);
  await page.goto('https://yiddish.test/yiddish/index.html');
  await page.waitForFunction(()=>!document.getElementById('lesson').hidden&&document.querySelector('#storyPath .story-chip'));
 }else{
  await page.goto('https://yiddish.test/yiddish/teacher.html');
  await page.waitForFunction(()=>document.getElementById('notice').textContent==='Progress loaded.');
 }
 return {page,ctx,errors};
}
async function shot(page,name){if(SHOTS){fs.mkdirSync(SHOTS,{recursive:true});await page.screenshot({path:path.join(SHOTS,name+'.png')})}}
// Visible text-bearing elements that sit on top of each other (ignores an element and its own ancestors).
async function overlaps(page){
 return page.evaluate(()=>{
  const sel='button,a,h1,h2,h3,p,span,strong,small,label,select,.word,.status,.yi,input';
  const els=[...document.querySelectorAll(sel)].filter(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>2&&r.height>2&&s.visibility!=='hidden'&&s.display!=='none'&&e.offsetParent!==null&&!e.closest('[aria-hidden="true"],svg')&&(e.textContent.trim()||e.matches('select,input'))});
  const out=[];
  for(let i=0;i<els.length;i++)for(let j=i+1;j<els.length;j++){const a=els[i],b=els[j];if(a.contains(b)||b.contains(a))continue;const r=a.getBoundingClientRect(),q=b.getBoundingClientRect();const x=Math.min(r.right,q.right)-Math.max(r.left,q.left),y=Math.min(r.bottom,q.bottom)-Math.max(r.top,q.top);if(x>2&&y>2)out.push((a.id||a.className||a.tagName)+' / '+(b.id||b.className||b.tagName)+': '+a.textContent.trim().slice(0,30)+' | '+b.textContent.trim().slice(0,30))}
  return out;
 });
}
const pageScrolls=page=>page.evaluate(()=>document.scrollingElement.scrollHeight-window.innerHeight);

let browser;
test.before(async()=>{browser=await chromium.launch()});
test.after(async()=>{await browser?.close()});

test('no Story 2 step open: Story 2 is locked, one Continue link for Story 1',async()=>{
 const svc=backend();const {page,ctx,errors}=await openPage(browser,svc,'student');
 const chips=await page.$$eval('#storyPath .story-chip',a=>a.map(x=>x.textContent));
 assert.match(chips[0],/Story 1: The Wine Merchant · you’re here/);assert.match(chips[1],/Story 2: Living Dream 🔒/);
 assert.equal(await page.$('#readStory2'),null,'the old side-by-side Story 2 button is gone');
 assert.equal(await page.$$eval('.story-links a:not([hidden])',a=>a.length),1);
 assert.match(await page.textContent('#readStory'),/Continue Story 1: The Wine Merchant — Step \d/);
 assert.equal(await page.$$eval('#words .word.known',a=>a.length),0);
 await shot(page,'1-story1-story2-locked');
 assert.ok(await pageScrolls(page)<=0,'no page scrolling at 1366x768');
 assert.deepEqual(await overlaps(page),[]);
 assert.deepEqual(errors,[]);await ctx.close();
});

test('finished Story 1: Story 2 opens as his story, with new words and “From Story 1” words',async()=>{
 const svc=backend({finished:true,story2Steps:2});const {page,ctx,errors}=await openPage(browser,svc,'student');
 const chips=await page.$$eval('#storyPath .story-chip',a=>a.map(x=>x.textContent));
 assert.match(chips[0],/Story 1: The Wine Merchant ✓/);assert.match(chips[1],/Story 2: Living Dream · you’re here/);
 assert.match(await page.textContent('#readStory'),/Continue Story 2: Living Dream — Step 2/);
 assert.match(await page.getAttribute('#readStory','href'),/^story2\/index\.html\?part=1$/);
 assert.equal(await page.$$eval('#segments button:not(:disabled)',a=>a.length),2);
 const cards=await page.$$eval('#words .word',a=>a.map(x=>({known:x.classList.contains('known'),tag:x.querySelector('.status').textContent,yi:x.querySelector('.yi').textContent})));
 const fresh=cards.filter(c=>!c.known),known=cards.filter(c=>c.known);
 assert.equal(fresh.length,4);assert.ok(known.length>=1);known.forEach(c=>assert.equal(c.tag,'From Story 1'));
 const yi1=new Set(words1.map(w=>w.yi));fresh.forEach(c=>assert.ok(!yi1.has(c.yi.replace(/[\u0591-\u05C7]/g,'')),'new words are not Story 1 words'));
 await shot(page,'2-story2-step2-words');
 assert.ok(await pageScrolls(page)<=0,'no page scrolling at 1366x768');
 assert.deepEqual(await overlaps(page),[]);
 // Review Story 1, then come back to Story 2.
 await page.click('#storyPath button.story-chip >> text=Story 1');
 assert.match(await page.textContent('#readStory'),/Continue Story 1/);
 await page.click('#storyPath button.story-chip >> text=Story 2');
 assert.match(await page.textContent('#readStory'),/Continue Story 2/);
 assert.deepEqual(errors,[]);await ctx.close();
});

test('Study Desk practice on Story 2 saves Story 2 progress and leaves Story 1 alone; All my words shows them',async()=>{
 const tooTall=[];const svc=backend({finished:true,story2Steps:1});const before=structuredClone(svc.data['yiddishPrivate/classes/b3-2026/alpha/students/s1']);
 const {page,ctx,errors}=await openPage(browser,svc,'student');
 await page.click('#start');
 for(let i=0;i<8;i++){
  await page.waitForSelector('#answers button');
  const id=await page.evaluate(()=>round.question.wordId);
  await page.click(`#answers button[data-answer="${id}"]`);
  await page.waitForFunction(n=>document.querySelector('.round-check')||(document.querySelector('.practice-progress')?.textContent==='Word '+n+' of 8'&&!document.querySelector('#answers button:disabled')),i+2,{timeout:8000}).catch(async e=>{throw new Error('practice stuck at word '+(i+1)+': '+await page.textContent('#practice'))});
 }
 await page.waitForSelector('text=Round complete!');await shot(page,'3-story2-practice-complete');{const over=await pageScrolls(page);if(over>0)tooTall.push('Practice over by '+over)}
 const p2=svc.data['yiddishPrivate/classes/b3-2026/alpha/story2/students/s1'].words;
 story2.sections[0].words.slice(0,4).forEach(id=>assert.equal(p2[id].credits,1));
 assert.deepEqual(svc.data['yiddishPrivate/classes/b3-2026/alpha/students/s1'],before,'Story 1 progress unchanged');
 await page.click('text=Back to my words');await page.waitForSelector('#toolbar:not([hidden])');
 await page.click('#all');
 const divider=await page.textContent('#words .words-divider');assert.match(divider,/Story 2: Living Dream/);
 const story2Cards=await page.$$eval('#words .words-divider ~ .word',a=>a.length);assert.equal(story2Cards,4);
 await shot(page,'4-all-my-words');
 assert.ok(await pageScrolls(page)<=0,'All my words scrolls inside its shelf, not the page');
 assert.deepEqual(tooTall,[],'every screen fits 1366x768');assert.deepEqual(errors,[]);await ctx.close();
});

test('every Game Shelf game uses Story 2 words with Story 1 words mixed in',async()=>{
 const tooTall=[];const svc=backend({finished:true,story2Steps:8});const {page,ctx,errors}=await openPage(browser,svc,'student');
 const s2=new Set(story2.words.map(w=>w.yi)),s1=new Set(words1.map(w=>w.yi)),plain=t=>t.replace(/[\u0591-\u05C7]/g,'').trim();
 // Sound Builder builds the exact word, final letters included (גלייך ends in ך). Words like שרייבן are built with ען to teach the sound.
 const known=t=>[...s2,...s1].some(w=>w===t||w===t.replace(/ען$/,'ן'));
 // Word Blaster
 await page.click('#blastStart');await page.waitForSelector('.blast-rock');
 const rocks=await page.$$eval('.blast-rock .yi',a=>a.map(x=>x.textContent));assert.ok(rocks.every(t=>s2.has(t)||s1.has(t)));
 const blastIds=await page.evaluate(()=>blast.ids);assert.ok(blastIds.some(id=>id.startsWith('yi2_')));
 await shot(page,'5-word-blaster');{const over=await pageScrolls(page);if(over>0)tooTall.push('Word Blaster over by '+over)}
 await page.click('.sentence-exit');
 // Missing Word
 await page.click('#sentenceStart');await page.waitForSelector('.sentence-word');
 const bank=await page.$$eval('.sentence-word',a=>a.map(x=>x.textContent));
 assert.ok(bank.filter(t=>s2.has(t)).length>=4,'this step’s Story 2 words are in the bank');assert.ok(bank.every(t=>s2.has(t)||s1.has(t)));
 assert.equal(await page.$$eval('.sentence-line',a=>a.filter(x=>x.textContent.includes('________')).length),await page.$$eval('.sentence-card',a=>a.length));
 await shot(page,'6-missing-word');{const over=await pageScrolls(page);if(over>0)tooTall.push('Missing Word over by '+over)}await page.click('.sentence-exit');
 // Sound Builder
 await page.click('#soundStart');await page.waitForSelector('.sound-word');
 const built=plain(await page.textContent('.sound-word'));assert.ok(known(built),'built word '+built);
 assert.ok((await page.evaluate(()=>soundGame.ids)).some(id=>id.startsWith('yi2_')),'Story 2 words are built');
 await shot(page,'7-sound-builder');{const over=await pageScrolls(page);if(over>0)tooTall.push('Sound Builder over by '+over)}await page.click('.sound-exit');
 // Story Detective
 await page.click('#storyQuizStart');await page.waitForSelector('.story-para');
 const para=await page.textContent('.story-para');assert.ok(story2.words.length&&para.length>20);
 const summaries=await page.$$eval('.story-answer',a=>a.map(x=>x.textContent));assert.equal(summaries.length,4);
 assert.ok(await page.evaluate(t=>Object.values(window.YIDDISH_STORY_2_ACTIVITIES.summaries).includes(t),summaries[0]));
 await shot(page,'8-story-detective');{const over=await pageScrolls(page);if(over>0)tooTall.push('Story Detective over by '+over)}
 await page.click('.story-answer');await page.waitForTimeout(400);await shot(page,'8b-story-detective-answered');{const over=await pageScrolls(page);if(over>0)tooTall.push('Story Detective after an answer over by '+over+' '+await page.evaluate(()=>[...document.querySelectorAll('body *')].map(e=>[e.tagName+'#'+e.id+'.'+e.className,Math.round(e.getBoundingClientRect().bottom+scrollY)]).sort((a,b)=>b[1]-a[1]).slice(0,6).join(' | ')))}await page.click('.story-exit');
 // Play with Friends: questions come from Story 2, with Story 1 review.
 const qs=await page.evaluate(()=>{const out=[];for(let i=0;i<5;i++)out.push(...window.yiddishFriendsQuestions());return out.map(q=>q.big)});
 assert.ok(qs.some(t=>s2.has(t)));assert.ok(qs.some(t=>s1.has(t)));
 assert.deepEqual(tooTall,[],'every screen fits 1366x768');assert.deepEqual(errors,[]);await ctx.close();
});

test('Story 1 not finished: the teacher\'s open steps open Story 2, he starts on Story 1, and closing sends him back',async()=>{
 const svc=backend({story2Steps:1});const {page,ctx,errors}=await openPage(browser,svc,'student');
 assert.match(await page.textContent('#readStory'),/Continue Story 1/);
 await page.click('#storyPath button.story-chip >> text=Story 2');
 assert.match(await page.textContent('#readStory'),/Continue Story 2: Living Dream — Step 1/);
 assert.equal(await page.$$eval('#segments button:not(:disabled)',a=>a.length),1);
 // Story Detective asks only about the open step's paragraphs, though its section holds two steps.
 await page.click('#storyQuizStart');await page.waitForSelector('.story-para');
 const asked=await page.evaluate(()=>storyQuiz.ids);assert.ok(asked.length&&asked.every(i=>i<=story2.steps[0].last),'only the open step\'s paragraphs are asked: '+asked);
 svc.data['yiddishPrivate/classes/b3-2026/alpha/story2/config'].unlockedSteps.alpha=0;
 await page.waitForFunction(()=>/Your teacher closed Story 2/.test(document.body.textContent)&&/Continue Story 1/.test(document.getElementById('readStory').textContent),null,{timeout:25000});
 assert.match(await page.textContent('#storyPath'),/Story 2: Living Dream 🔒/);
 await shot(page,'10-teacher-closed-story2');
 assert.deepEqual(await overlaps(page),[]);assert.deepEqual(errors,[]);await ctx.close();
});

test('teacher page: open Story 2 steps per class, also for a boy who has not finished Story 1',async()=>{
 const svc=backend();const {page,ctx,errors}=await openPage(browser,svc,'teacher',{width:1366,height:900});
 assert.match(await page.textContent('#roster'),/🔒 Closed/);
 assert.equal(await page.isVisible('#story2Settings'),true);
 await page.selectOption('#s2et','3');
 await page.waitForFunction(()=>/Story 2, Class: Steps 1–3/.test(document.getElementById('notice').textContent));
 assert.deepEqual(svc.data['yiddishPrivate/classes/b3-2026/alpha/story2/config'].unlockedSteps,{alpha:3});
 assert.match(await page.textContent('#roster'),/Open, not started/);
 await shot(page,'9-teacher-story2-steps');
 assert.deepEqual(errors,[]);await ctx.close();
});

// The paragraph and the answers are picked at random, so the test above only sees one of them. This one goes through every
// paragraph of both stories with the longest answers it can get, before an answer, after wrong ones and after the right one.
test('Story Detective fits 1366x768 for every paragraph with its longest answers',async()=>{
 const tooTall=[];let seen=0;
 for(const story of [1,2]){
  const svc=backend({finished:true,story2Steps:8});const {page,ctx,errors}=await openPage(browser,svc,'student');
  if(story===1)await page.click('#storyPath button.story-chip >> text=Story 1');
  await page.click('#storyQuizStart');await page.waitForSelector('.story-para');
  const rows=await page.evaluate(()=>{
   const out=[],over=()=>document.scrollingElement.scrollHeight-window.innerHeight;
   const groups=config.sections.map((s,i)=>i).filter(i=>storyParagraphs(i).length);
   for(const g of groups)for(const p of storyParagraphs(g)){
    const right=sd().summaries[p];if(!right)continue;
    const others=[...new Set(storyParagraphs(g).filter(i=>i!==p).map(i=>sd().summaries[i]).filter(t=>t&&t!==right))].sort((a,b)=>b.length-a.length).slice(0,3);
    storyQuiz={group:g,ids:[p],idx:0,score:0,answered:false,wrong:new Set(),choices:[right,...others],choiceFor:p};storyQuizRender();
    const r={p,before:over()},btn=t=>[...document.querySelectorAll('.story-answer')].find(b=>b.textContent===t);
    if(others[0]){btn(others[0]).click();r.wrong=over()}
    btn(right).click();r.right=over();
    const para=document.querySelector('.story-para');r.paraHidden=para.scrollHeight-para.clientHeight;r.clues=document.querySelectorAll('.story-glossary-row').length;
    out.push(r);
   }
   return out;
  });
  seen+=rows.length;
  for(const r of rows)if(Math.max(r.before,r.wrong??0,r.right)>0)tooTall.push(`Story ${story} paragraph ${r.p}: ${JSON.stringify(r)}`);
  if(SHOTS){const worst=rows.slice().sort((a,b)=>b.clues-a.clues||b.right-a.right)[0].p;await page.evaluate(p=>{const g=config.sections.findIndex((x,i)=>storyParagraphs(i).includes(p)),right=sd().summaries[p];const others=[...new Set(storyParagraphs(g).filter(i=>i!==p).map(i=>sd().summaries[i]).filter(t=>t&&t!==right))].sort((a,b)=>b.length-a.length).slice(0,3);storyQuiz={group:g,ids:[p],idx:0,score:0,answered:false,wrong:new Set(),choices:[right,...others],choiceFor:p};storyQuizRender();[...document.querySelectorAll('.story-answer')].find(b=>b.textContent===right).click()},worst);await shot(page,'9-story'+story+'-detective-fullest')}
  assert.deepEqual(await overlaps(page),[]);assert.deepEqual(errors,[]);await ctx.close();
 }
 assert.ok(seen>20,'went through the paragraphs of both stories: '+seen);
 assert.deepEqual(tooTall,[],'every paragraph fits 1366x768');
});
