'use strict';
// Keeps b3Games/workspaces/b3-2026/teacherStudentIndex/<teacherUid>/<studentId> up to date.
// Database triggers see every write (Owner Admin, class rosters, imports, rollbacks, the claim function),
// so no write path can forget to update the link the hardened rules depend on. See teacher-student-index-core.cjs.
//
// Deploy these BEFORE switching production to the hardened rules, then run the backfill once:
//   firebase deploy --only functions:teacherStudentIndexOnTeacher,functions:teacherStudentIndexOnMember --project b3-games
//   node scripts/backfill-teacher-student-index.cjs            (dry run, prints counts only)
const {onValueWritten}=require('firebase-functions/v2/database');
const admin=require('firebase-admin');
const {reconcileTeacher,reconcileStudent,WORKSPACE}=require('./teacher-student-index-core.cjs');
if(!admin.apps.length)admin.initializeApp();
const storeFor=db=>({get:async p=>(await db.ref(p).once('value')).val(),update:u=>db.ref().update(u)});
exports.storeFor=storeFor;
// The database instance follows the project this is deployed to (production b3-games, or the staging project).
const project=process.env.GCLOUD_PROJECT||'b3-games';
const options={region:'us-central1',instance:project+'-default-rtdb',memory:'256MiB'};
const root='/b3Games/workspaces/'+WORKSPACE;
// A teacher is added, removed, switched on/off, or given/lost a class.
exports.teacherStudentIndexOnTeacher=onValueWritten({...options,ref:root+'/teachers/{uid}'},
  event=>reconcileTeacher(storeFor(admin.database()),event.params.uid));
// A student is added to, removed from, archived in, or restored to a class.
exports.teacherStudentIndexOnMember=onValueWritten({...options,ref:root+'/classes/{classId}/members/{studentId}'},
  event=>reconcileStudent(storeFor(admin.database()),event.params.classId,event.params.studentId));
