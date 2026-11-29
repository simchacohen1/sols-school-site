/* Shorashim teacher library: My Library, Shared by teachers, Assigned.
   Pure logic lives in library-core.js. Nothing here deletes class words or student progress. */
(function(){
'use strict';
const L=window.FTT_LIBRARY,U=window.B3ShorashimUnits;
if(!L||!U)return;
const WS=(window.B3SiteSettings&&window.B3SiteSettings.workspaceId)||'b3-2026';
const SHARED_ROOT='shorashimSharedLists';
const lib={view:'mine',classes:[],shared:[],sharedState:'idle',ready:false,names:{}};
let host=null,dlg=null;

const tick=ms=>new Promise(r=>setTimeout(r,ms));
const sharedFlags=()=>(teacherLibrary.settings&&teacherLibrary.settings.sharedLists)||{};
const myLists=()=>L.listsOf(teacherLibrary.catalog,teacherLibrary.settings);
const otherClasses=()=>lib.classes.filter(c=>c.id!==CLASS_ID);

function currentClass(){
  return {id:CLASS_ID,name:lib.names[CLASS_ID]||CLASS_ID,catalog:state.catalog,settings:state.settings,students:lib.members||[]};
}
function allClasses(){return [currentClass(),...otherClasses()];}

async function loadClassInfo(id){
  const cls=(await db.ref(`b3Games/workspaces/${WS}/classes/${id}`).once('value')).val()||{};
  const members=Object.entries(cls.members||{}).filter(([,m])=>m&&m.active!==false).map(([sid,m])=>({id:sid,name:String(m.name||sid)})).sort((a,b)=>a.name.localeCompare(b.name));
  return {name:String(cls.name||id),members};
}
async function loadClasses(){
  const ids=((activeTeacherAccess&&activeTeacherAccess.classIds)||[]).filter(id=>/^[A-Za-z0-9_-]{1,100}$/.test(id)&&id!==CLASS_ID);
  const cur=await loadClassInfo(CLASS_ID).catch(()=>({name:CLASS_ID,members:[]}));
  lib.names[CLASS_ID]=cur.name;lib.members=cur.members;
  lib.classes=[];
  for(const id of ids){
    try{
      const info=await loadClassInfo(id);
      const [cat,set]=await Promise.all([db.ref(`${ROOT}/classes/${id}/catalog`).once('value'),db.ref(`${ROOT}/classes/${id}/settings`).once('value')]);
      lib.names[id]=info.name;
      lib.classes.push({id,name:info.name,catalog:U.withAllTracks(cat.val()),settings:set.val()||{},students:info.members});
    }catch(err){console.warn('Could not read class',id,err);}
  }
}
async function loadShared(){
  lib.sharedState='loading';
  try{
    const all=(await db.ref(SHARED_ROOT).once('value')).val()||{};
    const me=teacherLibraryUid,out=[];
    for(const [uid,lists] of Object.entries(all)){
      if(uid===me||!lists||typeof lists!=='object')continue;
      for(const [sk,rec] of Object.entries(lists))if(rec&&rec.title)out.push({uid,sk,...rec,items:Object.values(rec.items||{})});
    }
    lib.shared=out.sort((a,b)=>String(a.title).localeCompare(String(b.title)));
    lib.sharedState='ok';
  }catch(err){lib.sharedState='unavailable';console.warn('Shared lists are not available',err);}
}

// Everything that is in this class but not yet in the library is copied in (copy only), so nothing is left out.
async function syncClassIntoLibrary(){
  const have=new Set(U.withAllTracks(teacherLibrary.catalog).shorashim.map(i=>String(i.id)));
  const missing=U.withAllTracks(state.catalog).shorashim.some(i=>i&&!have.has(String(i.id)));
  if(missing)await saveClassToLibrary();
}

/* ---------- rendering ---------- */
function cardHtml(o){
  const badge=o.shared?'<span class="lib-badge shared">Shared</span>':'<span class="lib-badge mine">Mine</span>';
  const line=o.assigned.length?esc(L.assignedLine(o.assigned)):'Not assigned';
  return `<div class="lib-card${o.assigned.length?' is-assigned':''}" data-key="${esc(o.key)}"><div class="lib-head">${badge}<b class="lib-title">${esc(o.title)}</b></div>
  <div class="lib-meta">${o.count} word${o.count===1?'':'s'}${o.by?` · by ${esc(o.by)}`:''}</div>
  <div class="lib-assigned ${o.assigned.length?'on':'off'}">${line}</div>
  <div class="lib-actions">${o.actions}</div></div>`;
}
function btn(a,label,extra=''){return `<button type="button" class="ghost lib-btn${extra}" data-lib="${a}">${label}</button>`;}
function render(){
  if(!host)return;
  const tabs=[['mine','My Library'],['shared','Shared by teachers'],['assigned','Assigned']];
  const lists=myLists(),flags=sharedFlags();
  const mineCards=lists.map(l=>({key:l.key,title:l.label,count:l.count,assigned:L.assignmentsFor(l,allClasses()),
    actions:btn('assign','Assign')+btn('edit','Edit words')+btn('rename','Rename')+`<label class="lib-share"><input type="checkbox" data-lib="share" ${flags[L.storageKey(l.key)]?'checked':''}> Shared</label>`+btn('delete','Delete',' danger-text')}));
  let body='';
  if(lib.view==='mine'){
    body=`<div class="lib-grid">${mineCards.map(cardHtml).join('')||'<div class="lib-empty">No lists yet.</div>'}</div>`;
  }else if(lib.view==='assigned'){
    const a=mineCards.filter(c=>c.assigned.length);
    body=`<div class="lib-grid">${a.map(cardHtml).join('')||'<div class="lib-empty">Nothing assigned.</div>'}</div>`;
  }else{
    if(lib.sharedState==='loading')body='<div class="lib-empty">Loading…</div>';
    else if(lib.sharedState==='unavailable')body='<div class="lib-empty">Shared lists are not available yet.</div>';
    else{
      const mineKeys=new Map(lists.map(l=>[l.key,l]));
      body=`<div class="lib-grid">${lib.shared.map(s=>{
        const own=mineKeys.get(s.key&&s.uid?s.key:'');
        return cardHtml({key:`${s.uid}|${s.sk}`,title:s.title,count:s.count||s.items.length,by:s.ownerName,shared:true,assigned:own?L.assignmentsFor(own,allClasses()):[],
          actions:btn('preview','Preview')+btn('copy','Copy to my library',' primary')});
      }).join('')||'<div class="lib-empty">No lists shared yet.</div>'}</div>`;
    }
  }
  host.innerHTML=`<div class="lib-bar"><div class="lib-tabs" role="tablist">${tabs.map(([v,t])=>`<button type="button" role="tab" class="lib-tab${lib.view===v?' on':''}" data-view="${v}">${t}${v==='mine'?` <span class="lib-count">${lists.length}</span>`:v==='assigned'?` <span class="lib-count">${mineCards.filter(c=>c.assigned.length).length}</span>`:''}</button>`).join('')}</div>${lib.view==='mine'?'<button type="button" class="primary lib-new" data-lib="new">+ New list</button>':''}</div>${body}`;
  host.querySelectorAll('[data-view]').forEach(b=>b.onclick=async()=>{lib.view=b.dataset.view;if(lib.view==='shared'&&lib.sharedState!=='ok'){lib.sharedState='loading';render();await loadShared();}render();});
  host.querySelectorAll('[data-lib]').forEach(el=>{
    const a=el.dataset.lib,key=(el.closest('.lib-card')||{dataset:{}}).dataset.key;
    if(el.type==='checkbox')el.onchange=()=>toggleShare(key,el.checked);
    else el.onclick=()=>act(a,key);
  });
}
const listByKey=key=>myLists().find(l=>l.key===key);
async function act(a,key){
  try{
    if(a==='new')return await newList();
    if(a==='assign')return openAssign(key);
    if(a==='edit')return openEdit(key);
    if(a==='rename')return await renameList(key);
    if(a==='delete')return await deleteList(key);
    if(a==='preview')return openPreview(key);
    if(a==='copy')return await copyShared(key);
  }catch(err){console.error('Library action failed',err);status('⚠️ That did not work. Please try again.','error');alert('That did not work. Please try again.');}
}

/* ---------- dialog shell ---------- */
function openDialog(html){
  if(!dlg){dlg=document.createElement('dialog');dlg.id='libraryDialog';document.body.appendChild(dlg);}
  dlg.innerHTML=`<form method="dialog" class="dialog-card wide lib-dialog">${html}</form>`;
  dlg.querySelectorAll('[data-close]').forEach(b=>b.onclick=e=>{e.preventDefault();dlg.close();});
  dlg.showModal();return dlg;
}

/* ---------- library writes ---------- */
async function writeLibrarySettings(patch){
  const ref=libraryRef();
  for(const [path,val] of Object.entries(patch))await ref.child('settings/'+path).set(val);
  const v=(await ref.once('value')).val()||{};
  teacherLibrary={catalog:U.withAllTracks(v.catalog),settings:v.settings||{}};
}
async function writeLibraryCatalog(items){
  const c=U.withAllTracks(teacherLibrary.catalog);c.shorashim=items;
  await libraryRef().child('catalog').set(c);
  teacherLibrary.catalog=c;
}
async function newList(){
  const name=(prompt('Name of the new list')||'').trim();if(!name)return;
  if(myLists().some(l=>l.label.toLowerCase()===name.toLowerCase()))return alert('You already have a list with that name.');
  const named=asNames();named.push(name);
  await writeLibrarySettings({'namedLists/shorashim':named});
  status('☁️ Saved');render();
}
const asNames=()=>[...(Array.isArray(teacherLibrary.settings?.namedLists?.shorashim)?teacherLibrary.settings.namedLists.shorashim:[])];
async function renameList(key){
  const l=listByKey(key);if(!l)return;
  const name=(prompt('New name',l.label)||'').trim();if(!name||name===l.label)return;
  const sk=L.storageKey(key);
  await writeLibrarySettings({['unitLabels/'+sk]:name});
  if(l.ids.length&&lib.classes.length+1){ // the same label in this class, so students and teacher see one name
    await db.ref(`${teacherSettingsPath()}/unitLabels/${sk}`).set(name);
    state.settings.unitLabels={...(state.settings.unitLabels||{}),[sk]:name};
  }
  await republishIfShared(key);
  status('☁️ Saved');render();
}
async function deleteList(key){
  const l=listByKey(key);if(!l)return;
  const as=L.assignmentsFor(l,allClasses());
  if(as.length)return alert('This list is assigned. Unassign it first. Students keep their progress either way.');
  if(!confirm(`Delete "${l.label}" from your library? ${l.count} word${l.count===1?'':'s'} will be removed from the library only.`))return;
  const keep=U.withAllTracks(teacherLibrary.catalog).shorashim.filter(i=>U.unitKey(i)!==key);
  await writeLibraryCatalog(keep);
  const sk=L.storageKey(key);
  await writeLibrarySettings({'namedLists/shorashim':asNames().filter(n=>'list:'+n!==key),['unitLabels/'+sk]:null,['sharedLists/'+sk]:null});
  await db.ref(`${SHARED_ROOT}/${teacherLibraryUid}/${sk}`).set(null).catch(()=>{});
  status('☁️ Saved');render();
}

/* ---------- edit words ---------- */
function openEdit(key){
  const l=listByKey(key);if(!l)return;
  const items=L.itemsOfList(teacherLibrary.catalog,key);
  const text=items.map(i=>`${i.front||i.hebrew||''} | ${i.english||''}`).join('\n');
  const d=openDialog(`<h3>${esc(l.label)}</h3><textarea id="libEditText" rows="12" style="width:100%" dir="auto" placeholder="הלך | walked"></textarea><div class="dialog-actions"><button type="button" class="ghost" data-close>Cancel</button><button type="button" class="primary" id="libEditSave">Save</button></div>`);
  d.querySelector('#libEditText').value=text;
  d.querySelector('#libEditSave').onclick=async()=>{
    const lines=d.querySelector('#libEditText').value.split('\n').map(s=>s.trim()).filter(Boolean);
    try{await saveEdit(key,lines,items);d.close();}catch(err){console.error(err);alert('Could not save. Please try again.');}
  };
}
async function saveEdit(key,lines,old){
  const byPair=new Map(old.map(i=>[`${i.front||i.hebrew||''}|${i.english||''}`,i]));
  const unit=key.startsWith('perek:')?{perek:Number(key.slice(6))}:{listName:key.slice(5)};
  let n=0;const next=[];
  for(const line of lines){
    const [f,...rest]=line.split('|'),front=(f||'').trim(),english=rest.join('|').trim();
    if(!front)continue;
    const hit=byPair.get(`${front}|${english}`);
    if(hit){next.push(hit);byPair.delete(`${front}|${english}`);continue;}
    next.push({id:`lib-${teacherLibraryUid.slice(0,8)}-${Date.now().toString(36)}-${n++}`,front,hebrew:front,english,art:[],artPool:[],hidden:false,...unit});
  }
  const others=U.withAllTracks(teacherLibrary.catalog).shorashim.filter(i=>U.unitKey(i)!==key);
  await writeLibraryCatalog([...others,...next]);
  // The class keeps what it has; new words are added to it when the list is assigned to it.
  const inClass=U.withAllTracks(state.catalog).shorashim.some(i=>U.unitKey(i)===key);
  if(inClass)await addListToClass(key);
  await republishIfShared(key);
  status('☁️ Saved');render();
}

/* ---------- assign ---------- */
async function addListToClass(key){
  const include=(item,track)=>track==='shorashim'&&U.unitKey(item)===key;
  const result=await db.ref(`${SPACE}/catalog`).transaction(cur=>U.mergeCatalogById(cur,teacherLibrary.catalog,include).catalog);
  if(result.committed)state.catalog=withAllTracks(result.snapshot.val()||state.catalog);
  const sk=L.storageKey(key),label=listByKey(key)?.label;
  if(label&&key.startsWith('list:')){
    const named=[...new Set([...(Array.isArray(state.settings.namedLists?.shorashim)?state.settings.namedLists.shorashim:[]),key.slice(5)])];
    await db.ref(`${teacherSettingsPath()}/namedLists/shorashim`).set(named);
    state.settings.namedLists={...(state.settings.namedLists||{}),shorashim:named};
  }
  if(label)await db.ref(`${teacherSettingsPath()}/unitLabels/${sk}`).set(label);
}
function openAssign(key){
  const l=listByKey(key);if(!l)return;
  const rec=L.assignmentRecord(state.settings,key),inClass=L.assignmentsFor(l,[currentClass()]).length>0;
  const mode=inClass?(rec.mode==='students'?'students':'class'):'none';
  const students=lib.members||[];
  const d=openDialog(`<h3>${esc(l.label)} <span class="mini-note">→ ${esc(lib.names[CLASS_ID]||CLASS_ID)}</span></h3>
  <label class="lib-opt"><input type="radio" name="libMode" value="class" ${mode==='class'?'checked':''}> Whole class</label>
  <label class="lib-opt"><input type="radio" name="libMode" value="students" ${mode==='students'?'checked':''}> Specific boys</label>
  <div id="libStudents" class="lib-students ${mode==='students'?'':'hidden'}">${students.map(s=>`<label class="lib-opt"><input type="checkbox" value="${esc(s.id)}" ${rec.students.includes(s.id)?'checked':''}> ${esc(s.name)}</label>`).join('')||'<span class="mini-note">No students in this class.</span>'}</div>
  <label class="lib-opt"><input type="radio" name="libMode" value="none" ${mode==='none'?'checked':''}> Not assigned</label>
  <div class="dialog-actions"><button type="button" class="ghost" data-close>Cancel</button><button type="button" class="primary" id="libAssignSave">Save</button></div>`);
  const sync=()=>d.querySelector('#libStudents').classList.toggle('hidden',d.querySelector('input[name=libMode]:checked').value!=='students');
  d.querySelectorAll('input[name=libMode]').forEach(r=>r.onchange=sync);
  d.querySelector('#libAssignSave').onclick=async()=>{
    const m=d.querySelector('input[name=libMode]:checked').value;
    const ids=[...d.querySelectorAll('#libStudents input:checked')].map(x=>x.value);
    if(m==='students'&&!ids.length)return alert('Tick at least one boy.');
    try{await saveAssign(key,m,ids);d.close();}catch(err){console.error(err);alert('Could not save. Please try again.');}
  };
}
async function saveAssign(key,mode,ids){
  status('☁️ Saving…','syncing');
  if(mode!=='none')await addListToClass(key);
  const next=L.setAssignment(state.settings,key,mode==='none'?{mode:'none'}:mode==='students'?{mode:'students',students:ids}:{mode:'class'});
  await db.ref(`${teacherSettingsPath()}/listAssignments`).set(next.listAssignments||null);
  state.settings=next;
  status('☁️ Saved');renderAll();
}

/* ---------- sharing ---------- */
async function publish(key){
  const l=listByKey(key);if(!l)return;
  const items=L.itemsOfList(teacherLibrary.catalog,key);
  const who=(firebase.auth().currentUser||{}).displayName||'A teacher';
  await db.ref(`${SHARED_ROOT}/${teacherLibraryUid}/${L.storageKey(key)}`).set(L.sharedRecord(l,items,who));
}
async function toggleShare(key,on){
  const sk=L.storageKey(key);
  try{
    if(on)await publish(key);else await db.ref(`${SHARED_ROOT}/${teacherLibraryUid}/${sk}`).set(null);
    await writeLibrarySettings({['sharedLists/'+sk]:on?true:null});
    status(on?'☁️ Shared with other teachers':'☁️ No longer shared');
  }catch(err){console.error(err);alert('Sharing is not available yet.');}
  render();
}
async function republishIfShared(key){if(sharedFlags()[L.storageKey(key)])await publish(key).catch(console.warn);}
function sharedBy(key){const [uid,sk]=key.split('|');return lib.shared.find(s=>s.uid===uid&&s.sk===sk);}
function openPreview(key){
  const s=sharedBy(key);if(!s)return;
  openDialog(`<h3>${esc(s.title)} <span class="mini-note">by ${esc(s.ownerName||'a teacher')} · ${s.items.length} words</span></h3><div class="lib-preview">${s.items.map(i=>`<div class="lib-prow"><span dir="rtl">${esc(i.front||i.hebrew||'')}</span><span>${esc(i.english||'')}</span></div>`).join('')}</div><div class="dialog-actions"><button type="button" class="ghost" data-close>Close</button><button type="button" class="primary" id="libPreviewCopy">Copy to my library</button></div>`)
    .querySelector('#libPreviewCopy').onclick=async()=>{dlg.close();await copyShared(key);};
}
async function copyShared(key){
  const s=sharedBy(key);if(!s)return;
  const r=L.copySharedIntoCatalog(teacherLibrary.catalog,{...s,key:s.key});
  await libraryRef().child('catalog').set(r.catalog);teacherLibrary.catalog=r.catalog;
  const sk=L.storageKey(r.listKey);
  await writeLibrarySettings({['unitLabels/'+sk]:s.title,...(r.listKey.startsWith('list:')?{'namedLists/shorashim':[...new Set([...asNames(),r.listKey.slice(5)])]}:{})});
  status(`☁️ Copied • ${r.added} word${r.added===1?'':'s'} added to your library`);
  lib.view='mine';render();
}

/* ---------- start ---------- */
async function init(){
  host=$('shorashimLibrary');if(!host||!libraryAvailable())return;
  host.classList.remove('hidden');
  const old=$('teacherLibraryPanel');if(old)old.classList.add('hidden'); // replaced by the library below; its code stays for the buttons' handlers
  try{
    await syncClassIntoLibrary();
    await loadClasses();
    lib.ready=true;render();
  }catch(err){console.error('Could not start the library',err);host.textContent='Could not load your library. Please reload.';}
}
let pending=0;
window.initShorashimLibrary=init;
window.renderShorashimLibrary=()=>{if(!lib.ready)return;clearTimeout(pending);pending=setTimeout(render,120);};
})();
