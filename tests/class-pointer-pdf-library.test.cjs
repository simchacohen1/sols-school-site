'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const base=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(base,'class-pointer-prototype/pdf-library.js'),'utf8');

function harness({teacher=true,authorized=true,uid='teacherA',dockAvailable=false,fetchFails=false,blobFails=false,promptName=null,uploadFails=false,savedLayout=null}={}){
  const elements={};
  class E{
    constructor(tag='div'){this.tag=tag;this.children=[];this.textContent='';this.style={};this.disabled=false;}
    after(value){this.afterElement=value;}
    focus(){}
    remove(){this.removed=true;}
    append(...xs){this.children.push(...xs)}
    replaceChildren(...xs){this.children=[...xs]}
    addEventListener(type,handler){this.listeners??={};this.listeners[type]=handler}
    click(){this.listeners?.click?.();this.onclick?.()}
    setAttribute(name,value){this[name]=value}
    closest(){return this.closestElement||null}
    querySelectorAll(){return []}
    showModal(){this.open=true}
    close(){this.open=false}
    querySelector(q){return elements[q]||(elements[q]=new E('button'))}
  }
  const openPdf=new E('button'),panel=new E('section'),body=new E('body'),head=new E('head');
  const dock=new E('div'),presentMenu=new E('div'),presentWrap=new E('div'),showPdf=new E('button'),presentToggle=new E('button');
  showPdf.textContent='Show a PDF';presentMenu.closestElement=presentWrap;presentMenu.querySelectorAll=()=>[showPdf];
  dock.querySelector=q=>q==='#tbShareMenu'?presentMenu:null;
  presentWrap.querySelector=q=>q==='[data-menu="tbShareMenu"]'?presentToggle:null;
  let listed=0,fetches=[],loaded=[],page=[],uploads=[],updates=[],layouts=[],layout={spread:false,rtl:true,shift:false};
  const pdf={name:'Private worksheet.pdf',bucket:'test-bucket',fullPath:'pointerPdfLibrary/teacherA/abc.pdf',
    getDownloadURL(){throw Error('Public download token must never be requested')},
    async getMetadata(){return {name:'abc.pdf',updated:'2026-10-15',customMetadata:{displayName:'Private worksheet',lastPage:'4',...(savedLayout?{layout:JSON.stringify(savedLayout)}:{})}}},
    async updateMetadata(metadata){updates.push(metadata);return {}},
    async delete(){return {}}
  };
  const storage={ref(p){return {
    async listAll(){listed++;return {items:[pdf]}},
    child(id){return {...pdf,name:id,put(file,metadata){uploads.push({file,metadata});return {on(event,next,reject,resolve){
      assert.equal(event,'state_changed');
      next({bytesTransferred:Math.floor(file.size/2),totalBytes:file.size});
      if(uploadFails){reject(Error('Upload failed'));return}
      next({bytesTransferred:file.size,totalBytes:file.size});resolve();
    }}}}}
  }}};
  const auth={currentUser:{uid,async getIdToken(){return 'signed-in-ID-token'}}};
  const w={ClassPointerBridge:{isTeacher:teacher},ClassPointerDashboard:{ready:authorized?Promise.resolve({user:{uid}}):Promise.reject(Error('Teacher class access denied'))},
    firebase:{auth:()=>auth,storage:()=>storage},
    ClassPointerPdf:{async openFile(file){loaded.push(file);return true},goToPage(i){page.push(i);w.PointerPdfLibrary.onPageChanged(i+1)},currentPage(){return 3},getLayout(){return {...layout}},
      // Like the real viewer: a layout change keeps the place (page 1 on a fresh open) and reports it.
      setLayout(next){layout={...layout,...next};layouts.push(next);w.PointerPdfLibrary.onPageChanged(1);w.PointerPdfLibrary.onLayoutChanged()}}};
  const doc={getElementById:(id)=>id==='teacherPanel'?panel:id==='openPdf'?openPdf:id==='teacherDock'&&dockAvailable?dock:null,
    querySelector:()=>null,dispatchEvent(){return true},createElement:(tag)=>new E(tag),createTextNode:text=>({textContent:text}),body,head};
  const context={window:w,document:doc,CustomEvent:class{constructor(type,init){this.type=type;this.detail=init?.detail}},location:{href:'https://site.example/class-pointer-prototype/classroom.html?dashboard='+ (teacher?'teacher':'student')+'&class=et'},
    URL,File,Blob,crypto:{randomUUID(){return 'test-id'}},prompt:()=>promptName,confirm:()=>true,clearTimeout,setTimeout,
    fetch:async(url,opts)=>{fetches.push({url,opts});if(fetchFails)throw Error('Failed to fetch');return {ok:true,status:200,headers:{get:()=>String(100)},blob:async()=>{if(blobFails)throw TypeError('Failed to fetch');return new Blob(['%PDF-1.7\n'])}}}};
  vm.runInNewContext(source,context);
  return {w,doc,openPdf,dock,presentMenu,presentWrap,showPdf,presentToggle,elements,get listed(){return listed},get fetches(){return fetches},uploads,loaded,page,updates,layouts};
}

test('student page does not initialize the private library',()=>{
  const h=harness({teacher:false});
  assert.equal(h.openPdf.afterElement,undefined);
  assert.equal(h.w.PointerPdfLibrary,undefined);
});
const settle=()=>new Promise(setImmediate);
const toastText=h=>h.doc.body.children.filter(node=>node.className==='pointer-library-toast').at(-1)?.textContent||'';
test('My files button is visible in teaching dock and Present menu; there is no PDF Library window',async()=>{
  const h=harness({dockAvailable:true});
  const trigger=h.presentWrap.afterElement;
  assert.equal(trigger.id,'pointerPdfLibrary');
  assert.equal(trigger.textContent,'📂 My files');
  assert.ok(trigger.className.includes('tb-btn'));
  assert.equal(h.openPdf.afterElement,undefined,'do not insert under hidden session controls');
  const presentOption=h.showPdf.afterElement;
  assert.equal(presentOption.textContent,'📂 My files');
  const opened=[];
  h.w.FTTTeacherFiles={open:options=>{opened.push(options)}};
  h.presentMenu.hidden=false;
  presentOption.click();
  assert.equal(h.presentMenu.hidden,true);
  assert.equal(opened.length,1,'the menu item opens the My files explorer');
  assert.doesNotMatch(source,/My PDF Library|pointerLibraryItems|pointerPdfLibraryDialog/,'the pop-up is gone');
});
test('unauthorized teacher URL cannot list stored PDFs',async()=>{
  const h=harness({authorized:false});
  await assert.rejects(h.w.PointerPdfLibrary.list(),/Teacher class access denied/);
  assert.equal(h.listed,0);
});
test('authorized teacher lists and reopens using Firebase ID token, never a public URL',async()=>{
  const h=harness();
  const files=await h.w.PointerPdfLibrary.list();
  assert.equal(h.listed,1);
  assert.equal(files[0].name,'Private worksheet');
  assert.equal(await h.w.PointerPdfLibrary.openById(files[0].id),true);
  assert.equal(h.fetches.length,1);
  assert.equal(h.fetches[0].opts.headers.Authorization,'Firebase signed-in-ID-token');
  assert.ok(!h.fetches[0].url.includes('token='));
  assert.match(h.fetches[0].url,/pointerPdfLibrary%2FteacherA%2Fabc.pdf/);
  assert.equal(h.loaded.length,1);
  assert.equal(h.page[0],3);
});
test('opening a saved PDF never sends it to students',async()=>{
  const h=harness(),sent=[];
  h.w.FTTSavedWork={worksheets:{send:async(...args)=>{sent.push(args);return{name:'x'}}}};
  await h.w.PointerPdfLibrary.openById('abc.pdf');
  assert.equal(sent.length,0);
});
test('PDF saved in two-page layout reopens on its saved page, not page 1',async()=>{
  const h=harness({savedLayout:{spread:true,rtl:true,shift:true}});
  await h.w.PointerPdfLibrary.openById('abc.pdf');
  assert.equal(h.layouts.length,1,'saved two-page layout is put back');
  assert.deepEqual(h.page,[3],'resumes on saved page 4');
  h.w.PointerPdfLibrary.onClosed();
  await settle();
  assert.equal(h.updates.at(-1).customMetadata.lastPage,'4','opening must not save page 1 over the real page');
});
test('PDF saved in one-page layout drops a two-page layout left by the previous PDF',async()=>{
  const h=harness({savedLayout:{spread:false,rtl:true,shift:false}});
  h.w.ClassPointerPdf.setLayout({spread:true,shift:true});h.layouts.length=0;
  await h.w.PointerPdfLibrary.openById('abc.pdf');
  assert.equal(h.layouts.length,1);
  assert.equal(h.w.ClassPointerPdf.getLayout().spread,false);
  assert.deepEqual(h.page,[3]);
  h.w.PointerPdfLibrary.onClosed();
});
test('closing the PDF right after turning a page still saves that page',async()=>{
  const h=harness();
  await h.w.PointerPdfLibrary.openById('abc.pdf');
  h.w.PointerPdfLibrary.onPageChanged(9);
  h.w.PointerPdfLibrary.onClosed();
  await settle();
  assert.equal(h.updates.length,1);
  assert.equal(h.updates[0].customMetadata.lastPage,'9');
  assert.equal(h.updates[0].customMetadata.displayName,'Private worksheet');
});
test('private-download request failures give a retryable network message and leave saved file untouched',async()=>{
  const h=harness({fetchFails:true});
  await assert.rejects(h.w.PointerPdfLibrary.openById('abc.pdf'),/Check your connection and try again.*has not been deleted/);
  assert.equal(h.loaded.length,0);
});
test('interrupted PDF response body gives a safe retry message and preserves saved PDF and page metadata',async()=>{
  const h=harness({blobFails:true});
  await assert.rejects(h.w.PointerPdfLibrary.openById('abc.pdf'),/download was interrupted.*has not been deleted/);
  assert.equal(h.loaded.length,0);
  assert.equal(h.updates.length,0,'a failed download must not modify last-page metadata');
});
test('rename keeps the other details of the saved file',async()=>{
  const h=harness();
  await h.w.PointerPdfLibrary.rename('abc.pdf','  New name  ');
  assert.equal(h.updates.at(-1).customMetadata.displayName,'New name');
  assert.equal(h.updates.at(-1).customMetadata.lastPage,'4');
  await h.w.PointerPdfLibrary.remove('abc.pdf');
});

test('private PDF CORS example only allows known site origins and GET',()=>{
  const cors=JSON.parse(fs.readFileSync(path.join(base,'security/pointer-pdf-library-cors.example.json'),'utf8'));
  assert.equal(cors.length,1);
  assert.deepEqual(cors[0].method,['GET']);
  assert.ok(cors[0].origin.includes('https://sols.tools'));
  assert.ok(!cors[0].origin.includes('*'));
  assert.ok(cors[0].maxAgeSeconds<=3600);
});

test('500 MB library accepts a 263 MB PDF and reports upload progress',async()=>{
  const h=harness();
  const size=263*1024*1024;
  h.w.PointerPdfLibrary.onOpened({name:'Children Chumash Vayeira.pdf',size});
  await h.w.PointerPdfLibrary.saveCurrent();
  assert.equal(h.uploads.length,1);
  assert.equal(h.uploads[0].file.size,size);
  assert.equal(h.uploads[0].metadata.contentType,'application/pdf');
  assert.match(toastText(h),/Saved to My files as "Children Chumash Vayeira"/);
});
test('upload() reports percent progress and never opens or sends the PDF',async()=>{
  const h=harness(),seen=[];
  const id=await h.w.PointerPdfLibrary.upload({name:'Sheet.pdf',type:'application/pdf',size:1000},percent=>seen.push(percent));
  assert.match(id,/\.pdf$/);
  assert.deepEqual(seen,[50,100]);
  assert.deepEqual(h.loaded,[],'uploading does not show the PDF');
  await assert.rejects(h.w.PointerPdfLibrary.upload({name:'notes.txt',type:'text/plain',size:5}),/not a PDF/);
});
test('oversized PDF is refused and cannot start an upload',async()=>{
  const h=harness();
  h.w.PointerPdfLibrary.onOpened({name:'Giant.pdf',size:500*1024*1024+1});
  await h.w.PointerPdfLibrary.saveCurrent();
  assert.equal(h.uploads.length,0);
  assert.match(toastText(h),/500 MB/);
});
test('failed upload does not display success',async()=>{
  const h=harness({uploadFails:true});
  h.w.PointerPdfLibrary.onOpened({name:'Worksheet.pdf',size:10*1024*1024});
  await h.w.PointerPdfLibrary.saveCurrent();
  assert.equal(h.uploads.length,1);
  assert.match(toastText(h),/Upload failed/);
  assert.doesNotMatch(toastText(h),/Saved to My files/);
});

test('Storage rules are an unmerged fragment; unrelated production Storage is not overwritten',()=>{
  const config=JSON.parse(fs.readFileSync(path.join(base,'firebase.json'),'utf8'));
  assert.equal(config.storage,undefined);
  assert.equal(fs.existsSync(path.join(base,'storage.rules')),false);
  const fragment=fs.readFileSync(path.join(base,'security/pointer-pdf-library.rules.example'),'utf8');
  assert.match(fragment,/request.auth.uid == teacherUid/);
  assert.match(fragment,/request.resource.size <= 500 \* 1024 \* 1024/);
  assert.match(fragment,/allow get, list, delete/);
  assert.ok(!/getDownloadURL\s*\(/.test(source));
});


test('proposed merged Storage rules preserve user-confirmed existing paths and narrow the PDF path',()=>{
  const candidate=fs.readFileSync(path.join(base,'security/pointer-pdf-library-merged-storage.rules'),'utf8');
  for(const route of [
    '/posukPractice/{studentId}/{fileName}',
    '/classGallery/{postId}/{fileName}',
    '/shorashim-recordings/{studentId}/{date}/{fileName}'
  ]){
    const at=candidate.indexOf('match '+route);
    assert.ok(at>=0,route+' is missing');
    assert.match(candidate.slice(at,candidate.indexOf('\n    }',at)+6),/allow read, write: if true;/);
  }
  const at=candidate.indexOf('match /pointerPdfLibrary/{teacherUid}/{fileId}');
  assert.ok(at>=0,'Private PDF path is missing');
  const pdf=candidate.slice(at);
  assert.match(pdf,/allow get, list, delete: if request.auth != null\s*&& request.auth.uid == teacherUid;/);
  assert.match(pdf,/allow create: if request.auth != null\s*&& request.auth.uid == teacherUid/);
  assert.match(pdf,/allow update: if request.auth != null\s*&& request.auth.uid == teacherUid/);
  assert.match(pdf,/request.resource.size <= 500 \* 1024 \* 1024/);
  assert.match(pdf,/request.resource.contentType == 'application\/pdf'/);
  assert.match(pdf,/resource.md5Hash == request.resource.md5Hash/);
  assert.ok(!pdf.includes('if true'),'New private PDF rule must never allow public access');
  assert.equal((candidate.match(/match \/pointerPdfLibrary/g)||[]).length,1);
  assert.ok(!candidate.includes('{allPaths=**}'),'No public recursive wildcard should cover saved PDFs');
});

test('one click on the PDF view saves the open PDF; the start screen opens My files',()=>{
  const lib=source,mode=fs.readFileSync(path.join(base,'class-pointer-prototype/pdf-mode.js'),'utf8');
  assert.match(mode,/button\('💾 Save to my library'/);
  assert.match(mode,/window\.PointerPdfLibrary\?\.saveCurrent\?\.\(\)/);
  assert.match(mode,/pointer-pdf-library-state/);
  assert.match(lib,/window\.ClassPointerPdf\.openFile\(file\)\)await saveCurrentPdf\(\)/,'choosing a PDF opens it and saves it');
  assert.doesNotMatch(lib,/prompt\('Save as:'/,'nothing to type when saving');
  const dash=fs.readFileSync(path.join(base,'class-pointer-prototype/teacher-dashboard.js'),'utf8');
  assert.doesNotMatch(dash,/syncLibrary|Open my PDF library|Capture a still picture/,'the start screen has no leftover calls');
  assert.match(dash,/\['pointerPdfLibrary','files'[^\]]*'My files'/,'the sixth card is My files');
  assert.match(dash,/window\.PointerPdfLibrary\.chooseAndOpen\(\)/,'the PDF card chooses a PDF from the computer');
});

test('Send to class asks first, then sends a saved PDF without presenting or downloading it',async()=>{
  const h=harness(),sent=[];
  h.w.FTTSavedWork={worksheets:{list:async()=>[],send:async(...args)=>{sent.push(args);return {name:'Private worksheet'}}}};
  const pending=h.w.PointerPdfLibrary.send('abc.pdf','Private worksheet');
  await settle();
  assert.equal(sent.length,0,'the existing send confirmation comes first');
  const confirmBox=h.doc.body.children.at(-1);
  const subject=confirmBox.children[3];subject.value='Chumash';
  const important=confirmBox.children[5].children[0];important.checked=true;
  confirmBox.children.at(-1).children[0].onclick();
  assert.equal(await pending,true);
  assert.equal(sent.length,1);
  assert.equal(sent[0][0],'abc.pdf');
  assert.equal(sent[0][1],'Private worksheet');
  assert.equal(sent[0][2].subject,'Chumash');assert.equal(sent[0][2].important,true);
  assert.deepEqual(h.loaded,[]);assert.deepEqual(h.fetches,[]);
});
test('Cancel in the send question sends nothing',async()=>{
  const h=harness(),sent=[];
  h.w.FTTSavedWork={worksheets:{send:async(...args)=>{sent.push(args);return {name:'x'}}}};
  const pending=h.w.PointerPdfLibrary.send('abc.pdf','x');
  await settle();
  h.doc.body.children.at(-1).children.at(-1).children[1].onclick();
  assert.equal(await pending,false);
  assert.equal(sent.length,0);
});
