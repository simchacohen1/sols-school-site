/* Quizlet-style Shorashim library: pure helpers shared by the teacher page and the tests.
   A "list" is a unit (a perek, or a named list) of the shorashim words, as in units.js.
   MIGRATION RULE (nothing is rewritten or deleted): a list that is in a class's catalog and has no
   assignment record is assigned to the WHOLE class, exactly as before. Only a deliberate choice
   writes a record to class settings.listAssignments[<storage key>]:
     {mode:'class'}                    whole class (same as no record)
     {mode:'students', students:[id]}  only those students
     {mode:'none'}                     not assigned (words and every student's progress are kept)
   Shared lists are copies published at shorashimSharedLists/<teacher uid>/<storage key>. */
(function(root){
'use strict';
const U=root.B3ShorashimUnits||(typeof require==='function'?require('./units.js'):null);
const key=k=>U.labelStorageKey(k);
const asObj=o=>o&&typeof o==='object'&&!Array.isArray(o)?o:{};
const asArr=a=>Array.isArray(a)?a:a&&typeof a==='object'?Object.values(a):[];

// Lists of one catalog (words of the shorashim track), plus empty named lists.
function listsOf(catalog,settings){
  const items=U.withAllTracks(catalog).shorashim.filter(i=>i&&!i.bookletWeek);
  const labels=asObj(settings).unitLabels;
  const byKey=new Map(U.unitsFor(items,labels).map(u=>[u.key,{key:u.key,label:u.label,count:u.count,ids:[]}]));
  for(const i of items)byKey.get(U.unitKey(i)).ids.push(String(i.id));
  for(const name of asArr(asObj(asObj(settings).namedLists).shorashim)){
    const k='list:'+String(name).trim();
    if(name&&!byKey.has(k))byKey.set(k,{key:k,label:U.unitLabel(k,labels),count:0,ids:[]});
  }
  return [...byKey.values()].sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true}));
}
function assignmentRecord(settings,listKey){
  const r=asObj(asObj(settings).listAssignments)[key(listKey)];
  return r&&typeof r==='object'?{mode:r.mode==='students'||r.mode==='none'?r.mode:'class',students:asArr(r.students).map(String)}:{mode:'class',students:[]};
}
// classes: [{id,name,catalog,settings,students:[{id,name}]}]. A class has a list when any of the list's word ids is in its catalog.
function assignmentsFor(list,classes){
  const out=[];
  const ids=new Set(list.ids.map(String));
  for(const c of classes||[]){
    const has=U.withAllTracks(c.catalog).shorashim.some(i=>i&&ids.has(String(i.id))&&!i.hidden);
    if(!has)continue;
    const rec=assignmentRecord(c.settings,list.key);
    if(rec.mode==='none')continue;
    const names=rec.mode==='students'?rec.students.map(id=>(asArr(c.students).find(s=>s.id===id)||{}).name||id):[];
    out.push({classId:c.id,className:c.name||c.id,mode:rec.mode,studentIds:rec.students,studentNames:names});
  }
  return out;
}
function assignedLine(assignments){
  if(!assignments.length)return 'Not assigned';
  return 'Assigned to: '+assignments.map(a=>a.mode==='students'?`${a.className} (${a.studentNames.join(', ')||'no students'})`:`${a.className} (whole class)`).join(' · ');
}
// Student side: is this word available to this student given the class settings?
function studentMayUse(item,settings,studentId){
  if(!item||item.bookletWeek)return true;
  const rec=asObj(asObj(settings).listAssignments)[key(U.unitKey(item))];
  if(!rec)return true;
  if(rec.mode==='none')return false;
  if(rec.mode==='students')return asArr(rec.students).map(String).includes(String(studentId));
  return true;
}
function setAssignment(settings,listKey,rec){
  const out={...asObj(settings)},all={...asObj(out.listAssignments)};
  if(!rec||rec.mode==='class')delete all[key(listKey)];
  else all[key(listKey)]=rec.mode==='students'?{mode:'students',students:[...new Set(rec.students.map(String))]}:{mode:'none'};
  if(Object.keys(all).length)out.listAssignments=all;else delete out.listAssignments;
  return out;
}
// Words of one list, as plain copies.
function itemsOfList(catalog,listKey){
  return U.withAllTracks(catalog).shorashim.filter(i=>i&&!i.bookletWeek&&U.unitKey(i)===listKey).map(i=>JSON.parse(JSON.stringify(i)));
}
function sharedRecord(list,items,ownerName){
  return {title:list.label,key:list.key,ownerName:String(ownerName||'A teacher'),count:items.length,items,updatedAt:Date.now()};
}
// Add a shared list's words to a library catalog. Existing words are never replaced.
function copySharedIntoCatalog(catalog,shared){
  const src={shorashim:asArr(shared.items)};
  const key0=shared.key||('list:'+shared.title);
  const m=U.mergeCatalogById(catalog,src,null);
  const labels={};
  return {catalog:m.catalog,added:m.added,listKey:key0,labels:{[key(key0)]:shared.title}};
}
const api={listsOf,assignmentRecord,assignmentsFor,assignedLine,studentMayUse,setAssignment,itemsOfList,sharedRecord,copySharedIntoCatalog,storageKey:key};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.FTT_LIBRARY=api;
})(typeof window!=='undefined'?window:globalThis);
