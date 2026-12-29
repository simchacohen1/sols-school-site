'use strict';
// May this teacher open a recording of this boy? Used by private-media-url.js (the owner and administrators are let in before this).
// The same file is in backend/functions and backend/functions-staging.
//
// A recording opens for a teacher of ONE of these classes, never of "any class the boy is in":
//   1. the class on the boy's profile (as it always was);
//   2. the class saved on that very recording when he sent it. The server saves it from his verified sign-in; no browser can write it;
//   3. nothing is saved and his profile has no class (boys added by a teacher or by the import): his class, only when he is in exactly one.
//      In several classes nobody can tell whose recording it is, so it stays closed.
// This only finds the class. The teacher must be active and assigned to it, the class active, and the boy active in it.
const WS='b3-2026',ID=/^[A-Za-z0-9_-]{1,100}$/;
const SENT=/_(?:combined|part\d+|line\d+)_([A-Za-z0-9_-]{20})(?:_\d+)?\.[A-Za-z0-9]+$/;   // the submission's id, in the file name

// The class saved with this recording. The submission must really hold this file: a name that only looks right counts for nothing.
async function savedClassId(db,ownerId,path){
  const parts=String(path||'').split('/'),m=parts.length===3&&parts[0]==='posukPractice'&&parts[1]===ownerId&&SENT.exec(parts[2]);
  if(!m)return '';
  const sub=(await db.ref(`posukPractice/submissions/${ownerId}/${m[1]}`).get()).val();
  if(!sub||!ID.test(String(sub.classId||'')))return '';
  const files=[sub.audioStoragePath,...Object.values(sub.partAudio||{}).map(p=>p&&p.path),...Object.values(sub.lineAudio||{}).map(p=>p&&p.path)];
  return files.includes(path)?String(sub.classId):'';
}
async function memberClassIds(db,ownerId){
  const rows=(await db.ref(`b3Games/students/${ownerId}/memberships`).get()).val()||{};
  return [...new Set(Object.values(rows).filter(m=>m&&m.active!==false&&m.workspaceId===WS&&ID.test(String(m.classId||''))).map(m=>String(m.classId)))];
}

// `classId`: the class named in the path (Class Gallery), '' for the boy's own recordings.
async function teacherMayRead(db,uid,ownerId,classId,trace,path){
  const no=reason=>{if(trace)trace.reason=reason;return false;};
  const teacher=await db.ref(`b3Games/workspaces/${WS}/teachers/${uid}`).get();
  const teaches=async id=>{
    if(trace)trace.classId=id;
    if(teacher.child('active').val()!==true)return no('teacher-not-active');
    if(teacher.child('classIds/'+id).val()!==true)return no('teacher-not-assigned-to-class');
    const [classActive,ownerMember]=await Promise.all([
      db.ref(`b3Games/workspaces/${WS}/classes/${id}/active`).get(),
      db.ref(`b3Games/workspaces/${WS}/classes/${id}/members/${ownerId}`).get()
    ]);
    if(classActive.val()===false)return no('class-inactive');
    // The boy's membership row existing also proves the class exists.
    return ownerMember.exists()&&ownerMember.child('active').val()!==false||no('student-not-active-member-of-class');
  };
  if(classId)return teaches(classId);
  const own=String((await db.ref(`b3Games/students/${ownerId}/profile`).get()).child('classId').val()||'');
  if(own&&await teaches(own))return true;
  const saved=await savedClassId(db,ownerId,path);
  if(saved&&saved!==own)return teaches(saved);
  if(own||saved)return false;   // the reason is already noted
  const only=await memberClassIds(db,ownerId);
  if(!only.length)return no('student-profile-has-no-class');
  return only.length===1?teaches(only[0]):no('recording-has-no-class-and-student-is-in-several');
}
module.exports={savedClassId,memberClassIds,teacherMayRead};
