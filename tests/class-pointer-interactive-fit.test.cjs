'use strict';
// Owner, 13 Dec (live, Interactive Workbook, B3 ET): in full screen the workbook page was cut off under the bottom toolbar,
// even after its own Fit page, and in a normal window six rows sat above the page. Now: in full screen the Interactive ends
// above the floating bottom toolbar (--cp-float-bottom); in a normal window its control line sits in the tabs row, so only two
// rows (the main bar and that line) are above the activity.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const path=require('path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const ia=read('class-pointer-prototype/interactive-mode.js'),ann=read('class-pointer-prototype/classroom-annotate.js');

test('full screen: the activity ends above the floating bottom toolbar',()=>{
  assert.match(ia,/#stage>#cpInteractive\{bottom:var\(--cp-float-bottom,0px\)\}/);
  assert.match(ann,/placeGutter\(\);placeRow\(\);placeFloatRoom\(\);/,'measured on every layout pass');
  assert.match(ann,/if\(expanded\(\)\)\{\s*const r=FA\.actionsRect\?\.\(\),box=stage\.getBoundingClientRect\(\);/,'only in full screen (in a window the toolbar sits below the lesson)');
  assert.match(ann,/room=Math\.max\(0,Math\.ceil\(box\.bottom-r\.top\+6\)\)/);
  assert.match(ann,/stage\.style\.setProperty\('--cp-float-bottom',room\+'px'\)/);
});

test('normal window: the Interactive control line moves into the tabs row; full screen keeps it thin on top of the activity',()=>{
  assert.match(ia,/const inline=!!row&&!box\.hidden&&!full&&!elsewhere&&cls\.contains\('teacher-view'\);/);
  assert.match(ia,/if\(inline\)\{if\(bar\.parentNode!==row\)row\.insertBefore\(bar,row\.querySelector\('\.cp-tabs-spacer'\)\|\|null\)\}\s*else if\(bar\.parentNode!==box\)box\.insertBefore\(bar,box\.firstChild\);/);
  assert.match(ia,/cls\.toggle\('cp-ia-inline',inline\);/);
  // The message line shares the tabs row too, so it never makes a row of its own above the activity.
  assert.match(ann,/placeStatus\(!!kind\|\|document\.body\.classList\.contains\('cp-ia-inline'\)\);/);
  assert.match(ia,/body\.cp-ia-inline \.cp-tabs-row>\.cp-tabs-spacer\{flex:0 1 auto;min-width:0;max-width:280px;overflow:hidden\}/);
  // Its own ■ Stop replaces the red Stop meanwhile; the hidden one still works for the scripts that click it.
  assert.match(ia,/body\.cp-ia-inline #cpModeSwitch,body\.cp-ia-inline #cpStopBtn,body\.cp-ia-inline #cpBoardShare\{display:none!important\}/);
  assert.match(ia,/body\.cp-ia-inline \.cp-tabs-row\{flex-wrap:nowrap;margin-bottom:6px\}/,'one line, never a second row');
  assert.match(ia,/#cpInteractive \.cpia-bar\{min-height:34px;/,'thin (was 44px)');
  assert.doesNotMatch(ia,/\.cpia-bar[^{]*\{[^}]*display:none(?!!important\})/,'the control line itself is never hidden');
});

test('placeBar runs the real rule: inline only when open, in a window, on My Whiteboard, on the teacher dashboard',()=>{
  const vm=require('vm');
  const start=ia.indexOf('function placeBar(){'),end=ia.indexOf('\n  setInterval(()=>{if(!document.hidden)placeBar()},400);');
  const src=ia.slice(start,end);
  const make=({open=true,full=false,boards=false,teacher=true}={})=>{
    const classes=new Set(teacher?['teacher-view']:[]);if(boards)classes.add('boards-on');
    const row={children:[],insertBefore(n){n.parentNode=row},querySelector:()=>null};
    const box={hidden:!open,insertBefore(n){n.parentNode=box}};
    const bar={parentNode:box};
    const body={classList:{contains:c=>classes.has(c),toggle:(c,on)=>on?classes.add(c):classes.delete(c)}};
    const stage={classList:{contains:c=>c==='lesson-fullscreen'&&full}};
    const ctx={document:{querySelector:()=>row,body,fullscreenElement:null},stage,box,bar};
    vm.runInNewContext(src+';placeBar()',ctx);
    return{where:bar.parentNode===row?'row':'box',inline:classes.has('cp-ia-inline')};
  };
  assert.deepEqual(make(),{where:'row',inline:true});
  assert.deepEqual(make({full:true}),{where:'box',inline:false});
  assert.deepEqual(make({open:false}),{where:'box',inline:false});
  assert.deepEqual(make({boards:true}),{where:'box',inline:false});
  assert.deepEqual(make({teacher:false}),{where:'box',inline:false});
});
