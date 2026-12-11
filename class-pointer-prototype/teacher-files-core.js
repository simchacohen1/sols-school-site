'use strict';
// Teacher "My files" (File Explorer style): the rules that need no browser. One list for everything a teacher keeps:
// whiteboards, PDFs and fill-in worksheets, plus the worksheets already sent to the class. Folders, stars and "last opened"
// are the teacher's own small settings file. Searching, sorting, filtering and paging work the same for 10 files or 1000.
(function(root){
  const MAX_FOLDERS=200,MAX_NAME=60,MAX_KEYS=6000,MAX_OPENED=60;
  const KEY=/^[-A-Za-z0-9_]{1,90}$/;
  const clean=(value,max=MAX_NAME)=>String(value==null?'':value).replace(/[\u0000-\u001f\u007f<>]/g,'').replace(/\s+/g,' ').trim().slice(0,max);
  const newId=()=>{try{if(crypto.randomUUID)return crypto.randomUUID().replace(/-/g,'').slice(0,24)}catch(_){/* falls back below */}return (Date.now().toString(36)+Math.random().toString(36).slice(2,12)).slice(0,24)};

  // ---------- The teacher's own settings ----------
  const emptyPrefs=()=>({version:1,folders:[],place:{},starred:{},opened:{}});
  function cleanPrefs(raw){
    const out=emptyPrefs();
    if(!raw||typeof raw!=='object'||raw.version!==1)return out;
    const seen=new Set();
    for(const row of Array.isArray(raw.folders)?raw.folders:[]){
      const name=clean(row?.name);
      if(!row||typeof row.id!=='string'||!KEY.test(row.id)||!name||seen.has(row.id)||out.folders.length>=MAX_FOLDERS)continue;
      if(out.folders.some(folder=>folder.name.toLowerCase()===name.toLowerCase()))continue;
      seen.add(row.id);out.folders.push({id:row.id,name});
    }
    let count=0;
    for(const [key,folderId] of Object.entries(raw.place&&typeof raw.place==='object'?raw.place:{})){
      if(count>=MAX_KEYS)break;
      if(KEY.test(key)&&seen.has(folderId)){out.place[key]=folderId;count+=1}
    }
    for(const [key,value] of Object.entries(raw.starred&&typeof raw.starred==='object'?raw.starred:{})){
      if(count>=MAX_KEYS)break;
      if(KEY.test(key)&&value===true){out.starred[key]=true;count+=1}
    }
    const opened=Object.entries(raw.opened&&typeof raw.opened==='object'?raw.opened:{}).filter(([key,time])=>KEY.test(key)&&Number.isFinite(time)&&time>0).sort((a,b)=>b[1]-a[1]).slice(0,MAX_OPENED);
    for(const [key,time] of opened)out.opened[key]=time;
    return out;
  }
  function addFolder(prefs,name,id=newId()){
    const text=clean(name);
    if(!text)return{error:'Type a name for the folder.'};
    if(prefs.folders.length>=MAX_FOLDERS)return{error:'You already have '+MAX_FOLDERS+' folders.'};
    if(prefs.folders.some(folder=>folder.name.toLowerCase()===text.toLowerCase()))return{error:'You already have a folder with that name.'};
    return{prefs:{...prefs,folders:[...prefs.folders,{id,name:text}]},id};
  }
  function renameFolder(prefs,id,name){
    const text=clean(name);
    if(!prefs.folders.some(folder=>folder.id===id))return{error:'That folder is not there any more.'};
    if(!text)return{error:'Type a name for the folder.'};
    if(prefs.folders.some(folder=>folder.id!==id&&folder.name.toLowerCase()===text.toLowerCase()))return{error:'You already have a folder with that name.'};
    return{prefs:{...prefs,folders:prefs.folders.map(folder=>folder.id===id?{id,name:text}:folder)}};
  }
  // Deleting a folder never deletes files: they go back to "no folder".
  function removeFolder(prefs,id){
    if(!prefs.folders.some(folder=>folder.id===id))return{error:'That folder is not there any more.'};
    return{prefs:{...prefs,folders:prefs.folders.filter(folder=>folder.id!==id),place:Object.fromEntries(Object.entries(prefs.place).filter(([,folderId])=>folderId!==id))}};
  }
  // keys: one key or a list. folderId '' puts them back to no folder.
  function moveItems(prefs,keys,folderId){
    const list=(Array.isArray(keys)?keys:[keys]).filter(key=>KEY.test(key));
    if(!list.length)return{error:'That file cannot be moved.'};
    if(folderId&&!prefs.folders.some(folder=>folder.id===folderId))return{error:'That folder is not there any more.'};
    const place={...prefs.place};
    for(const key of list){if(folderId)place[key]=folderId;else delete place[key]}
    return{prefs:{...prefs,place}};
  }
  function setStar(prefs,key,value){
    if(!KEY.test(key))return{error:'That file cannot be starred.'};
    const starred={...prefs.starred};
    if(value)starred[key]=true;else delete starred[key];
    return{prefs:{...prefs,starred}};
  }
  function markOpened(prefs,key,time=Date.now()){
    if(!KEY.test(key))return prefs;
    return cleanPrefs({...prefs,opened:{...prefs.opened,[key]:time}});
  }
  // Settings for files that are gone are dropped, so the saved file stays small.
  function prune(prefs,items){
    const keys=new Set(items.map(item=>item.key));
    const keep=object=>Object.fromEntries(Object.entries(object).filter(([key])=>keys.has(key)));
    return{...prefs,place:keep(prefs.place),starred:keep(prefs.starred),opened:keep(prefs.opened)};
  }

  // ---------- Items ----------
  // boards: [{id,name,subject,template,savedAt,boardPages}]   pdfs: [{id,name,updated,boxes,size,page}]   sent: [{id,name,subject,sentAt}]
  // Every item: {key,source:'board'|'pdf'|'sent',kind:'whiteboard'|'pdf'|'worksheet',name,time,subject,template,folder,starred,opened,recent}
  // interactives: [{id,name,savedAt,size}] (Class Pointer Interactive: HTML activities)
  function buildItems({boards=[],pdfs=[],sent=[],interactives=[]},prefs){
    const settings=prefs||emptyPrefs(),folderIds=new Set(settings.folders.map(folder=>folder.id)),items=[];
    for(const file of boards){
      if(!file||!file.id)continue;
      items.push({key:'b-'+file.id,source:'board',kind:'whiteboard',id:file.id,name:clean(file.name,100)||'Whiteboard',time:Number(file.savedAt)||0,subject:file.subject||'',template:!!file.template,pages:Number(file.boardPages)||1,file});
    }
    for(const file of pdfs){
      if(!file||!file.id)continue;
      const id=String(file.id).replace(/\.pdf$/i,''),boxes=Number(file.boxes)||0;
      items.push({key:'p-'+id,source:'pdf',kind:boxes?'worksheet':'pdf',id:file.id,name:clean(file.name,100)||'PDF',time:Number(file.updated)||0,subject:'',template:false,boxes,size:Number(file.size)||0,file});
    }
    for(const file of interactives){
      if(!file||!file.id)continue;
      items.push({key:'i-'+file.id,source:'interactive',kind:'interactive',id:file.id,name:clean(file.name,100)||'Interactive',time:Number(file.savedAt)||0,subject:'',template:false,size:Number(file.size)||0,file});
    }
    for(const sheet of sent){
      if(!sheet||!sheet.id)continue;
      items.push({key:'s-'+sheet.id,source:'sent',kind:'worksheet',id:sheet.id,name:clean(sheet.name,100)||'Worksheet',time:Number(sheet.sentAt)||0,subject:sheet.subject||'',template:false,sent:true,file:sheet});
    }
    for(const item of items){
      item.folder=item.source!=='sent'&&folderIds.has(settings.place[item.key])?settings.place[item.key]:'';
      item.starred=!!settings.starred[item.key];
      item.opened=Number(settings.opened[item.key])||0;
      item.recent=Math.max(item.time,item.opened);
    }
    return items;
  }

  // view: {type:'all'|'recent'|'starred'|'whiteboard'|'pdf'|'worksheet'|'interactive'|'templates'|'sent'|'folder',id}
  // "Sent to this class" holds only what was sent; every other view hides those server copies (the library file is the original).
  function filterItems(items,view){
    const type=view?.type||'all',mine=items.filter(item=>item.source!=='sent');
    if(type==='sent')return items.filter(item=>item.source==='sent');
    if(type==='recent')return mine.filter(item=>item.recent>0);
    if(type==='starred')return mine.filter(item=>item.starred);
    if(type==='whiteboard')return mine.filter(item=>item.kind==='whiteboard'&&!item.template);
    if(type==='templates')return mine.filter(item=>item.template);
    if(type==='pdf')return mine.filter(item=>item.kind==='pdf');
    if(type==='worksheet')return mine.filter(item=>item.kind==='worksheet');
    if(type==='interactive')return mine.filter(item=>item.kind==='interactive');
    if(type==='folder')return mine.filter(item=>item.folder===view.id);
    return mine;
  }
  // Every word typed must appear in the name, subject, type, folder name or "starred"/"template".
  function search(items,query,prefs){
    const words=clean(query,200).toLowerCase().split(/\s+/).filter(Boolean);
    if(!words.length)return items;
    const folderName=new Map((prefs?.folders||[]).map(folder=>[folder.id,folder.name.toLowerCase()]));
    return items.filter(item=>{
      const text=(item.name+' '+item.subject+' '+typeLabel(item.kind)+' '+(item.template?'template ':'')+(item.starred?'starred ':'')+(item.sent?'sent ':'')+(folderName.get(item.folder)||'')).toLowerCase();
      return words.every(word=>text.includes(word));
    });
  }
  function typeLabel(kind){return kind==='worksheet'?'Worksheet':kind==='pdf'?'PDF':kind==='interactive'?'Interactive':'Whiteboard'}
  const byName=(a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'});
  const SORTS=[['date-desc','Newest first'],['date-asc','Oldest first'],['name-asc','Name A to Z'],['name-desc','Name Z to A'],['type','Type'],['opened','Last opened']];
  function sortItems(items,sort='date-desc'){
    const list=[...items];
    if(sort==='date-asc')return list.sort((a,b)=>a.time-b.time||byName(a,b));
    if(sort==='name-asc')return list.sort((a,b)=>byName(a,b)||b.time-a.time);
    if(sort==='name-desc')return list.sort((a,b)=>byName(b,a)||b.time-a.time);
    if(sort==='type'){const order={whiteboard:0,pdf:1,worksheet:2,interactive:3};return list.sort((a,b)=>order[a.kind]-order[b.kind]||b.time-a.time||byName(a,b))}
    if(sort==='opened')return list.sort((a,b)=>b.recent-a.recent||byName(a,b));
    return list.sort((a,b)=>b.time-a.time||byName(a,b));
  }
  // The teacher's last files: most recently opened or saved first, the library's own copies only.
  function recent(items,count=6){
    return sortItems(items.filter(item=>item.source!=='sent'&&item.recent>0),'opened').slice(0,count);
  }
  // Pages for a long list: the first page now, more on request.
  const PAGE=60;
  function page(items,pages=1,size=PAGE){return{shown:items.slice(0,pages*size),more:Math.max(0,items.length-pages*size)}}
  // Counts for the left side (one pass).
  function counts(items,prefs){
    const out={all:0,recent:0,starred:0,whiteboard:0,pdf:0,worksheet:0,interactive:0,templates:0,sent:0,folders:{}};
    for(const folder of prefs?.folders||[])out.folders[folder.id]=0;
    for(const item of items){
      if(item.source==='sent'){out.sent+=1;continue}
      out.all+=1;if(item.recent>0)out.recent+=1;if(item.starred)out.starred+=1;
      if(item.template)out.templates+=1;else if(item.kind==='whiteboard')out.whiteboard+=1;
      if(item.kind==='pdf')out.pdf+=1;if(item.kind==='worksheet')out.worksheet+=1;if(item.kind==='interactive')out.interactive+=1;
      if(item.folder&&item.folder in out.folders)out.folders[item.folder]+=1;
    }
    return out;
  }
  // Boards saved before names came from the words on them carry the page's title ("Pointer Classroom · Nov 29",
  // "Whiteboard still on – …"). Those, and only those, are renamed from their content.
  const DEFAULT_BOARD_NAME=/^(?:⚠\s*)?(?:whiteboard still on|(?:pointer classroom|class pointer|classroom)\s*(?:[·–—-]|$))/i;
  const isDefaultBoardName=name=>DEFAULT_BOARD_NAME.test(String(name||'').trim());
  const api={MAX_FOLDERS,isDefaultBoardName,PAGE,SORTS,clean,newId,emptyPrefs,cleanPrefs,addFolder,renameFolder,removeFolder,moveItems,setStar,markOpened,prune,buildItems,filterItems,search,sortItems,recent,page,counts,typeLabel};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.FTTTeacherFilesCore=api;
})(typeof window==='undefined'?globalThis:window);
