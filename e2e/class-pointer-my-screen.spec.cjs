'use strict';
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
async function setup(page,{activity='/shorashim/',classId='et',joinAuthorized=true,expired=false}={}){
  await page.route('https://lesson.test/**',route=>route.fulfill({contentType:route.request().url().endsWith('.js')?'text/javascript; charset=utf-8':'text/html; charset=utf-8',body:route.request().url().endsWith('.js')?fs.readFileSync(path.join(__dirname,'../class-pointer-prototype/activity-share.js'),'utf8'):'<!doctype html><meta charset="utf-8"><title>Shorashim</title><input id="answer" value="unfinished answer"><main>My activity</main>'}));
  await page.goto('https://lesson.test'+activity);
  await page.evaluate(({classId,joinAuthorized})=>{
    window.room=classId==='et'?'class-pointer-12345678-1234-1234-1234-123456789abc':'class-pointer-12345678-1234-1234-1234-123456789abd';
    sessionStorage.setItem('b3Games_studentId','test-boy');sessionStorage.setItem('b3Games_classPin','test-pin');
    window.firebase={apps:[{}],database:()=>({ref:path=>{if(String(path).startsWith('.info/'))return {on:(_e,fn)=>fn({val:()=>0})};window.sessionPath=path;return {on:(_e,fn)=>window.sessionListener=fn}}})};
    window.B3_FIREBASE_CONFIG={};window.FunTorahStudentClass={resolve:async()=>({workspaceId:'b3-2026',classId})};
    window.requests=[];window.fetch=async(url,options)=>{const body=JSON.parse(options?.body||'{}');window.requests.push(body);const ok=body.action!=='joinIssue'||joinAuthorized;return {ok,status:ok?200:403,json:async()=>({ok,token:'test-ticket'})}};
    window.sent=[];window.calls=[];window.captureCount=0;
    navigator.mediaDevices.getDisplayMedia=()=>{window.captureCount++;throw Error('No capture allowed')};
    class Emitter{constructor(){this.handlers={}}on(e,fn){(this.handlers[e]??=[]).push(fn)}once(e,fn){this.on(e,fn)}emit(e,v){for(const fn of this.handlers[e]||[])fn(v)}}
    window.Peer=class extends Emitter{
      constructor(id){super();this.id=id;window.presence=this;setTimeout(()=>this.emit('open'),0)}
      connect(peer){const c=new Emitter();c.peer=peer;c.open=true;c.send=m=>window.sent.push(m);c.close=()=>{c.open=false;c.emit('close')};window.connection=c;setTimeout(()=>c.emit('open'),0);return c}
      destroy(){this.destroyed=true}
    };
    window.deliver=(id,peer=window.room)=>{
      const c=new Emitter();c.peer=peer;c.metadata={kind:'activity-lesson',presentationId:id};c.close=()=>{c.closed=true;c.emit('close')};
      c.answer=()=>{c.answered=true;const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const ctx=canvas.getContext('2d');ctx.fillStyle='#2563eb';ctx.fillRect(0,0,320,180);c.canvas=canvas;c.stream=canvas.captureStream(5);c.emit('stream',c.stream)};
      window.calls.push(c);window.presence.emit('call',c);return window.calls.length-1;
    };
  },{classId,joinAuthorized});
  await page.addScriptTag({url:'https://lesson.test/class-pointer-prototype/activity-share.js'});
  await expect.poll(()=>page.evaluate(()=>!!window.sessionListener)).toBe(true);
  await page.evaluate(expired=>window.sessionListener({val:()=>({[window.room]:{roomId:window.room,createdAt:Date.now()-(expired?14400001:0)}})}),expired);
  if(!expired)await expect.poll(()=>page.evaluate(()=>window.requests.some(m=>m.action==='joinIssue'))).toBe(true);
  if(!expired&&joinAuthorized)await expect.poll(()=>page.evaluate(()=>window.sent.some(m=>m.type==='join'))).toBe(true);
}
async function announce(page,id,active=true){await page.evaluate(({id,active})=>window.connection.emit('data',{type:'lesson-presentation',id,active}),{id,active})}

// Since 23 Dec 2026 a lesson opens small beside an activity (it used to cover it); he can make it big, hide it and bring it back.
test('teacher canvas opens beside the activity without navigating or discarding activity work; big, hide, reopen and next presentation',async({page,browserName})=>{
  test.skip(browserName!=='chromium');await setup(page);
  await page.evaluate(()=>window.connection.emit('data',{type:'present'}));await announce(page,'one');await page.evaluate(()=>window.deliver('one'));
  const overlay=page.locator('#fttTeacherLessonOverlay');await expect(overlay).toBeVisible();
  await expect.poll(()=>overlay.locator('video').evaluate(v=>v.videoWidth)).toBe(320);
  await expect(overlay).toHaveCSS('position','fixed');await expect(page.locator('#answer')).toHaveValue('unfinished answer');
  expect(page.url()).toBe('https://lesson.test/shorashim/');expect(await page.evaluate(()=>window.captureCount)).toBe(0);
  const width=()=>overlay.evaluate(o=>Math.round(o.getBoundingClientRect().width)),full=await page.evaluate(()=>document.documentElement.clientWidth);
  expect(await width()).toBe(250);expect(await page.evaluate(()=>document.body.getBoundingClientRect().right)).toBeLessThanOrEqual(full-250);
  await page.getByRole('button',{name:'Make it big'}).click();await expect.poll(width).toBe(full);
  await page.getByRole('button',{name:'Back to Activity'}).click();await expect.poll(width).toBeLessThanOrEqual(250);
  await page.locator('#answer').fill('still here');
  if(await width()===250)await page.getByRole('button',{name:'Hide',exact:true}).click();await expect.poll(width).toBe(46);
  await page.getByRole('button',{name:/Show lesson/}).click();await expect.poll(width).toBe(250);
  await announce(page,'two');await expect(overlay).toBeVisible();expect(await width()).toBe(250);
  await page.evaluate(()=>window.deliver('two'));await announce(page,'two',false);await expect(overlay).toBeHidden();
  await expect(page.locator('#answer')).toHaveValue('still here');expect(await page.evaluate(()=>window.calls.every(c=>c.closed))).toBe(true);
});

test('only admitted, current teacher presentation receives media including announcement race',async({page,browserName})=>{
  test.skip(browserName!=='chromium');await setup(page);
  await announce(page,'unverified');await page.evaluate(()=>window.deliver('unverified'));expect(await page.evaluate(()=>!!window.calls[0].answered)).toBe(false);
  await page.evaluate(()=>window.connection.emit('data',{type:'present'}));await announce(page,'current');
  await page.evaluate(()=>{window.deliver('current','wrong-room');window.deliver('stale')});
  expect(await page.evaluate(()=>window.calls.slice(1).every(c=>!c.answered))).toBe(true);
  await page.evaluate(()=>window.deliver('next'));await announce(page,'next');
  await expect.poll(()=>page.evaluate(()=>window.calls.at(-1).answered)).toBe(true);
  await announce(page,'current',false);await expect(page.locator('#fttTeacherLessonOverlay')).toBeVisible();
  await page.evaluate(()=>window.connection.emit('data',{type:'removed'}));await expect(page.locator('#fttTeacherLessonOverlay')).toBeHidden();
  expect(await page.evaluate(()=>window.calls.at(-1).closed)).toBe(true);
});

test('media failure requests bounded retry and logout clears lesson',async({page,browserName})=>{
  test.skip(browserName!=='chromium');await setup(page);
  await page.evaluate(()=>window.connection.emit('data',{type:'present'}));await announce(page,'retry');await page.evaluate(()=>window.deliver('retry'));
  await page.evaluate(()=>{window.calls.at(-1).emit('error',new Error('network'));window.calls.at(-1).emit('error',new Error('network'))});
  await expect.poll(()=>page.evaluate(()=>window.sent.filter(m=>m.type==='lesson-retry').length)).toBe(1);
  await page.evaluate(()=>window.deliver('retry'));await page.evaluate(()=>sessionStorage.removeItem('b3Games_studentId'));
  await expect(page.locator('#fttTeacherLessonOverlay')).toBeHidden();await expect(page.locator('#fttShowTeacherLesson')).toBeHidden();
});

 test('missing media times out and retries at most six times; new ID resets the budget',async({page,browserName})=>{
  test.skip(browserName!=='chromium');await setup(page);await page.clock.install();
  await page.evaluate(()=>window.connection.emit('data',{type:'present'}));await announce(page,'missing');
  for(let i=0;i<9;i++)await page.clock.runFor(17000);
  expect(await page.evaluate(()=>window.sent.filter(m=>m.type==='lesson-retry').length)).toBe(6);
  await announce(page,'new');await page.clock.runFor(17000);
  expect(await page.evaluate(()=>window.sent.filter(m=>m.type==='lesson-retry'&&m.id==='new').length)).toBe(1);
  await page.evaluate(()=>window.deliver('new'));await expect.poll(()=>page.evaluate(()=>window.calls.at(-1).answered)).toBe(true);
 });


test('home and another activity independently receive only their resolved ET and WT class',async({page,context,browserName})=>{
  test.skip(browserName!=='chromium');const wt=await context.newPage();
  await setup(page,{activity:'/',classId:'et'});await setup(wt,{activity:'/chazara/',classId:'wt'});
  expect(await page.evaluate(()=>window.sessionPath)).toContain('/classes/et/');expect(await wt.evaluate(()=>window.sessionPath)).toContain('/classes/wt/');
  for(const target of [page,wt]){await target.evaluate(()=>window.connection.emit('data',{type:'present'}));await announce(target,'lesson');await target.evaluate(()=>window.deliver('lesson'));
    await expect.poll(()=>target.locator('#fttTeacherLessonOverlay video').evaluate(v=>v.videoWidth)).toBe(320);
    const request=await target.evaluate(()=>window.requests.find(m=>m.action==='joinIssue'));expect(request.classId).toBe(target===page?'et':'wt');
  }
  await wt.evaluate(()=>window.deliver('lesson','class-pointer-12345678-1234-1234-1234-123456789abc'));
  expect(await wt.evaluate(()=>window.calls.at(-1).closed&&!window.calls.at(-1).answered)).toBe(true);
});

test('unauthorized join and expired class sessions never admit teacher media',async({page,context,browserName})=>{
  test.skip(browserName!=='chromium');await setup(page,{joinAuthorized:false});
  expect(await page.evaluate(()=>!!window.connection)).toBe(false);expect(await page.evaluate(()=>window.presence.destroyed)).toBe(true);
  await expect(page.locator('#fttTeacherLessonOverlay')).toBeHidden();
  const expired=await context.newPage();await setup(expired,{expired:true});
  await expired.waitForTimeout(600);expect(await expired.evaluate(()=>window.requests.some(m=>m.action==='joinIssue'))).toBe(false);
  expect(await expired.evaluate(()=>!!window.presence)).toBe(false);await expect(expired.locator('#fttTeacherLessonOverlay')).toBeHidden();
});

test('room replacement rejects old connection and stream; ending replacement clears lesson',async({page,browserName})=>{
  test.skip(browserName!=='chromium');await setup(page);await page.evaluate(()=>window.connection.emit('data',{type:'present'}));await announce(page,'old');await page.evaluate(()=>window.deliver('old'));
  await page.evaluate(()=>{window.oldConnection=window.connection;window.oldPeer=window.presence;window.room='class-pointer-87654321-4321-4321-4321-cba987654321';window.sessionListener({val:()=>({[window.room]:{roomId:window.room,createdAt:Date.now()}})})});
  await expect(page.locator('#fttTeacherLessonOverlay')).toBeHidden();await expect.poll(()=>page.evaluate(()=>window.connection!==window.oldConnection)).toBe(true);
  expect(await page.evaluate(()=>window.calls[0].closed&&window.oldPeer.destroyed)).toBe(true);
  await page.evaluate(()=>window.oldConnection.emit('data',{type:'lesson-presentation',id:'old',active:true}));await expect(page.locator('#fttTeacherLessonOverlay')).toBeHidden();
  await page.evaluate(()=>window.connection.emit('data',{type:'present'}));await announce(page,'replacement');await page.evaluate(()=>window.deliver('replacement'));
  await expect.poll(()=>page.locator('#fttTeacherLessonOverlay video').evaluate(v=>v.videoWidth)).toBe(320);
  await page.evaluate(()=>window.connection.emit('data',{type:'ended'}));await expect(page.locator('#fttTeacherLessonOverlay')).toBeHidden();
  expect(await page.evaluate(()=>window.calls.at(-1).closed)).toBe(true);await expect(page.locator('#answer')).toHaveValue('unfinished answer');
});

test('lost authenticated connection reconnects and requires fresh admission before resuming',async({page,browserName})=>{
  test.skip(browserName!=='chromium');await setup(page);await page.evaluate(()=>window.connection.emit('data',{type:'present'}));await announce(page,'before');await page.evaluate(()=>window.deliver('before'));
  await page.evaluate(()=>{window.oldConnection=window.connection;window.connection.close()});await expect(page.locator('#fttTeacherLessonOverlay')).toBeHidden();
  await expect.poll(()=>page.evaluate(()=>window.connection!==window.oldConnection),{timeout:10000}).toBe(true);
  await announce(page,'after');await page.evaluate(()=>window.deliver('after'));expect(await page.evaluate(()=>!!window.calls.at(-1).answered)).toBe(false);
  await page.evaluate(()=>window.connection.emit('data',{type:'present'}));await announce(page,'after');
  await expect.poll(()=>page.locator('#fttTeacherLessonOverlay video').evaluate(v=>v.videoWidth)).toBe(320);
});

test('dedicated presentation view follows surface changes, hides exit only while locked and gates tools',async({page,context,browserName})=>{
  test.skip(browserName!=='chromium');
  await setup(page,{activity:'/class-pointer-prototype/student-view.html'});
  await page.evaluate(()=>{
    sessionStorage.setItem('b3Games_studentClass','et');
    window.__locked=true;window.FTTFollowStudent={activityPolicy:()=>window.__locked?{destination:'class-pointer'}:null};
    window.connection.emit('data',{type:'present'});
  });
  const overlay=page.locator('#fttTeacherLessonOverlay');
  for(const id of ['whiteboard','screen','pdf','webpage']) {
    await announce(page,id);await page.evaluate(id=>window.deliver(id),id);
    await expect(overlay).toBeVisible();await expect.poll(()=>overlay.locator('video').evaluate(v=>v.videoWidth)).toBe(320);
    await expect(overlay.locator('a')).toBeHidden();
    expect(page.url()).toContain('/class-pointer-prototype/student-view.html');
  }
  // Since #263/#264 the toolbar always lists colour and thickness swatches, but with no permission
  // every drawing control is hidden or disabled and the "Watch only" note is shown.
  const usableTools=page.locator('#fttLessonDrawTools button:visible:enabled');
  await expect(usableTools).toHaveCount(0);
  await expect(page.locator('#fttLessonDrawTools').getByText('👀 Watch only',{exact:true})).toBeVisible();
  await page.evaluate(()=>window.connection.emit('data',{type:'lesson-tools',level:'pen'}));
  // Pen permission: 13 drawing modes (Select first; the two Highlight shapes are new) + 9 colours + 3 thicknesses + Undo + Clear.
  await expect(usableTools).toHaveCount(27);
  await expect(page.locator('#fttLessonDrawTools').getByText('👀 Watch only',{exact:true})).toBeHidden();
  // Select (the mouse) is the first drawing mode, only with pen permission.
  await expect(page.locator('#fttLessonDrawTools button[aria-label="Select"]')).toBeVisible();
  // Run the actual shared gate's capture handlers while ordinary activity UI is locked.
  const gate=fs.readFileSync(path.join(__dirname,'../game-gate.js'),'utf8');
  const handlers=gate.slice(gate.indexOf('  ["click","pointerdown","keydown","submit"].forEach'),gate.indexOf('  if (!isGuestPreview()) watchTeacherAccess();'));
  expect(handlers).toContain('B3PointerAssignedUI');
  await page.evaluate(()=>{
    const lock=document.createElement('div');lock.id='testOrdinaryToolsLocked';
    lock.style.cssText='position:fixed;inset:0;z-index:2147483635;background:white';document.body.append(lock);
    window.__ordinaryClicks=0;document.querySelector('#answer').addEventListener('click',()=>window.__ordinaryClicks++);
  });
  await page.addScriptTag({content:'(()=>{const overlay=document.getElementById("testOrdinaryToolsLocked");'+handlers+'})();'});
  await page.locator('#answer').dispatchEvent('click');
  expect(await page.evaluate(()=>window.__ordinaryClicks)).toBe(0);
  await page.getByRole('button',{name:'Pen',exact:true}).click();
  await expect(page.getByRole('button',{name:'Pen',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(usableTools).toHaveCount(27);
  expect(await page.evaluate(()=>window.B3PointerAssignedUI.allowsEvent(document.querySelector('#fttLessonDrawTools button')))).toBe(true);
  expect(await page.evaluate(()=>window.B3PointerAssignedUI.allowsEvent(document.querySelector('#answer')))).toBe(false);
  await page.evaluate(()=>{window.__locked=false;window.dispatchEvent(new CustomEvent('ftt:follow-policy-changed'))});
  await expect(overlay.getByRole('link',{name:'Back to Fun Torah Tools'})).toBeVisible();
  await page.evaluate(()=>{sessionStorage.setItem('b3Games_studentClass','wt')});
  expect(await page.evaluate(()=>window.B3PointerAssignedUI.allowsEvent(document.querySelector('#fttLessonDrawTools button')))).toBe(false);
  expect(await page.evaluate(()=>window.captureCount)).toBe(0);
  expect(context.pages()).toHaveLength(1);
});
