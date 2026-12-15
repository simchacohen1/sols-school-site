'use strict';
/* Private teacher-only PDF storage. Firebase Storage rules enforce ownership by auth UID.
   There is no "PDF Library" window any more: every PDF lives in the one My files explorer (teacher-files.js), which calls
   the functions exported at the bottom of this file. The start-screen buttons below open that explorer. */
(function(){
  const panel=document.getElementById('teacherPanel');
  // Never initialize the library on student pages, even though both panels exist in the HTML.
  if(!panel||new URL(location.href).searchParams.get('dashboard')!=='teacher'||!window.ClassPointerBridge?.isTeacher)return;
  const openFiles=options=>{if(window.FTTTeacherFiles?.open)return window.FTTTeacherFiles.open(options);toast('My files is not ready yet. Refresh the page and try again.')};
  // The old trigger id stays (other scripts click it); it now opens My files.
  const trigger=document.createElement('button');trigger.id='pointerPdfLibrary';trigger.type='button';trigger.textContent='📂 My files';trigger.title='Your saved whiteboards, PDFs and worksheets';
  // The redesigned teacher workspace hides old .session-controls buttons. Put
  // this action in the visible teaching dock, beside Present, including fullscreen.
  const worksheetTrigger=document.createElement('button');worksheetTrigger.id='pointerWorksheet';worksheetTrigger.type='button';worksheetTrigger.textContent='📝 Fill-in worksheet';
  worksheetTrigger.title='Put answer boxes on a PDF (typed answer, checkbox, drawing area) and send it to the class';
  worksheetTrigger.addEventListener('click',()=>window.PointerPdfLibrary?.openWorksheets());
  const dock=document.getElementById('teacherDock');
  const presentMenu=dock?.querySelector('#tbShareMenu');
  const presentWrap=presentMenu?.closest('.tb-menu-wrap');
  if(presentWrap){
    trigger.className='tb-btn pointer-pdf-library-trigger';
    presentWrap.after(trigger);
    const menuItem=document.createElement('button');menuItem.type='button';menuItem.textContent='📂 My files';
    menuItem.addEventListener('click',()=>{
      presentMenu.hidden=true;
      presentWrap.querySelector('[data-menu="tbShareMenu"]')?.setAttribute('aria-expanded','false');
      trigger.click();
    });
    const showPdf=Array.from(presentMenu.querySelectorAll('button')).find(btn=>btn.textContent?.trim()==='Show a PDF');
    if(showPdf)showPdf.after(menuItem);else presentMenu.append(menuItem);
    // Fill-in worksheets: put answer boxes on a PDF and send it to the class (worksheet-editor.js).
    worksheetTrigger.className='tb-btn pointer-pdf-library-trigger';
    trigger.after(worksheetTrigger);
  }else{
    // Fallback stays visible even if the toolbar fails to initialize.
    const oldControls=panel.querySelector('.session-controls');
    if(oldControls)oldControls.after(trigger);else panel.prepend(trigger);
    trigger.after(worksheetTrigger);
  }
  const MAX_PDF_BYTES=500*1024*1024;
  // The little window that asks before a worksheet is sent: an optional subject (so each student's copy is marked with it) and
  // "Mark as important" (every student's copy arrives starred; they can unstar it). Resolves {subject,important}, or null.
  // many: the number of files when several go together (title then says what they are, without quotes).
  function askSend(title,many){
    return new Promise(async resolve=>{
      const box=document.createElement('dialog');box.className='pointer-library-dialog';box.id='pointerSendDialog';
      box.style.cssText='width:min(480px,94vw);border:1px solid #c9d4e4;border-radius:16px;padding:18px;box-shadow:0 15px 60px #10223a66;color:#172d49;background:#fff;font:16px system-ui,sans-serif';
      let finished=false;const done=value=>{if(finished)return;finished=true;try{box.close()}catch(_){}box.remove();resolve(value)};
      const head=document.createElement('h2');head.textContent='Send to the class?';
      const intro=document.createElement('p');intro.textContent=(many?'Send these '+many+' files to every student in this class.':'Send "'+title+'" to every student in this class.')+' Each student gets their own copy to fill in (write, type, highlight) and saves it in their My files. You can see their copies in My files, then Student files.';
      const subjectLabel=document.createElement('label');subjectLabel.style.cssText='display:block;margin:12px 0 4px;font-weight:700';subjectLabel.textContent='Subject (optional, for example Chumash)';
      const subject=document.createElement('input');subject.type='text';subject.maxLength=40;subject.style.cssText='width:100%;box-sizing:border-box;min-height:40px;padding:6px 10px;border:1px solid #9fb0c9;border-radius:10px;font:16px system-ui,sans-serif';
      const list=document.createElement('datalist');list.id='pointerSendSubjects';subject.setAttribute('list',list.id);
      const ideas=new Set(['Chumash','Mishnayos','Gemara','Navi','Halacha','Dikduk','Tefillah']);
      try{const files=await window.FTTSavedWork?.store?.list?.();for(const name of window.FTTSavedWorkCore?.subjectsOf?.(files||[])||[])ideas.add(name)}catch(_){}
      for(const name of ideas){const option=document.createElement('option');option.value=name;list.append(option)}
      const tickLabel=document.createElement('label');tickLabel.style.cssText='display:flex;align-items:center;gap:8px;margin:14px 0;font-weight:700';
      const tick=document.createElement('input');tick.type='checkbox';tickLabel.append(tick,document.createTextNode('⭐ Mark as important (every student\'s copy arrives starred)'));
      const row=document.createElement('div');row.style.cssText='display:flex;gap:8px;flex-wrap:wrap';
      const go=document.createElement('button');go.type='button';go.textContent='Send to class';go.onclick=()=>done({subject:subject.value.trim().slice(0,40),important:tick.checked});
      const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancel';cancel.onclick=()=>done(null);
      row.append(go,cancel);box.append(head,intro,subjectLabel,subject,list,tickLabel,row);
      box.addEventListener('close',()=>done(null));
      for(const type of ['keydown','keyup'])box.addEventListener(type,event=>event.stopPropagation());
      document.body.append(box);box.showModal();subject.focus();
    });
  }
  const auth=()=>window.firebase?.auth?.().currentUser||null;
  const storage=()=>window.firebase?.storage?.()||null;
  async function teacherPrefix(){
    // Do not trust the URL or the hidden teacher panel: await real class-scoped authorization.
    const ready=window.ClassPointerDashboard?.ready;
    if(!ready)throw Error('Open My files from an authorized teacher classroom.');
    const context=await ready;
    const user=auth();
    if(!user||user.uid!==context.user?.uid||!storage())throw Error('Sign in as an authorized teacher to use My files.');
    return storage().ref('pointerPdfLibrary/'+user.uid+'/');
  }
  // Authenticated Firebase Storage request, not a reusable public getDownloadURL token.
  async function privateDownload(ref){
    await teacherPrefix();
    const user=auth();
    const token=await user.getIdToken();
    const url='https://firebasestorage.googleapis.com/v0/b/'+encodeURIComponent(ref.bucket)+'/o/'+encodeURIComponent(ref.fullPath)+'?alt=media';
    let response;
    try{
      response=await fetch(url,{headers:{Authorization:'Firebase '+token},cache:'no-store'});
    }catch(error){
      throw Error('Could not reach this saved PDF. Check your connection and try again. Your saved PDF has not been deleted.');
    }
    if(!response.ok)throw Error('Private PDF download failed (HTTP '+response.status+'). Check your Firebase Storage permissions. Your saved PDF has not been deleted.');
    const length=Number(response.headers.get('content-length')||'0');
    if(length>MAX_PDF_BYTES)throw Error('This saved PDF is larger than the 500 MB limit.');
    let blob;
    try{
      // fetch() can resolve after headers arrive, then reject while consuming a
      // dropped/aborted response body. Keep that browser TypeError out of status.
      blob=await response.blob();
    }catch(error){
      throw Error('The PDF download was interrupted. Your saved PDF has not been deleted; please try again.');
    }
    if(blob.size>MAX_PDF_BYTES)throw Error('This PDF is too large to open from My files (500 MB maximum).');
    return blob;
  }
  const errorText=e=>e?.code==='storage/unauthorized'?'Access was denied. Please sign in as your teacher account.':(e?.message||'My files unavailable. Check Firebase Storage and its security rules.');
  let currentFile=null,activeId=null,openedPage=1;
  function toast(text){
    try{
      document.querySelector('.pointer-library-toast')?.remove();
      const node=document.createElement('div');node.className='pointer-library-toast';node.setAttribute('role','status');node.textContent=text;
      node.style.cssText='position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483600;max-width:min(92vw,520px);padding:10px 16px;border-radius:12px;background:#143a73;color:#fff;font:600 15px system-ui,sans-serif;box-shadow:0 8px 30px #0006';
      document.body.append(node);setTimeout(()=>node.remove(),4500);
    }catch(_){}
  }
  const say=text=>{if(text)toast(text)};
  const fileOf=meta=>{
    const page=Number.parseInt(meta.customMetadata?.lastPage||'1',10);
    let layout=null;try{const l=JSON.parse(meta.customMetadata?.layout||'null');if(l&&typeof l==='object')layout={spread:!!l.spread,rtl:l.rtl!==false,shift:!!l.shift}}catch(_){}
    return{id:meta.name,name:meta.customMetadata?.displayName||meta.name.replace(/\.pdf$/i,''),updated:new Date(meta.updated||meta.timeCreated).getTime()||0,size:Number(meta.size)||0,
      boxes:Number.parseInt(meta.customMetadata?.boxes||'0',10)||0,page:Number.isFinite(page)&&page>0?page:1,layout,meta};
  };
  // Every PDF the teacher keeps (plain PDFs and worksheets with answer boxes). Newest first.
  async function list(){
    const own=await teacherPrefix(),result=await own.listAll(),out=[];
    // Details load a few at a time so a few hundred files do not open a few hundred connections at once.
    for(let i=0;i<result.items.length;i+=12){
      const metas=await Promise.all(result.items.slice(i,i+12).map(ref=>ref.getMetadata().catch(()=>null)));
      for(const meta of metas)if(meta)out.push(fileOf(meta));
    }
    return out.sort((a,b)=>b.updated-a.updated);
  }
  async function refOf(id){return (await teacherPrefix()).child(id)}
  async function blobOf(id){return privateDownload(await refOf(id))}
  // Opens one saved PDF for teaching. Opening only shows it as the lesson (the way the PDF card always did); it is
  // never sent to students' files. Returns true when it is open.
  async function openById(id){
    const ref=await refOf(id),meta=await ref.getMetadata(),info=fileOf(meta);
    const blob=await privateDownload(ref);
    const file=new File([blob],info.name+'.pdf',{type:'application/pdf'});
    const opened=await window.ClassPointerPdf.openFile(file);if(!opened)throw Error('PDF could not be opened');
    // Keep the saved page in its own variable: changing the layout reports "page 1" back
    // through onPageChanged, which must not replace the page we are about to resume on.
    if(info.layout){
      // The viewer keeps the layout of the PDF that was open before, so put this PDF's own layout back.
      const now=window.ClassPointerPdf.getLayout();
      if(info.layout.spread?(!now.spread||now.rtl!==info.layout.rtl||now.shift!==info.layout.shift):now.spread)window.ClassPointerPdf.setLayout(info.layout);
    }
    // Only start remembering once the saved layout is back, so opening never saves "page 1".
    activeId=id;openedPage=info.page;notify();
    window.ClassPointerPdf.goToPage(info.page-1);
    return true;
  }
  async function rename(id,name){
    const ref=await refOf(id),meta=await ref.getMetadata();
    await ref.updateMetadata({customMetadata:{...(meta.customMetadata||{}),displayName:String(name).trim().slice(0,100)}});
  }
  async function remove(id){
    await (await refOf(id)).delete();
    if(activeId===id)activeId=null;
    if(pendingSave?.id===id){clearTimeout(pageTimer);pendingSave=null}
  }
  // Asks the usual questions, then sends one saved PDF to the class. Returns true when it was sent.
  async function doSend(pdfId,title){
    const api=window.FTTSavedWork?.worksheets;
    if(!api)throw Error('Sending is not ready on this page yet. Refresh the page and try again.');
    const choice=await askSend(title);
    if(!choice)return false;
    const sent=await api.send(pdfId,title,choice);say('Sent "'+sent.name+'" to the class.');
    return true;
  }
  // Several saved PDFs to the class with ONE question (subject, important) for all of them. list: [{id,name}].
  // Returns how many were sent (0 when the teacher said Cancel). Throws only when none could be sent.
  async function doSendMany(list){
    const api=window.FTTSavedWork?.worksheets;
    if(!api)throw Error('Sending is not ready on this page yet. Refresh the page and try again.');
    if(!list||!list.length)return 0;
    const choice=await askSend(list.length===1?list[0].name:'',list.length===1?0:list.length);
    if(!choice)return 0;
    let sent=0,lastError=null;
    for(const item of list){
      try{await api.send(item.id,item.name,choice);sent+=1}catch(error){lastError=error}
    }
    if(!sent&&lastError)throw lastError;
    say('Sent '+sent+' file'+(sent===1?'':'s')+' to the class.'+(sent<list.length?' '+(list.length-sent)+' could not be sent.':''));
    return sent;
  }
  // A worksheet is a saved PDF with its answer boxes inside it. Saved files cannot be overwritten (the rules only allow
  // new files and detail changes), so saving makes a new file and removes the old one.
  async function storeWorksheet({bytes,fields,name},oldId){
    const own=await teacherPrefix();
    const id=(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2))+'.pdf';
    const blob=new Blob([bytes],{type:'application/pdf'});
    if(blob.size>MAX_PDF_BYTES)throw Error('This PDF is larger than the 500 MB limit.');
    await own.child(id).put(blob,{contentType:'application/pdf',customMetadata:{displayName:name.slice(0,100),lastPage:'1',boxes:String(fields.length)}});
    if(oldId&&oldId!==id)await own.child(oldId).delete().catch(()=>{});
    if(activeId===oldId)activeId=null;
    document.dispatchEvent(new CustomEvent('pointer-files-changed',{detail:{replaced:oldId||null,id}}));
    return id;
  }
  // Opens the box editor on these PDF bytes. oldId = the saved file this came from (it is replaced when saved).
  async function editWorksheet(bytes,name,oldId){
    if(!window.FTTWorksheetEditor)throw Error('The worksheet editor is not ready yet. Refresh the page and try again.');
    let current=oldId||null;
    await window.FTTWorksheetEditor.open({
      bytes,name,
      onSave:async result=>{const id=await storeWorksheet(result,current);current=id;return{id,name:result.name}},
      onSend:async(saved,title)=>{try{await doSend(saved.id,title)}catch(e){say(errorText(e))}}
    });
  }
  async function editBoxes(id,name){
    const bytes=new Uint8Array(await (await blobOf(id)).arrayBuffer());
    await editWorksheet(bytes,name,id);
  }
  async function newWorksheetFile(file){
    if(file.size>25*1024*1024)throw Error('A worksheet can be up to 25 MB so that every student can open it. This PDF is bigger.');
    const bytes=new Uint8Array(await file.arrayBuffer());
    await editWorksheet(bytes,(file.name.replace(/\.pdf$/i,'').trim()||'Worksheet').slice(0,100),null);
  }
  // Saves a PDF from the computer into My files (it is NOT opened and NOT shown to anyone). Returns the new file id.
  async function upload(file,onProgress,extra){
    if(!/pdf$/i.test(file.type)&&!/\.pdf$/i.test(file.name))throw Error('"'+file.name+'" is not a PDF.');
    if(file.size>MAX_PDF_BYTES)throw Error('The limit is 500 MB. "'+file.name+'" is bigger.');
    const displayName=(file.name.replace(/\.pdf$/i,'').trim()||'PDF').slice(0,100);
    const id=(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36))+'.pdf';
    const ref=(await teacherPrefix()).child(id);
    const task=ref.put(file,{contentType:'application/pdf',customMetadata:{displayName,lastPage:String(extra?.page||1),...(extra?.layout?{layout:extra.layout}:{})}});
    await new Promise((resolve,reject)=>task.on('state_changed',step=>{const total=step.totalBytes||file.size;onProgress?.(total?Math.min(100,Math.floor(step.bytesTransferred*100/total)):0)},reject,resolve));
    return id;
  }
  // The PDF card on the start screen: choose a PDF, it opens for teaching and is kept in My files at the same time.
  const picker=document.createElement('input');picker.type='file';picker.accept='application/pdf,.pdf';picker.hidden=true;document.body.append(picker);
  let pickerMode='open';
  picker.onchange=async()=>{
    const file=picker.files[0];picker.value='';
    if(!file)return;
    if(pickerMode==='worksheet'){try{await newWorksheetFile(file)}catch(e){say(errorText(e))}return}
    if(!window.ClassPointerPdf?.openFile){say('The PDF viewer is not ready yet. Try again in a moment.');return}
    if(await window.ClassPointerPdf.openFile(file))await saveCurrentPdf();
  };
  function chooseAndOpen(){pickerMode='open';picker.click()}
  function chooseWorksheet(){pickerMode='worksheet';picker.click()}
  // ---- Save the open PDF into My files: one click from the PDF view, nothing to type ----
  let saving=false;
  function notify(){try{document.dispatchEvent(new CustomEvent('pointer-pdf-library-state',{detail:{open:!!currentFile||!!activeId,saved:!!activeId&&!saving,saving}}))}catch(_){/* the Save button on the PDF view just keeps its last state */}}
  async function saveCurrentPdf(){
    if(saving)return false;
    if(!currentFile){say('Open a PDF first, then save it.');return false}
    if(activeId){say('This PDF is already in My files.');return true}
    const file=currentFile;
    if(file.size>MAX_PDF_BYTES){say('My files supports PDFs up to 500 MB. You can still present larger PDFs without saving.');return false}
    saving=true;notify();say('Saving to My files…');
    try{
      const id=await upload(file,null,{page:Math.max(1,window.ClassPointerPdf.currentPage()+1),layout:JSON.stringify(window.ClassPointerPdf.getLayout())});
      if(currentFile===file)activeId=id;
      saving=false;notify();
      say('Saved to My files as "'+(file.name.replace(/\.pdf$/i,'').trim()||'PDF')+'".');
      document.dispatchEvent(new CustomEvent('pointer-files-changed',{detail:{id}}));
      return true;
    }catch(e){say(errorText(e));return false}
    finally{saving=false;notify()}
  }
  // "Send to students" while a PDF is open: this PDF goes to the class right away. It is kept in My files first when it is not there yet
  // (the server sends only files from the teacher's own library). Before, the teacher had to find it again in the library list.
  const MAX_SEND_BYTES=25*1024*1024;
  let sendingCurrent=false;
  async function sendCurrentPdf(){
    const file=currentFile;
    if(!file){say('Open a PDF first, then send it.');return false}
    if(file.size>MAX_SEND_BYTES){say('This PDF is too big to send to students. The limit is 25 MB.');return false}
    if(sendingCurrent)return false;
    sendingCurrent=true;
    try{
      const api=window.FTTSavedWork?.worksheets;
      if(!api)throw Error('Sending is not ready on this page yet. Refresh the page and try again.');
      const name=(file.name.replace(/\.pdf$/i,'').trim()||'PDF').slice(0,100),choice=await askSend(name);
      if(!choice)return false;
      for(let i=0;saving&&i<240;i++)await new Promise(done=>setTimeout(done,500));   // it is being kept in My files right now
      if(currentFile!==file)throw Error('That PDF is not open any more, so it was not sent.');
      if(!activeId&&!await saveCurrentPdf())return false;   // it already said why
      const id=activeId;
      if(currentFile!==file||!id)throw Error('That PDF is not open any more, so it was not sent.');
      say('Sending "'+name+'" to the class…');
      const sent=await api.send(id,name,choice);say('Sent "'+sent.name+'" to the class. It is in every student\'s My files.');
      return true;
    }catch(e){say('Not sent: '+errorText(e));return false}
    finally{sendingCurrent=false}
  }
  trigger.onclick=()=>openFiles();
  let pageTimer,pendingSave=null;
  // Remember where the teacher is (page) and how it is laid out (one or two pages) for the next time.
  function scheduleSave(page){
    if(!activeId)return;
    clearTimeout(pageTimer);
    pendingSave={id:activeId,page:page||openedPage||1,layout:JSON.stringify(window.ClassPointerPdf.getLayout())};
    pageTimer=setTimeout(flushSave,2500);
  }
  // Write the waiting page now. Also called when the PDF is closed or another one is opened,
  // so a page turned in the last couple of seconds is not forgotten.
  function flushSave(){
    clearTimeout(pageTimer);const saving=pendingSave;pendingSave=null;
    if(!saving)return;
    (async()=>{
      try{
        const ref=(await teacherPrefix()).child(saving.id);const m=await ref.getMetadata();
        await ref.updateMetadata({customMetadata:{...(m.customMetadata||{}),lastPage:String(saving.page),layout:saving.layout}});
      }catch(_){}
    })();
  }
  window.PointerPdfLibrary={
    // Older buttons ("Send to students" in the lesson toolbar, the worksheet card) open My files in the right place.
    openForSend:()=>openFiles({view:'pdf',hint:'Choose a PDF, then use ⋯ and Send to class.'}),
    openWorksheets:()=>openFiles({view:'worksheet',hint:'Pick a PDF and use ⋯ then Add answer boxes, or upload a new PDF to start one.',worksheetStart:true}),
    // Used by My files (teacher-files.js).
    list,openById,rename,remove,send:doSend,sendMany:doSendMany,editBoxes,upload,blob:blobOf,newWorksheetFile,chooseAndOpen,chooseWorksheet,errorText,
    onOpened(file){flushSave();currentFile=file;activeId=null;notify()},
    onClosed(){flushSave();currentFile=null;activeId=null;notify()},
    saveCurrent:saveCurrentPdf,sendCurrent:sendCurrentPdf,hasCurrent:()=>!!currentFile,
    onPageChanged(page){openedPage=page;scheduleSave(page)},
    onLayoutChanged(){scheduleSave(window.ClassPointerPdf.currentPage()+1)}
  };
})();
