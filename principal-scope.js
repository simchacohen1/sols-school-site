/* Principal supervision derives teacher-equivalent class access from owner assignments.
 * A principal is NEVER an administrator. No grant exists without a supervised teacher.
 * This helper is shared by owner administration and Node regression tests.
 */
(function(root){
  'use strict';
  function principal(record){return !!record&&(record.accountType==='principal'||record.role==='principal');}
  function derive(invites,assignment,classes){
    const classIds={},supervisedTeachers={};
    const candidates=assignment&&assignment.supervisedTeacherIds||{};
    Object.keys(candidates).sort().forEach(id=>{
      if(candidates[id]!==true)return;
      const t=(invites||{})[id];
      if(!t||principal(t)||t.active===false)return;
      const ids=Object.keys(t.classIds||{}).filter(c=>
        c!=='*'&&/^[A-Za-z0-9_-]{1,100}$/.test(c)&&t.classIds[c]===true&&
        (!classes||classes[c]&&classes[c].active!==false)).sort();
      if(!ids.length)return;
      ids.forEach(id=>{classIds[id]=true;});
      supervisedTeachers[id]={name:String(t.name||t.email||id),classIds:Object.fromEntries(ids.map(c=>[c,true]))};
    });
    return {classIds,supervisedTeachers,active:Object.keys(classIds).length>0};
  }
  /* Whose sign-in is whose, for one principal: {invitation id: sign-in id}, ids only. Saved as staffSignIns on the principal's own
   * invitation (the only staff record a principal may read), so the School usage report can name who taught a lesson without guessing.
   * Only the teachers this principal supervises, the principal himself, and the owner (who never claims an invitation). Grants nothing. */
  function signIns(invites,principalId,assignment,owner){
    const out={},picked=assignment&&assignment.supervisedTeacherIds||{};
    const add=(id,uid)=>{if(/^[A-Za-z0-9_-]{1,128}$/.test(String(id||''))&&/^[A-Za-z0-9_-]{1,128}$/.test(String(uid||'')))out[id]=uid;};
    Object.keys(picked).sort().forEach(id=>{const t=(invites||{})[id];if(picked[id]===true&&t&&!principal(t)&&t.active!==false)add(id,t.claimedUid);});
    add(principalId,assignment&&assignment.claimedUid);
    if(owner)add(owner.id,owner.uid);
    return out;
  }
  function accessFromPrincipalRecord(record){
    if(!principal(record)||record.active===false)return {authorized:false,role:'',accountType:'principal',classIds:[]};
    const classIds=Object.keys(record.classIds||{}).filter(id=>
      id!=='*'&&/^[A-Za-z0-9_-]{1,100}$/.test(id)&&record.classIds[id]===true
    ).sort();
    if(!classIds.length)return {authorized:false,role:'',accountType:'principal',classIds:[]};
    return {authorized:true,role:'teacher',accountType:'principal',supervisedTeachers:record.supervisedTeachers||{},classIds};
  }
  const api={principal,derive,signIns,accessFromPrincipalRecord};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.B3PrincipalScope=api;
})(typeof window==='object'?window:globalThis);
