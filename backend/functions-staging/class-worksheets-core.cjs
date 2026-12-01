'use strict';
// PDF worksheets for a class (HIGH RISK: student data and a server copy of a teacher's file).
//   • A teacher sends one PDF from their own private PDF library to their class: the server copies that one file to
//     classWorksheets/{classId}/{id}.pdf. Nothing else of the teacher's library is reachable.
//   • Students of that class list the class's worksheets and get a 5 minute link to read one. Each student then saves
//     their own copy in their own My files (existing studentFiles rules), so no one's marks are shared.
//   • A teacher can also DELIVER a marked copy of one boy's worksheet into that boy's own My files (action 'deliver'), for a boy
//     who is not in class: a NEW file in studentFiles/{class}/{student}/ with the "Marked" detail. It never overwrites or reads
//     a student's file, and only an active teacher of that student's class (or admin/owner) may do it.
//   • Storage rules are NOT changed: classWorksheets/ is covered by the existing deny-all rule, so browsers can never
//     read or write it directly. Only this server code can.
// The same file is kept, byte for byte, in backend/functions and backend/functions-staging (a test checks that).
const crypto=require('node:crypto');
const {authorize,validId}=require('./teacher-student-files-core.cjs');
const WS='b3-2026';
const base=`b3Games/workspaces/${WS}/`;
const ID=/^[-A-Za-z0-9_]{1,64}$/;
const LIBRARY_ID=/^[-A-Za-z0-9_.]{1,80}\.pdf$/;
const MAX_BYTES=25*1024*1024; // the biggest PDF a student can keep in My files
const MAX_WORKSHEETS=30;       // per class
const fail=(message,code=403)=>Object.assign(new Error(message),{code});
const clean=(value,max)=>String(value==null?'':value).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const prefix=classId=>`classWorksheets/${classId}/`;

// A student of the class (active member of an active class). Returns {classId}. Never reads another class.
async function authorizeStudent({get,identity}){
  const classId=String(identity.b3ClassId||''),studentId=String(identity.b3StudentId||'');
  if(identity.b3StudentRole!=='student'||!validId(classId)||!validId(studentId))throw fail('Sign in as a student of this class.');
  if(await get(`${base}classes/${classId}/active`)===false)throw fail('This class is not active.');
  const member=await get(`${base}classes/${classId}/members/${studentId}`);
  if(!member||member.active===false)throw fail('You are not in this class.');
  return{classId};
}

async function listWorksheets({bucket,classId}){
  const [files]=await bucket.getFiles({prefix:prefix(classId),maxResults:200});
  const rows=[];
  for(const file of files){
    const match=/^([-A-Za-z0-9_]{1,64})\.pdf$/.exec(String(file.name||'').slice(prefix(classId).length));
    if(!match)continue;
    const custom=file.metadata?.metadata||{};
    // subject: the teacher's subject (Chumash...); important: the teacher ticked "Mark as important" (it arrives starred).
    rows.push({id:match[1],name:clean(custom.displayName,100)||'Worksheet',sentAt:Math.floor(Number(custom.sentAt))||Date.parse(file.metadata?.updated||'')||0,size:Number(file.metadata?.size)||0,subject:clean(custom.subject,40),important:custom.important==='1'});
  }
  return rows.sort((a,b)=>b.sentAt-a.sentAt).slice(0,MAX_WORKSHEETS);
}

// ---- Deliver a marked copy into one boy's My files (teacher only) ----
const DELIVER_ID=/^[-A-Za-z0-9_]{8,64}$/;
const JPEG=/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/;
const PNG=/^data:image\/png;base64,([A-Za-z0-9+/]+=*)$/;
const MAX_PAGE_CHARS=300000,MAX_TOTAL_CHARS=2600000,MAX_THUMB_CHARS=200000,MAX_STUDENT_FILES=200,MAX_DELIVER_PAGES=20;
const unit=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1;
const cleanBox=b=>b&&typeof b==='object'&&unit(b.x)&&unit(b.y)&&typeof b.w==='number'&&b.w>0&&b.w<=1&&typeof b.h==='number'&&b.h>0&&b.h<=1?{x:b.x,y:b.y,w:b.w,h:b.h}:null;
async function deliverMarked({body,bucket,classId,studentId,now}){
  const id=body?.deliverId;
  if(typeof id!=='string'||!DELIVER_ID.test(id))throw fail('Could not send this copy. Try again.',400);
  const given=Array.isArray(body.pages)?body.pages:[];
  if(!given.length||given.length>MAX_DELIVER_PAGES)throw fail('Choose between 1 and '+MAX_DELIVER_PAGES+' pages to send.',400);
  let total=0;const pages=[];
  for(const page of given){
    const bg=page&&page.bg;
    if(typeof bg!=='string'||bg.length>MAX_PAGE_CHARS||!JPEG.test(bg))throw fail('A page picture is not valid or is too big.',400);
    total+=bg.length;
    const box=cleanBox(page.box);
    pages.push({strokes:[],images:[],text:null,bg,...(box?{box}:{})});
  }
  if(total>MAX_TOTAL_CHARS)throw fail('These pages are too big to send together.',400);
  let thumb=null;
  if(typeof body.thumb==='string'){
    const m=PNG.exec(body.thumb);
    if(!m||body.thumb.length>MAX_THUMB_CHARS)throw fail('The small picture is not valid.',400);
    thumb=Buffer.from(m[1],'base64');
    if(thumb.length<8||thumb.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw fail('The small picture is not valid.',400);
  }
  const folder=prefix2(classId,studentId),target=bucket.file(`${folder}${id}.json`);
  if((await target.exists())[0])return{delivered:true,already:true};
  const [existing]=await bucket.getFiles({prefix:folder,maxResults:1000});
  const count=existing.filter(file=>/\.json$/.test(String(file.name||''))&&file.metadata?.metadata?.kind!=='prefs').length;
  if(count>=MAX_STUDENT_FILES)throw fail('This student already has '+MAX_STUDENT_FILES+' saved files, so the copy could not be saved. They need to delete one first.',409);
  const label=clean('Marked: '+clean(body.name,60),60)||'Marked work';
  const custom={displayName:label,kind:'whiteboard',folderId:'',fromTeacher:'1',marked:'1',...(pages.length>1?{boardPages:String(pages.length)}:{}),lastPage:'1',zoom:'1',savedAt:String(now())};
  const data=Buffer.from(JSON.stringify({version:2,kind:'student-board',current:0,activity:null,pages}));
  // The small picture first (like a student's own save), then the file: a listed file always has its picture.
  if(thumb)await bucket.file(`${folder}${id}.png`).save(thumb,{resumable:false,contentType:'image/png'});
  await target.save(data,{resumable:false,contentType:'application/json',metadata:{metadata:custom}});
  return{delivered:true};
}
const prefix2=(classId,studentId)=>`studentFiles/${classId}/${studentId}/`;

async function handle({body,identity,get,bucket,ownerEmail,stagingPassword,log,now=Date.now}){
  const action=String(body?.action||'');
  if(!['list','url','send','remove','deliver'].includes(action))throw fail('Unknown request.',400);
  const isStudent=!!identity&&identity.b3StudentRole==='student';
  let classId;
  if(isStudent){
    if(!['list','url'].includes(action))throw fail('Only a teacher can do that.');
    classId=(await authorizeStudent({get,identity})).classId; // the class comes from the sign-in, never from the request
  }else{
    classId=body?.classId;
    await authorize({get,identity,classId,studentId:action==='deliver'?body?.studentId:undefined,ownerEmail,stagingPassword});
  }
  if(log)log({action,uid:identity.uid,classId});
  if(action==='deliver'){
    if(isStudent)throw fail('Only a teacher can do that.');
    return deliverMarked({body,bucket,classId,studentId:body.studentId,now});
  }
  if(action==='list')return{worksheets:await listWorksheets({bucket,classId})};
  if(action==='url'||action==='remove'){
    const id=body?.id;
    if(typeof id!=='string'||!ID.test(id))throw fail('Choose a valid worksheet.',400);
    const file=bucket.file(`${prefix(classId)}${id}.pdf`),[exists]=await file.exists();
    if(!exists)throw fail('That worksheet is not there.',404);
    if(action==='remove'){await file.delete();return{removed:true}}
    const [url]=await file.getSignedUrl({action:'read',expires:now()+5*60*1000});
    return{url,expiresInSeconds:300};
  }
  // send: from this teacher's own private library only (the folder is built from the signed-in uid, not the request)
  const pdfId=body?.pdfId;
  if(typeof pdfId!=='string'||!LIBRARY_ID.test(pdfId)||pdfId.includes('..'))throw fail('Choose a PDF from your library.',400);
  const source=bucket.file(`pointerPdfLibrary/${identity.uid}/${pdfId}`),[exists]=await source.exists();
  if(!exists)throw fail('That PDF is not in your library.',404);
  const [meta]=await source.getMetadata();
  if(meta.contentType!=='application/pdf')throw fail('Only a PDF can be sent.',400);
  if(!(Number(meta.size)>0)||Number(meta.size)>MAX_BYTES)throw fail('This PDF is too big to send to students. The limit is 25 MB.',400);
  if((await listWorksheets({bucket,classId})).length>=MAX_WORKSHEETS)throw fail('This class already has '+MAX_WORKSHEETS+' worksheets. Remove one first.',400);
  const id=crypto.randomBytes(12).toString('hex'),dest=bucket.file(`${prefix(classId)}${id}.pdf`);
  await source.copy(dest);
  const name=clean(body?.name,100)||clean(meta.metadata?.displayName,100)||'Worksheet';
  const subject=clean(body?.subject,40),important=body?.important===true;
  await dest.setMetadata({contentType:'application/pdf',metadata:{displayName:name,sentAt:String(now()),sentBy:identity.uid,...(subject?{subject}:{}),...(important?{important:'1'}:{})}});
  return{id,name,subject,important};
}

module.exports={authorizeStudent,listWorksheets,handle,deliverMarked,MAX_BYTES,MAX_WORKSHEETS};
