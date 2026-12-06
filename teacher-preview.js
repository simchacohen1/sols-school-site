// Owner-only, read-only teacher home preview. Never changes authentication or grants.
(function(root){
  // A principal is a teacher-level account that also sees the School usage report; the preview must show the same home.
  const isPrincipal=r=>!!r&&(r.accountType==='principal'||r.role==='principal');
  const kind=(...recs)=>recs.some(isPrincipal)?'principal':'teacher';
  const supervised=(...recs)=>{const r=recs.find(x=>isPrincipal(x)&&x.supervisedTeachers&&typeof x.supervisedTeachers==='object');return r?r.supervisedTeachers:{};};
  const schoolOf=(...recs)=>{const r=recs.find(x=>x&&typeof x.schoolId==='string'&&x.schoolId);return r?r.schoolId:'';};
  function entries(teachers,invites,ownerUid){
    const result=[],seen=new Set();
    Object.entries(invites||{}).forEach(([id,invite])=>{
      const uid=invite.claimedUid,record=uid&&teachers[uid];
      if(invite.active===false||uid===ownerUid||seen.has(uid)||(uid&&(!record||record.active===false)))return;
      const effective=record||invite;
      if(['owner','admin'].includes(effective.role))return;
      if(uid)seen.add(uid);
      result.push({id,type:'invite',name:invite.name||invite.email||id,email:invite.email||'',accountType:kind(record,invite),schoolId:schoolOf(invite,record),supervisedTeachers:supervised(record,invite),classIds:Object.keys(effective.classIds||{}).filter(k=>k!=='*'&&effective.classIds[k]===true)});
    });
    Object.entries(teachers||{}).forEach(([id,record])=>{
      if(id===ownerUid||seen.has(id)||record.active===false||['owner','admin'].includes(record.role))return;
      result.push({id,type:'teacher',name:record.displayName||record.name||record.email||id,email:record.email||'',accountType:kind(record),schoolId:schoolOf(record,(invites||{})[record.inviteId],Object.values(invites||{}).find(i=>i&&(i.claimedUid===id||(i.email&&record.email&&String(i.email).trim().toLowerCase()===String(record.email).trim().toLowerCase())))),supervisedTeachers:supervised(record),classIds:Object.keys(record.classIds||{}).filter(k=>k!=='*'&&record.classIds[k]===true)});
    });
    return result.sort((a,b)=>a.name.localeCompare(b.name));
  }
  async function list(db,ws,access,ownerUid){
    if(access?.authorized!==true||access.role!=='admin')throw new Error('Only the owner can preview teachers.');
    const base='b3Games/workspaces/'+ws;
    const [teachers,invites]=await Promise.all([db.ref(base+'/teachers').once('value'),db.ref(base+'/teacherInvites').once('value')]);
    return entries(teachers.val()||{},invites.val()||{},ownerUid);
  }
  const api={entries,list};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.B3TeacherPreview=api;
})(typeof window==='object'?window:globalThis);
