'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Core=require('../class-pointer-prototype/teacher-files-core.js');
const base=path.resolve(__dirname,'..');
const read=file=>fs.readFileSync(path.join(base,file),'utf8');

const day=86400000,now=Date.UTC(2026,11,1,18);
function lots(count){
  const boards=[],pdfs=[];
  for(let i=0;i<count;i+=1){
    boards.push({id:'board'+i,name:'Whiteboard '+i,savedAt:now-i*day,subject:i%2?'Chumash':'Gemara',template:i%50===0,boardPages:1});
    pdfs.push({id:'pdf-'+i+'.pdf',name:'Worksheet '+i,updated:now-i*day-1000,boxes:i%3===0?2:0,size:1000});
  }
  return{boards,pdfs,sent:[{id:'sh1',name:'Sent Sheet',sentAt:now,subject:'Chumash'}]};
}

test('one list holds whiteboards, PDFs, worksheets and what was sent; each kind is told apart',()=>{
  const items=Core.buildItems(lots(10),null);
  assert.equal(items.length,21);
  const kinds=new Set(items.map(i=>i.kind));
  assert.deepEqual([...kinds].sort(),['pdf','whiteboard','worksheet']);
  assert.equal(items.find(i=>i.id==='pdf-0.pdf').kind,'worksheet','a PDF with answer boxes is a worksheet');
  assert.equal(items.find(i=>i.id==='pdf-1.pdf').kind,'pdf');
  assert.equal(items.find(i=>i.key==='p-pdf-1').source,'pdf','the .pdf ending is not part of the key');
  assert.ok(items.every(i=>/^[-A-Za-z0-9_]{1,90}$/.test(i.key)));
});

test('Sent to this class shows only the sent copies; every other view hides them',()=>{
  const items=Core.buildItems(lots(5),null);
  assert.deepEqual(Core.filterItems(items,{type:'sent'}).map(i=>i.name),['Sent Sheet']);
  for(const type of ['all','recent','pdf','worksheet','whiteboard','templates','starred'])assert.ok(!Core.filterItems(items,{type}).some(i=>i.source==='sent'),type);
});

test('folders: add, rename, move, delete never deletes a file; duplicates and limits are refused',()=>{
  let prefs=Core.emptyPrefs();
  let made=Core.addFolder(prefs,'Chumash',  'f1');assert.ok(!made.error);prefs=made.prefs;
  assert.ok(Core.addFolder(prefs,'chumash').error,'same name, any capitals');
  assert.ok(Core.addFolder(prefs,'   ').error);
  made=Core.addFolder(prefs,'Gemara','f2');prefs=made.prefs;
  let moved=Core.moveItems(prefs,['p-a','b-b','b-c'],'f1');assert.ok(!moved.error);prefs=moved.prefs;
  assert.equal(Object.keys(prefs.place).length,3);
  assert.ok(Core.moveItems(prefs,'p-a','nope').error,'a folder that is not there');
  prefs=Core.renameFolder(prefs,'f1','Chumash 5787').prefs;
  assert.equal(prefs.folders[0].name,'Chumash 5787');
  const gone=Core.removeFolder(prefs,'f1');assert.ok(!gone.error);
  assert.deepEqual(gone.prefs.place,{},'files go back to no folder');
  assert.equal(gone.prefs.folders.length,1);
  const back=Core.moveItems(prefs,'p-a','');assert.equal(back.prefs.place['p-a'],undefined,'empty folder id = no folder');
  let many=Core.emptyPrefs();
  for(let i=0;i<Core.MAX_FOLDERS;i+=1)many=Core.addFolder(many,'F'+i,'x'+i).prefs;
  assert.ok(Core.addFolder(many,'One too many').error);
});

test('a file in a folder shows in that folder only, with the right counts',()=>{
  let prefs=Core.addFolder(Core.emptyPrefs(),'Nach','n1').prefs;
  const raw=lots(20);
  prefs=Core.moveItems(prefs,['b-board1','p-pdf-2'],'n1').prefs;
  const items=Core.buildItems(raw,prefs);
  assert.deepEqual(Core.filterItems(items,{type:'folder',id:'n1'}).map(i=>i.key).sort(),['b-board1','p-pdf-2']);
  const counts=Core.counts(items,prefs);
  assert.equal(counts.all,40);assert.equal(counts.sent,1);assert.equal(counts.folders.n1,2);
  assert.equal(counts.pdf+counts.worksheet,20);
});

test('search needs every word, in the name, subject, type or folder; works across hundreds of files',()=>{
  const prefs=Core.addFolder(Core.emptyPrefs(),'Vayera','v1').prefs;
  const items=Core.buildItems(lots(300),Core.moveItems(prefs,'b-board7','v1').prefs);
  assert.equal(items.length,601);
  const withFolder=Core.buildItems(lots(300),Core.moveItems(prefs,'b-board7','v1').prefs);
  assert.deepEqual(Core.search(withFolder,'vayera',Core.moveItems(prefs,'b-board7','v1').prefs).map(i=>i.name),['Whiteboard 7']);
  assert.equal(Core.search(items,'worksheet 25').filter(i=>i.name==='Worksheet 25').length,1);
  assert.ok(Core.search(items,'gemara whiteboard').every(i=>i.subject==='Gemara'&&i.kind==='whiteboard'));
  assert.equal(Core.search(items,'zzz nothing').length,0);
  assert.equal(Core.search(items,'   ').length,items.length);
});

test('sort: newest, oldest, name with numbers in order, type, last opened',()=>{
  const items=Core.buildItems({boards:[{id:'a',name:'Item 10',savedAt:100},{id:'b',name:'Item 2',savedAt:300},{id:'c',name:'Item 1',savedAt:200}],pdfs:[{id:'p.pdf',name:'Zed',updated:50}]},null);
  assert.deepEqual(Core.sortItems(items,'date-desc').map(i=>i.name),['Item 2','Item 1','Item 10','Zed']);
  assert.deepEqual(Core.sortItems(items,'date-asc').map(i=>i.name),['Zed','Item 10','Item 1','Item 2']);
  assert.deepEqual(Core.sortItems(items,'name-asc').map(i=>i.name),['Item 1','Item 2','Item 10','Zed'],'2 comes before 10');
  assert.deepEqual(Core.sortItems(items,'name-desc').map(i=>i.name),['Zed','Item 10','Item 2','Item 1']);
  assert.equal(Core.sortItems(items,'type').at(-1).name,'Zed','whiteboards first, then PDFs');
  const opened=Core.markOpened(Core.emptyPrefs(),'p-p',1000);
  assert.equal(Core.sortItems(Core.buildItems({boards:[{id:'a',name:'A',savedAt:100}],pdfs:[{id:'p.pdf',name:'P',updated:50}]},opened),'opened')[0].name,'P');
});

test('Recent is the last 6 files opened or saved, never the sent copies',()=>{
  let prefs=Core.emptyPrefs();
  const raw=lots(40);
  const items=Core.buildItems(raw,prefs);
  const top=Core.recent(items,6);
  assert.equal(top.length,6);
  assert.ok(top.every(i=>i.source!=='sent'));
  // opening an old file brings it to the front
  prefs=Core.markOpened(prefs,'p-pdf-39',now+5000);
  const again=Core.recent(Core.buildItems(raw,prefs),6);
  assert.equal(again[0].key,'p-pdf-39');
  assert.equal(again.length,6);
});

test('opened times are limited to the newest 60 so the settings file stays small',()=>{
  let prefs=Core.emptyPrefs();
  for(let i=0;i<100;i+=1)prefs=Core.markOpened(prefs,'k'+i,1000+i);
  assert.equal(Object.keys(prefs.opened).length,60);
  assert.ok(prefs.opened.k99&&!prefs.opened.k0);
});

test('paging shows 60 at a time and says how many are left',()=>{
  const items=Core.buildItems(lots(300),null);
  const first=Core.page(items,1);
  assert.equal(first.shown.length,60);assert.equal(first.more,items.length-60);
  const last=Core.page(items,Math.ceil(items.length/60));
  assert.equal(last.more,0);assert.equal(last.shown.length,items.length);
});

test('settings are cleaned when read: bad folders, keys and folders that are gone are dropped',()=>{
  const clean=Core.cleanPrefs({version:1,folders:[{id:'a',name:'Good'},{id:'a',name:'Dup id'},{id:'b c',name:'Bad id'},{id:'d',name:'good'},{id:'e',name:'<b>x</b>'}],place:{'p-1':'a','p-2':'zzz','bad key':'a'},starred:{'p-1':true,'p-3':false},opened:{'p-1':5,'p-9':'x'}});
  assert.deepEqual(clean.folders.map(f=>f.id),['a','e']);
  assert.ok(!/[<>]/.test(clean.folders[1].name),'markup characters are removed');
  assert.deepEqual(clean.place,{'p-1':'a'});
  assert.deepEqual(clean.starred,{'p-1':true});
  assert.deepEqual(clean.opened,{'p-1':5});
  assert.deepEqual(Core.cleanPrefs(null),Core.emptyPrefs());
  assert.deepEqual(Core.cleanPrefs({version:2}),Core.emptyPrefs());
});

test('prune drops settings of files that are gone',()=>{
  let prefs=Core.addFolder(Core.emptyPrefs(),'F','f').prefs;
  prefs=Core.moveItems(prefs,['b-a','b-gone'],'f').prefs;prefs=Core.setStar(prefs,'b-gone',true).prefs;prefs=Core.markOpened(prefs,'b-gone',9);
  const items=Core.buildItems({boards:[{id:'a',name:'A',savedAt:1}]},prefs);
  const pruned=Core.prune(prefs,items);
  assert.deepEqual(Object.keys(pruned.place),['b-a']);assert.deepEqual(pruned.starred,{});assert.deepEqual(pruned.opened,{});
});

test('the explorer wiring: one list, Open button only, ⋯ menu, drag and drop, Sent to this class folder, no old pop-up',()=>{
  const ui=read('class-pointer-prototype/teacher-files.js'),html=read('class-pointer-prototype/classroom.html'),saved=read('class-pointer-prototype/saved-work.js');
  assert.match(html,/teacher-files-core\.js\?v=[\w-]+"><\/script><script defer src="teacher-files\.js/);
  // each file has just Open on its face; the rest is in the menu
  for(const text of ['Rename','Move to folder…','Send to class…','Delete','Stop sharing'])assert.ok(ui.includes("text:'"+text+"'"),text);
  assert.match(ui,/Add answer boxes…/);
  assert.match(ui,/addEventListener\('contextmenu'/,'right-click opens the same menu');
  assert.match(ui,/<\/script>|Upload PDF/);assert.match(ui,/dataTransfer\?\.files/,'PDFs can be dropped in');
  assert.match(ui,/'📤 Sent to this class'/);
  assert.match(ui,/Never sends|never sends/i);
  // opening never calls the send functions
  const openFn=ui.slice(ui.indexOf('async function openItem'),ui.indexOf('async function renameItem'));
  assert.ok(!/send|worksheets\.send|doSend/i.test(openFn.replace(/openFile/g,'')),'openItem does not send anything');
  // the lesson toolbar's My files opens the explorer
  assert.match(saved,/window\.FTTTeacherFiles\.open\(/);
  assert.match(saved,/openLegacy\(opts\)/);
});

test('cards: the name scales with the card and wraps to two lines, the whole card shows the full name, the info line is an icon plus pages and a short date',()=>{
  const ui=read('class-pointer-prototype/teacher-files.js');
  assert.match(ui,/\.tf-name\{font-size:clamp\(11px,7\.2cqw,16px\)[^}]*-webkit-line-clamp:2/,'name font scales with the card, two lines before a cut');
  assert.match(ui,/\.tf-card\{container-type:inline-size\}/);
  assert.match(ui,/node\.title=item\.name/,'hover shows the full name');
  assert.match(ui,/\.tf-list \.tf-name\{[^}]*-webkit-line-clamp:unset/,'list view shows the whole name');
  assert.doesNotMatch(ui,/parts=\[Core\.typeLabel\(item\.kind\)\]/,'the type word is not in the info line');
  assert.match(ui,/shortDay\(item\.time\)/);
  assert.match(ui,/parts\.push\(item\.pages\+' pages'\)/);
});

test('old boards named after the page are recognised; real names are never touched',()=>{
  for(const name of ['Pointer Classroom · Nov 29','pointer classroom','⚠ Whiteboard still on – Pointer Classroom','Whiteboard still on','Class Pointer · Dec 1','Classroom - Nov 3'])assert.ok(Core.isDefaultBoardName(name),name);
  for(const name of ['Parshas Vayera · Nov 29','Whiteboard · Nov 29','Classroom rules','Pointer practice','',null])assert.ok(!Core.isDefaultBoardName(name),String(name));
});

test('polish: top bar My files button, thumbnails fill the card, old boards renamed from their content',()=>{
  const dash=read('class-pointer-prototype/teacher-dashboard.js'),ui=read('class-pointer-prototype/teacher-files.js'),css=read('class-pointer-prototype/teacher-dashboard.css');
  assert.match(dash,/myFilesBtn\.id='cpMyFilesBtn'/);assert.match(dash,/topbar\.append\(myFilesBtn,shareScreenBtn,studentsWrap\)/);
  assert.match(ui,/\.tf-thumb img\{[^}]*object-fit:cover/);assert.match(css,/\.cp-recent-card \.tf-thumb img\{[^}]*object-fit:cover/);
  assert.match(ui,/Core\.isDefaultBoardName\(file\.name\)/);assert.match(ui,/SWC\.contentTitle\(board\)/);assert.match(ui,/store\.rename\(file,name\)/);
});
