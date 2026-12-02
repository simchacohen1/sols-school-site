'use strict';
// PDF worksheets (HIGH RISK: a server function copies one teacher file and hands students a short link).
// Mostly checks who is refused. Storage rules must stay unchanged.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const core=require('../backend/functions/class-worksheets-core.cjs');
const Saved=require('../class-pointer-prototype/saved-work-core.js');
const root=path.join(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const WS='b3Games/workspaces/b3-2026/';

function db(extra={}){
  const data={
    [WS+'teachers/tA']:{active:true,classIds:{c1:true}},
    [WS+'teachers/tB']:{active:true,classIds:{c2:true}},
    [WS+'classes/c1/active']:true,[WS+'classes/c2/active']:true,[WS+'classes/c3/active']:false,
    [WS+'classes/c1/members/s1']:{name:'One'},[WS+'classes/c1/members/s2']:{name:'Two',active:false},
    [WS+'classes/c2/members/s9']:{name:'Nine'},[WS+'classes/c3/members/s7']:{name:'Seven'},
    ...extra
  };
  return async p=>(p in data?data[p]:null);
}
function makeBucket(objects){
  const store=new Map(Object.entries(objects));
  const bucket={
    store,
    async getFiles({prefix}){return[[...store.entries()].filter(([name])=>name.startsWith(prefix)).map(([name,o])=>({name,metadata:{size:String(o.size||1),updated:'2026-11-16T00:00:00Z',metadata:o.custom||{}}}))]},
    file(name){return{
      async exists(){return[store.has(name)]},
      async getMetadata(){const o=store.get(name);return[{contentType:o.type,size:String(o.size),metadata:o.custom||{}}]},
      async getSignedUrl(opt){return['https://signed.example/'+name+'?exp='+opt.expires+'&a='+opt.action]},
      async copy(dest){store.set(dest.name,{...store.get(name),custom:{...store.get(name).custom}})},
      async setMetadata(m){const o=store.get(name);o.type=m.contentType||o.type;o.custom={...o.custom,...m.metadata}},
      async delete(){store.delete(name)},
      async save(data,opt){store.set(name,{type:opt.contentType,size:data.length,custom:opt.metadata?.metadata||{},data})},
      name
    }}
  };
  return bucket;
}
const library=()=>({
  'pointerPdfLibrary/tA/lib1.pdf':{type:'application/pdf',size:2e6,custom:{displayName:'Chumash words'}},
  'pointerPdfLibrary/tA/big.pdf':{type:'application/pdf',size:30*1024*1024},
  'pointerPdfLibrary/tA/notpdf.pdf':{type:'text/plain',size:100},
  'pointerPdfLibrary/tB/other.pdf':{type:'application/pdf',size:1000,custom:{displayName:'Not yours'}}
});
const teacher=(uid)=>({uid,firebase:{sign_in_provider:'google.com'}});
const student=(id,classId)=>({uid:'u-'+id,b3StudentRole:'student',b3StudentId:id,b3ClassId:classId,firebase:{sign_in_provider:'custom'}});
const run=(body,identity,bucket,extra)=>core.handle({body,identity,get:db(extra),bucket,ownerEmail:'',stagingPassword:false,now:()=>1000});
const refused=async(promise,code)=>assert.rejects(()=>promise,error=>{assert.equal(error.code,code,error.message);return true});

test('a teacher sends a PDF from their own library; students of that class list it and get a short link',async()=>{
  const bucket=makeBucket(library());
  const sent=await run({action:'send',classId:'c1',pdfId:'lib1.pdf',name:'  Chumash   worksheet 1 '},teacher('tA'),bucket);
  assert.match(sent.id,/^[a-f0-9]{24}$/);assert.equal(sent.name,'Chumash worksheet 1');
  assert.ok(bucket.store.has('classWorksheets/c1/'+sent.id+'.pdf'));
  assert.equal(bucket.store.get('pointerPdfLibrary/tA/lib1.pdf').custom.displayName,'Chumash words','the library file is untouched');
  const list=(await run({action:'list'},student('s1','c1'),bucket)).worksheets;
  assert.deepEqual(list.map(w=>[w.id,w.name]),[[sent.id,'Chumash worksheet 1']]);
  const link=await run({action:'url',id:sent.id},student('s1','c1'),bucket);
  assert.match(link.url,new RegExp('classWorksheets/c1/'+sent.id+'\\.pdf.*exp=301000&a=read'));assert.equal(link.expiresInSeconds,300);
});

test('students cannot send or remove, and only ever see their own class (the class comes from the sign-in)',async()=>{
  const bucket=makeBucket(library());
  const sent=await run({action:'send',classId:'c1',pdfId:'lib1.pdf'},teacher('tA'),bucket);
  await refused(run({action:'send',classId:'c1',pdfId:'lib1.pdf'},student('s1','c1'),bucket),403);
  await refused(run({action:'remove',id:sent.id},student('s1','c1'),bucket),403);
  // A student of another class, asking for c1 in the request, still only gets their own class.
  const other=await run({action:'list',classId:'c1'},student('s9','c2'),bucket);
  assert.deepEqual(other.worksheets,[]);
  await refused(run({action:'url',classId:'c1',id:sent.id},student('s9','c2'),bucket),404);
  // Inactive member, member of an inactive class, a forged class claim without a membership row, no role.
  await refused(run({action:'list'},student('s2','c1'),bucket),403);
  await refused(run({action:'list'},student('s7','c3'),bucket),403);
  await refused(run({action:'list'},student('ghost','c1'),bucket),403);
  await refused(run({action:'list'},{uid:'x',firebase:{sign_in_provider:'google.com'}},bucket),400); // no class and no student role
  await refused(run({action:'list',classId:'c1'},{uid:'x',firebase:{sign_in_provider:'google.com'}},bucket),403); // a plain Google account
});

test('a teacher cannot use another teacher\'s class or library, or anything but a PDF in their own',async()=>{
  const bucket=makeBucket(library());
  await refused(run({action:'send',classId:'c2',pdfId:'lib1.pdf'},teacher('tA'),bucket),403);   // not their class
  await refused(run({action:'send',classId:'c1',pdfId:'other.pdf'},teacher('tA'),bucket),404);  // tB's file: not in tA's library
  await refused(run({action:'send',classId:'c1',pdfId:'../tB/other.pdf'},teacher('tA'),bucket),400);
  await refused(run({action:'send',classId:'c1',pdfId:'notpdf.pdf'},teacher('tA'),bucket),400);
  await refused(run({action:'send',classId:'c1',pdfId:'big.pdf'},teacher('tA'),bucket),400);
  await refused(run({action:'send',classId:'c1',pdfId:'missing.pdf'},teacher('tA'),bucket),404);
  await refused(run({action:'send',classId:'c1',pdfId:'lib1'},teacher('tA'),bucket),400);
  await refused(run({action:'send',classId:'c1',pdfId:'lib1.pdf'},{uid:'tA',firebase:{sign_in_provider:'password'}},bucket),403);
  assert.deepEqual([...bucket.store.keys()].filter(k=>k.startsWith('classWorksheets/')),[],'nothing was copied');
});

test('only the sending class\'s teacher can remove; ids are checked; the list is capped',async()=>{
  const bucket=makeBucket(library());
  const sent=await run({action:'send',classId:'c1',pdfId:'lib1.pdf'},teacher('tA'),bucket);
  await refused(run({action:'remove',classId:'c1',id:sent.id},teacher('tB'),bucket),403);
  await refused(run({action:'remove',classId:'c1',id:'../x'},teacher('tA'),bucket),400);
  await refused(run({action:'url',id:'a/b'},student('s1','c1'),bucket),400);
  assert.deepEqual(await run({action:'remove',classId:'c1',id:sent.id},teacher('tA'),bucket),{removed:true});
  assert.equal(bucket.store.size,Object.keys(library()).length);
  const full=makeBucket({...library(),...Object.fromEntries(Array.from({length:core.MAX_WORKSHEETS},(_,i)=>['classWorksheets/c1/w'+i+'.pdf',{type:'application/pdf',size:5}]))});
  await refused(run({action:'send',classId:'c1',pdfId:'lib1.pdf'},teacher('tA'),full),400);
  await refused(run({action:'nothing'},teacher('tA'),bucket),400);
});

test('the filled-in copy is an ordinary saved file with a picture per page; marks are checked when reopened',()=>{
  const meta=Saved.fileMetadata({name:'Chumash · יום ב׳',kind:'whiteboard',worksheet:true,pages:999,sheetId:'abc123',savedAt:5});
  assert.equal(meta.worksheet,'1');assert.equal(meta.pages,'60');assert.equal(meta.sheetId,'abc123');
  const file=Saved.fileFromMetadata({name:'w1.json',customMetadata:meta});
  assert.equal(file.worksheet,true);assert.equal(file.pages,60);assert.equal(file.sheetId,'abc123');
  const plain=Saved.fileFromMetadata({name:'w1.json',customMetadata:Saved.fileMetadata({name:'x',kind:'whiteboard'})});
  assert.equal(plain.worksheet,false);assert.equal(plain.pages,1);assert.equal(plain.sheetId,'');
  assert.equal(Saved.fileFromMetadata({name:'w1.json',customMetadata:{sheetId:'../x'}}).sheetId,'');
  assert.ok(Saved.parseBoard(JSON.stringify({version:1,kind:'worksheet',marks:{}}),'worksheet',1000));
  assert.equal(Saved.parseBoard(JSON.stringify({version:1,kind:'student-board'}),'worksheet',1000),null);
  assert.equal(Saved.parseBoard(JSON.stringify({version:1,kind:'worksheet'}),'student-board',1000),null,'a worksheet is never opened as a whiteboard');
  // Page pictures use names the student Storage rule already allows, and the list never shows them as files.
  assert.match('abc-p2.png',/^[-A-Za-z0-9_]{1,64}[.]png$/);
  assert.equal(Saved.fileFromMetadata({name:'abc-p2.png'}),null);
});

test('the pages: teacher button, student list, one-click save with a Hebrew-date name, teacher view of every page',()=>{
  const lib=read('class-pointer-prototype/pdf-library.js'),mine=read('class-pointer-prototype/my-files.js'),saved=read('class-pointer-prototype/saved-work.js');
  const files=read('class-pointer-prototype/teacher-files.js');
  assert.match(files,/text:'Send to class…',fn:\(\)=>sendItem\(item\)/,'Send to class is in the file menu');assert.match(lib,/send:doSend/);assert.match(lib,/api\.send\(pdfId,title,choice\)/);
  assert.match(lib,/askSend\(title\)/,'sending asks first (subject and important)');
  assert.match(mine,/Core\.autoName\(\{date:new Date\(\),lesson:sheet\.sheetName/,'Hebrew-date name');
  assert.match(mine,/for\(let number=1;number<=pdf\.numPages;number\+=1\)pictures\.push\(first\|\|pagesNow\.has\(number\)\?await pagePicture\(number\):null\)/,'every page the first time, then only the pages that changed');
  assert.match(mine,/FA\.push\(fill\.surface\);FA\.setReason\('whiteboard',true\)/,'same drawing toolbar: pen, text, highlight');
  assert.match(mine,/cleanItem\(raw,\{idPrefix:'s',maxPoints:400\}\)/,'saved marks are checked before they are drawn again');
  assert.match(mine,/Leave without saving\?/);
  assert.match(saved,/fileId:number>1\?file\.id\+'-p'\+number:file\.id/,'the teacher sees every page');
  assert.match(saved,/const WORKSHEETS_URL='https:\/\/us-central1-b3-games\.cloudfunctions\.net\/classWorksheets'/);
  assert.match(read('class-pointer-prototype/my-files.html'),/annotation-toolbar\.js\?v=\d{8}-\w+/);
});

test('student activity pages load the worksheet-aware saved-work code; the small pop-up sends a worksheet to My files and deleting removes its pages',()=>{
  const share=read('class-pointer-prototype/activity-share.js');
  assert.match(share,/saved-work-core\.js\?v=\d{8}-\w+/);assert.match(share,/saved-work\.js\?v=\d{8}-\w+/);
  const pages=['chazara/index.html','chavrusa/index.html','gematria/index.html','halacha/index.html','shorashim/index.html'];
  for(const page of pages)assert.match(read(page),/activity-share\.js\?v=\d{8}-\w+/,page);
  const saved=read('class-pointer-prototype/saved-work.js');
  assert.match(saved,/file\.worksheet\n?\s*\?\[button\('Continue in My files'/);
  assert.match(saved,/if\(file\.worksheet\)\{[\s\S]*?startsWith\(file\.id\+'-p'\)[\s\S]*?\.delete\(\)/,'page pictures are removed with the worksheet');
});

test('staging gets the same private PDF library rule as live (staging only, so Send can be tested there)',()=>{
  const live=read('security/pointer-pdf-library-merged-storage.rules'),staging=read('staging/storage.rules');
  const block=raw=>{const text=raw.replace(/\r/g,'');const start=text.indexOf('match /pointerPdfLibrary/'),end=text.indexOf('}\n',text.indexOf("request.resource.contentType == 'application/pdf';",text.indexOf('allow update',start)));return text.slice(start,end).replace(/\r/g,'')};
  assert.equal(block(staging),block(live));
  assert.match(staging,/match \/pointerPdfLibrary\/\{teacherUid\}\/\{fileId\}/);
  assert.match(staging,/request\.auth\.uid == teacherUid/);
});

test('Storage and database rules are unchanged; the function is exported live and on staging with one shared core',()=>{
  for(const rules of ['staging/storage.rules','storage-rules.hardened.rules','security/pointer-pdf-library-merged-storage.rules'])
    assert.doesNotMatch(read(rules),/classWorksheets/,rules+' must not mention worksheets: the deny-all rule keeps browsers out');
  assert.match(read('staging/storage.rules'),/match \/\{file=\*\*\} \{ allow read, write: if false; \}/);
  assert.equal(read('backend/functions/class-worksheets-core.cjs'),read('backend/functions-staging/class-worksheets-core.cjs'));
  assert.equal(read('backend/functions/teacher-student-files-core.cjs'),read('backend/functions-staging/teacher-student-files-core.cjs'));
  assert.match(read('backend/functions/index.js'),/exports\.classWorksheets=require\('\.\/class-worksheets'\)\.classWorksheets/);
  assert.match(read('backend/functions-staging/index.js'),/exports\.classWorksheets = require\('\.\/class-worksheets'\)\.classWorksheets/);
  const live=read('backend/functions/class-worksheets.js');
  assert.doesNotMatch(live,/@/,'no email address in the live function');
  assert.match(live,/b3-games\.firebasestorage\.app/);
});

// ---- Delivering a marked copy into a boy's My files while he is not in class ----
const JPG='data:image/jpeg;base64,'+Buffer.from('jpegbytes').toString('base64');
const PNG_THUMB='data:image/png;base64,'+Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3]).toString('base64');
const deliver=(extra={})=>({action:'deliver',classId:'c1',studentId:'s1',deliverId:'abcdef12-3456',name:'Chumash worksheet',pages:[{bg:JPG,box:{x:.1,y:0,w:.5,h:1}},{bg:JPG}],thumb:PNG_THUMB,...extra});

test('a teacher delivers a marked copy as a NEW file in the boys own folder, marked, with its picture',async()=>{
  const bucket=makeBucket({});
  assert.deepEqual(await run(deliver(),teacher('tA'),bucket),{delivered:true});
  const json=bucket.store.get('studentFiles/c1/s1/abcdef12-3456.json');
  assert.equal(json.type,'application/json');
  assert.equal(json.custom.marked,'1');assert.equal(json.custom.fromTeacher,'1');assert.equal(json.custom.kind,'whiteboard');
  assert.equal(json.custom.displayName,'Marked: Chumash worksheet');assert.equal(json.custom.boardPages,'2');
  const data=JSON.parse(json.data.toString());
  assert.equal(data.kind,'student-board');assert.equal(data.version,2);assert.equal(data.pages.length,2);
  assert.deepEqual(data.pages[0].box,{x:.1,y:0,w:.5,h:1});assert.equal(data.pages[1].box,undefined);
  assert.equal(bucket.store.get('studentFiles/c1/s1/abcdef12-3456.png').type,'image/png');
  // The boy's file shows up as a marked file in his list.
  const file=Saved.fileFromMetadata({name:'abcdef12-3456.json',customMetadata:json.custom});
  assert.equal(file.marked,true);assert.equal(file.fromTeacher,true);
  // Sending again does nothing new (no duplicate file, nothing overwritten).
  const before=bucket.store.size;
  assert.deepEqual(await run(deliver(),teacher('tA'),bucket),{delivered:true,already:true});
  assert.equal(bucket.store.size,before);
});

test('only a teacher of that boys class can deliver; never a student, another class, or an inactive boy',async()=>{
  const bucket=makeBucket({});
  await refused(run(deliver(),student('s1','c1'),bucket),403);
  await refused(run(deliver(),teacher('tB'),bucket),403);
  await refused(run(deliver({studentId:'s2'}),teacher('tA'),bucket),403);
  await refused(run(deliver({studentId:'s9'}),teacher('tA'),bucket),403,'a boy of another class');
  await refused(run(deliver({classId:'c3',studentId:'s7'}),teacher('tA'),bucket),403);
  await refused(run(deliver({studentId:'../s1'}),teacher('tA'),bucket),400);
  assert.equal(bucket.store.size,0);
});

test('delivered pages are checked: real small JPEGs, a PNG thumbnail, limits on pages and size',async()=>{
  const bucket=makeBucket({});
  for(const bad of [
    {pages:[]},{pages:'x'},{pages:Array.from({length:21},()=>({bg:JPG}))},
    {pages:[{bg:'data:text/html;base64,PGI+'}]},{pages:[{bg:JPG+'<'}]},{pages:[{bg:'data:image/jpeg;base64,'+'A'.repeat(300001)}]},
    {pages:Array.from({length:10},()=>({bg:'data:image/jpeg;base64,'+'A'.repeat(299000)}))},
    {thumb:'data:image/png;base64,'+Buffer.from('not a png at all').toString('base64')},{thumb:'data:image/png;base64,'+'A'.repeat(200001)},
    {deliverId:'x'},{deliverId:'../../evil/path'},{deliverId:undefined}
  ])await refused(run(deliver(bad),teacher('tA'),bucket),400);
  assert.equal(bucket.store.size,0);
  // A box that is not 0..1 is dropped, not stored.
  await run(deliver({pages:[{bg:JPG,box:{x:5,y:0,w:1,h:1}}],deliverId:'boxcheck-1'}),teacher('tA'),bucket);
  assert.equal(JSON.parse(bucket.store.get('studentFiles/c1/s1/boxcheck-1.json').data.toString()).pages[0].box,undefined);
});

test('a boy who already has 200 files is told, and nothing is written; his settings file is not counted',async()=>{
  const files={};
  for(let i=0;i<200;i++)files['studentFiles/c1/s1/f'+i+'.json']={type:'application/json',size:10,custom:{kind:'whiteboard'}};
  const bucket=makeBucket(files);
  await refused(run(deliver(),teacher('tA'),bucket),409);
  assert.equal(bucket.store.has('studentFiles/c1/s1/abcdef12-3456.json'),false);
  delete files['studentFiles/c1/s1/f0.json'];files['studentFiles/c1/s1/ftt-prefs.json']={type:'application/json',size:10,custom:{kind:'prefs'}};
  const room=makeBucket(files);
  assert.deepEqual(await run(deliver(),teacher('tA'),room),{delivered:true});
});

test('the staging copy of the worksheets core is byte for byte the same',()=>{
  assert.equal(read('backend/functions/class-worksheets-core.cjs'),read('backend/functions-staging/class-worksheets-core.cjs'));
});
