/* Whole school export: the plan for one ZIP. Pure functions, no network, no page access.
   Folder per class holding that class's CSV and its quiz PDFs, plus one combined CSV of every student with a Class column.
   Only people who may see every class on the page (the principal for their own classes, the owner) get the button. */
(function(root){
  'use strict';
  const BOM='\ufeff';
  const csvCell=v=>'"'+String(v===undefined||v===null?'':v).replace(/"/g,'""')+'"';
  const toCsv=rows=>BOM+rows.map(r=>r.map(csvCell).join(',')).join('\r\n');
  const safe=(v,fallback)=>String(v||fallback).normalize('NFKD').replace(/[^a-zA-Z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,90)||fallback;
  /* May this person see the Whole school export? Never a plain teacher, never a student, never the read-only "view as" frame. */
  function allowed(access,opts){
    if(!access||access.authorized!==true||access.actingAsStudent)return false;
    if(opts&&opts.readOnlyPreview)return false;
    return access.role==='admin'||access.accountType==='principal';
  }
  /* classes: [{id,name,head:[...],rows:[[...]],students:[{id,name,report}]}]; head is the same for every class. */
  function plan({classes,periodLabel,date}){
    const entries=[],folders=new Set(),combined=[];
    let head=null;
    (classes||[]).forEach(c=>{
      let folder=safe(c.name,'Class');
      if(folders.has(folder))folder=folder+'-'+safe(c.id,'class').slice(0,30);
      folders.add(folder);
      head=head||c.head;
      entries.push({path:folder+'/'+folder+'-students.csv',kind:'csv',text:toCsv([c.head,...c.rows])});
      const names=new Set();
      (c.students||[]).forEach(s=>{
        const base=safe(s.name,'Student');
        let file=base+'-quizzes.pdf';
        if(names.has(file))file=base+'-'+safe(s.id,'student').slice(0,30)+'-quizzes.pdf';
        names.add(file);
        entries.push({path:folder+'/quiz-pdfs/'+file,kind:'pdf',report:s.report});
      });
      c.rows.forEach(r=>combined.push([c.name,...r]));
    });
    entries.push({path:'All-students-'+safe(periodLabel,'period')+'.csv',kind:'csv',text:toCsv([['Class',...(head||[])],...combined])});
    return {entries,zipName:'whole-school-export-'+safe(periodLabel,'period')+'-'+(date||new Date().toISOString().slice(0,10))+'.zip',students:combined.length};
  }
  const api={toCsv,safe,allowed,plan};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.B3SchoolExport=api;
})(typeof window==='object'?window:globalThis);
