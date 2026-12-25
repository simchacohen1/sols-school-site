const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const cal=require('../sefer-hamitzvos/calendar.js'), days=require('../sefer-hamitzvos/schedule.js'), sun=require('../sefer-hamitzvos/sun-times.js');
const expected=[[577],[578,579,580,581],[582,583,584,585],[586,587],[588],[589],[590]];
const dates=['2026-12-27','2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02'];
test('Dec 27–Jan 2 selects all fourteen approved artwork files without changing the calendar or old drawings',()=>{
 const m=cal.cardMap(days);
 const html=fs.readFileSync('sefer-hamitzvos/index.html','utf8');
 const bank=new Map(),storage=new Map();
 const el=()=>({style:{},dataset:{},classList:{toggle(){},add(){},remove(){}},setAttribute(){},appendChild(child){this.children.push(child);},replaceChildren(){this.children=[];},children:[],addEventListener(){},getContext(){return {clearRect(){},fillRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){}}}});
 const doc={getElementById(id){if(!bank.has(id))bank.set(id,el());return bank.get(id);},querySelectorAll(){return bank.get('dayCards')?.children||[];},createElement:el};
 const store={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)};
 const Date2=class extends Date{constructor(...v){super(...(v.length?v:['2026-12-27T14:00:00Z']));}};
 const ctx={document:doc,window:{addEventListener(){},FTTMitzvahCalendar:cal,FTT_MITZVAH_DAYS:days,FTTSunTimes:sun,B3SiteSettings:{onAuthStateChanged(cb){cb({uid:'teacher'},true,{role:'teacher',authorized:true});}}},localStorage:store,sessionStorage:store,location:{search:''},URLSearchParams,Date:Date2,Intl,confirm:()=>false,setInterval(){},setTimeout(f){f();return 1;},clearTimeout(){}};
 const code=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]).find(x=>x.includes('const calendar='));
 vm.createContext(ctx);vm.runInContext(code,ctx);
 for(let i=0;i<expected.length;i++){
  const cards=expected[i];
  const lesson=cal.lesson(dates[i],days);
  assert.deepEqual(lesson.mitzvos.map(ref=>m[ref]),cards);
  assert.equal(bank.get('dayCards').children.length,cards.length);
  for(const [j,id] of cards.entries()){
   bank.get('dayCards').children[j].onclick();
   assert.equal(bank.get('outline').src,'coloring-v2/'+id+'.png?v=20261227-week');
   const bytes=fs.readFileSync('sefer-hamitzvos/coloring-v2/'+id+'.png');
   assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
   assert.ok(bytes.readUInt32BE(16)>=1000&&bytes.readUInt32BE(20)>=750);
   assert.ok(fs.existsSync('sefer-hamitzvos/coloring/'+id+'.png'));
   storage.set('b3Games_studentId','fictional');
   assert.equal(vm.runInContext('studentCardPath('+id+')',ctx),'b3Games/students/fictional/seferHamitzvos/coloring/'+id+'-v2');
   assert.match(vm.runInContext('key('+id+')',ctx),/"cartoon-v2"/);
   storage.delete('b3Games_studentId');
  }
  if(i<expected.length-1)bank.get('tomorrow').onclick();
 }
 bank.get('today').onclick();bank.get('yesterday').onclick();
 assert.equal(bank.get('outline').src,'coloring-v2/576.png?v=20261220-vayechi');
});
