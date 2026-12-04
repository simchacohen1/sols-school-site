'use strict';
// Regression tests for the B3 WT report of 3 Dec: a boy had no Share My Screen button, then it appeared by itself about 3:20 pm,
// and after Stop a second share stuck on "One moment". These play the dedicated sharing tab (pointerShare=1) with a scripted school server.
const {test,expect}=require('@playwright/test');
const path=require('node:path');
const fs=require('node:fs');

const ROOM='class-pointer-12345678-1234-1234-1234-123456789abc';

// Opens the sharing tab with a server whose answers the test controls through window.__server.
async function openSharingTab(page,{resume=false,authFailures=0}={}){
  await page.clock.install({time:new Date('2026-12-03T20:00:00Z')});
  await page.route('https://share.test/**',route=>{
    const url=new URL(route.request().url());
    if(url.pathname.endsWith('/activity-screen-teacher.js'))return route.fulfill({status:200,contentType:'text/javascript',body:fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype','activity-screen-teacher.js'),'utf8')});
    if(url.pathname.endsWith('/activity-share.js'))return route.fulfill({status:200,contentType:'text/javascript',body:fs.readFileSync(path.join(__dirname,'..','class-pointer-prototype','activity-share.js'),'utf8')});
    return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><html><head></head><body><main><h1 id="fttShareHeadline"></h1><p id="fttShareLine"></p><div id="fttShareControlArea"><button id="fttShareShell">Share</button></div></main><div id="stage"></div><input id="joinLink"><button id="endClass"></button></body></html>'});
  });
  await page.goto('https://share.test/class-pointer-prototype/student-share-window.html?pointerShare=1');
  await page.evaluate(({room,resume,authFailures})=>{
    sessionStorage.setItem('b3Games_studentId','arik');
    sessionStorage.setItem('b3Games_classPin','123456');
    if(resume)sessionStorage.setItem('fttShareTabWasSharing','arik');
    document.getElementById('joinLink').value='https://share.test/class-pointer-prototype/classroom.html?room='+room;
    window.__room=room;window.__calls=[];window.__closeCount=0;window.__permissionChecks=0;window.__authChecks=0;
    // What the school server answers to a permissions check: 'ok', 'locked', 'down' (no answer) or 'busy' (HTTP 503).
    window.__server={permissions:'ok',authFailures};
    window.firebase={apps:[{}],database(){return {ref(){return {on(_e,cb){window.__sessionCallback=cb}}}}},auth(){return {currentUser:{getIdToken:async()=>'teacher-id-token'}}}};
    window.B3_FIREBASE_CONFIG={};
    window.FunTorahStudentClass={resolve:async()=>({workspaceId:'b3-2026',classId:'et'})};
    window.open=()=>null;window.close=()=>{window.__closeCount++};   // the browser refuses to close the tab: the page must stay usable
    window.fetch=async(url,options)=>{
      const body=options?.body?JSON.parse(options.body):{};
      if(String(url).includes('funTorahStudentAuth')){
        window.__authChecks++;
        if(window.__server.authFailures-->0)throw Error('network down');
        return {ok:true,status:200,json:async()=>({ok:true})};
      }
      if(body.action==='permissions'){
        window.__permissionChecks++;
        const mode=window.__server.permissions;
        if(mode==='down')throw Error('network down');
        if(mode==='busy')return {ok:false,status:503,json:async()=>({error:'busy'})};
        if(mode==='locked')return {ok:true,status:200,json:async()=>({ok:true,screenSharingDenied:true,whiteboardDenied:true,locked:true})};
        return {ok:true,status:200,json:async()=>({ok:true,screenSharingDenied:false,whiteboardDenied:false})};
      }
      if(body.action==='issue')return {ok:true,status:200,json:async()=>({ok:true,token:'a'.repeat(64),studentName:'Arik'})};
      if(body.action==='verify')return {ok:true,status:200,json:async()=>({ok:true,studentId:'arik',studentName:'Arik'})};
      throw Error('Unexpected request '+String(url));
    };
    Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{configurable:true,value:async()=>{
      const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const context=canvas.getContext('2d');
      const paint=()=>{context.fillStyle='#1d4ed8';context.fillRect(0,0,320,180)};paint();setInterval(paint,200);
      return canvas.captureStream(10);
    }});
    class MediaCall{constructor(m,s){this.metadata=m;this.stream=s;this.listeners={}}on(t,f){(this.listeners[t]??=[]).push(f)}emit(t,v){for(const f of this.listeners[t]||[])f(v)}answer(){setTimeout(()=>this.emit('stream',this.stream),0)}close(){this.closed=true;this.emit('close')}}
    class Peer{constructor(id){this.id=id;this.h={};queueMicrotask(()=>this.emit('open',id))}once(t,f){this.h[t]=f}on(){}emit(t,v){this.h[t]?.(v)}call(target,stream,options){const c=new MediaCall(options.metadata,stream);window.__calls.push(c);queueMicrotask(()=>void window.ClassPointerActivityShares.incomingCall(c));return c}destroy(){}}
    window.Peer=Peer;
  },{room:ROOM,resume,authFailures});
  await page.addScriptTag({url:'https://share.test/class-pointer-prototype/activity-screen-teacher.js'});
  await page.addScriptTag({url:'https://share.test/class-pointer-prototype/activity-share.js'});
}
const lesson=(extra={})=>({[ROOM]:{roomId:ROOM,createdAt:Date.now(),teacherUid:'teacher-et',studentScreenSharing:true,shareRequest:{at:Date.now()},...extra}});
const sendLesson=(page,extra)=>page.evaluate(({room,extra})=>window.__sessionCallback({val:()=>({[room]:{roomId:room,createdAt:Date.now(),teacherUid:'teacher-et',studentScreenSharing:true,shareRequest:{at:Date.now()},...extra}})}),{room:ROOM,extra:extra||{}});
// Something to click on the page: the real control or its start-up stand-in, never an empty page.
const clickable=page=>page.locator('#fttShareControlArea button:visible').first();

test('a server that does not answer never leaves the sharing tab without a button, and the tab keeps asking until it does',async({page})=>{
  await openSharingTab(page);
  await expect.poll(()=>page.evaluate(()=>typeof window.__sessionCallback)).toBe('function');
  await page.evaluate(()=>{window.__server.permissions='down'});
  await sendLesson(page);
  // Ten minutes of a school network that does not answer (the old code gave up after about 100 seconds).
  for(let i=0;i<20;i++){await page.clock.fastForward(30000);await expect(clickable(page)).toBeVisible()}
  const asked=await page.evaluate(()=>window.__permissionChecks);
  expect(asked).toBeGreaterThan(8);
  // The server comes back: the button is ready by itself, nobody has to reload.
  await page.evaluate(()=>{window.__server.permissions='ok'});
  await page.clock.fastForward(30000);
  await expect(page.locator('#fttActivityScreenShare')).toBeVisible();
  // Ready: either the Share My Screen button, or (the scripted browser needs no click) the share has already started.
  await expect(page.locator('#fttActivityScreenShare button').first()).toHaveText(/Share My Screen|Stop Sharing/);
  await expect(page.locator('#fttActivityScreenShare button').first()).toBeEnabled();
});

test('Class Pointer locked, then unlocked: the Share My Screen button comes back by itself (event or timer)',async({page})=>{
  await openSharingTab(page);
  await expect.poll(()=>page.evaluate(()=>typeof window.__sessionCallback)).toBe('function');
  await page.evaluate(()=>{window.__server.permissions='locked'});
  await sendLesson(page);
  await expect.poll(()=>page.evaluate(()=>window.__permissionChecks)).toBeGreaterThan(0);
  await expect(page.locator('#fttActivityScreenShare')).toBeHidden();
  // The lock ends and the page is told: the lesson did not change, only the answer to the permission question did.
  await page.evaluate(()=>{window.__server.permissions='ok';window.dispatchEvent(new CustomEvent('b3lock:class-pointer',{detail:{locked:false}}))});
  await expect(page.locator('#fttActivityScreenShare')).toBeVisible();
  // Same again, but the page is not told (a lock that simply runs out): it asks again by itself.
  await page.evaluate(()=>{window.__server.permissions='locked'});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('b3lock:class-pointer',{detail:{locked:true}})));
  await expect(page.locator('#fttActivityScreenShare')).toBeHidden();
  await page.evaluate(()=>{window.__server.permissions='ok'});
  await page.clock.fastForward(21000);
  await expect(page.locator('#fttActivityScreenShare')).toBeVisible();
});

test('a failed sign-in check at start is tried again instead of ending sharing for this page',async({page})=>{
  await openSharingTab(page,{authFailures:3});
  await page.clock.fastForward(1000);
  for(let i=0;i<6;i++)await page.clock.fastForward(8000);
  await expect.poll(()=>page.evaluate(()=>window.__authChecks)).toBeGreaterThanOrEqual(4);
  await expect.poll(()=>page.evaluate(()=>typeof window.__sessionCallback)).toBe('function');
  await sendLesson(page);
  await expect(page.locator('#fttActivityScreenShare')).toBeVisible();
});

test('stop and share again: a tab the browser will not close goes back to a ready button, and the second share starts',async({page})=>{
  await openSharingTab(page);
  await expect.poll(()=>page.evaluate(()=>typeof window.__sessionCallback)).toBe('function');
  await sendLesson(page);
  await expect(page.locator('#fttActivityScreenShare')).toBeVisible();
  for(let cycle=0;cycle<3;cycle++){
    // The first share starts by itself when the tab opens (a real browser asks for a click; the scripted one does not); later ones are clicked.
    if(cycle>0)await page.locator('#fttActivityScreenShare button').first().click();
    await expect(page.locator('#fttActivityScreenShare button').first()).toHaveText(/Stop Sharing/);
    await expect.poll(()=>page.evaluate(()=>window.__calls.length)).toBe(cycle+1);
    await page.locator('#fttActivityScreenShare button').first().click();   // Stop
    await page.clock.fastForward(1000);
    await expect.poll(()=>page.evaluate(()=>window.__closeCount)).toBe(cycle+1);
    // The tab could not close, so it must be a plain, enabled, ready button again (not "One moment", not blank).
    await expect(page.locator('#fttActivityScreenShare button').first()).toHaveText(/Share My Screen/);
    await expect(page.locator('#fttActivityScreenShare button').first()).toBeEnabled();
    await expect(page.locator('#fttActivityScreenShare span[role=status]')).toBeHidden();
  }
});

test('"One moment" is never left standing: Resume while the permission is still being checked clears itself and the click then works',async({page})=>{
  await openSharingTab(page,{resume:true});
  await expect.poll(()=>page.evaluate(()=>typeof window.__sessionCallback)).toBe('function');
  await page.evaluate(()=>{window.__server.permissions='down'});
  await sendLesson(page);
  const button=page.locator('#fttActivityScreenShare button').first();
  await expect(button).toHaveText(/Resume sharing/);
  await button.click();
  await expect(page.locator('#fttActivityScreenShare span[role=status]')).toHaveText(/One moment/);
  await page.clock.fastForward(7000);
  // The bare "One moment…" is gone; only the explained "Checking with your teacher" line may remain, beside a clickable button.
  await expect(page.locator('#fttActivityScreenShare span[role=status]')).not.toHaveText(/^One moment…$/);
  await expect(page.locator('#fttActivityScreenShare button').first()).toBeEnabled();
  await page.evaluate(()=>{window.__server.permissions='ok'});
  await page.clock.fastForward(30000);
  // Confirmed: the sharing tab goes on by itself (a real browser would ask for the click instead). Either way nothing says "One moment".
  await expect.poll(()=>page.evaluate(()=>window.__calls.length)).toBe(1);
  await expect(page.locator('#fttActivityScreenShare button').first()).toHaveText(/Stop Sharing/);
  await expect(page.locator('#fttActivityScreenShare span[role=status]')).not.toHaveText(/One moment/);
});
