'use strict';
// Class Pointer Interactive, "give a boy control" (B3 WT, 17 Dec 2026, and B3 ET, 16 Dec 2026):
// - the teacher tapped Leibel's name to let him turn the workbook pages, but the name was red ("does not see it"), and a red name
//   only sent the activity again: control never went to him;
// - a boy who had control could click but not type, and could not scroll the page.
// Now: a red name sends it again AND gives him control; the boy holding control can tap, type and scroll; ↩ Take back (or his name
// again) gives it back to the teacher in one click. Only the ONE boy with control is ever let in.
// Run: node tests/class-pointer-give-control.test.cjs
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
// Windows checkouts have CRLF line endings: the tests cut functions out of the source by their lines, so read every file as LF.
const read=file=>fs.readFileSync(path.join(root,'class-pointer-prototype',file),'utf8').replace(/\r\n/g,'\n');
const Core=require('../class-pointer-prototype/interactive-core.js');
const mode=read('interactive-mode.js'),view=read('interactive-view.js'),agent=read('interactive-agent.js'),classroom=read('classroom.js');

const boy=(name,studentId)=>({name,studentId,admitted:true,connection:{open:true}});
const leibel=boy('Leibel','s1'),moshe=boy('Moshe','s2');
const state={active:true,id:'L1',controller:'id:s1',mode:'watch'};

test('the boy holding control may type: plain letters (Hebrew too) and the editing keys',()=>{
  assert.deepEqual(Core.cleanInput(state,leibel,{type:'ia-text',id:'L1',text:'a'},0,null),{type:'text',text:'a'});
  assert.deepEqual(Core.cleanInput(state,leibel,{type:'ia-text',id:'L1',text:'שלום'},0,null),{type:'text',text:'שלום'});
  for(const key of ['Backspace','Delete','Enter','Tab','ArrowLeft','ArrowRight','PageDown'])
    assert.deepEqual(Core.cleanInput(state,leibel,{type:'ia-key',id:'L1',key},0,null),{type:'key',key,shift:false},key);
  assert.equal(Core.cleanInput(state,leibel,{type:'ia-key',id:'L1',key:'Tab',shift:true},0,null).shift,true);
});

test('the boy holding control may scroll the page (to reach the next workbook page)',()=>{
  assert.deepEqual(Core.cleanInput(state,leibel,{type:'ia-wheel',id:'L1',x:.5,y:.5,dx:0,dy:120},0,null),{type:'wheel',x:.5,y:.5,dx:0,dy:120});
  assert.equal(Core.cleanInput(state,leibel,{type:'ia-wheel',id:'L1',x:.5,y:.5,dx:0,dy:99999},0,null).dy,3000,'a huge scroll is cut down');
  assert.equal(Core.cleanInput(state,leibel,{type:'ia-wheel',id:'L1',x:1.5,y:.5,dx:0,dy:100},0,null),null,'outside the picture');
  assert.equal(Core.cleanInput(state,leibel,{type:'ia-wheel',id:'L1',x:.5,y:.5,dx:0,dy:0},0,null),null,'no movement');
});

test('typing and scrolling from anyone else, or with nobody holding control, never reach the activity',()=>{
  const msgs=[{type:'ia-text',id:'L1',text:'x'},{type:'ia-key',id:'L1',key:'Enter'},{type:'ia-wheel',id:'L1',x:.5,y:.5,dx:0,dy:50}];
  for(const m of msgs){
    assert.equal(Core.cleanInput(state,moshe,m,0,null),null,'another boy: '+m.type);
    assert.equal(Core.cleanInput({...state,controller:''},leibel,m,0,null),null,'teacher has control: '+m.type);
    assert.equal(Core.cleanInput({...state,active:false},leibel,m,0,null),null,'closed: '+m.type);
    assert.equal(Core.cleanInput(state,leibel,{...m,id:'OLD'},0,null),null,'another activity: '+m.type);
  }
  assert.equal(Core.cleanInput(state,leibel,{type:'ia-tap',id:'L1',x:.5,y:.5},0,null),null,'taps go through cleanTap');
});

test('only plain values pass: no control characters, short text, known keys only, a limit on how fast',()=>{
  assert.equal(Core.cleanInput(state,leibel,{type:'ia-text',id:'L1',text:'a\u0000\u001b[b\n'},0,null).text,'a[b');
  assert.equal(Core.cleanInput(state,leibel,{type:'ia-text',id:'L1',text:'x'.repeat(500)},0,null).text.length,Core.MAX_TEXT);
  assert.equal(Core.cleanInput(state,leibel,{type:'ia-text',id:'L1',text:'\u0007'},0,null),null);
  assert.equal(Core.cleanInput(state,leibel,{type:'ia-text',id:'L1',text:{}},0,null),null);
  for(const key of ['F5','Control','Meta','a',''])assert.equal(Core.cleanInput(state,leibel,{type:'ia-key',id:'L1',key},0,null),null,key);
  const rate={};let ok=0;
  for(let i=0;i<1000;i++)if(Core.cleanInput(state,leibel,{type:'ia-text',id:'L1',text:'a'},1000+i,rate))ok++;
  assert.ok(ok>=100&&ok<=300,'fast typing works, a flood is cut off ('+ok+')');
});

test('teacher: tapping a RED name gives that boy control (and sends it again to him); tapping him again takes it back',()=>{
  const start=mode.indexOf("b.addEventListener('click',()=>{",mode.indexOf('function paintNames()'));
  const body=mode.slice(start+"b.addEventListener('click',()=>{".length,mode.indexOf('\n      });',start));
  const run=(red,controller,own=false)=>{
    const calls=[];const b={classList:{contains:c=>c==='cpia-nosee'&&red}};
    new Function('b','p','ownMode','state','sendAgain','setController',body)(b,{key:'id:s1'},own,{controller},k=>calls.push(['again',k]),k=>calls.push(['control',k]));
    return calls;
  };
  assert.deepEqual(run(true,''),[['again',['id:s1']],['control','id:s1']],'red name: sent again AND control (it used to be sent again only)');
  assert.deepEqual(run(false,''),[['control','id:s1']],'green name: control');
  assert.deepEqual(run(false,'id:s1'),[['control','']],'his name again: taken back');
  assert.deepEqual(run(true,'id:s1'),[['control','']],'his red name again: taken back, nothing re-sent');
  assert.deepEqual(run(true,'',true),[['again',['id:s1']]],'own copies: a red name only sends again (no control there)');
  assert.deepEqual(run(false,'',true),[]);
});

test('teacher: ↩ Take back takes control back in one click, and a boy whose copy is re-sent gets his turn with it',()=>{
  assert.match(mode,/backBtn\.addEventListener\('click',\(\)=>setController\(''\)\)/);
  assert.match(mode,/backBtn\.disabled=!state\.controller/);
  assert.match(mode,/type:'ia-start',id,name:state\.name,cls:classId,control:Core\.controlFor\(state,Core\.studentKey\(e\)\)/);
});

test('typing and scrolling are passed from the lesson connection to the activity only through Core.cleanInput',()=>{
  // classroom.js: both the lesson connection and a boy on another sols.tools page.
  assert.equal((classroom.match(/message\.type==='ia-tap'\|\|message\.type==='ia-text'\|\|message\.type==='ia-key'\|\|message\.type==='ia-wheel'\|\|message\.type==='ia-resync'/g)||[]).length,2);
  const at=mode.indexOf("message.type==='ia-text'||message.type==='ia-key'||message.type==='ia-wheel'");
  const part=mode.slice(at,mode.indexOf("if(message.type!=='ia-tap')return;",at));
  assert.match(part,/const input=Core\.cleanInput\(state,member,message,Date\.now\(\),rate\);\s*if\(!input\|\|!frame\)return;/);
  assert.match(part,/frame\.contentWindow\.postMessage\(\{\.\.\.input,type:'b3-ia-'\+input\.type,session:state\.id\},'\*'\)/);
});

test('inside the frame: typing goes into the box he tapped, keys and the wheel are carried out',()=>{
  assert.match(agent,/data\.type==='b3-ia-text'&&typeof data\.text==='string'&&data\.text\.length<=40\)\{typeText\(data\.text\)/);
  assert.match(agent,/data\.type==='b3-ia-key'[^\n]*pressKey\(data\.key,data\.shift===true\)/);
  assert.match(agent,/data\.type==='b3-ia-wheel'[^\n]*wheel\(/);
  assert.match(agent,/if\(isBox\(target\)\)lastBox=target;/,'the box he tapped is remembered for his typing');
  assert.match(agent,/el\.setRangeText\(text,el\.selectionStart,end,'end'\)/);
  assert.match(agent,/el\.dispatchEvent\(new InputEvent\('input'/,"the activity hears the typing (its own 'input' handlers run)");
  // The agent's copy is new, so the teacher's browser must not keep an old cached one.
  assert.match(mode,/interactive-agent\.js\?v=20261223-word1/);
});

test("boy: while it is his turn his keys go to the teacher's activity; not his shortcuts, not while watching",()=>{
  const start=view.indexOf('function onKey(event){'),body=view.slice(view.indexOf('{',start)+1,view.indexOf('\n  }\n',start));
  const KEYS=Core.KEYS;
  const run=(v,ev,active=null)=>{
    const sent=[];let prevented=false;
    const event={key:'a',shiftKey:false,ctrlKey:false,metaKey:false,altKey:false,isComposing:false,defaultPrevented:false,preventDefault(){prevented=true},stopPropagation(){},...ev};
    new Function('event','view','sendTeacher','KEYS','ownBox','document',body)(event,v,m=>sent.push(m),KEYS,(vv,a)=>!!a&&a.mine===true,{activeElement:active});
    return {sent,prevented};
  };
  const mine={id:'L1',control:true,own:false};
  assert.deepEqual(run(mine,{key:'ש'}).sent,[{type:'ia-text',id:'L1',text:'ש'}]);
  assert.deepEqual(run(mine,{key:'Backspace'}).sent,[{type:'ia-key',id:'L1',key:'Backspace',shift:false}]);
  assert.equal(run(mine,{key:'a'}).prevented,true);
  assert.deepEqual(run({...mine,control:false},{key:'a'}).sent,[],'watching: nothing is sent');
  assert.deepEqual(run(null,{key:'a'}).sent,[]);
  assert.deepEqual(run(mine,{key:'v',ctrlKey:true}).sent,[],'Ctrl+V stays his (paste is sent by onPaste)');
  assert.deepEqual(run(mine,{key:'F5'}).sent,[]);
  assert.deepEqual(run(mine,{key:'a'},{mine:true}).sent,[],'a box on his own page keeps its typing');
  assert.match(view,/catcher\.addEventListener\('wheel',event=>wheel\(v,event\),\{passive:false\}\)/);
  assert.match(view,/sendTeacher\(\{type:'ia-wheel',id:v\.id/);
  assert.match(view,/Your turn — tap your answer, type or scroll/);
});
