'use strict';
/* Teacher "My files": ONE File Explorer style place for every whiteboard, PDF and fill-in worksheet the teacher keeps.
   Folders and views on the left, thumbnails (first page for a PDF), search, sort, grid/list. Clicking a file (anywhere on its card or row)
   opens it; Rename, Move, Add answer boxes, Send to class, Delete live in the small ⋯ button in its corner (also right-click).
   Tick boxes (Shift-click for a range, Select all / Clear) pick several files for Delete, Move to folder and Send to class. "Sent to this class" is a folder
   of what was sent, with Stop sharing in its menu. Opening a file never sends it anywhere; only "Send to class" does.
   Needs saved-work-core.js, saved-work.js, pdf-library.js and teacher-files-core.js first. Teacher classroom only. */
(function(){
  const params=new URL(location.href).searchParams;
  const Core=window.FTTTeacherFilesCore,SWC=window.FTTSavedWorkCore;
  if(params.get('dashboard')!=='teacher'||!Core||!SWC||window.FTTTeacherFiles)return;
  const SW=()=>window.FTTSavedWork,LIB=()=>window.PointerPdfLibrary;
  const h=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!=null)node.textContent=text;return node};
  const btn=(text,onClick,cls)=>{const node=h('button',cls,text);node.type='button';if(onClick)node.addEventListener('click',onClick);return node};
  const store=(()=>{try{return window.localStorage}catch(_){return null}})();
  const remember=(key,value)=>{try{store?.setItem('fttTeacherFiles:'+key,String(value))}catch(_){}};
  const recall=(key,fallback)=>{try{return store?.getItem('fttTeacherFiles:'+key)??fallback}catch(_){return fallback}};
  const errorText=error=>{try{return LIB()?.errorText&&(error?.code==='storage/unauthorized'||/Private PDF|reach this saved/.test(error?.message||''))?LIB().errorText(error):SWC.errorText(error,true)}catch(_){return error?.message||'Something went wrong. Try again.'}};
  const ICON={whiteboard:'📝',pdf:'📄',worksheet:'📋',interactive:'👆',sent:'📤'};
  const IA=()=>window.ClassPointerInteractive;

  const style=h('style',null,`
.tf-dialog{padding:0;border:1px solid #c9d4e4;border-radius:16px;box-shadow:0 15px 60px #10223a66;color:#172d49;background:#fff;font:16px system-ui,sans-serif;width:min(1280px,97vw);height:min(880px,94vh);max-width:none;max-height:none;overflow:hidden}
.tf-dialog[open]{display:flex;flex-direction:column}
.tf-dialog::backdrop{background:#101d3888}
.tf-dialog button{cursor:pointer;min-height:38px;padding:5px 12px;border-radius:10px;border:1px solid #b8c6dc;background:#f4f7fc;color:#172d49;font:600 15px system-ui,sans-serif}
.tf-dialog button:hover:not(:disabled){background:#e8f0ff}
.tf-dialog button.main{background:#1d5cb2;border-color:#1d5cb2;color:#fff}.tf-dialog button.main:hover:not(:disabled){background:#174f9b}
.tf-dialog button.danger{color:#b4232f}.tf-dialog button:disabled{opacity:.55;cursor:default}
.tf-dialog button:focus-visible,.tf-dialog input:focus-visible,.tf-dialog select:focus-visible{outline:3px solid #1d5cb2;outline-offset:2px}
.tf-head{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid #e1e8f3;background:#f7f9fc}
.tf-head h2{margin:0;font-size:22px;white-space:nowrap}
.tf-search{flex:1;min-width:180px;max-width:520px;min-height:40px;padding:6px 12px;border:1px solid #9fb0c9;border-radius:10px;font:16px system-ui,sans-serif;box-sizing:border-box}
.tf-spacer{flex:1}
.tf-body{flex:1;min-height:0;display:grid;grid-template-columns:240px 1fr}
.tf-nav{overflow:auto;padding:10px;border-right:1px solid #e1e8f3;background:#f7f9fc;display:flex;flex-direction:column;gap:2px}
.tf-nav-title{margin:12px 6px 2px;font-size:12px;letter-spacing:.05em;text-transform:uppercase;color:#51627a}
.tf-nav-item{display:flex;align-items:center;gap:8px;width:100%;min-height:38px;padding:5px 10px;border:1px solid transparent!important;border-radius:10px;background:transparent!important;text-align:left;font-weight:600!important}
.tf-nav-item:hover{background:#e8f0ff!important}
.tf-nav-item.active{background:#dbe7ff!important;border-color:#9db7ee!important}
.tf-nav-item.over{outline:3px dashed #234ea8;background:#e8f0ff!important}
.tf-nav-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tf-nav-count{font-size:13px;font-weight:600;color:#51627a}
.tf-nav-more{min-height:28px!important;min-width:28px;padding:0 6px!important;border-color:transparent!important;background:transparent!important}
.tf-main{min-width:0;display:flex;flex-direction:column}
.tf-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 16px;border-bottom:1px solid #eef2f8}
.tf-bar h3{margin:0;font-size:19px;margin-right:8px}
.tf-bar label{display:flex;align-items:center;gap:6px;font-weight:700;font-size:14px}
.tf-bar select{min-height:36px;padding:4px 8px;border:1px solid #9fb0c9;border-radius:10px;font:15px system-ui,sans-serif}
.tf-seg{display:inline-flex;border:1px solid #b8c6dc;border-radius:10px;overflow:hidden}
.tf-seg button{border:0!important;border-radius:0!important;min-height:36px!important}
.tf-seg button[aria-pressed=true]{background:#234ea8!important;color:#fff}
.tf-status{margin:0;padding:6px 16px;min-height:22px;font-weight:700;color:#234ea8;font-size:14px}
.tf-warn{margin:0;padding:6px 16px;font-weight:700;font-size:14px;color:#8a1c1c}.tf-warn[hidden]{display:none}
.tf-hint{margin:0 16px 6px;padding:8px 12px;border-radius:10px;background:#fff7dc;border:1px solid #f1d27a;display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.tf-hint[hidden]{display:none}
.tf-scroll{flex:1;min-height:0;overflow:auto;padding:4px 16px 16px;position:relative}
.tf-scroll.drop::after{content:'Drop PDFs here to add them to My files';position:absolute;inset:6px;display:flex;align-items:center;justify-content:center;border:3px dashed #234ea8;border-radius:14px;background:#e8f0ffdd;font:800 22px system-ui,sans-serif;color:#234ea8;pointer-events:none}
.tf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--tf-tile,200px),1fr));gap:12px}
.tf-card{position:relative;display:flex;flex-direction:column;gap:6px;padding:8px;border:1px solid #d3dcea;border-radius:12px;background:#fff;cursor:pointer}
.tf-card:hover{border-color:#9db7ee;box-shadow:0 2px 10px #10223a1f}
.tf-card:focus-visible{outline:3px solid #1d5cb2;outline-offset:2px}
.tf-card.dragging{opacity:.5}.tf-card.picked{outline:3px solid #1d5cb2;background:#eef4ff}
.tf-check{position:absolute;top:12px;left:12px;display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:8px;background:#ffffffee;box-shadow:0 1px 4px #10223a40;cursor:pointer;opacity:0;transition:opacity .12s}
.tf-check input{width:20px;height:20px;margin:0;cursor:pointer;accent-color:#1d5cb2}
.tf-dialog button.tf-more{position:absolute;top:12px;right:12px;min-height:30px;width:34px;height:30px;padding:0;border-radius:8px;background:#ffffffee;box-shadow:0 1px 4px #10223a40;font-size:18px;line-height:1;opacity:0;transition:opacity .12s}
.tf-card:hover .tf-check,.tf-card:focus-within .tf-check,.tf-card:hover .tf-more,.tf-card:focus-within .tf-more,.tf-selecting .tf-check,.tf-card.picked .tf-check{opacity:1}
@media (hover:none),(pointer:coarse){.tf-check,.tf-dialog button.tf-more{opacity:1}}
.tf-bar>.tf-barset{display:flex;flex-wrap:wrap;align-items:center;gap:10px;flex:1;min-width:0}
.tf-bar>.tf-barset[hidden]{display:none}
.tf-selbar strong{font-size:17px;color:#143a73;margin-right:4px}
.tf-thumb{display:flex;align-items:center;justify-content:center;width:100%;height:var(--tf-thumb,125px);background:#f4f7fc;border:1px solid #e1e8f3;border-radius:8px;overflow:hidden;font-size:38px;color:#51627a}
.tf-thumb img{width:100%;height:100%;object-fit:cover;object-position:top center;background:#fff}
.tf-card{container-type:inline-size}
.tf-name{font-size:clamp(11px,7.2cqw,16px);font-weight:700;line-height:1.2;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tf-meta{display:flex;align-items:center;gap:6px;font-size:clamp(10px,5.6cqw,13px);color:#51627a;min-height:17px;white-space:nowrap}
.tf-kind{font-size:1.25em;line-height:1}
.tf-star{font-size:1.15em;line-height:1;color:#e0a100}
.tf-list{display:flex;flex-direction:column;gap:6px}
.tf-list .tf-card{flex-direction:row;align-items:center;padding:6px 8px}
.tf-list .tf-check{position:static;flex:none;opacity:1;box-shadow:none;background:transparent}
.tf-dialog .tf-list button.tf-more{position:static;flex:none;opacity:1;box-shadow:none;background:#f4f7fc}
.tf-list .tf-thumb{flex:none;width:72px;height:48px;font-size:22px}
.tf-list .tf-card{container-type:normal}
.tf-list .tf-text{flex:1;min-width:0;flex-direction:row;align-items:center;gap:14px}
.tf-list .tf-name{flex:1 1 auto;min-width:0;display:block;font-size:16px;-webkit-line-clamp:unset;overflow:visible}
.tf-list .tf-meta{flex:none;width:150px;font-size:13px}
.tf-text{display:flex;flex-direction:column;gap:2px;min-width:0}
.tf-more-wrap{display:flex;justify-content:center;padding:14px}
.tf-empty{margin:30px auto;max-width:560px;text-align:center;color:#3d4f68;line-height:1.5}
.tf-empty strong{display:block;font-size:19px;margin-bottom:6px;color:#172d49}
.tf-menu{position:fixed;z-index:30;min-width:200px;padding:6px;border:1px solid #b8c6dc;border-radius:12px;background:#fff;box-shadow:0 8px 28px #10223a55;display:flex;flex-direction:column;gap:2px}
.tf-menu[hidden]{display:none}
.tf-menu button{text-align:left;border-color:transparent!important;background:transparent!important;width:100%}
.tf-menu button:hover{background:#eef3fb!important}
.tf-menu hr{margin:3px 0;border:0;border-top:1px solid #e1e8f3}
.tf-sub{width:min(460px,92vw);max-height:80vh;border:1px solid #c9d4e4;border-radius:16px;padding:18px;box-shadow:0 15px 60px #10223a66;color:#172d49;background:#fff;font:16px system-ui,sans-serif}
.tf-sub::backdrop{background:#101d3888}
.tf-sub h3{margin:0 0 10px}
.tf-sub input[type=text]{width:100%;box-sizing:border-box;min-height:40px;padding:6px 10px;border:1px solid #9fb0c9;border-radius:10px;font:16px system-ui,sans-serif}
.tf-sub .tf-pick{display:flex;flex-direction:column;gap:4px;max-height:48vh;overflow:auto;margin:6px 0 10px}
.tf-sub .tf-pick button{text-align:left}
.tf-sub .tf-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.tf-sub button{cursor:pointer;min-height:38px;padding:5px 12px;border-radius:10px;border:1px solid #b8c6dc;background:#f4f7fc;color:#172d49;font:600 15px system-ui,sans-serif}
.tf-sub button.main{background:#1d5cb2;border-color:#1d5cb2;color:#fff}.tf-sub button.danger{color:#b4232f}
#fttTeacherFilesZoom{display:none}
.tf-z0{--tf-tile:120px;--tf-thumb:100px}.tf-z1{--tf-tile:160px;--tf-thumb:134px}.tf-z2{--tf-tile:200px;--tf-thumb:170px}.tf-z3{--tf-tile:260px;--tf-thumb:222px}.tf-z4{--tf-tile:340px;--tf-thumb:290px}
@media (max-width:760px){.tf-body{grid-template-columns:1fr;grid-template-rows:auto 1fr}.tf-nav{flex-direction:row;flex-wrap:wrap;border-right:0;border-bottom:1px solid #e1e8f3;max-height:140px}.tf-nav-title{width:100%}.tf-nav-item{width:auto}}
`);
  document.head.append(style);

  // ---------- Loading everything ----------
  let data=null,loading=null,loadedAt=0,prefs=Core.emptyPrefs(),warnings=[];
  // "Nov 29" (the year only when it is not this year).
  const shortDay=time=>{try{const d=new Date(time),opts={month:'short',day:'numeric'};if(d.getFullYear()!==new Date().getFullYear())opts.year='numeric';return d.toLocaleDateString(undefined,opts)}catch(_){return ''}};
  async function readAll(){
    const sw=SW();
    if(!sw)throw Error('My files is not ready yet. Refresh the page and try again.');
    const [boardsR,pdfsR,sentR,prefsR]=await Promise.allSettled([sw.store.list(),LIB()?.list?LIB().list():[],sw.worksheets.list(),sw.store.prefs()]);
    warnings=[];
    if(boardsR.status==='rejected')warnings.push('Whiteboards could not be loaded: '+errorText(boardsR.reason));
    if(pdfsR.status==='rejected')warnings.push('PDFs could not be loaded: '+errorText(pdfsR.reason));
    if(sentR.status==='rejected')warnings.push('The list of what was sent to this class could not be loaded.');
    if(prefsR.status==='rejected')warnings.push('Your folders could not be loaded, so every file shows outside folders for now.');
    prefs=Core.cleanPrefs(prefsR.status==='fulfilled'?prefsR.value:null);
    const boards=boardsR.status==='fulfilled'?boardsR.value.filter(file=>file.kind==='whiteboard'):[];
    // Interactive HTML activities live in the same private folder as the whiteboards.
    const interactives=boardsR.status==='fulfilled'?boardsR.value.filter(file=>file.kind==='interactive'):[];
    const pdfs=pdfsR.status==='fulfilled'?pdfsR.value:[];
    const sent=sentR.status==='fulfilled'?sentR.value:[];
    data={boards,pdfs,sent,interactives,prefsOk:prefsR.status==='fulfilled'};
    loadedAt=Date.now();
    setTimeout(()=>void renameOldBoards(),0);
    return data;
  }
  // Old boards still named after the page ("Pointer Classroom · Nov 29") get a name from the words written on them, plus the day
  // they were saved ("Parshas Vayera · Nov 29"; "Whiteboard · Nov 29" when there are no words). Only those names are touched,
  // each board once per page, a few at a time. Nothing else about the file changes.
  const tried=new Set();let renaming=false;
  async function renameOldBoards(){
    if(renaming||!data)return;
    const old=data.boards.filter(file=>Core.isDefaultBoardName(file.name)&&!tried.has(file.id)).slice(0,60);
    if(!old.length)return;
    renaming=true;let done=0;
    try{
      const taken=data.boards.map(file=>file.name);
      for(const file of old){
        tried.add(file.id);
        try{
          const board=await SW().store.readBoard(file,'lesson-whiteboard');
          const name=SWC.autoName({date:new Date(file.savedAt||Date.now()),lesson:SWC.contentTitle(board),existing:taken,plainDate:true,fallback:'Whiteboard'});
          await SW().store.rename(file,name);taken.push(name);done+=1;
        }catch(_){/* a board that cannot be read keeps its name */}
      }
    }finally{renaming=false}
    if(done){
      invalidate();
      document.dispatchEvent(new CustomEvent('pointer-files-changed',{detail:{renamed:done}}));
      if(dialogOpen())setStatus('Gave '+done+' older whiteboard'+(done===1?'':'s')+' a name from what is written on '+(done===1?'it':'them')+'.');
    }
  }
  function load(force){
    if(!force&&data&&Date.now()-loadedAt<30000)return Promise.resolve(data);
    if(!loading)loading=readAll().finally(()=>{loading=null});
    return loading;
  }
  const invalidate=()=>{loadedAt=0};
  window.addEventListener('ftt-myfiles-changed',invalidate);
  document.addEventListener('pointer-files-changed',()=>{invalidate();if(dialogOpen())void refresh(true)});
  const starterItems=()=>{
    try{return (window.ClassPointerStarterTemplates?.list?.()||[]).map(t=>({key:'t-'+t.id,source:'starter',kind:'whiteboard',id:t.id,name:t.name,time:0,subject:t.subject||'',template:true,folder:'',starred:false,opened:0,recent:0,description:t.description,file:{id:'starter-'+t.id,starter:t.id,name:t.name,description:t.description,subject:t.subject,template:true,kind:'whiteboard',savedAt:0,boardPages:1}}))}catch(_){return[]}
  };
  const allItems=()=>Core.buildItems(data||{},prefs);

  // Prefs are saved as one small file, one write at a time; the screen changes first.
  let saving=Promise.resolve();
  function savePrefs(){
    const snapshot=prefs;
    saving=saving.catch(()=>{}).then(()=>SW().store.savePrefs(snapshot)).catch(error=>{setStatus('Your change could not be saved: '+errorText(error))});
    return saving;
  }
  function changePrefs(result){
    if(result.error){setStatus(result.error);return false}
    prefs=result.prefs;void savePrefs();return true;
  }

  // ---------- Opening and the actions ----------
  const ui={say:text=>setStatus(text),fail:error=>setStatus(errorText(error))};
  // Opening only shows the file as the lesson. It is never sent to students, and nothing is copied anywhere.
  async function openItem(item,notify){
    const say=notify||(text=>setStatus(text));
    say('Opening '+item.name+'…');
    let failed=false;
    const sayUi={say,fail:error=>{failed=true;say(errorText(error))}};
    try{
      let ok=false;
      if(item.source==='board'||item.source==='starter')ok=await SW().openBoardFile(item.file,sayUi);
      else if(item.source==='pdf')ok=await LIB().openById(item.id);
      else if(item.source==='interactive'){if(!IA())throw Error('Interactive is not ready yet. Refresh the page and try again.');ok=await IA().openSaved(item.file);if(ok===null){say('');return false}}
      else if(item.source==='sent'){
        const blob=await SW().worksheets.read(item.id);
        ok=!!await window.ClassPointerPdf.openFile(new File([blob],item.name+'.pdf',{type:'application/pdf'}));
      }
      if(ok){
        // The "Live: …" label on the lesson screen follows what was opened (a whiteboard names itself through its own button).
        if(item.source!=='board'&&item.source!=='starter'&&item.source!=='interactive')document.dispatchEvent(new CustomEvent('pointer-file-opened',{detail:{kind:'pdf'}}));
        if(item.source==='board'||item.source==='pdf'||item.source==='interactive'){prefs=Core.markOpened(prefs,item.key);void savePrefs()}
        say('');return true;
      }
      if(item.source==='board'||item.source==='starter'){if(!failed)say('')}
      else say('That file could not be opened.');
      return false;
    }catch(error){say(errorText(error));return false}
  }
  async function renameItem(item){
    const next=await askText('Rename','New name',item.name);
    if(next==null)return;
    const name=SWC.cleanName(next,100);
    if(!name||name===item.name)return;
    try{
      if(item.source==='board'||item.source==='interactive')await SW().store.rename(item.file,name);else await LIB().rename(item.id,name);
      await refresh(true);
    }catch(error){ui.fail(error)}
  }
  async function deleteItem(item){
    const sure=await SW().ask('Delete "'+item.name+'" from My files? You cannot get it back.','Delete',true);
    if(!sure)return;
    try{
      if(item.source==='board'||item.source==='interactive'){await SW().store.remove(item.file);try{window.dispatchEvent(new CustomEvent('ftt-myfiles-changed',{detail:{from:'delete'}}))}catch(_){}}
      else await LIB().remove(item.id);
      await refresh(true);setStatus('Deleted "'+item.name+'".');
    }catch(error){ui.fail(error)}
  }
  async function stopSharing(item){
    const sure=await SW().ask('Stop sharing "'+item.name+'" with this class? Students who already have their copy keep it.','Stop sharing',true);
    if(!sure)return;
    try{await SW().worksheets.remove(item.id);await refresh(true);setStatus('Stopped sharing "'+item.name+'".')}catch(error){ui.fail(error)}
  }
  async function sendItem(item){
    try{
      if(item.source==='board'){close();await SW().sendBoardFile(item.file,ui)}
      else if(await LIB().send(item.id,item.name))await refresh(true);
    }catch(error){ui.fail(error)}
  }
  async function editBoxes(item){
    try{close();await LIB().editBoxes(item.id,item.name)}catch(error){toastFail(error)}
  }
  function toastFail(error){try{const node=h('div',null,errorText(error));node.setAttribute('role','status');node.style.cssText='position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483600;max-width:min(92vw,520px);padding:10px 16px;border-radius:12px;background:#143a73;color:#fff;font:600 15px system-ui,sans-serif';document.body.append(node);setTimeout(()=>node.remove(),5000)}catch(_){}}
  async function moveItem(item){
    const result=await chooseFolder('Move "'+item.name+'" to…',item.folder);
    if(result===undefined)return;
    let folderId=result;
    if(result&&result.newName){
      const made=Core.addFolder(prefs,result.newName);
      if(made.error){setStatus(made.error);return}
      prefs=made.prefs;folderId=made.id;
    }
    if(changePrefs(Core.moveItems(prefs,item.key,folderId||'')))draw();
  }
  function menuFor(item){
    const out=[];
    if(item.source==='starter')return out;
    if(item.source==='sent'){out.push({text:'Stop sharing',fn:()=>stopSharing(item),danger:true});return out}
    out.push({text:'Rename',fn:()=>renameItem(item)});
    out.push({text:'Move to folder…',fn:()=>moveItem(item)});
    if(item.source==='pdf')out.push({text:item.boxes?'Edit answer boxes…':'Add answer boxes…',fn:()=>editBoxes(item)});
    // An Interactive is never sent: boys see it live while it is open, and tap it only when the teacher gives them a turn.
    if(item.source!=='interactive')out.push({text:'Send to class…',fn:()=>sendItem(item)});
    out.push({text:item.starred?'Remove star':'Add star',fn:()=>{if(changePrefs(Core.setStar(prefs,item.key,!item.starred)))draw()}});
    if(item.source==='board')out.push({text:item.template?'Not a template':'Make template',fn:async()=>{try{await SW().store.setTemplate(item.file,!item.template);await refresh(true)}catch(error){ui.fail(error)}}});
    out.push({sep:true});
    out.push({text:'Delete',fn:()=>deleteItem(item),danger:true});
    return out;
  }

  // ---------- Small windows ----------
  function subDialog(title){
    const box=h('dialog','tf-sub');box.setAttribute('aria-label',title);
    for(const type of ['keydown','keyup','paste'])box.addEventListener(type,event=>event.stopPropagation());
    box.addEventListener('close',()=>box.remove());
    return box;
  }
  function askText(title,labelText,value){
    return new Promise(resolve=>{
      const box=subDialog(title),input=h('input');input.type='text';input.value=value||'';input.maxLength=100;input.setAttribute('aria-label',labelText);
      let answer=null;
      const ok=btn('OK',()=>{answer=input.value;box.close()},'main'),cancel=btn('Cancel',()=>box.close());
      input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();ok.click()}});
      box.append(h('h3',null,title),input,Object.assign(h('div','tf-actions'),{}));
      box.lastChild.append(ok,cancel);
      box.addEventListener('close',()=>resolve(answer));
      (dlg||document.body).append(box);box.showModal();input.select();
    });
  }
  // Resolves undefined (cancel), '' (no folder), a folder id, or {newName}.
  function chooseFolder(title,current){
    return new Promise(resolve=>{
      const box=subDialog('Move to folder');let answer;
      const pick=h('div','tf-pick');
      pick.append(btn('No folder (My files)',()=>{answer='';box.close()},current===''?'main':''));
      for(const folder of prefs.folders)pick.append(btn('📁 '+folder.name,()=>{answer=folder.id;box.close()},folder.id===current?'main':''));
      const input=h('input');input.type='text';input.placeholder='Or make a new folder…';input.maxLength=60;input.setAttribute('aria-label','New folder name');
      const make=btn('Make folder and move',()=>{if(input.value.trim()){answer={newName:input.value};box.close()}},'main');
      input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();make.click()}});
      const actions=h('div','tf-actions');actions.append(make,btn('Cancel',()=>box.close()));
      box.append(h('h3',null,title),pick,input,actions);
      box.addEventListener('close',()=>resolve(answer));
      (dlg||document.body).append(box);box.showModal();
    });
  }

  // ---------- Pictures of the files ----------
  const thumbCache=new Map();   // key+time -> object URL
  let idb=null;
  function openIdb(){
    if(idb)return idb;
    idb=new Promise(resolve=>{try{const request=indexedDB.open('ftt-teacher-thumbs',1);request.onupgradeneeded=()=>request.result.createObjectStore('thumbs');request.onsuccess=()=>resolve(request.result);request.onerror=()=>resolve(null)}catch(_){resolve(null)}});
    return idb;
  }
  async function cacheGet(key){const db=await openIdb();if(!db)return null;return new Promise(resolve=>{try{const request=db.transaction('thumbs').objectStore('thumbs').get(key);request.onsuccess=()=>resolve(request.result||null);request.onerror=()=>resolve(null)}catch(_){resolve(null)}})}
  async function cachePut(key,blob){const db=await openIdb();if(!db)return;try{db.transaction('thumbs','readwrite').objectStore('thumbs').put(blob,key)}catch(_){}}
  const uid=()=>{try{return window.firebase?.auth?.().currentUser?.uid||'x'}catch(_){return 'x'}};
  async function pdfThumb(item){
    const lib=window.pdfjsLib;
    if(!lib)return null;
    if(item.size>60*1024*1024)return null;   // too big to fetch just for a picture
    const key=uid()+':'+item.id+':'+item.time;
    const cached=await cacheGet(key);
    if(cached)return cached;
    const blob=await LIB().blob(item.id);
    if(!lib.GlobalWorkerOptions.workerSrc)lib.GlobalWorkerOptions.workerSrc='vendor/pdf.worker.min.js?v=3.11.174';
    const doc=await lib.getDocument({data:new Uint8Array(await blob.arrayBuffer())}).promise;
    try{
      const pageOne=await doc.getPage(1),base=pageOne.getViewport({scale:1}),scale=Math.min(2,360/base.width),view=pageOne.getViewport({scale});
      const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.floor(view.width));canvas.height=Math.max(1,Math.floor(view.height));
      const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
      await pageOne.render({canvasContext:context,viewport:view}).promise;
      const out=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.72));
      canvas.width=0;
      if(out)void cachePut(key,out);
      return out;
    }finally{try{await doc.destroy()}catch(_){}}
  }
  async function thumbBlob(item){
    if(item.source==='board')return SW().store.picture(item.file);
    if(item.source==='pdf')return pdfThumb(item);
    return null;
  }
  // Pictures load a few at a time, only for cards that are on the screen.
  const queue=[];let running=0;
  function pump(){
    while(running<2&&queue.length){
      const job=queue.pop();   // the card scrolled to last is the one the teacher is looking at
      if(!job.box.isConnected)continue;
      running+=1;
      (async()=>{
        try{
          const key=job.item.key+':'+job.item.time;
          let url=thumbCache.get(key);
          if(!url){const blob=await thumbBlob(job.item);if(blob){url=URL.createObjectURL(blob);thumbCache.set(key,url)}}
          if(url&&job.box.isConnected){const img=h('img');img.alt='';img.src=url;job.box.replaceChildren(img)}
        }catch(_){/* the icon stays */}
        finally{running-=1;pump()}
      })();
    }
  }
  const watcher=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){const job=entry.target._tfJob;if(job){watcher.unobserve(entry.target);queue.push(job);pump()}}
  },{rootMargin:'200px'}):null;
  function thumbBox(item){
    const box=h('span','tf-thumb',ICON[item.sent?'sent':item.kind]||'📄');box.setAttribute('aria-hidden','true');
    if(item.source==='board'||item.source==='pdf'){
      const job={item,box},key=item.key+':'+item.time;
      if(thumbCache.has(key)){const img=h('img');img.alt='';img.src=thumbCache.get(key);box.replaceChildren(img)}
      else if(watcher){box._tfJob=job;watcher.observe(box)}else{queue.push(job);pump()}
    }
    return box;
  }

  // ---------- The window ----------
  let dlg=null,state={view:{type:'all'},sort:recall('sort','date-desc'),mode:recall('mode','grid'),zoom:Number(recall('zoom','2')),query:'',pages:1,hint:'',worksheetStart:false,selected:new Set(),anchor:null};
  if(!(state.zoom>=0&&state.zoom<=4))state.zoom=2;
  let els={},menu=null;
  const dialogOpen=()=>!!dlg&&dlg.open;
  const setStatus=text=>{if(els.status)els.status.textContent=text||''};
  function close(){hideMenu();if(dlg&&dlg.open)dlg.close()}

  function viewTitle(){
    const v=state.view;
    const names={all:'All files',recent:'Recent',starred:'Starred',whiteboard:'Whiteboards',pdf:'PDFs',worksheet:'Fill-in worksheets',interactive:'Interactive',templates:'Templates',sent:'Sent to this class'};
    if(v.type==='folder')return '📁 '+(prefs.folders.find(folder=>folder.id===v.id)?.name||'Folder');
    return names[v.type]||'All files';
  }
  function visible(){
    let items=allItems();
    if(state.view.type==='templates')items=[...items,...starterItems()];   // the built-in starter templates are listed with the teacher's own
    items=Core.filterItems(items,state.view);
    return Core.sortItems(Core.search(items,state.query,prefs),state.view.type==='recent'&&state.sort==='date-desc'?'opened':state.sort);
  }
  function navItem(type,text,count,id){
    const active=state.view.type===type&&(type!=='folder'||state.view.id===id);
    const node=btn('',()=>{state.view=type==='folder'?{type,id}:{type};state.pages=1;state.selected.clear();state.anchor=null;state.query='';els.search.value='';draw()},'tf-nav-item'+(active?' active':''));
    node.append(h('span','tf-nav-label',text));if(count!=null)node.append(h('span','tf-nav-count',String(count)));
    if(active)node.setAttribute('aria-current','true');
    node.dataset.view=type;if(id)node.dataset.folder=id;
    return node;
  }
  function drawNav(){
    const counts=Core.counts(allItems(),prefs);
    els.nav.replaceChildren();
    els.nav.append(navItem('all','📂 All files',counts.all),navItem('recent','🕘 Recent',counts.recent),navItem('starred','⭐ Starred',counts.starred));
    els.nav.append(h('div','tf-nav-title','Types'));
    els.nav.append(navItem('whiteboard','📝 Whiteboards',counts.whiteboard),navItem('pdf','📄 PDFs',counts.pdf),navItem('worksheet','📋 Fill-in worksheets',counts.worksheet),navItem('interactive','👆 Interactive',counts.interactive),navItem('templates','▦ Templates',counts.templates));
    const head=h('div','tf-nav-title','My folders');els.nav.append(head);
    for(const folder of prefs.folders){
      const row=navItem('folder','📁 '+folder.name,counts.folders[folder.id]||0,folder.id);
      const more=btn('⋯',event=>{event.stopPropagation();showMenu(event.currentTarget.getBoundingClientRect().left,event.currentTarget.getBoundingClientRect().bottom,folderMenu(folder))},'tf-nav-more');
      more.setAttribute('aria-label','Folder actions for '+folder.name);more.tabIndex=0;
      row.addEventListener('contextmenu',event=>{event.preventDefault();showMenu(event.clientX,event.clientY,folderMenu(folder))});
      // A file can be dragged onto a folder; PDFs dragged from the computer go into it.
      row.addEventListener('dragover',event=>{event.preventDefault();row.classList.add('over')});
      row.addEventListener('dragleave',()=>row.classList.remove('over'));
      row.addEventListener('drop',event=>{event.preventDefault();event.stopPropagation();row.classList.remove('over');dropOn(event,folder.id)});
      const wrap=h('div');wrap.style.cssText='display:flex;align-items:center;gap:2px';row.style.flex='1';wrap.append(row,more);els.nav.append(wrap);
    }
    els.nav.append(btn('＋ New folder',()=>newFolder(),'tf-nav-item'));
    els.nav.append(h('div','tf-nav-title','Class'));
    els.nav.append(navItem('sent','📤 Sent to this class',counts.sent));
    const studentLinks=h('div');
    studentLinks.append(btn('Student files…',()=>{close();SW().openLegacy({legacy:true,tab:'students'})},'tf-nav-item'),btn('Class folders for students…',()=>{close();SW().openLegacy({legacy:true,tab:'folders'})},'tf-nav-item'));
    els.nav.append(studentLinks);
    const sentRow=els.nav.querySelector('[data-view=sent]');
    sentRow?.addEventListener('dragover',event=>event.preventDefault());
  }
  function folderMenu(folder){
    return[
      {text:'Rename folder…',fn:async()=>{const next=await askText('Rename folder','Folder name',folder.name);if(next!=null&&changePrefs(Core.renameFolder(prefs,folder.id,next)))draw()}},
      {text:'Delete folder',danger:true,fn:async()=>{
        const sure=await SW().ask('Delete the folder "'+folder.name+'"? The files in it are not deleted; they go back to All files.','Delete folder',true);
        if(sure&&changePrefs(Core.removeFolder(prefs,folder.id))){if(state.view.type==='folder'&&state.view.id===folder.id)state.view={type:'all'};draw()}
      }}
    ];
  }
  async function newFolder(){
    const name=await askText('New folder','Folder name','');
    if(name==null)return;
    const made=Core.addFolder(prefs,name);
    if(made.error){setStatus(made.error);return}
    prefs=made.prefs;void savePrefs();state.view={type:'folder',id:made.id};state.pages=1;draw();
  }

  function card(item){
    const node=h('div','tf-card');node.dataset.key=item.key;node.dataset.name=item.name;node.tabIndex=-1;
    if(item.source!=='sent'&&item.source!=='starter'){node.draggable=true;node.addEventListener('dragstart',event=>{event.dataTransfer.setData('text/x-ftt-key',item.key);event.dataTransfer.effectAllowed='move';node.classList.add('dragging')});node.addEventListener('dragend',()=>node.classList.remove('dragging'))}
    const thumb=thumbBox(item);
    // The whole card shows the full name when hovered; the name itself wraps to two lines before it is cut.
    const name=h('div','tf-name',item.name);name.title=item.name;node.title=item.name;
    // Info line: the type as a small icon (its words are the tooltip and the screen-reader label), then page count and a short date.
    const kindText=Core.typeLabel(item.kind)+(item.template?' template':'')+(item.boxes?', '+item.boxes+(item.boxes===1?' answer box':' answer boxes'):'')+(item.sent?', sent to this class':'');
    const kind=h('span','tf-kind',item.template?'⭐':ICON[item.sent?'sent':item.kind]||'📄');kind.title=kindText;kind.setAttribute('role','img');kind.setAttribute('aria-label',kindText);
    const parts=[];
    if(item.pages>1)parts.push(item.pages+' pages');
    if(item.time)parts.push(shortDay(item.time));
    const meta=h('div','tf-meta');meta.dataset.kind=item.kind;meta.append(kind,h('span','tf-meta-text',parts.join(' · ')));
    if(item.starred){const star=h('span','tf-star','★');star.title='Starred';star.setAttribute('role','img');star.setAttribute('aria-label','Starred');meta.append(star)}
    // The whole card opens the file (one click, or Enter / Space when it has the keyboard). There is no Open button.
    const verb=item.template||item.source==='starter'?'Use ':'Open ';
    node.tabIndex=0;node.setAttribute('aria-label',verb+item.name);
    const text=h('div','tf-text');text.append(name,meta);
    // A small tick box in the top-left corner (shows on hover; always once something is ticked) picks files for
    // Delete, Move to folder and Send to class together. Shift-click picks every file between this one and the last one picked.
    let check=null;
    if(selectable(item)){
      check=h('label','tf-check');check.dataset.overlapOk='corner tick box on the picture';check.title='Pick this file';
      const box=h('input');box.type='checkbox';box.checked=state.selected.has(item.key);box.setAttribute('aria-label','Pick '+item.name);
      box.addEventListener('click',event=>{event.stopPropagation();pick(item.key,box.checked,event.shiftKey)});
      check.addEventListener('click',event=>event.stopPropagation());
      check.append(box);
    }
    node.append(...(check?[check]:[]),thumb,text);
    // The ⋯ menu is a small button in the top-right corner (shows on hover; always on a touch screen).
    const items=menuFor(item);
    if(items.length){
      const more=btn('⋯',event=>{event.stopPropagation();const rect=event.currentTarget.getBoundingClientRect();showMenu(rect.right,rect.bottom,items)},'tf-more');
      more.setAttribute('aria-label','More actions for '+item.name);more.setAttribute('aria-haspopup','menu');more.title='More actions';more.dataset.overlapOk='corner menu button on the picture';
      node.append(more);
      node.addEventListener('contextmenu',event=>{event.preventDefault();showMenu(event.clientX,event.clientY,items)});
    }
    if(state.selected.has(item.key))node.classList.add('picked');
    node.addEventListener('click',event=>{
      if(event.target.closest('.tf-check,.tf-more'))return;
      // Shift-click or Ctrl-click a card picks it (Shift: everything in between too) instead of opening it.
      if(selectable(item)&&(event.shiftKey||event.ctrlKey||event.metaKey)){event.preventDefault();pick(item.key,!state.selected.has(item.key),event.shiftKey);return}
      void openAndClose(item);
    });
    node.addEventListener('keydown',event=>{
      if(event.target!==node)return;
      if(event.key==='Enter'||event.key===' '){event.preventDefault();void openAndClose(item)}
    });
    return node;
  }
  // One open at a time, so a double click never opens the file twice.
  let opening=false;
  async function openAndClose(item){
    if(opening)return;
    opening=true;
    try{
      const ok=await openItem(item);
      if(ok&&dialogOpen())close();
    }finally{opening=false}
  }

  // ---------- Picking several files ----------
  const selectable=item=>item.source==='board'||item.source==='pdf';
  const pickable=()=>visible().filter(selectable);
  const pickedItems=()=>pickable().filter(item=>state.selected.has(item.key));
  function pick(key,on,range){
    const order=pickable().map(item=>item.key);
    const from=range&&state.anchor?order.indexOf(state.anchor):-1,to=order.indexOf(key);
    const keys=from>=0&&to>=0?order.slice(Math.min(from,to),Math.max(from,to)+1):[key];
    for(const each of keys){if(on)state.selected.add(each);else state.selected.delete(each)}
    state.anchor=key;
    syncPicked();
  }
  function clearPicked(){state.selected.clear();state.anchor=null;syncPicked()}
  function pickAll(){for(const item of pickable())state.selected.add(item.key);syncPicked()}
  // Shows the ticks and the "N selected" bar without drawing the cards again (so nothing jumps or loses focus).
  function syncPicked(){
    if(!dlg)return;
    const keys=new Set(pickable().map(item=>item.key));
    for(const key of [...state.selected])if(!keys.has(key))state.selected.delete(key);
    const count=state.selected.size;
    for(const node of els.list.querySelectorAll('.tf-card')){
      const on=state.selected.has(node.dataset.key);
      node.classList.toggle('picked',on);
      const box=node.querySelector('.tf-check input');if(box)box.checked=on;
    }
    els.list.classList.toggle('tf-selecting',count>0);
    els.barMain.hidden=count>0;els.selBar.hidden=!count;
    els.selCount.textContent=count+' selected';
    els.selAll.textContent='Select all ('+keys.size+')';els.selAll.disabled=count>=keys.size;
    els.pickAll.hidden=!keys.size;
  }
  async function deletePicked(){
    const list=pickedItems();
    if(!list.length)return;
    const words=list.length===1?'"'+list[0].name+'"':list.length+' files';
    const sure=await SW().ask('Delete '+words+' from My files? You cannot get '+(list.length===1?'it':'them')+' back.','Delete '+(list.length===1?'it':list.length+' files'),true);
    if(!sure)return;
    let done=0,failed=0,boards=0,lastError=null;
    for(const item of list){
      setStatus('Deleting '+(done+failed+1)+' of '+list.length+'…');
      try{
        if(item.source==='board'||item.source==='interactive'){await SW().store.remove(item.file);boards+=1}else await LIB().remove(item.id);
        done+=1;
      }catch(error){failed+=1;lastError=error}
    }
    if(boards){try{window.dispatchEvent(new CustomEvent('ftt-myfiles-changed',{detail:{from:'delete'}}))}catch(_){}}
    state.selected.clear();state.anchor=null;
    await refresh(true);
    setStatus((done?'Deleted '+done+' file'+(done===1?'':'s')+'.':'')+(failed?' '+failed+' could not be deleted: '+errorText(lastError):''));
  }
  async function movePicked(){
    const list=pickedItems();
    if(!list.length)return;
    const folders=new Set(list.map(item=>item.folder||''));
    const result=await chooseFolder(list.length===1?'Move "'+list[0].name+'" to…':'Move '+list.length+' files to…',folders.size===1?[...folders][0]:null);
    if(result===undefined)return;
    let folderId=result;
    if(result&&result.newName){
      const made=Core.addFolder(prefs,result.newName);
      if(made.error){setStatus(made.error);return}
      prefs=made.prefs;folderId=made.id;
    }
    if(changePrefs(Core.moveItems(prefs,list.map(item=>item.key),folderId||''))){
      state.selected.clear();state.anchor=null;draw();
      setStatus('Moved '+list.length+' file'+(list.length===1?'':'s')+'.');
    }
  }
  // PDFs and worksheets go to the class together, with one question for all of them. A whiteboard goes up on every
  // student's board, so only one whiteboard can be sent at a time.
  async function sendPicked(){
    const list=pickedItems();
    if(!list.length)return;
    if(list.length===1){const only=list[0];clearPicked();return sendItem(only)}
    const pdfs=list.filter(item=>item.source==='pdf'),boards=list.length-pdfs.length;
    if(!pdfs.length){setStatus('Whiteboards are sent one at a time: pick one whiteboard, then Send to class.');return}
    try{
      const sent=await LIB().sendMany(pdfs.map(item=>({id:item.id,name:item.name})));
      if(!sent)return;
      state.selected.clear();state.anchor=null;
      await refresh(true);
      setStatus('Sent '+sent+' file'+(sent===1?'':'s')+' to the class.'+(sent<pdfs.length?' '+(pdfs.length-sent)+' could not be sent.':'')+(boards?' '+boards+' whiteboard'+(boards===1?' was':'s were')+' not sent: send whiteboards one at a time.':''));
    }catch(error){ui.fail(error)}
  }

  function draw(){
    if(!dlg)return;
    drawNav();
    const items=visible(),{shown,more}=Core.page(items,state.pages);
    els.title.textContent=viewTitle()+(items.length?' ('+items.length+')':'');
    els.list.className=(state.mode==='list'?'tf-list':'tf-grid');
    els.scroll.className='tf-scroll tf-z'+state.zoom;
    els.list.replaceChildren();
    for(const item of shown)els.list.append(card(item));
    els.moreWrap.replaceChildren();
    if(more)els.moreWrap.append(btn('Show '+Math.min(more,Core.PAGE)+' more ('+more+' not shown yet)',()=>{state.pages+=1;draw()}));
    els.empty.replaceChildren();
    if(!items.length){
      const total=allItems().filter(item=>item.source!=='sent').length;
      const box=h('div','tf-empty');
      if(state.query.trim())box.append(h('strong',null,'Nothing matches "'+state.query.trim()+'".'),h('span',null,'Try fewer words, or press All files on the left to search everything.'));
      else if(state.view.type==='sent')box.append(h('strong',null,'Nothing sent to this class yet.'),h('span',null,'Use ⋯ then Send to class on a PDF or worksheet. It shows here, and you can stop sharing it any time.'));
      else if(!total&&state.view.type==='all')box.append(h('strong',null,'No files yet.'),h('span',null,'Press Upload PDF (or drag PDFs into this window). Whiteboards you draw are saved here by themselves.'));
      else if(state.view.type==='recent')box.append(h('strong',null,'Nothing opened yet.'),h('span',null,'Files you open or save show here first.'));
      else if(state.view.type==='folder')box.append(h('strong',null,'This folder is empty.'),h('span',null,'Drag a file onto the folder on the left, or use ⋯ then Move to folder.'));
      else box.append(h('strong',null,'Nothing here yet.'));
      els.empty.append(box);
    }
    els.hint.hidden=!state.hint;els.hintText.textContent=state.hint||'';els.hintAction.hidden=!state.worksheetStart;
    els.warn.textContent=warnings.join(' ');els.warn.hidden=!warnings.length;
    els.gridBtn.setAttribute('aria-pressed',String(state.mode==='grid'));els.listBtn.setAttribute('aria-pressed',String(state.mode==='list'));
    els.sort.value=state.sort;
    syncPicked();
  }
  async function refresh(force){
    setStatus('Loading…');
    try{await load(force);setStatus('');draw()}catch(error){setStatus(errorText(error))}
  }

  // ---------- The right-click / ⋯ menu ----------
  function hideMenu(){if(menu){menu.hidden=true;menu.replaceChildren()}document.removeEventListener('pointerdown',outside,true)}
  function outside(event){if(menu&&!menu.contains(event.target))hideMenu()}
  function showMenu(x,y,entries){
    if(!menu)return;
    menu.replaceChildren();
    for(const entry of entries){
      if(entry.sep){menu.append(h('hr'));continue}
      const item=btn(entry.text,()=>{hideMenu();void entry.fn()},entry.danger?'danger':'');item.setAttribute('role','menuitem');menu.append(item);
    }
    menu.hidden=false;
    const w=menu.offsetWidth,hh=menu.offsetHeight;
    menu.style.left=Math.max(6,Math.min(x,innerWidth-w-6))+'px';
    menu.style.top=Math.max(6,Math.min(y,innerHeight-hh-6))+'px';
    document.addEventListener('pointerdown',outside,true);
    menu.querySelector('button')?.focus();
  }

  // ---------- Adding PDFs (button or drag and drop) ----------
  let uploading=false;
  async function addFiles(files,folderId){
    const pdfs=[...files].filter(file=>/pdf$/i.test(file.type)||/\.pdf$/i.test(file.name));
    // HTML activities become Interactive files.
    const htmls=[...files].filter(file=>window.ClassPointerInteractiveCore?.isHtmlFile(file)&&!pdfs.includes(file));
    const skipped=files.length-pdfs.length-htmls.length;
    if(!pdfs.length&&!htmls.length){setStatus('Only PDF or HTML (webpage) files can be added here.');return}
    if(!pdfs.length){await addInteractives(htmls,folderId,skipped);return}
    if(uploading){setStatus('Please wait: another upload is still going.');return}
    uploading=true;els.upload.disabled=true;
    const placed=[];let failed=0;
    try{
      for(let i=0;i<pdfs.length;i+=1){
        const file=pdfs[i],prefix='Uploading '+(i+1)+' of '+pdfs.length+': '+file.name;
        setStatus(prefix+' 0%');
        try{const id=await LIB().upload(file,percent=>setStatus(prefix+' '+percent+'%'));placed.push(id)}
        catch(error){failed+=1;setStatus(errorText(error))}
      }
      if(folderId&&placed.length)changePrefs(Core.moveItems(prefs,placed.map(id=>'p-'+id.replace(/\.pdf$/i,'')),folderId));
      await refresh(true);
      setStatus((placed.length?'Added '+placed.length+' PDF'+(placed.length===1?'':'s')+' to My files.':'')+(failed?' '+failed+' could not be added.':'')+(skipped?' '+skipped+' file'+(skipped===1?' was':'s were')+' not a PDF.':''));
    }finally{uploading=false;els.upload.disabled=false}
    if(htmls.length)await addInteractives(htmls,folderId,0);
  }
  async function addInteractives(files,folderId,skipped){
    if(uploading){setStatus('Please wait: another upload is still going.');return}
    if(!IA()?.keep){setStatus('Interactive is not ready yet. Refresh the page and try again.');return}
    uploading=true;els.upload.disabled=true;
    const placed=[];let failed=0;
    try{
      for(const file of files){
        setStatus('Adding '+file.name+'…');
        try{
          const html=await file.text(),problem=window.ClassPointerInteractiveCore.sizeProblem(html);
          if(problem)throw Error(problem);
          const id=await IA().keep(window.ClassPointerInteractiveCore.nameFromFile(file.name),html,{strict:true});
          if(id)placed.push(id);else failed+=1;
        }catch(error){failed+=1;setStatus(file.name+': '+(error&&error.message||'could not be added'))}
      }
      if(folderId&&placed.length)changePrefs(Core.moveItems(prefs,placed.map(id=>'i-'+id),folderId));
      await refresh(true);
      setStatus((placed.length?'Added '+placed.length+' Interactive activit'+(placed.length===1?'y':'ies')+' to My files.':'')+(failed?' '+failed+' could not be added.':'')+(skipped?' '+skipped+' file'+(skipped===1?' was':'s were')+' not a PDF or HTML file.':''));
    }finally{uploading=false;els.upload.disabled=false}
  }
  function dropOn(event,folderId){
    const key=event.dataTransfer?.getData('text/x-ftt-key');
    if(key){if(changePrefs(Core.moveItems(prefs,[key],folderId)))draw();return}
    if(event.dataTransfer?.files?.length)void addFiles(event.dataTransfer.files,folderId||(state.view.type==='folder'?state.view.id:''));
  }

  function build(){
    dlg=h('dialog','tf-dialog');dlg.id='fttTeacherFiles';dlg.setAttribute('aria-label','My files');
    const head=h('div','tf-head');
    els.search=h('input','tf-search');els.search.type='search';els.search.placeholder='Search all my files';els.search.setAttribute('aria-label','Search my files');
    els.search.addEventListener('input',()=>{state.query=els.search.value;state.pages=1;state.selected.clear();state.anchor=null;if(state.query.trim()&&state.view.type!=='all'&&state.view.type!=='sent'){/* search inside the folder you are in */}draw()});
    els.upload=btn('⬆ Upload PDF',()=>els.picker.click(),'main');
    els.picker=h('input');els.picker.type='file';els.picker.accept='application/pdf,.pdf,.html,.htm,text/html';els.picker.multiple=true;els.picker.hidden=true;
    els.picker.addEventListener('change',()=>{const files=[...els.picker.files];els.picker.value='';if(files.length)void addFiles(files,state.view.type==='folder'?state.view.id:'')});
    const closeBtn=btn('✕',()=>close());closeBtn.setAttribute('aria-label','Close My files');
    head.append(h('h2',null,'📂 My files'),els.search,els.upload,els.picker,h('span','tf-spacer'),closeBtn);
    const body=h('div','tf-body');
    els.nav=h('nav','tf-nav');els.nav.setAttribute('aria-label','Folders and views');
    const main=h('div','tf-main');
    const bar=h('div','tf-bar');
    els.title=h('h3');
    els.sort=h('select');els.sort.setAttribute('aria-label','Sort by');
    for(const [value,text] of Core.SORTS)els.sort.append(Object.assign(h('option',null,text),{value}));
    els.sort.addEventListener('change',()=>{state.sort=els.sort.value;remember('sort',state.sort);state.pages=1;draw()});
    const sortLabel=h('label',null,'Sort ');sortLabel.append(els.sort);
    els.gridBtn=btn('▦ Grid',()=>{state.mode='grid';remember('mode','grid');draw()});els.listBtn=btn('☰ List',()=>{state.mode='list';remember('mode','list');draw()});
    const seg=h('div','tf-seg');seg.setAttribute('role','group');seg.setAttribute('aria-label','View');seg.append(els.gridBtn,els.listBtn);
    const zoom=h('div','tf-seg');zoom.setAttribute('role','group');zoom.setAttribute('aria-label','Size');
    const smaller=btn('−',()=>{state.zoom=Math.max(0,state.zoom-1);remember('zoom',state.zoom);draw()}),bigger=btn('＋',()=>{state.zoom=Math.min(4,state.zoom+1);remember('zoom',state.zoom);draw()});
    smaller.setAttribute('aria-label','Smaller thumbnails: see more files');bigger.setAttribute('aria-label','Bigger thumbnails');zoom.append(smaller,bigger);
    els.pickAll=btn('☑ Select all',()=>pickAll());els.pickAll.setAttribute('aria-label','Select all files here');els.pickAll.hidden=true;
    els.barMain=h('div','tf-barset');els.barMain.append(els.title,h('span','tf-spacer'),els.pickAll,sortLabel,seg,zoom);
    // While files are picked, the same row shows what can be done with them (so nothing moves down and nothing is covered).
    els.selBar=h('div','tf-barset tf-selbar');els.selBar.hidden=true;els.selBar.setAttribute('role','toolbar');els.selBar.setAttribute('aria-label','Picked files');
    els.selCount=h('strong',null,'');els.selCount.setAttribute('aria-live','polite');
    els.selAll=btn('Select all',()=>pickAll());
    const selClear=btn('Clear',()=>clearPicked());selClear.setAttribute('aria-label','Clear the picked files');
    els.selBar.append(els.selCount,els.selAll,selClear,h('span','tf-spacer'),btn('Move to folder…',()=>void movePicked()),btn('Send to class…',()=>void sendPicked()),btn('Delete',()=>void deletePicked(),'danger'));
    bar.append(els.barMain,els.selBar);
    els.status=h('p','tf-status');els.status.setAttribute('role','status');els.status.setAttribute('aria-live','polite');
    els.warn=h('p','tf-warn');els.warn.hidden=true;
    els.hint=h('div','tf-hint');els.hintText=h('span');
    els.hintAction=btn('⬆ Upload a PDF and add answer boxes',()=>{close();LIB().chooseWorksheet()},'main');
    els.hint.append(els.hintText,els.hintAction);els.hint.hidden=true;
    els.scroll=h('div','tf-scroll tf-z2');els.list=h('div','tf-grid');els.empty=h('div');els.moreWrap=h('div','tf-more-wrap');
    els.scroll.append(els.list,els.empty,els.moreWrap);
    // Dropping PDFs from the computer anywhere on the list adds them (into the folder you are looking at).
    let depth=0;
    els.scroll.addEventListener('dragenter',event=>{if(event.dataTransfer?.types?.includes('Files')){depth+=1;els.scroll.classList.add('drop')}});
    els.scroll.addEventListener('dragover',event=>{if(event.dataTransfer?.types?.includes('Files')||event.dataTransfer?.types?.includes('text/x-ftt-key'))event.preventDefault()});
    els.scroll.addEventListener('dragleave',()=>{depth=Math.max(0,depth-1);if(!depth)els.scroll.classList.remove('drop')});
    els.scroll.addEventListener('drop',event=>{event.preventDefault();depth=0;els.scroll.classList.remove('drop');if(event.dataTransfer?.files?.length)void addFiles(event.dataTransfer.files,state.view.type==='folder'?state.view.id:'')});
    // Reaching the bottom shows the next files by itself, so hundreds of files never load at once.
    if(typeof IntersectionObserver==='function'){
      const more=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)&&els.moreWrap.firstChild){state.pages+=1;draw()}},{root:els.scroll,rootMargin:'300px'});
      more.observe(els.moreWrap);
    }
    main.append(bar,els.status,els.warn,els.hint,els.scroll);
    body.append(els.nav,main);
    menu=h('div','tf-menu');menu.setAttribute('role','menu');menu.hidden=true;
    dlg.append(head,body,menu);
    for(const type of ['keydown','keyup','paste'])dlg.addEventListener(type,event=>event.stopPropagation());
    dlg.addEventListener('keydown',event=>{if(event.key!=='Escape')return;if(menu&&!menu.hidden){event.preventDefault();hideMenu()}else if(state.selected.size){event.preventDefault();clearPicked()}});
    // Dropping a file anywhere else in the window must not make the browser open it.
    dlg.addEventListener('dragover',event=>event.preventDefault());dlg.addEventListener('drop',event=>event.preventDefault());
    dlg.addEventListener('click',event=>{if(event.target===dlg)close()});
    document.body.append(dlg);
  }

  async function openWindow(options){
    const opts=options&&typeof options==='object'&&!(options instanceof Event)?options:{};
    if(!dlg)build();
    const known=['all','recent','starred','whiteboard','pdf','worksheet','templates','sent'];
    state.view=known.includes(opts.view)?{type:opts.view}:state.view.type==='folder'&&prefs.folders.some(folder=>folder.id===state.view.id)?state.view:{type:'all'};
    state.hint=opts.hint||'';state.worksheetStart=!!opts.worksheetStart;state.query='';state.selected.clear();state.anchor=null;els.search.value='';state.pages=1;
    if(!dlg.open)dlg.showModal();
    els.search.focus();
    draw();
    await refresh(true);
    return true;
  }

  // ---------- For the start screen ----------
  // The teacher's last files (opened or saved most recently), as plain items. null when they cannot be read.
  async function recentFiles(count=6){
    try{await load(false)}catch(_){return null}
    return Core.recent(allItems(),count);
  }
  function thumbInto(item){return thumbBox(item)}
  window.FTTTeacherFiles={open:openWindow,close,recent:recentFiles,openItem:item=>openItem(item,text=>{if(text)toastFail({message:text})}),thumb:thumbInto,reload:()=>load(true)};
})();
