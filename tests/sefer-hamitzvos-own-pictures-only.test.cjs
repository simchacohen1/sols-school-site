'use strict';
// Owner, 24 Dec 2026: only our own drawings, never the "© 2010 Jewish Inspiration, Inc." pictures. A card without a drawing shows no picture.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const cal=require('../sefer-hamitzvos/calendar.js'),days=require('../sefer-hamitzvos/schedule.js'),sun=require('../sefer-hamitzvos/sun-times.js');
const html=fs.readFileSync('sefer-hamitzvos/index.html','utf8');
test('every one of the 613 cards shows our own drawing or no picture at all',()=>{
 const els=new Map(),el=()=>({style:{},dataset:{},cls:new Set(),classList:{toggle(){},add(){},remove(){}},setAttribute(){},removeAttribute(k){delete this[k];},appendChild(c){this.children.push(c);},replaceChildren(){this.children=[];},children:[],addEventListener(){},getContext(){return {clearRect(){},drawImage(){}};}});
 const $=id=>{if(!els.has(id))els.set(id,el());return els.get(id);};
 $('colorControls').classList={toggle(n,on){$('colorControls').isHidden=on;},add(){},remove(){}};
 $('paint').parentElement=el();
 const D=class extends Date{constructor(...a){super(...(a.length?a:['2026-12-27T14:00:00Z']));}};
 const ctx={document:{getElementById:$,querySelectorAll(){return [];},createElement:el,body:el()},window:{addEventListener(){},FTTMitzvahCalendar:cal,FTT_MITZVAH_DAYS:days,FTTSunTimes:sun,B3SiteSettings:{onAuthStateChanged(cb){cb({uid:'t'},true,{role:'teacher',authorized:true});}}},
  sessionStorage:{getItem(){return null;},setItem(){}},localStorage:{getItem(){return null;},setItem(){}},Date:D,Intl,URLSearchParams,location:{search:''},console,setTimeout:f=>{f();return 1;},clearTimeout(){},setInterval(){},addEventListener(){}};
 const code=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]).find(x=>x.includes('const calendar='));
 vm.createContext(ctx);vm.runInContext(code,ctx);
 let shown=0;
 for(let n=1;n<=613;n++){
  vm.runInContext('load('+n+')',ctx);const src=$('outline').src;
  if(src===undefined){assert.equal($('paint').parentElement.hidden,true);assert.equal($('colorControls').isHidden,true);assert.match($('notice').textContent,/coming soon/);continue;}
  shown++;assert.match(src,/^coloring-v2\//,'card '+n);assert.ok(fs.existsSync('sefer-hamitzvos/'+src.split('?')[0]),src);
  assert.equal($('paint').parentElement.hidden,false);assert.equal($('colorControls').isHidden,false);
 }
 assert.ok(shown>=73,'all the drawings we have are used: '+shown);
});
