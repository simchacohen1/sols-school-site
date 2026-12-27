'use strict';
const C=window.ClassPointerCore,$=id=>document.getElementById(id);
const room=new URL(location.href).searchParams.get('room'),isTeacher=!room;   const entry=new URL(location.href).searchParams.get('dashboard');
   // The dashboard-entry check lives in classroom-gate.js, which runs first and stops the page when blocked.
const members=new Map();
// Students stay in Shorashim and other Fun Torah Tools pages. Their authenticated
// presence connections can receive embedded whiteboard messages without navigating.
const presence=new Map();
// Students the teacher deliberately removed from this class session are not let back in automatically.
const removedKey='classPointerRemoved:'+(new URL(location.href).searchParams.get('class')||'');
const removedStudents=new Set((()=>{try{return JSON.parse(sessionStorage.getItem(removedKey)||'[]').filter(id=>typeof id==='string')}catch{return[]}})());
function saveRemoved(){try{sessionStorage.setItem(removedKey,JSON.stringify(Array.from(removedStudents)))}catch{}}
const autoJoin=!isTeacher&&entry==='student';
let followWhiteboardRoom=null;
function openFollowWhiteboard(){
  if(!isTeacher||!started||!window.ClassPointerPdf||followWhiteboardRoom===peer?.id||
      new URL(location.href).searchParams.get('followTeacherWhiteboard')!=='1')return;
  const whiteboard=$('openWhiteboard');
  if(whiteboard){whiteboard.disabled=false;window.ClassPointerPdf.shareNextBoard?.();whiteboard.click();followWhiteboardRoom=peer.id}
}
// Deferred document controls may load after the peer opens. Try once the page
// is ready as well as when the authorized classroom connection opens.
document.addEventListener('DOMContentLoaded',openFollowWhiteboard,{once:true});
let reconnectTimer=null,reconnectAttempts=0,stopReconnecting=false,replacedHere=false,waitingSince=0;
const TEACHER_GONE_MS=10*60*1000;   // a boy keeps waiting this long for a teacher who dropped before going back to his dashboard
let peer=null,teacherConnection=null,screen=null,mediaCall=null,viewportController=null,state={sharing:false,mode:'selected',tools:{pointer:true,highlight:false,pen:false,select:false},members:[],points:{}},started=false,openingClass=false,admitted=false,joining=false,joinTimer=null;
let closingClass=false,endPromise=Promise.resolve();
let captureControl=null,tabScrollOn=false;
let generation=0,colorIndex=0,pendingPoint=null,hoverTimer=null,lastHover=0;
let navigating=false,navPointer=false,shiftNav=false,toolNav=false,toolPointer=false;
const pointerNodes=new Map();
const highlightStore=new C.HighlightStore();let highlighter=null;
const pointerIcons={
  arrow:'<path d="M16 16L1 8L5 16L1 24Z" fill="currentColor"/>',
  star:'<path d="M16 3L19.5 11.5L29 12L21.5 18L24 27L16 22L8 27L10.5 18L3 12L12.5 11.5Z" fill="currentColor"/>',
  heart:'<path d="M16 28S3 20 3 11.5C3 5 11 3 16 10c5-7 13-5 13 1.5C29 20 16 28 16 28Z" fill="currentColor"/>',
  paw:'<circle cx="16" cy="21" r="7" fill="currentColor"/><ellipse cx="7" cy="11" rx="3.3" ry="4.5" fill="currentColor"/><ellipse cx="15" cy="7" rx="3.3" ry="4.5" fill="currentColor"/><ellipse cx="23" cy="9" rx="3.3" ry="4.5" fill="currentColor"/><ellipse cx="28" cy="15" rx="2.8" ry="3.8" fill="currentColor"/>',
  sparkle:'<path d="M16 1L19.5 12.5L31 16L19.5 19.5L16 31L12.5 19.5L1 16L12.5 12.5Z" fill="currentColor"/><path d="M26 1L27.5 5.5L32 7L27.5 8.5L26 13L24.5 8.5L20 7L24.5 5.5Z" fill="currentColor"/>'
};
let statusTimer=null;
function status(text){
  const line=$('connectionStatus');
  clearTimeout(statusTimer);
  // This line is for brief feedback, not tool instructions.
  const message=String(text||'').split(/(?<=[.!?])\s+/)[0];
  line.textContent=/^(?:Use|Press|Click|Pick|Choose|Drag|Move|Type|Enter|Select)\b/.test(message)?'':message;
  line.classList.toggle('status-faded',false);
  statusTimer=setTimeout(()=>line.classList.toggle('status-faded',true),4000);
}
status($('connectionStatus').textContent);
// A student who is in the class but sees nothing yet is told so plainly (the teacher never sees this text).
if(!isTeacher){const waiting=$('placeholder');if(waiting)waiting.textContent='Waiting for your teacher… What your teacher shows will appear here by itself. You do not need to do anything.'}
function fail(text){$('error').textContent=text;$('error').hidden=false}
function clearError(){$('error').hidden=true}
// A student on an activity page draws on a picture of the part of the teacher's screen that shows, but the teacher
// keeps marks as fractions of the whole board. A whiteboard can be smaller than that picture (an empty strip along the
// right or bottom), so a mark drawn partly there lands outside the board; one such point used to make the teacher
// refuse the whole mark, so bigger marks vanished. Points are held at the board's edge instead.
function studentMessageToDocument(message){
  const pdf=window.ClassPointerPdf;
  if(!pdf?.active()||!pdf.activityPoint)return message;
  const pin=value=>Math.max(0,Math.min(1,value));
  const toDocument=point=>{const at=pdf.activityPoint(point);return at&&Number.isFinite(at.x)&&Number.isFinite(at.y)?{...at,x:pin(at.x),y:pin(at.y)}:at};
  if(message.type==='point'&&C.validPoint(message.point))return{...message,point:toDocument(message.point)};
  if(message.type==='highlight'&&C.cleanStroke(message.stroke)){
    // Words are sized as a fraction of the width: the student's view is not always as wide as the board.
    const scale=pdf.activityTextScale?.()||1,resized=message.stroke.tool==='text'?{size:Math.max(C.TEXT_MIN,Math.min(C.TEXT_MAX,Math.round(message.stroke.size*scale*1e4)/1e4))}:{};
    return{...message,stroke:{...message.stroke,...resized,points:message.stroke.points.map(toDocument)}};
  }
  return message;
}
// The teacher's Select works on any mark. The store still files a changed mark under its own owner (a student's mark stays that
// student's, with its id), so only the teacher's page, never a student's message, can change a mark that is not the sender's.
function markOwner(id){return highlightStore.strokes.find(mark=>mark.id===id)?.owner||'\u0000none'}
// Student zones on the teacher's whiteboard (board-zones-core.js). With zones on the page being shown, a student may only write,
// move or erase inside a zone that is theirs. The check is made here, from who the connection belongs to, so a changed student
// page cannot get around it. The teacher is never held back. No zones on the page: the board is free, as before.
const Z=window.ClassPointerZones||null;
let zoneState=null;
const zonesOn=()=>!!Z&&!!zoneState&&Z.active(zoneState.zones);
const zoneAllows=(member,stroke)=>!zonesOn()||Z.allows(zoneState.zones,zoneState.locked,Z.keyOf(member),stroke);
function sendZones(member){
  if(!Z||!member?.connection)return;
  if(!zoneState&&!member.zonesSent)return;
  member.zonesSent=!!zoneState;
  send(member.connection,{type:'lesson-zones',...Z.forStudent(zoneState?.zones||[],zoneState?.locked,Z.keyOf(member))});
}
function publishZones(){for(const member of [...members.values(),...presence.values()])if(member.admitted)sendZones(member)}
// A student picks, moves, resizes, recolors and deletes their OWN marks (activity-share.js Select). The store files every
// mark under the connection that made it and only ever changes marks of the sender, so no message can reach another
// student's marks or the teacher's. Each change is converted like a new mark. Returns true when something changed.
function replaceStudentMarks(member,changes){
  if(!Array.isArray(changes))return false;
  const editable=id=>highlightStore.strokes.some(mark=>mark.owner===member.id&&mark.id===id&&canEditStudentMark(member,mark));
  let changed=false;
  // A move of several marks is one step for the student's Undo.
  highlightStore.group(member.id,()=>{
    for(const change of changes.slice(0,60)){
      if(!change||typeof change.id!=='string'||!change.stroke||!C.cleanStroke(change.stroke))continue;
      const converted=member.presence?studentMessageToDocument({type:'highlight',stroke:change.stroke}).stroke:change.stroke;
      const mark=highlightStore.strokes.find(item=>item.id===change.id);
      // Inside a box of their own (zones on, not locked) a student may also move and resize the teacher's marks and pictures.
      // Both where the mark is and where it goes must be wholly inside one of their boxes; everything else stays locked.
      if(mark&&mark.owner!==member.id){
        if(mayChangePiece(member,mark)&&(!zonesOn()||zoneAllows(member,converted))&&highlightStore.replace(mark.owner,change.id,converted))changed=true;
        continue;
      }
      if(!editable(change.id))continue;
      if(zonesOn()&&!(zoneAllows(member,mark)&&zoneAllows(member,converted)))continue;
      if(highlightStore.replace(member.id,change.id,converted))changed=true;
    }
  });
  return changed;
}
// The Select permission: a student may pick, move, resize and change the teacher's pieces (words, pictures, shapes, pieces that came
// from an imported slide). With zones on, only pieces wholly inside a box of their own (and never while the zones are locked).
const PIECE_OWNERS=['teacher','saved'];
function mayChangePiece(member,mark){
  if(!mark||mark.owner===member.id)return true;
  if(member.presence)return false; // a page that only watches the lesson video cannot reach the teacher's pieces
  if(zonesOn())return !zoneState.locked&&zoneAllows(member,mark);
  return toolAllowed('select',member)&&PIECE_OWNERS.includes(mark.owner);
}
// Words that are typed in again or made bigger are laid out as new lines in place of the old ones: all of one maker, all or nothing.
function swapStudentMarks(member,ids,strokes){
  if(!Array.isArray(ids)||!ids.length||ids.length>60||!Array.isArray(strokes)||!strokes.length||strokes.length>60)return false;
  const marks=ids.map(id=>highlightStore.strokes.find(mark=>mark.id===id));
  if(marks.some(mark=>!mark||mark.tool!=='text'||mark.owner!==marks[0].owner))return false;
  const owner=marks[0].owner;
  if(!marks.every(mark=>mayChangePiece(member,mark)&&(owner!==member.id||canEditStudentMark(member,mark))))return false;
  const clean=strokes.map(C.cleanStroke);
  if(clean.some(stroke=>!stroke||stroke.tool!=='text'||!zoneAllows(member,stroke)))return false;
  return !!highlightStore.group(member.id,()=>highlightStore.swap(owner,ids,clean));
}
function canEditStudentMark(member,mark){return C.isHighlightShape(mark.tool)?writingAllowed(mark.tool,member):member.presence&&toolAllowed('pen',member)}
function eraseStudentMarks(member,ids){
  if(!Array.isArray(ids))return false;
  let changed=false;
  highlightStore.group(member.id,()=>{
    for(const id of ids.slice(0,60))if(typeof id==='string'&&highlightStore.strokes.some(mark=>mark.owner===member.id&&mark.id===id&&canEditStudentMark(member,mark)&&zoneAllows(member,mark))){highlightStore.edit(member.id,'erase',id);changed=true}
  });
  return changed;
}
// A whiteboard lesson is a picture of the board with every mark already painted into it (pdf-mode.js paintInk), so a
// student page that also draws the marks on top must not draw the words a second time. PDF and screen lessons carry no marks.
function marksInVideo(){return state.pdf===true&&state.documentKind==='whiteboard'}
// Pictures on the whiteboard are marks, but the picture itself is big. The teacher sends each picture to a student once ('pictures'),
// and every list of marks after that carries only its short reference. A page that only watches the lesson video gets no pictures.
function wireStrokes(connection,strokes){
  const sent=connection.fttPictures||(connection.fttPictures=new Set());
  return strokes.map(stroke=>{
    if(!stroke||stroke.tool!=='picture')return stroke;
    if(stroke.image&&!sent.has(stroke.ref)){sent.add(stroke.ref);try{connection.send({type:'pictures',items:[{ref:stroke.ref,image:stroke.image}]})}catch{}}
    const {image,...rest}=stroke;return rest;
  });
}
const pictureCache=new Map();let lastWireStrokes=null;
function resolvePictures(strokes){return Array.isArray(strokes)?strokes.map(stroke=>stroke&&stroke.tool==='picture'&&!stroke.image&&pictureCache.has(stroke.ref)?{...stroke,image:pictureCache.get(stroke.ref)}:stroke):strokes}
function receivePictures(items){
  for(const item of (Array.isArray(items)?items:[]).slice(0,4)){
    const clean=item&&typeof item.ref==='string'?C.cleanStroke({tool:'picture',points:[{x:0,y:0},{x:1,y:1}],image:item.image}):null;
    if(clean&&clean.ref===item.ref){pictureCache.set(item.ref,item.image);while(pictureCache.size>40)pictureCache.delete(pictureCache.keys().next().value)}
  }
  if(lastWireStrokes)highlighter?.receive(resolvePictures(lastWireStrokes));
}
// A whiteboard the teacher has open but is not showing yet (pdf-mode.js): nothing about it reaches a student.
let boardPrivate=false;
const PRIVATE_BOARD_TYPES=new Set(['pdf-offer','pdf-chunk','pdf-view','pdf-info','pdf-page-offer','pdf-page-chunk','highlights','lesson-marks','points','pictures','lesson-zones']);
function send(connection,message){if(boardPrivate&&isTeacher&&PRIVATE_BOARD_TYPES.has(message?.type))return;if(connection?.open){try{if(message.type==='highlights'&&Array.isArray(message.strokes))message={...message,strokes:wireStrokes(connection,message.strokes)};if(message.type==='lesson-marks'&&Array.isArray(message.strokes))message={...message,strokes:message.strokes.filter(stroke=>stroke.tool!=='picture')};if(message.type==='lesson-marks'&&window.ClassPointerPdf?.active())message=window.ClassPointerPdf.activityMarks?.(message)||message;if(message.type==='lesson-marks')message={...message,marksInVideo:marksInVideo(),boardBox:window.ClassPointerPdf?.active()?window.ClassPointerPdf.activityBoardBox?.()||null:null};connection.send(message)}catch{fail('The connection was interrupted. Please rejoin the class.')}}}
function ownMember(){return state.members.find(member=>member.id==='student:'+peer?.id)}
function selected(member){return !!member?.admitted&&member.allowed===true&&state.mode==='selected'}
function memberTools(member){return member?.tools||state.tools}
function toolAllowed(tool,member=ownMember()){return isTeacher||selected(member)&&memberTools(member)?.[tool]===true}
function allowed(){return toolAllowed('pointer')}
function writingAllowed(tool,member=ownMember()){
  if(tool==='select')return toolAllowed('highlight',member)||toolAllowed('pen',member)||toolAllowed('select',member);
  if(C.isHighlightShape(tool))return toolAllowed('highlight',member)||toolAllowed('pen',member);
  return toolAllowed(['pen','line','pen-arrow','rectangle','ellipse','triangle','text'].includes(tool)?'pen':'highlight',member);
}
function pointerPermission(){
  const mayPoint=allowed(),mayWrite=writingAllowed('highlight')||writingAllowed('pen');$('stage').style.cursor=navigating?'default':mayPoint?'crosshair':'not-allowed';
  if(!mayPoint)cancelHover();if(!mayWrite)highlighter?.cancel()
  if(!isTeacher){
    // The same permission decides the drawing toolbar on the student's own shared screen (none by default).
    const own=ownMember(),level=!selected(own)?'none':memberTools(own)?.select?'select':memberTools(own)?.pen?'pen':memberTools(own)?.highlight?'highlight':memberTools(own)?.pointer?'point':'none';
    window.FTTAnnotate?.setStudentLevel?.(level);
    const tool=$('studentTool');if(tool){for(const option of tool.options){if(C.highlightTools.includes(option.value)||option.value==='select')option.disabled=!writingAllowed(option.value);else option.disabled=!mayPoint;option.hidden=option.disabled}if(tool.selectedOptions[0]?.disabled){const first=Array.from(tool.options).find(o=>!o.disabled);if(first){tool.value=first.value;tool.dispatchEvent(new Event('change',{bubbles:true}))}}}
    $('permissionText').textContent=!admitted?'Connecting to your class.':!mayPoint?'Watch the lesson. Your teacher has not enabled your pointer.':mayWrite?'Use the tools your teacher enabled.':'Pointer only. Your teacher has not enabled writing tools.';
  }
}
// Before a video or PDF has loaded, the blank classroom is still a valid
// pointer surface. Otherwise zero video dimensions made all pointers disappear.
function pointerPictureBox(rect,video){
 return video.videoWidth>0&&video.videoHeight>0
  ? C.pictureBox(rect.width,rect.height,video.videoWidth,video.videoHeight)
  : {left:0,top:0,w:rect.width,h:rect.height};
}
function drawPointers(){
  const video=$('lesson'),rect=$('stage').getBoundingClientRect(),box=window.ClassPointerPdf?.active()?window.ClassPointerPdf.box():pointerPictureBox(rect,video);
  const visible=new Set();$('spotlightCircle').hidden=true;
  if(live()&&box)Object.entries(state.points).forEach(([id,point])=>{
    if(!C.validPoint(point))return;
    const member=id==='teacher'?{name:'Teacher',color:'#ffcc00'}:state.members.find(person=>person.id===id);
    if(!member)return;
    const style=C.pointStyle(point),left=box.left+point.x*box.w,top=box.top+point.y*box.h;visible.add(id);
    let pointer=pointerNodes.get(id);
    if(!pointer){pointer=document.createElement('div');pointer.dataset.person=id;pointerNodes.set(id,pointer);$('pointerLayer').appendChild(pointer)}
    if(pointer.dataset.tool!==style.tool){
      pointer.replaceChildren();pointer.dataset.tool=style.tool;
      if(pointerIcons[style.tool]){const icon=document.createElement('span');icon.className='pointer-icon';icon.innerHTML='<svg viewBox="0 0 32 32" aria-hidden="true">'+pointerIcons[style.tool]+'</svg>';pointer.appendChild(icon)}
      const name=document.createElement('span');name.className='name';name.textContent=member.name;pointer.appendChild(name);
    }
    pointer.className='pointer '+style.tool+(top>rect.height-38?' label-above':'')+(left<45?' label-right':left>rect.width-45?' label-left':'');
    pointer.style.setProperty('--color',style.color||member.color);pointer.style.left=left+'px';pointer.style.top=top+'px';
    if(id==='teacher'&&state.spotlight){const focus=$('spotlightCircle');focus.hidden=false;focus.style.left=left+'px';focus.style.top=top+'px'}
  });
  for(const [id,node] of pointerNodes)if(!visible.has(id)){node.remove();pointerNodes.delete(id)}
}
// Pointer moves send only the pointers that changed, batched about 30 times a second,
// instead of rebroadcasting the whole class state to every student on every move.
const changedPoints=new Set();let pointFlushTimer=null;
function queuePoint(id){changedPoints.add(id);if(!pointFlushTimer)pointFlushTimer=setTimeout(flushPoints,33)}
function flushPoints(){
  pointFlushTimer=null;if(!changedPoints.size)return;
  const points={};for(const id of changedPoints)points[id]=state.points[id]||null;changedPoints.clear();
  for(const member of members.values())if(member.admitted)send(member.connection,{type:'points',points});
  for(const member of presence.values())if(member.admitted)send(member.connection,{type:'lesson-marks',points:state.points,strokes:highlightStore.strokes,members:state.members});
  drawPointers();
}
function publish(){
  clearTimeout(pointFlushTimer);pointFlushTimer=null;changedPoints.clear();
  state.members=[...members.values(),...presence.values()].filter(member=>member.admitted).map(member=>({id:member.id,name:member.name,color:member.color||'#57b8ff',admitted:true,allowed:member.allowed,tools:memberTools(member)}));
  const shown=boardPrivate?{...state,pdf:false,documentKind:null,points:{}}:state;
  for(const member of members.values())if(member.admitted)send(member.connection,{type:'state',state:shown});
  for(const member of presence.values())if(member.admitted){send(member.connection,{type:'lesson-tools',level:levelOf(member)});send(member.connection,{type:'lesson-marks',points:state.points,strokes:highlightStore.strokes,members:state.members})}
  drawPointers();pointerPermission();
}
function roster(){
  document.dispatchEvent(new CustomEvent('classpointer:roster'));window.ClassPointerTeacherTabs?.pushRoster();
  const list=$('roster');list.replaceChildren();
  if(!members.size){list.textContent=started?'No students yet. Send the join link to one student.':'Start a class to receive join requests.';return}
  for(const member of members.values()){
    const row=document.createElement('div');row.className='roster-row';const name=document.createElement('span');name.textContent=member.name+(member.admitted?' — admitted':' — waiting');row.appendChild(name);
    if(!member.admitted){const admit=document.createElement('button');admit.textContent='Admit '+member.name;admit.addEventListener('click',()=>{member.admitted=true;publish();send(member.connection,{type:"highlights",strokes:highlightStore.strokes});roster();if(screen)callStudent(member)});row.appendChild(admit)}
    else{
      const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.checked=member.allowed;
      input.setAttribute('aria-label','Select '+member.name);
      input.addEventListener('change',()=>{member.allowed=input.checked;if(member.allowed)member.tools={...state.tools};if(!member.allowed){clearStudentHover(member);delete state.points[member.id]}publish();roster()});
      label.append(input,document.createTextNode(' Select'));row.appendChild(label);
    }
    const remove=document.createElement('button');remove.textContent=member.admitted?'Remove '+member.name:'Decline '+member.name;
    remove.addEventListener('click',()=>removeStudentDeliberately(member));row.appendChild(remove);list.appendChild(row);
  }
}
function removeMember(member){
  if(members.get(member.id)!==member)return;
  clearStudentHover(member);
  member.call?.close();clearTimeout(member.mediaTimer);members.delete(member.id);delete state.points[member.id];highlightStore.edit(member.id,"clear");publishHighlights();publish();roster();window.ClassPointerBoards?.studentLeft(member);
}
function clearStudentHover(member){clearTimeout(member.pointTimer);member.pointTimer=null;member.pendingPoint=null}
function commitStudentHover(member){
  member.pointTimer=null;const point=member.pendingPoint;member.pendingPoint=null;
  if(!point||(member.presence?presence.get(member.id):members.get(member.id))!==member||!live()||!selected(member)||!memberTools(member)?.pointer)return;
  member.lastPoint=Date.now();state.points[member.id]=point;queuePoint(member.id);
}
function favorTextDetail(call){
  const tune=()=>{
    const pc=call?.peerConnection;if(!pc?.getSenders)return;
    const sender=pc.getSenders().find(item=>item.track?.kind==='video');if(!sender?.getParameters||!sender?.setParameters)return;
    try{
      const parameters=sender.getParameters();parameters.degradationPreference='maintain-resolution';
      if(parameters.encodings?.length)parameters.encodings.forEach(encoding=>{encoding.maxFramerate=8;if(!encoding.scaleResolutionDownBy||encoding.scaleResolutionDownBy>1)encoding.scaleResolutionDownBy=1});
      sender.setParameters(parameters).catch(()=>{});
    }catch{}
  };
  tune();setTimeout(tune,500);
}
// One-way lesson transport for server-verified activity presence connections.
let activityLessonStream=null,activityPresentationId=null,activityLarge=0,activityPresentationEnabled=true,activityTeacherAuthorized=true,activityTeacherEpoch=0;
function closeActivityCall(entry){const old=entry.lessonCall;entry.lessonCall=null;try{old?.close()}catch{}}
function sendActivityLesson(entry){
  closeActivityCall(entry);
  if(!started||!activityTeacherAuthorized||!activityPresentationEnabled||!activityLessonStream||presence.get(entry.id)!==entry)return;
  send(entry.connection,{type:'lesson-presentation',id:activityPresentationId,active:true,large:activityLarge});
  try{entry.lessonCall=peer.call(entry.connection.peer,activityLessonStream,{metadata:{kind:'activity-lesson',presentationId:activityPresentationId}});favorTextDetail(entry.lessonCall)}catch{send(entry.connection,{type:'lesson-presentation',id:activityPresentationId,active:false})}
}
function setActivityLesson(stream){
  activityLessonStream=stream;if(stream){activityPresentationId=crypto.randomUUID();activityLarge=0}
  for(const entry of presence.values()){
    closeActivityCall(entry);
    if(stream&&activityPresentationEnabled)sendActivityLesson(entry);
    else send(entry.connection,{type:'lesson-presentation',id:activityPresentationId,active:false});
  }
}
// Games and activities show the lesson small on the boys' pages. This opens it large for everyone who is here now, and for boys who join during this share.
const lessonReachesStudents=()=>isTeacher&&started&&activityTeacherAuthorized&&activityPresentationEnabled&&!!activityLessonStream;
function showLessonLarge(){
  if(!lessonReachesStudents())return false;
  activityLarge++;
  for(const entry of presence.values())if(entry.admitted)send(entry.connection,{type:'lesson-presentation',id:activityPresentationId,active:true,large:activityLarge});
  return true;
}
document.addEventListener('class-pointer-teacher-signed-out',()=>{
  if(!isTeacher)return;activityTeacherAuthorized=false;activityTeacherEpoch++;stopSharing();window.ClassPointerPdf?.close(true);
  $('shareScreen').disabled=true;$('openBrowserTab').disabled=true;$('openWhiteboard').disabled=true;
});
// Another teacher window opened a newer lesson for this class: students moved to it and this lesson ends (one live lesson per class).
let takenOverNow=false,takenOverNotice=null;
function showTakenOver(detail){
  if(!takenOverNotice){
    takenOverNotice=document.createElement('div');takenOverNotice.id='cpTakenOverNotice';takenOverNotice.setAttribute('role','alert');
    takenOverNotice.style.cssText='position:fixed;inset:0;z-index:2147483600;display:flex;align-items:center;justify-content:center;background:#0f172acc;font:16px/1.5 system-ui,sans-serif';
    const box=document.createElement('div');box.style.cssText='max-width:480px;margin:16px;padding:24px;border-radius:16px;background:#fff;color:#172033;text-align:center;box-shadow:0 12px 40px #0006';
    const h=document.createElement('h2');h.textContent='This lesson was taken over';h.style.cssText='margin:0 0 8px;font-size:22px';
    const p=document.createElement('p');p.className='cp-taken-text';p.style.cssText='margin:0 0 16px';
    const back=document.createElement('button');back.type='button';back.textContent='Take this class back';back.style.cssText='min-height:44px;padding:0 18px;border:0;border-radius:10px;background:#1d4ed8;color:#fff;font:800 16px system-ui;cursor:pointer';
    back.addEventListener('click',()=>{back.disabled=true;takenOverNow=false;endPromise.then(()=>{takenOverNotice.hidden=true;back.disabled=false;return startClass()})});
    box.append(h,p,back);takenOverNotice.appendChild(box);document.body.appendChild(takenOverNotice);
  }
  const ownerBack=detail&&detail.byLead===true&&detail.mineLead===false;
  takenOverNotice.querySelector('h2').textContent=ownerBack?'The class’s own teacher started their lesson':'This lesson was taken over';
  takenOverNotice.querySelector('.cp-taken-text').textContent=ownerBack?'Students always see their own teacher’s lesson, so your lesson in this class has ended and nothing you share reaches them. You can open it again after the teacher ends their lesson.':'Another Class Pointer window (or teacher) opened this class after you, so the students moved to that lesson and this one has ended. Only one lesson can be live for a class at a time.';
  const back=takenOverNotice.querySelector('button');back.hidden=ownerBack;back.textContent='Take this class back';
  // He moved the lesson to his other tab (teach-here.js). Opening this one again makes it his Student Screens window.
  if(detail&&detail.movedHere){
    takenOverNotice.querySelector('h2').textContent='Your lesson moved to your other tab';
    takenOverNotice.querySelector('.cp-taken-text').textContent='The boys follow that tab now. You can close this one, or use it to watch Student Screens.';
    back.textContent='Use this tab for Student Screens';
  }
  // Stop everything: "Start another class" is inside the closed Students panel, so the way back is offered here.
  if(detail&&detail.stopped){
    takenOverNotice.querySelector('h2').textContent='This class was stopped';
    takenOverNotice.querySelector('.cp-taken-text').textContent='“Stop everything for this class” was pressed. The lesson has ended and the boys are free.';
    back.textContent='Start the class again';
  }
  takenOverNotice.hidden=false;
}
document.addEventListener('class-pointer-taken-over',event=>{
  if(!isTeacher||!started&&!openingClass)return;
  takenOverNow=true;const ended=endClass();if(event?.detail?.quiet!==true)showTakenOver(event&&event.detail);event?.detail?.ended?.(ended);
});
// His two tabs (teach-here.js): this one takes the lesson because he shares from it, or gave it away and only shows Student Screens now.
document.addEventListener('class-pointer-teach-here',()=>{if(isTeacher)void startClass()});
document.addEventListener('class-pointer-watch-only',event=>{
  if(!isTeacher||started)return;
  if(event.detail?.ok!==true){showTakenOver({movedHere:true});return}
  takenOverNow=false;void endPromise.then(()=>startClass()).then(()=>{if(window.ClassPointerTeacherTabs?.isCompanion?.())openStudentScreensTab()});
});
// Stop everything for this class was pressed, here or on another computer (class-stop-all.js).
document.addEventListener('class-pointer-stop-all',()=>{
  if(!isTeacher||!started&&!openingClass)return;
  void endClass();showTakenOver({stopped:true});
});
document.addEventListener('class-pointer-teacher-restored',()=>{
  if(!isTeacher)return;activityTeacherAuthorized=true;
  $('shareScreen').disabled=!started||!activityTeacherAuthorized;$('openBrowserTab').disabled=!started||!activityTeacherAuthorized;$('openWhiteboard').disabled=!started&&!window.ClassPointerTeacherTabs?.isCompanion?.();
});
document.addEventListener('class-pointer-document-presentation',event=>{if(isTeacher)setActivityLesson(event.detail?.stream||null)});
document.addEventListener('class-pointer-workspace',event=>{
  if(!isTeacher||event.detail==='students')return;
  const enabled=event.detail==='teach';
  if(enabled&&!activityPresentationEnabled&&activityLessonStream){activityPresentationId=crypto.randomUUID();activityLarge=0}
  activityPresentationEnabled=enabled;
  for(const entry of presence.values()){
    if(activityPresentationEnabled)sendActivityLesson(entry);
    else{closeActivityCall(entry);send(entry.connection,{type:'lesson-presentation',id:activityPresentationId,active:false})}
  }
});
function callStudent(member){
  member.call?.close();clearTimeout(member.mediaTimer);if(!screen||!member.admitted)return;
  const call=peer.call(member.peerId,screen,{metadata:{generation}});member.call=call;favorTextDetail(call);
  if(!call){fail('Could not send the lesson to '+member.name+'. Ask him to leave and rejoin.');return}
  call.on('error',()=>fail('The screen connection to '+member.name+' failed. Ask him to rejoin or try another network.'));
  member.mediaTimer=setTimeout(()=>{if(members.get(member.id)===member&&state.sharing&&!member.videoReady)fail(member.name+' has not received the lesson. School network restrictions may be blocking it.')},20000);
}
function receiveStudent(connection){
  const tag=String(connection.peer).slice(-6),T0=Date.now();console.info('[Class Pointer] teacher: incoming connection '+tag+' (presence '+presence.size+')');connection.on('open',()=>console.info('[Class Pointer] teacher: connection '+tag+' open after '+(Date.now()-T0)+' ms'));connection.on('close',()=>console.info('[Class Pointer] teacher: connection '+tag+' closed'));connection.on('error',e=>console.info('[Class Pointer] teacher: connection '+tag+' error '+(e&&e.type||e)));
  if(!started||members.has('student:'+connection.peer)){console.info('[Class Pointer] teacher: refused '+tag+' (class not started or duplicate)');connection.close();return}
  let member=null;
  const handshake=setTimeout(()=>{if(!member)connection.close()},15000);
  const admitJoin=message=>{
      const name=C.cleanName(message.name);if(!name){connection.close();return}
      const verifiedId=window.ClassPointerDashboardCore?.validId(message.studentId)?message.studentId:null;
      // A student the teacher removed stays out of this class session until the teacher allows him back.
      if(verifiedId&&removedStudents.has(verifiedId)){send(connection,{type:'removed'});setTimeout(()=>connection.close(),300);return}
      // Browser tabs and reconnects get new PeerJS IDs. Keep only one live
      // connection per signed-in student (by verified id, else by name), rather than one per PeerJS ID.
      const sameStudent=existing=>verifiedId&&existing.studentId?existing.studentId===verifiedId:existing.name.toLocaleLowerCase()===name.toLocaleLowerCase();
      const duplicate=Array.from(members.values()).find(sameStudent);
      if(!duplicate&&members.size>=40){send(connection,{type:'full'});connection.close();return}

      const previousAccess=duplicate?{allowed:duplicate.allowed,writeAllowed:duplicate.writeAllowed,tools:duplicate.tools,color:duplicate.color,studentId:duplicate.studentId}:null;
      if(duplicate){
        // Remove the stale entry before closing its connection; its close
        // callback cannot subsequently remove the replacement.
        removeMember(duplicate);
        // Not a removal: the same student simply connected again (refresh, reconnect or another tab).
        send(duplicate.connection,{type:'replaced'});
        setTimeout(()=>duplicate.connection.close(),300);
      }
      clearTimeout(handshake);member={id:'student:'+connection.peer,parts:message.parts===true,peerId:connection.peer,name,studentId:window.ClassPointerDashboardCore?.validId(message.studentId)?message.studentId:(previousAccess?.studentId||null),color:previousAccess?.color||C.colors[colorIndex++%C.colors.length],allowed:previousAccess?.allowed||false,writeAllowed:previousAccess?.writeAllowed||false,tools:previousAccess?.tools||null,admitted:true,connection,lastPoint:0};if(!previousAccess)applyLevel(member,savedLevel(name));members.set(member.id,member);try{window.B3UsageLog?.join(member.studentId||String(name).toLowerCase())}catch{}publish();send(connection,{type:'highlights',strokes:highlightStore.strokes});roster();if(screen)callStudent(member);window.ClassPointerPdf?.studentJoined(member);sendZones(member);window.ClassPointerBoards?.studentJoined(member);return;
  };
  let joinPending=false,watching=false;
  connection.on('data',message=>{
    if(!message||typeof message!=='object')return;
    // A principal who only watches (teacher-watch.js). He is never a member: nothing he sends reaches the lesson.
    if(watching){window.ClassPointerWatchers?.fromWatcher(connection,message);return}
    if(message.type==='watch-join'){
      if(member||joinPending||!window.ClassPointerWatchers){connection.close();return}
      joinPending=true;
      window.ClassPointerWatchers.admit(connection,message.ticket).then(ok=>{joinPending=false;if(!ok){connection.close();return}clearTimeout(handshake);watching=true}).catch(()=>{joinPending=false;connection.close()});
      return;
    }
    // A student's heartbeat: answer it, and remember when it came and how slow the link is (shown as a dot by their name).
    if(message.type==='ping'){
      if(member&&(member.presence?presence.get(member.id):members.get(member.id))===member){
        member.lastPing=Date.now();member.rtt=Number.isFinite(message.rtt)?Math.min(60000,Math.max(0,message.rtt)):0;member.weak=message.weak===true;
        try{connection.send({type:'pong',t:message.t})}catch{}
      }
      return;
    }
    // Live Screens: a big picture comes in parts. From here on (other teacher tab, principal, Show to class, his tile) it is one message again.
    if(message.type==='mirror-part'){if(!member?.presence||presence.get(member.id)!==member)return;message=window.ClassPointerLiveMirror?.join?.(member,message);if(!message)return}
    if(started&&member&&member.admitted)window.ClassPointerTeacherTabs?.fromStudent(member,message);
    if(member?.presence){
      if(presence.get(member.id)!==member)return;
      if(message.type==='lesson-retry'&&message.id===activityPresentationId&&Date.now()-(member.lastLessonRetry||0)>2000){member.lastLessonRetry=Date.now();sendActivityLesson(member)}
      if(message.type==='where'){member.activity=cleanActivity(message.activity);roster()}
      // Which sols.tools tab this boy is looking at (Student Screens shows that tab on his tile): visible and focused = looking now.
      if(message.type==='tab-state'){member.lookAt=message.visible===true?(message.focused===true?Date.now():(member.lookAt||1)):0;noteTabLook(member,message);window.ClassPointerBoards?.looked?.();return}
      // He is opening another page (his connection is about to end): his tile says so instead of "Reconnecting".
      if(message.type==='leaving'){member.leavingAt=Date.now();window.ClassPointerTeacherTabs?.pushRoster(true);return}
      if(message.type==='poll-vote'){window.ClassPointerPoll?.fromStudent(member,message);return}
      if(message.type==='scripts-failed'){noteScriptFailures(member,message);return}
      // Live Screens: the boy's page streams its own changes while the teacher has the Student Screens grid open.
      // Show to class: boys cannot ask to be shown, so an old cached page's present-request / present-cancel is dropped here.
      if(message.type==='present-request'||message.type==='present-cancel')return;
      if(message.type==='present-need'){window.ClassPointerPresent?.fromStudent(member,message);return}
      if(message.type==='mirror-data'||message.type==='mirror-ptr'||message.type==='mirror-menu'){try{window.ClassPointerPresent?.relay(member,message)}catch{}try{window.ClassPointerWatchers?.relay(member,message)}catch{}window.ClassPointerLiveMirror?.fromStudent(member,message);return}
      // Interactive: a tap, typing or a scroll from the boy holding control (interactive-mode.js checks that it is his turn), or a request to resend the picture.
      if(message.type==='ia-tap'||message.type==='ia-text'||message.type==='ia-key'||message.type==='ia-wheel'||message.type==='ia-resync'||message.type==='ia-page'||message.type==='ia-shown'){window.ClassPointerInteractive?.fromStudent(member,message);return}
      if(typeof message.type==='string'&&message.type.startsWith('board-')){window.ClassPointerBoards?.fromStudent(member,message);return}
      // The same authenticated, permission-checked drawing pipeline serves embedded students.
      if(!['point','pointer-hide','highlight','edit-highlights'].includes(message.type))return;
      message=studentMessageToDocument(message);
    }
    if(message.type==='join'&&!member){
      const gate=window.ClassPointerJoinGate;
      if(message.presence===true){
        // Background connection from another Fun Torah Tools page. Always needs a server-verified ticket.
        if(!gate?.required||joinPending){connection.close();return}
        joinPending=true;
        gate.verify(message.ticket,connection.peer).then(verified=>{joinPending=false;if(!verified||member||!connection.open||!started){console.info('[Class Pointer] teacher: ticket for '+tag+' rejected or connection gone ('+(!verified?'not verified':!connection.open?'closed':'other')+')');connection.close();return}clearTimeout(handshake);member=admitPresence(connection,verified,message.activity,message.parts===true)}).catch(()=>{joinPending=false;connection.close()});
        return;
      }
      if(gate&&gate.required){
        // The room id is public, so nobody is admitted on their own say-so. The server must confirm a
        // short-lived ticket for this class, this lesson and this very connection; the student's id and
        // name come only from that answer.
        if(joinPending)return;
        joinPending=true;
        gate.verify(message.ticket,connection.peer).then(verified=>{joinPending=false;if(!verified||member||!connection.open||!started){connection.close();return}admitJoin({...message,name:verified.studentName,studentId:verified.studentId})}).catch(()=>{joinPending=false;connection.close()});
        return;
      }
      admitJoin(message);
      return;
    }
    if(!member||(member.presence?presence.get(member.id):members.get(member.id))!==member)return;
    if(message.type==='poll-vote'){window.ClassPointerPoll?.fromStudent(member,message);return}
    if((message.type==='ia-tap'||message.type==='ia-text'||message.type==='ia-key'||message.type==='ia-wheel'||message.type==='ia-resync'||message.type==='ia-page'||message.type==='ia-shown')&&member.admitted){window.ClassPointerInteractive?.fromStudent(member,message);return}
    if(message.type==='scripts-failed'){noteScriptFailures(member,message);return}
    if(typeof message.type==='string'&&message.type.startsWith('board-')){if(member.admitted)window.ClassPointerBoards?.fromStudent(member,message);return}
    if(message.type==='highlight'&&live()&&selected(member)&&message.stroke?.tool!=='picture'&&writingAllowed(message.stroke?.tool,member)){if(!zoneAllows(member,message.stroke)){send(member.connection,{type:'lesson-zone-denied'});return}if(highlightStore.add(member.id,message.stroke))publishHighlights();else send(member.connection,{type:'highlight-error'});return}
    if(message.type==='edit-highlights'&&member.admitted&&(!member.presence||selected(member)&&memberTools(member)?.highlight||selected(member)&&memberTools(member)?.pen||selected(member)&&memberTools(member)?.select)){
      if(['undo','clear'].includes(message.action)){if(zonesOn()&&zoneState.locked){send(member.connection,{type:'lesson-zone-denied'});return}highlightStore.edit(member.id,message.action);publishHighlights()}
      // Select edits only the sender's own marks. Highlight permission covers highlight shapes.
      else if(live()&&writingAllowed('select',member)){
        if(message.action==='replace'&&replaceStudentMarks(member,message.changes))publishHighlights();
        else if(message.action==='swap'&&swapStudentMarks(member,message.ids,message.strokes))publishHighlights();
        else if(message.action==='erase'&&eraseStudentMarks(member,message.ids))publishHighlights();
      }
      return}
    if(message.type==='video-ready'&&member.admitted){member.videoReady=true;clearTimeout(member.mediaTimer)}
    if(message.type==='pointer-hide'&&member.admitted){clearStudentHover(member);delete state.points[member.id];member.lastPoint=0;queuePoint(member.id)}
    if(message.type==='point'&&live()&&selected(member)&&memberTools(member)?.pointer&&C.validPoint(message.point)){
      // Identity comes from this connection, never from a student-supplied name or ID.
      member.pendingPoint={x:message.point.x,y:message.point.y,...C.pointStyle(message.point)};
      const delay=75-(Date.now()-member.lastPoint);
      if(delay<=0){clearTimeout(member.pointTimer);commitStudentHover(member)}
      else if(!member.pointTimer)member.pointTimer=setTimeout(()=>commitStudentHover(member),delay);
    }
  });
  connection.on('close',()=>{clearTimeout(handshake);if(watching)window.ClassPointerWatchers?.left(connection);if(member?.presence)dropPresence(member);else if(member)removeMember(member)});
  connection.on('error',()=>{if(watching)window.ClassPointerWatchers?.left(connection);if(member?.presence)dropPresence(member);else if(member)removeMember(member)});
}
// A boy's page reports Class Pointer scripts it could not load even after retrying (for example polls). Kept on his entry so the dashboard and poll list can name him.
function noteScriptFailures(member,message){
  if(!member?.admitted)return;
  const list=Array.isArray(message.scripts)?message.scripts.filter(n=>typeof n==='string'&&/^[a-z0-9.-]{1,60}\.js$/.test(n)).slice(0,8):[];
  member.scriptsFailed=list.length?list:null;roster();
}
// His page also says how long ago he turned to this tab (ago) and how long ago he left it (left): exact times that survive a reconnect.
// lookAt = when he turned to a tab that is showing now (0 = hidden); lookedAt = when he was last on it. An old cached page sends neither.
function noteTabLook(member,message){
  const since=v=>Number.isFinite(v)&&v>=0?Date.now()-Math.min(v,86400000):0,ago=since(message.ago),visible=message.visible===true,was=member.tabVisible;
  if(visible&&ago){member.lookAt=ago;member.lookExact=true}
  member.lookedAt=visible?Date.now():(since(message.left)||(was===true?Date.now():member.lookedAt||0));
  member.tabVisible=visible;member.closed=message.closed===true;
  member.recOff=message.rec===false?member.recOff||Date.now():0;   // his page says it is not sending its picture: his tile must not look live
  if(was!==visible||visible&&message.focused===true&&member.tabFocused!==true)window.ClassPointerTeacherTabs?.pushRoster();
  member.tabFocused=message.focused===true;
}
function cleanActivity(value){return String(typeof value==='string'?value:'').replace(/[\u0000-\u001f<>]/g,'').replace(/\s+/g,' ').trim().slice(0,40)}
function admitPresence(connection,verified,activity,parts){
  const studentId=verified.studentId,name=C.cleanName(verified.studentName)||'Student';
  if(removedStudents.has(studentId)){send(connection,{type:'removed'});setTimeout(()=>connection.close(),300);return null}
  // A boy may have several tabs open: each keeps its own connection (closing one never disconnects
  // the others), and the Students panel still lists him once.
  if(Array.from(presence.values()).filter(entry=>entry.studentId===studentId).length>=6||presence.size>=120){send(connection,{type:'full'});setTimeout(()=>connection.close(),300);return null}
  const entry={id:'presence:'+connection.peer,presence:true,admitted:true,studentId,name,activity:cleanActivity(activity),connection,connectedAt:Date.now(),parts:parts===true};
  applyLevel(entry,savedLevel(name));presence.set(entry.id,entry);try{window.B3UsageLog?.join(studentId)}catch{}send(connection,{type:'present',mirrorParts:!!window.ClassPointerLiveMirror?.join});send(connection,{type:'lesson-tools',level:levelOf(entry)});send(connection,{type:'lesson-marks',points:state.points,strokes:highlightStore.strokes,members:state.members});sendActivityLesson(entry);
  sendZones(entry);window.ClassPointerBoards?.studentJoined(entry);window.ClassPointerPresent?.joined();roster();
  return entry;
}
function dropPresence(entry,notice){
  if(presence.get(entry.id)!==entry)return;
  presence.delete(entry.id);delete state.points[entry.id];highlightStore.edit(entry.id,'clear');publishHighlights();publish();closeActivityCall(entry);window.ClassPointerBoards?.studentLeft(entry);
  if(notice){send(entry.connection,{type:notice});setTimeout(()=>{try{entry.connection.close()}catch{}},300)}
  roster();
}
function removeStudentDeliberately(entry){
  // Only this path tells a student he was removed, and it keeps him out until the teacher allows him back.
  if(entry.studentId){removedStudents.add(entry.studentId);saveRemoved();window.ClassPointerActivityShares?.revokeStudents([entry.studentId])}
  for(const other of Array.from(presence.values()))if(other===entry||(entry.studentId&&other.studentId===entry.studentId)){send(other.connection,{type:'removed'});closeActivityCall(other);presence.delete(other.id);window.ClassPointerBoards?.studentLeft(other,true);setTimeout(()=>{try{other.connection.close()}catch{}},300)}
  for(const other of Array.from(members.values()))if(other===entry||(entry.studentId&&other.studentId===entry.studentId)){send(other.connection,{type:'removed'});removeMember(other);window.ClassPointerBoards?.studentLeft(other,true);setTimeout(()=>{try{other.connection.close()}catch{}},300)}
  roster();
}
function peerError(error){
  const kind=error?.type;
  // A student who cannot find the teacher (or reach the connection service) tries the OTHER service next time: the teacher may
  // be on the free public service while this page chose ours, or the other way round. Never done by the teacher's page.
  if(!isTeacher&&!admitted&&['peer-unavailable','network','socket-error','socket-closed','server-error'].includes(kind)){try{window.ClassPointerPeerFlip?.()}catch{}}
  const message=kind==='peer-unavailable'?'This class is no longer open. Ask your teacher for a new join link.':
    ['network','socket-error','socket-closed','server-error'].includes(kind)?'Could not reach the classroom connection service ('+kind+'). Try joining again. If this repeats, ask the school to allow secure WebSocket connections to 0.peerjs.com on port 443.':
    kind==='webrtc'?'The browser could not connect to the teacher. Ask the school to allow WebRTC connections.':
    kind==='browser-incompatible'?'This browser does not support the classroom connection. Open this page in Chrome or Edge.':
    'The classroom connection failed'+(typeof kind==='string'&&/^[a-z-]+$/.test(kind)?' ('+kind+')':'')+'. Try joining again.';
  if(autoJoin){
    // The lesson is gone (teacher closed or reopened it): wait for the next one on the class page.
    // The teacher's connection can drop for a moment (Wi-Fi blip, laptop asleep). That is not a closed lesson: only the teacher's
    // own 'ended' message says so. Keep trying and say what is happening.
    if(kind==='peer-unavailable'){scheduleReconnect(undefined,'Waiting for your teacher…');return}
    if(['network','socket-error','socket-closed','server-error'].includes(kind)&&admitted){
      status('Connection interrupted. Reconnecting…');
      if(peer&&!peer.destroyed&&peer.disconnected){try{peer.reconnect()}catch{}}
      return;
    }
    if(kind==='browser-incompatible'){stopReconnecting=true;leaveClass();fail(message);return}
    scheduleReconnect();return;
  }
  // After a sleep the connection service may still hold the teacher's old registration for a moment: try again shortly.
  if(isTeacher&&started&&kind==='unavailable-id'){status('Classroom connection interrupted; reconnecting…');setTimeout(()=>teacherReconnectNow(true),2000);return}
  // Temporary PeerJS signalling interruptions should not end a functioning lesson.
  if(['network','socket-error','socket-closed','server-error'].includes(kind)&&(started||admitted)){
    status('Classroom connection interrupted; reconnecting…');
    if(peer&&!peer.destroyed&&peer.disconnected){try{peer.reconnect()}catch{}}
    return;
  }
  // The teacher's own class is open: "peer-unavailable" only means one student's tab or sharing window is already gone
  // (for example when they stop sharing). That is not a closed class, so the join-link message must not be shown.
  if(isTeacher&&started&&kind==='peer-unavailable'){status('A student has just left.');return}
  // Same for "webrtc": on the teacher's page it only means one student's connection failed or was replaced mid-setup
  // (for example a late connection candidate for a student who just rejoined). The class itself is fine, and the
  // "ask the school to allow WebRTC" message is for students, so it must never show as a red banner here.
  if(isTeacher&&(started||openingClass)&&kind==='webrtc'){status('One student’s connection was reset; they will rejoin on their own.');return}
  fail(message);if(!started&&!admitted){if(isTeacher){endClass();fail(message)}else{leaveClass();fail(message)}}
}
function makePeer(id){
  if(typeof Peer==='undefined'){fail('The classroom connection library could not load. Refresh or ask the school to allow this page.');return null}
  const instance=new Peer(id||'class-pointer-student-'+crypto.randomUUID(),window.ClassPointerPeerOptions?.());instance.on('error',peerError);instance.on('open',()=>{clearError();if(started||admitted)status('Classroom connection restored.');
    // The teacher is reachable again: tell waiting boys now (they watch this stamp) instead of letting them wait out their timers.
    if(isTeacher&&started){try{void window.ClassPointerDashboard?.pulse?.()}catch{}}});
  instance.on('disconnected',()=>{status('Connection service interrupted. Existing lesson connections may still work.');if(!instance.destroyed)instance.reconnect()});return instance;
}
let sweepDrops=0,teacherWakes=0,teacherReconnects=0,lastSweepAt=Date.now();
window.ClassPointerTeacherDebug=()=>({peerOpen:!!(peer&&peer.open),peerDisconnected:!!(peer&&peer.disconnected),presence:presence.size,members:members.size,sweepDrops,teacherWakes,teacherReconnects});
// The teacher's laptop sleeps and wakes: the connection service link is dead by then. Reconnect AT ONCE (not after the next
// failed heartbeat), and never judge a boy by the silence that happened while this page was asleep.
function teacherReconnectNow(force){
  if(!isTeacher||!started||!peer||peer.destroyed)return;
  const sock=peer.socket&&peer.socket._socket;
  const dead=peer.disconnected||(sock&&typeof sock.readyState==='number'&&sock.readyState!==1);
  if(!dead&&!force)return;
  teacherReconnects++;
  console.info('[Class Pointer] teacher: reconnecting to the connection service now');
  // disconnect() makes the 'disconnected' handler (see makePeer) reconnect straight away.
  if(!peer.disconnected){try{peer.disconnect()}catch{}}else{try{peer.reconnect()}catch{}}
}
function teacherWoke(){
  if(!isTeacher||!started)return;
  teacherWakes++;lastSweepAt=Date.now();
  const now=Date.now();
  for(const m of presence.values())m.lastPing=m.lastPing?now:0;
  for(const m of members.values())m.lastPing=m.lastPing?now:0;
  // Only when the link is really down: a link that survived the sleep still holds the boys' connection requests that arrived while
  // this page slept, and replacing it would throw those away (they would then wait out their own timeouts).
  teacherReconnectNow(false);
}
if(isTeacher){
  for(const type of ['visibilitychange','focus','online','pageshow'])(type==='visibilitychange'?document:window).addEventListener(type,()=>{if(type==='visibilitychange'&&document.hidden)return;teacherReconnectNow(false)});
  document.addEventListener('resume',teacherWoke);   // Page Lifecycle: the browser woke a frozen page
}
async function startClass(){
  if(!isTeacher||started||openingClass||closingClass)return;
  openingClass=true;
  const startButton=$('startClass');startButton.disabled=true;startButton.hidden=true;
  clearError();status('Opening your classroom automatically…');
  // Another tab of this teacher already runs the lesson for this class: this tab is a Student Screens window for it
  // (it must NOT open a second lesson, which would take the first one over and drop the boys). See teacher-tabs.js.
  if(window.ClassPointerTeacherTabs&&await window.ClassPointerTeacherTabs.probe()){openingClass=false;startButton.hidden=true;if(new URL(location.href).searchParams.get('view')==='screens')openStudentScreensTab();window.ClassPointerTeacherTabs.becomeCompanion();return}
  try{
    // Wait for Firebase to delete the old room before creating another one.
    await endPromise;
    // The lesson host only opens for a server-checked teacher: no dashboard session, or one that is not a teacher of this class, means no lesson.
    if(!window.ClassPointerDashboard||window.B3TeacherGuard?.state==='denied')throw Error('Only this class’s teacher can start the lesson. Sign in with your teacher account.');
    await window.ClassPointerDashboard.ready;
  }catch(error){
    openingClass=false;startButton.disabled=false;startButton.hidden=false;
    startButton.textContent='↻ Retry opening classroom';fail(error.message);return;
  }
  if(!openingClass)return;
  await window.ClassPointerPeerReady;peer=makePeer('class-pointer-'+crypto.randomUUID());if(!peer){
    openingClass=false;startButton.disabled=false;startButton.hidden=false;startButton.textContent='↻ Retry opening classroom';return;
  }
  const current=peer;
  joinTimer=setTimeout(()=>{if(peer===current&&!started){endClass();fail('The class could not connect. Try again or use another network.')}},20000);
  peer.on('open',async id=>{
    if(peer!==current)return;
    try{if(window.ClassPointerDashboard)await window.ClassPointerDashboard.publish(id)}catch(error){if(peer===current){endClass();fail('Could not open the lesson on student dashboards. '+error.message)}return}
    if(peer!==current)return;clearTimeout(joinTimer);started=true;openingClass=false;$('endClass').disabled=false;$('shareScreen').disabled=false;$('openBrowserTab').disabled=false;
    $('startClass').hidden=true;
    const sendButton=$('sendEveryoneShare');if(sendButton)sendButton.disabled=false;
    const link=new URL(location.href);link.search='';link.hash='';link.searchParams.set('dashboard','student');link.searchParams.set('room',id);$('joinLink').value=link.href;$('invitePanel').hidden=false;status('Class ready! Pick what to teach from below. Signed-in students join by themselves.');roster();
    // An explicit Follow Teacher launch starts with the teacher's shared whiteboard.
    // This uses the existing classroom document viewer, not the student-board broadcast.
    if(new URL(location.href).searchParams.get('followTeacherWhiteboard')==='1')openFollowWhiteboard();
    if(new URL(location.href).searchParams.get('sendEveryoneShare')==='1')void requestEveryoneToShare();
    // Teacher Home's Student Screens button: open straight on the Student Screens tab (the same as clicking it).
    if(new URL(location.href).searchParams.get('view')==='screens')openStudentScreensTab();
    if(new URL(location.href).searchParams.get('sendEveryoneBoards')==='1')document.dispatchEvent(new Event('classpointer:send-to-whiteboards'));
  });
  peer.on('connection',receiveStudent);
  if(window.ClassPointerJoinGate?.required)window.ClassPointerJoinGate.watch(()=>Array.from(members.values()).concat(Array.from(presence.values())),m=>{send(m.connection,{type:'removed'});if(m.presence){closeActivityCall(m);presence.delete(m.id)}else removeMember(m);roster();try{m.connection.close()}catch{}});peer.on('call',call=>{if(call.metadata?.kind==='activity-screen'){if(window.ClassPointerActivityShares)void window.ClassPointerActivityShares.incomingCall(call);else call.close();return}if(!window.ClassPointerBoards?.incomingCall(call))call.close()});
}
function openStudentScreensTab(tries=0){
  // The Student Screens button turns on a moment after the lesson starts, so keep trying until the tab is really selected.
  const tab=document.querySelector('.cp-workspace-tab[data-workspace="screens"]');
  if(tab&&(started||window.ClassPointerTeacherTabs?.isCompanion?.())){
    // Really open, not only marked: after a lesson ended here the button still looks selected, with nothing open behind it.
    const open=window.ClassPointerBoards?.workspace;
    tab.click();if(tab.getAttribute('aria-selected')==='true'&&(!open||open()==='screens'))return;
  }
  if(tries<120)setTimeout(()=>openStudentScreensTab(tries+1),250);
}
async function requestEveryoneToShare(){
  if(!isTeacher||!started)return;
  // Use the same Screens mode as the working student gallery. This enables
  // the teacher's grid and broadcasts the class-specific navigation request.
  document.dispatchEvent(new Event('classpointer:send-to-screens'));
}
function stopSharing(){
  if(isTeacher)setActivityLesson(null);
  cancelHover();highlighter?.cancel();highlightStore.reset();publishHighlights();generation++;
  const oldViewport=viewportController;viewportController=null;const oldScreen=screen;screen=null;
  oldViewport?.stop();oldScreen?.getTracks().forEach(track=>track.stop());
  for(const member of members.values()){clearStudentHover(member);member.call?.close();member.call=null;member.videoReady=false;clearTimeout(member.mediaTimer)}
  resetTabControls();state.sharing=false;state.points={};$('lesson').srcObject=null;$('placeholder').hidden=false;$('stopScreen').disabled=true;$('shareScreen').disabled=!started||!activityTeacherAuthorized;$('openBrowserTab').disabled=!started||!activityTeacherAuthorized;publish();
}
function resetOverlaysForViewChange(){
  cancelHover();highlighter?.cancel();state.points={};highlightStore.reset();publishHighlights();publish();
}
// Captured Surface Control (Chrome 136+): scroll and zoom a shared *tab* from this page.
function tabControlSupported(controller,captured){
  return !!controller&&typeof controller.forwardWheel==='function'&&captured.getVideoTracks()[0]?.getSettings?.().displaySurface==='browser';
}
function setupTabControls(controller,captured){
  if(!isTeacher||!tabControlSupported(controller,captured)){resetTabControls();return}
  captureControl=controller;tabScrollOn=false;$('tabControls').hidden=false;updateTabControls();
  controller.addEventListener?.('zoomlevelchange',updateTabControls);
}
function resetTabControls(){
  const old=captureControl;captureControl=null;tabScrollOn=false;
  if(old)old.forwardWheel(null).catch(()=>{});
  const box=$('tabControls');if(box){box.hidden=true;updateTabControls()}
}
function updateTabControls(){
  const on=!!captureControl&&tabScrollOn,btn=$('tabScroll');if(!btn)return;
  btn.textContent=on?'🖱 Scroll tab: on':'🖱 Scroll tab: off';btn.setAttribute('aria-pressed',String(on));
  $('stage').classList.toggle('tab-scrolling',on);
  let level=null;try{level=captureControl?.zoomLevel??null}catch(_){}
  const levels=window.CaptureController?.getSupportedZoomLevels?.()||[];
  $('tabZoomOut').disabled=!captureControl||(level!=null&&levels.length&&level<=levels[0]);
  $('tabZoomIn').disabled=!captureControl||(level!=null&&levels.length&&level>=levels[levels.length-1]);
  if(level!=null)$('tabZoomIn').title='Zoom the shared tab in (now '+level+'%)';
}
function tabControlError(error){
  fail(error?.name==='NotAllowedError'?'Chrome did not allow controlling the shared tab. Click the button again and choose Allow.':'Could not control the shared tab. Try sharing a Chrome tab (not a window or whole screen).');
}
async function toggleTabScroll(){
  if(!captureControl)return;clearError();
  try{
    if(tabScrollOn){await captureControl.forwardWheel(null);tabScrollOn=false;status('Scroll tab is off. The mouse wheel no longer moves the shared tab.')}
    else{await captureControl.forwardWheel($('stage'));tabScrollOn=true;status('Scroll tab is on. Use your mouse wheel over the lesson to scroll the shared tab.')}
  }catch(error){tabScrollOn=false;tabControlError(error)}
  updateTabControls();
}
async function zoomTab(direction){
  if(!captureControl)return;clearError();
  try{await(direction>0?captureControl.increaseZoomLevel():captureControl.decreaseZoomLevel())}catch(error){tabControlError(error)}
  updateTabControls();
}
async function captureBrowserTab(){
  if(!started||!activityTeacherAuthorized)return;
  const captureEpoch=activityTeacherEpoch;
  if(!navigator.mediaDevices?.getDisplayMedia){fail('Use Chrome or Edge on a computer to capture a tab, window, or screen.');return}
  clearError();$('openBrowserTab').disabled=true;
  let stream=null,video=null;
  try{
    const opts={video:{frameRate:1},audio:false,preferCurrentTab:false,selfBrowserSurface:'exclude'};
    let controller=null;
    if(typeof window.CaptureController==='function'){
      try{controller=new CaptureController();opts.controller=controller}catch(_){controller=null}
    }
    stream=await navigator.mediaDevices.getDisplayMedia(opts);
    if(!started||!activityTeacherAuthorized||captureEpoch!==activityTeacherEpoch)return;
    // Chrome/Edge may otherwise switch focus to the source tab after Share.
    try{controller?.setFocusBehavior?.('focus-capturing-application')}catch(_){try{controller?.setFocusBehavior?.('no-focus-change')}catch(__){}}
    const track=stream.getVideoTracks()[0];
    if(!track)throw Error('No screen or window was selected.');
    video=document.createElement('video');video.muted=true;video.playsInline=true;video.srcObject=stream;
    await video.play();
    if(!video.videoWidth||!video.videoHeight)await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('The selected source did not provide a picture.')),7000);
      video.addEventListener('loadeddata',()=>{clearTimeout(timer);resolve()},{once:true});
    });
    if(!started||!activityTeacherAuthorized||captureEpoch!==activityTeacherEpoch)return;
    if(!video.videoWidth||!video.videoHeight)throw Error('The selected source is not ready to capture.');
    const width=Math.min(1800,video.videoWidth),height=Math.round(width*video.videoHeight/video.videoWidth);
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    canvas.getContext('2d',{alpha:false}).drawImage(video,0,0,width,height);
    const dataUrl=canvas.toDataURL('image/jpeg',0.82);
    track.stop();stream=null;video.srcObject=null;
    if(await window.ClassPointerPdf.openSnapshot(dataUrl,width,height)){
      document.dispatchEvent(new Event('class-pointer-capture-ready'));
      // Best effort: after the still image is captured, ask the browser to
      // return to Class Pointer. Browsers may ignore focus requests.
      try{window.focus()}catch(_){}
      requestAnimationFrame(()=>{try{window.focus()}catch(_){}});
    }
  }catch(error){fail(error.name==='NotAllowedError'?'Capture was canceled.':error.message||'Could not capture the selected source.')}
  finally{stream?.getTracks().forEach(t=>t.stop());if(video)video.srcObject=null;$('openBrowserTab').disabled=!started||!activityTeacherAuthorized}
}
async function shareScreen(preferTab=false){
  if(!activityTeacherAuthorized)return;
  clearError();window.ClassPointerPdf?.close(true);if(!navigator.mediaDevices?.getDisplayMedia){fail('Use Chrome or Edge on a computer to share your teaching screen.');return}
  $('shareScreen').disabled=true;$('openBrowserTab').disabled=true;const currentPeer=peer,captureEpoch=activityTeacherEpoch;let captured=null,processor=null,outgoing=null;
  try{
    // Keep the teacher on the Class Pointer page after picking a tab/window to share (Chrome/Edge 109+).
    let captureController=null;captureControl=null;
    if(typeof window.CaptureController==='function'){try{captureController=new CaptureController();captureController.setFocusBehavior?.('no-focus-change')}catch(_){captureController=null}}
    const displayOptions={video:{width:{ideal:2560},height:{ideal:1440},frameRate:{ideal:8,max:10}},audio:false};
    if(captureController)displayOptions.controller=captureController;
    if(preferTab){displayOptions.preferCurrentTab=false;displayOptions.selfBrowserSurface='exclude';displayOptions.surfaceSwitching='include';}
    captured=await navigator.mediaDevices.getDisplayMedia(displayOptions);
    if(preferTab&&captured.getVideoTracks()[0]?.getSettings?.().displaySurface!=='browser'){
      captured.getTracks().forEach(track=>track.stop());captured=null;
      fail('Choose a browser tab in the sharing picker, not a window or entire screen.');
      $('shareScreen').disabled=!started||!activityTeacherAuthorized;$('openBrowserTab').disabled=!started||!activityTeacherAuthorized;return;
    }
    if(peer!==currentPeer||!started||!activityTeacherAuthorized||captureEpoch!==activityTeacherEpoch){captured.getTracks().forEach(track=>track.stop());return}
    if(window.ClassPointerViewport?.create){
      processor=await window.ClassPointerViewport.create({rawStream:captured,stage:$('stage'),lesson:$('lesson'),onBeforeViewChange:resetOverlaysForViewChange,onStatus:status,onError:fail});
      if(peer!==currentPeer||!started||!activityTeacherAuthorized||captureEpoch!==activityTeacherEpoch){processor?.stop();captured?.getTracks().forEach(track=>track.stop());return}
      viewportController=processor;outgoing=processor.stream||captured;
    }else outgoing=captured;
    screen=outgoing;generation++;state.sharing=true;state.points={};$('lesson').srcObject=screen;$('placeholder').hidden=true;$('stopScreen').disabled=false;
    setupTabControls(captureController,captured);captured.getVideoTracks()[0]?.addEventListener('ended',()=>{if(screen===outgoing)stopSharing()},{once:true});
    await $('lesson').play();if(screen!==outgoing)return;document.dispatchEvent(new Event('class-pointer-capture-ready'));setActivityLesson(screen);publish();for(const member of members.values())if(member.admitted)callStudent(member);
    status(preferTab?'Browser tab is sharing. Use Scroll tab and Tab A−/A+ when supported; hold Shift to navigate without marking.':viewportController?.active?'Your screen is shared. Use 🔍 View to zoom in or show only part of it.':'Teaching screen is sharing. Move your mouse over the picture to point as Teacher.');
  }catch(error){
    if(peer!==currentPeer||(error.name==='AbortError'&&!screen)){processor?.stop();captured?.getTracks().forEach(track=>track.stop());return}
    processor?.stop();if(viewportController===processor)viewportController=null;captured?.getTracks().forEach(track=>track.stop());stopSharing();
    fail(error.name==='NotAllowedError'?'Screen sharing was canceled. Click Share my screen to try again.':'Could not share the screen. Please try again.');
  }
}
function endClass(){
  // A Student Screens window (second tab) owns no lesson: closing it never ends the lesson or tells the boys anything.
  if(window.ClassPointerTeacherTabs?.isCompanion?.()){window.ClassPointerTeacherTabs.leave();return endPromise}
  window.ClassPointerPoll?.reset();
  if(!isTeacher||closingClass)return endPromise;
  closingClass=true;window.ClassPointerTeacherTabs?.ownerEnded();window.ClassPointerWatchers?.endClass();
  // The Interactive lives on this page, not in the lesson: left open it went to the boys again as soon as another class was started.
  window.ClassPointerInteractive?.stop?.(true);
  window.ClassPointerActivityShares?.closeAll();
  window.ClassPointerBoards?.endClass();
  window.ClassPointerPdf?.close(true);
  clearTimeout(joinTimer);started=false;openingClass=false;stopSharing();
  for(const member of members.values()){send(member.connection,{type:'ended'});member.connection.close()}
  members.clear();
  for(const entry of presence.values()){closeActivityCall(entry);send(entry.connection,{type:'ended'});try{entry.connection.close()}catch{}}
  presence.clear();
  const oldPeer=peer;peer=null;oldPeer?.destroy();
  state={sharing:false,mode:'selected',tools:{pointer:true,highlight:false,pen:false,select:false},members:[],points:{}};
  for(const [id,tool] of [['allowPointer','pointer'],['allowHighlight','highlight'],['allowPen','pen'],['allowSelect','select']])$(id).checked=state.tools[tool];
  defaultLevel='none';nameLevels.clear();
  $('accessMode').value='selected';$('spotlight').checked=false;
  const button=$('startClass');
  button.disabled=true;button.hidden=false;button.textContent='Ending class…';
  $('endClass').disabled=true;$('invitePanel').hidden=true;roster();
  status('Ending class and clearing its connection…');
  // A restart must not overlap an unfinished Firebase removal. Keep the
  // original window usable rather than requiring it to be closed and reopened.
  endPromise=Promise.resolve().then(()=>window.ClassPointerDashboard?.end()).then(()=>{
    closingClass=false;
    button.disabled=false;button.textContent='↻ Start another class';
    status(takenOverNow?'This lesson was taken over by another window. Click Start another class to take the class back.':'Class ended. Click Start another class to reopen it.');
  }).catch(error=>{
    closingClass=false;
    button.disabled=true;button.textContent='Classroom cleanup failed';
    fail('Could not finish ending the class. Refresh before starting again. '+(error?.message||''));
  });
  return endPromise;
}
function clearStudentVideo(){const oldCall=mediaCall;mediaCall=null;oldCall?.close();$('lesson').srcObject=null;$('placeholder').hidden=false;drawPointers()}
function leaveClass(){
  window.ClassPointerPoll?.reset();window.ClassPointerInteractiveView?.reset();window.ClassPointerBoards?.reset();window.ClassPointerPdf?.reset();cancelHover();highlighter?.cancel();highlighter?.receive([]);clearTimeout(joinTimer);joining=false;admitted=false;clearStudentVideo();const oldConnection=teacherConnection;teacherConnection=null;oldConnection?.close();const oldPeer=peer;peer=null;oldPeer?.destroy();
  state={sharing:false,mode:'selected',tools:{pointer:false,highlight:false,pen:false,select:false},members:[],points:{}};$('joinForm').hidden=autoJoin;$('joinClass').disabled=false;$('leaveClass').hidden=true;$('pointerLayer').replaceChildren();$('permissionText').textContent=autoJoin?'Connecting to your class.':'Enter your name to join your class.';status(autoJoin?'Connecting to your class…':'Not connected.');
}
function joinSucceeded(){
  reconnectAttempts=0;waitingSince=0;clearError();
  try{const saved=JSON.parse(sessionStorage.getItem('classPointerDashboardJoin')||'null');if(saved&&saved.room===room){saved.at=Date.now();sessionStorage.setItem('classPointerDashboardJoin',JSON.stringify(saved))}}catch{}
}
// Students who came from Fun Torah Tools reconnect on their own; there is no Join button to press.
function scheduleReconnect(delay,text){
  if(!autoJoin||stopReconnecting)return;
  clearTimeout(reconnectTimer);clearTimeout(joinTimer);
  const wasAdmitted=admitted;
  leaveClass();
  reconnectAttempts++;
  if(!waitingSince)waitingSince=Date.now();
  // Never send him to the dashboard because of a drop. Only after a very long silence is the lesson treated as gone
  // (the dashboard then finds the teacher's next lesson).
  if(Date.now()-waitingSince>TEACHER_GONE_MS){goWaiting('Your teacher has not come back. Taking you to your dashboard…');return}
  // Retries are spread out (the first by up to 2.5 s, later ones by ±25%) so a whole class does not reconnect in the same second.
  const base=delay??Math.min(15000,1000*2**Math.min(reconnectAttempts-1,4));
  const wait=Math.round(reconnectAttempts===1?base+Math.random()*2500:base*(0.75+Math.random()*0.5));
  status(text||(reconnectAttempts>2?'Waiting for your teacher…':wasAdmitted?'Connection interrupted. Reconnecting…':'Connecting to your teacher…'));
  reconnectTimer=setTimeout(()=>{if(!stopReconnecting&&!peer)joinClass({preventDefault(){}})},wait);
}
// Go back to the class waiting page; it joins the teacher's current or next lesson automatically.
// The same boy opened Class Pointer in another tab. When he comes back to this tab, it takes over again.
function resumeHere(){
  if(!autoJoin||!replacedHere||document.hidden)return;
  replacedHere=false;stopReconnecting=false;reconnectAttempts=0;clearError();status('Connecting to your class…');
  if(!peer)joinClass({preventDefault(){}});
}
if(autoJoin){document.addEventListener('visibilitychange',resumeHere);window.addEventListener('focus',resumeHere);$('connectionStatus').addEventListener('click',resumeHere)}
function goWaiting(text){
  stopReconnecting=true;clearTimeout(reconnectTimer);leaveClass();status(text);
  setTimeout(()=>location.replace('dashboard.html'),2500);
}
function joinClass(event){
  event.preventDefault();if(joining||peer)return;if(!window.__peerReadyDone&&window.ClassPointerPeerReady){window.ClassPointerPeerReady.then(()=>{window.__peerReadyDone=true;joinClass(event)});return}const name=C.cleanName($('studentName').value);if(!name){fail('Please enter your name.');return}
  clearError();joining=true;$('joinClass').disabled=true;status('Connecting to your teacher…');peer=makePeer();if(!peer){joining=false;$('joinClass').disabled=false;return}
  const current=peer;
  joinTimer=setTimeout(()=>{if(peer===current&&joining){try{window.ClassPointerPeerFlip?.()}catch{}if(autoJoin){scheduleReconnect();return}leaveClass();fail('Could not reach your teacher. Check the join link or try another network.')}},20000);
  peer.on('open',()=>{
    if(peer!==current)return;
    teacherConnection=peer.connect(room,{reliable:true});const connection=teacherConnection;
    connection.on('open',async()=>{if(teacherConnection!==connection)return;let studentId=null,classId=null;try{const saved=JSON.parse(sessionStorage.getItem('classPointerDashboardJoin')||'null');if(window.ClassPointerDashboardCore.handoff(saved,room)){studentId=saved.studentId;classId=saved.classId}}catch(_){}
      if(!studentId){try{studentId=sessionStorage.getItem('b3Games_studentId')||null;classId=sessionStorage.getItem('b3Games_studentClass')||null}catch(_){}}
      let ticket=null;
      // Ask the school server to confirm this student (own passcode, active in this class) before connecting.
      if(studentId&&classId&&window.ClassPointerJoinAuth){try{ticket=(await window.ClassPointerJoinAuth.issue({room,classId,studentId,peerId:current.id})).ticket}catch(error){if(teacherConnection===connection){
        // Network trouble: try again. A real refusal (not in this class, signed out): stop and explain.
        if(autoJoin&&!(error.status>=400&&error.status<500)){scheduleReconnect();return}
        stopReconnecting=true;leaveClass();fail(error.message||'The school could not confirm you for this class.')}return}}
      if(teacherConnection!==connection)return;send(connection,{type:'join',name,studentId,ticket,parts:true})});
    connection.on('data',message=>{
      if(teacherConnection!==connection||!message)return;
      if(message.type==='poll-state'){if(admitted)window.ClassPointerPoll?.fromTeacher(message);return}
      // Interactive: the teacher's live activity (ia-start / ia-data / ia-control / ia-alive / ia-stop).
      if(typeof message.type==='string'&&message.type.startsWith('ia-')){if(admitted)window.ClassPointerInteractiveView?.fromTeacher(message);return}
      if(window.ClassPointerBoards?.fromTeacher(message))return;
      if(message.type==='lesson-zones'){window.ClassPointerPdf?.setStudentZones?.(message);return}
      if(message.type==='lesson-zone-denied'){status('That part of the board is locked for you. Write inside your own box.');return}
      if(window.ClassPointerPdf?.handleMessage(message))return;
      if(message.type==='pictures'){receivePictures(message.items);return}
      if(message.type==='highlights'){lastWireStrokes=message.strokes;highlighter?.receive(resolvePictures(message.strokes));return}
      if(message.type==='highlight-error'){fail('Could not add the highlight. Try a shorter stroke or clear some of your highlights.');return}
      if(message.type==='waiting'){clearTimeout(joinTimer);joining=false;$('joinForm').hidden=true;$('leaveClass').hidden=false;status('Connected. Waiting for your teacher to admit you.');pointerPermission()}
      if(message.type==='points'&&admitted&&state&&message.points&&typeof message.points==='object'){
        if(!state.points||typeof state.points!=='object')state.points={};
        for(const [id,point] of Object.entries(message.points)){if(id==='__proto__')continue;if(point&&typeof point==='object'&&Number.isFinite(point.x)&&Number.isFinite(point.y))state.points[id]=point;else delete state.points[id]}
        drawPointers();
      }
      if(message.type==='state'){
        if(!admitted)joinSucceeded();
        clearTimeout(joinTimer);joining=false;admitted=true;$('joinForm').hidden=true;$('leaveClass').hidden=autoJoin;state=message.state;
        if(!live()){highlighter?.cancel();highlighter?.receive([]);clearStudentVideo();window.ClassPointerPdf?.reset()}else if(!state.sharing)clearStudentVideo();status(state.sharing?'Class connected.':state.pdf?'Class connected. Following your teacher in the '+(state.documentKind==='webpage'?'webpage.':state.documentKind==='whiteboard'?'whiteboard.':'PDF.'):'Admitted. Waiting for the teaching screen.');pointerPermission();drawPointers();
      }
      // Only a deliberate removal by the teacher shows the removal message.
      if(message.type==='removed'){stopReconnecting=true;try{sessionStorage.setItem('classPointerRemovedRoom',room)}catch{}leaveClass();$('joinForm').hidden=true;status('Not connected.');fail('Your teacher removed you from the class.');return}
      if(message.type==='replaced'){replacedHere=true;stopReconnecting=true;leaveClass();$('joinForm').hidden=true;status('Class Pointer is open in another tab. Click here to continue in this tab.');return}
      if(message.type==='ended'){if(autoJoin){goWaiting('Your teacher ended the lesson. Waiting for the next one…');return}leaveClass();fail('Your teacher ended the class.');return}
      if(message.type==='full'){if(autoJoin){scheduleReconnect(15000);status('The class is full right now. Trying again soon…');return}leaveClass();fail('This class is full.')}
    });
    connection.on('close',()=>{if(teacherConnection===connection){if(autoJoin){scheduleReconnect();return}leaveClass();fail('The teacher connection closed. Ask your teacher whether to rejoin.')}});
    connection.on('error',()=>{if(teacherConnection===connection){if(autoJoin){scheduleReconnect();return}leaveClass();fail('Could not connect to the teacher. Try another network or a new join link.')}});
  });
  peer.on('call',call=>{
    if(call.peer!==room||!teacherConnection?.open){call.close();return}
    mediaCall?.close();mediaCall=call;call.answer();
    call.on('stream',incoming=>{if(mediaCall!==call)return;$('lesson').srcObject=incoming;$('placeholder').hidden=true;$('lesson').play().catch(error=>{if(mediaCall===call&&error.name!=='AbortError')fail('Click the lesson to resume video playback.')});send(teacherConnection,{type:'video-ready'});status('Live teaching screen received.');drawPointers()});
    call.on('close',()=>{if(mediaCall===call){mediaCall=null;$('lesson').srcObject=null;$('placeholder').hidden=false;status('Waiting for your teacher…');drawPointers()}});
    call.on('error',()=>fail('Could not receive the teaching screen. Leave and rejoin, or try another network.'));
  });
  peer.on('connection',connection=>connection.close());
}
function cancelHover(){clearTimeout(hoverTimer);hoverTimer=null;pendingPoint=null}
function hideOwnPointer(){
  cancelHover();lastHover=0;
  if(isTeacher){if(state.points.teacher){delete state.points.teacher;queuePoint('teacher')}}else send(teacherConnection,{type:'pointer-hide'});
}
function sendHover(){
  hoverTimer=null;const point=pendingPoint;pendingPoint=null;if((navigating&&!navPointer)||!point||!live()||!allowed())return;
  lastHover=Date.now();
  if(isTeacher){state.points.teacher=point;queuePoint('teacher')}else send(teacherConnection,{type:'point',point});
}
function pointAt(event,immediate=false){
  if(isTeacher&&['eraser','select'].includes($('teacherTool').value)){hideOwnPointer();return}
  if((navigating&&!navPointer)||!live())return;
  if(!allowed()){if(immediate)$('pointerStatus').textContent='Your teacher has not enabled your pointer.';return}
  const pdfOpen=window.ClassPointerPdf?.active();const video=$('lesson'),rect=$('stage').getBoundingClientRect(),box=pdfOpen?{left:0,top:0,w:1,h:1}:pointerPictureBox(rect,video);if(!box)return;
  const pdfPoint=pdfOpen?window.ClassPointerPdf.normalized(event):null;if(pdfOpen&&!pdfPoint){hideOwnPointer();return}
  const point={x:pdfOpen?pdfPoint.x:(event.clientX-rect.left-box.left)/box.w,y:pdfOpen?pdfPoint.y:(event.clientY-rect.top-box.top)/box.h,...C.pointStyle({tool:$(isTeacher?'teacherTool':'studentTool').value,color:$(isTeacher?'teacherColor':'studentColor').value})};
  if(!C.validPoint(point)){hideOwnPointer();return}
  pendingPoint=point;
  // Keep a trailing update, so the final hover location is never lost between sends.
  if(immediate||Date.now()-lastHover>=90){clearTimeout(hoverTimer);sendHover()}
  else if(!hoverTimer)hoverTimer=setTimeout(sendHover,90-(Date.now()-lastHover));
}
$('stage').addEventListener('pointermove',event=>pointAt(event));
$('stage').addEventListener('pointerleave',hideOwnPointer);
$('stage').addEventListener('pointercancel',hideOwnPointer);
$('stage').addEventListener('click',event=>{
  if(state.sharing&&$('lesson').paused)$('lesson').play().catch(()=>fail('Video playback could not resume. Leave and rejoin the class.'));
  pointAt(event,true);
});
// Per-student levels for the Students table: none, point, highlight (point+highlight), pen (all three).
// Levels are remembered by name for students who have not joined yet; "Everyone" sets the default.
const LEVELS=['none','point','highlight','pen','select'];
let defaultLevel='none';const nameLevels=new Map();
function levelTools(level){return{pointer:level!=='none',highlight:level==='highlight'||level==='pen'||level==='select',pen:level==='pen'||level==='select',select:level==='select'}}
function levelOf(member){if(!member.allowed)return 'none';const t=memberTools(member)||{};return t.select?'select':t.pen?'pen':t.highlight?'highlight':t.pointer?'point':'none'}
function savedLevel(name){return nameLevels.get(String(name).toLocaleLowerCase())||defaultLevel}
function applyLevel(member,level){
  member.allowed=level!=='none';member.tools=levelTools(level);
  if(!member.allowed){clearStudentHover(member);delete state.points[member.id]}
}
if(isTeacher)window.ClassPointerRoster={
  levels:LEVELS.slice(),
  everyone:()=>defaultLevel,
  list:()=>[...Array.from(members.values()).map(m=>({id:m.id,name:m.name,studentId:m.studentId||null,admitted:!!m.admitted,color:m.color,level:levelOf(m),lastPing:m.lastPing||0,rtt:m.rtt||0,weak:m.weak===true,scriptsFailed:m.scriptsFailed||Array.from(presence.values()).find(p=>m.studentId&&p.studentId===m.studentId&&p.scriptsFailed)?.scriptsFailed||null})),
    ...Array.from(presence.values()).filter((p,i,all)=>!Array.from(members.values()).some(m=>m.studentId&&m.studentId===p.studentId)&&all.findIndex(o=>o.studentId===p.studentId)===i).map(p=>({id:p.id,name:p.name,studentId:p.studentId,admitted:true,presence:true,activity:p.activity,level:savedLevel(p.name),lastPing:p.lastPing||0,rtt:p.rtt||0,weak:p.weak===true,scriptsFailed:p.scriptsFailed||null}))],
  levelForName(name){const key=String(name).toLocaleLowerCase();const m=Array.from(members.values()).find(x=>x.admitted&&x.name.toLocaleLowerCase()===key);return m?levelOf(m):savedLevel(name)},
  setLevelForName(name,level){
    if(!LEVELS.includes(level))return;const key=String(name).toLocaleLowerCase();nameLevels.set(key,level);
    for(const m of [...members.values(),...presence.values()])if(m.admitted&&m.name.toLocaleLowerCase()===key)applyLevel(m,level);
    state.mode='selected';$('accessMode').value='selected';publish();roster();
  },
  setAll(level){
    if(!LEVELS.includes(level))return;defaultLevel=level;nameLevels.clear();
    for(const m of [...members.values(),...presence.values()])if(m.admitted)applyLevel(m,level);
    state.mode='selected';$('accessMode').value='selected';publish();roster();
  },
  admit(id){const m=members.get(id);if(!m||m.admitted)return;Array.from($('roster').querySelectorAll('button')).find(b=>b.textContent==='Admit '+m.name)?.click()},
  remove(id){const m=members.get(id)||presence.get(id);if(!m)return;removeStudentDeliberately(m)},
  removedIds:()=>Array.from(removedStudents),
  allowBack(studentId){if(removedStudents.delete(studentId)){saveRemoved();roster()}}
};
function setAllPointerAccess(enabled){
  if(!isTeacher)return;
  state.mode='selected';
  $('accessMode').value='selected';
  defaultLevel=enabled?(state.tools.select?'select':state.tools.pen?'pen':state.tools.highlight?'highlight':'point'):'none';nameLevels.clear();
  for(const member of [...members.values(),...presence.values()]){
    if(!member.admitted)continue;
    member.allowed=enabled;if(enabled)member.tools={...state.tools};
    if(!enabled){
      clearStudentHover(member);
      delete state.points[member.id];
    }
  }
  publish();roster();
}
$('pointerSelectAll')?.addEventListener('click',()=>setAllPointerAccess(true));
$('pointerClearAll')?.addEventListener('click',()=>setAllPointerAccess(false));
for(const [id,tool] of [['allowPointer','pointer'],['allowHighlight','highlight'],['allowPen','pen'],['allowSelect','select']]){$(id)?.addEventListener('change',()=>{state.tools[tool]=$(id).checked;for(const member of [...members.values(),...presence.values()])if(member.allowed)member.tools={...state.tools};if(!state.tools.pointer){for(const member of [...members.values(),...presence.values()]){clearStudentHover(member);delete state.points[member.id]}}publish()})}
$('accessMode').addEventListener('change',()=>{
  state.mode=$('accessMode').value;for(const member of members.values())if(!C.canPoint(state.mode,member)){clearStudentHover(member);delete state.points[member.id];member.writeAllowed=false}publish();roster();
});
function changeStyle(){
  const style=C.pointStyle({tool:$(isTeacher?'teacherTool':'studentTool').value,color:$(isTeacher?'teacherColor':'studentColor').value});
  if(pendingPoint)Object.assign(pendingPoint,style);
  if(isTeacher&&state.points.teacher){Object.assign(state.points.teacher,style);publish()}
}
['teacherTool','teacherColor','studentTool','studentColor'].forEach(id=>$(id).addEventListener('change',changeStyle));
$('spotlight').addEventListener('change',()=>{state.spotlight=$('spotlight').checked;if(state.spotlight)try{window.B3UsageLog?.mark('sp')}catch{}publish()});
$('clearTeacher').addEventListener('click',()=>{cancelHover();delete state.points.teacher;publish()});
$('clearAll').addEventListener('click',()=>{cancelHover();state.points={};publish()});
$('copyLink').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('joinLink').value);status('Join link copied. Send it to your students.')}catch{$('joinLink').select();status('Select and copy the student join link.')}});
$('sendEveryoneShare')?.addEventListener('click',requestEveryoneToShare);
 $('startClass').addEventListener('click',startClass);$('endClass').addEventListener('click',endClass);$('shareScreen').addEventListener('click',()=>shareScreen(false));$('openBrowserTab').addEventListener('click',captureBrowserTab);$('stopScreen').addEventListener('click',stopSharing);
if($('tabScroll')){$('tabScroll').addEventListener('click',toggleTabScroll);$('tabZoomIn').addEventListener('click',()=>zoomTab(1));$('tabZoomOut').addEventListener('click',()=>zoomTab(-1))}
$('joinForm').addEventListener('submit',joinClass);$('leaveClass').addEventListener('click',leaveClass);
new ResizeObserver(drawPointers).observe($('stage'));$('lesson').addEventListener('loadedmetadata',drawPointers);$('lesson').addEventListener('resize',drawPointers);
function publishHighlights(){highlighter?.receive(highlightStore.strokes);for(const member of members.values())if(member.admitted)send(member.connection,{type:'highlights',strokes:highlightStore.strokes});for(const member of presence.values())if(member.admitted)send(member.connection,{type:'lesson-marks',points:state.points,strokes:highlightStore.strokes,members:state.members})}
function submitStroke(stroke){if(isTeacher){if(highlightStore.add('teacher',stroke))publishHighlights();else fail('Highlight limit reached. Undo or clear some highlights.')}else if(writingAllowed(stroke.tool))send(teacherConnection,{type:'highlight',stroke})}
function live(){return state.sharing||state.pdf===true}
// The teacher bar asks this: a lesson that is open, presenting or has students sharing never changes class because another tab did.
window.__b3LessonLive=()=>!!isTeacher&&!!(started||openingClass||state.sharing||state.pdf===true);
if(window.createClassHighlighter)highlighter=window.createClassHighlighter({
  teacher:isTeacher,allowed:()=>!navigating&&writingAllowed($(isTeacher?'teacherTool':'studentTool').value),sharing:()=>state.sharing&&!state.pdf,owner:()=>isTeacher?'teacher':'student:'+peer?.id,
  ownerName:owner=>owner==='teacher'?'Teacher':state.members.find(m=>m.id===owner)?.name||'Student',
  color:()=>isTeacher?'#ffcc00':state.members.find(m=>m.id==='student:'+peer?.id)?.color||'#ffcc00',
  submit:submitStroke,
  edit(action,id){if(isTeacher){if(action==='all')highlightStore.clearAll('teacher');else highlightStore.group('teacher',()=>highlightStore.edit('teacher',action,id));publishHighlights()}else send(teacherConnection,{type:'edit-highlights',action})}
});
if(highlighter){const baseReceive=highlighter.receive;highlighter.receive=next=>{baseReceive(next);window.ClassPointerPdf?.setStrokes(next)}}
function editOwnHighlightShape(id,stroke){
  if(!window.ClassPointerPdf?.active()||!live()||!writingAllowed('select')||!teacherConnection?.open)return false;
  send(teacherConnection,stroke?{type:'edit-highlights',action:'replace',changes:[{id,stroke}]}:{type:'edit-highlights',action:'erase',ids:[id]});
  return true;
}
// Words changed on the teacher's page: the lines to take away and the lines to put in their place. The teacher's page checks it all again.
function editPieceWords(ids,strokes){
  if(!Array.isArray(ids)||!Array.isArray(strokes)||!window.ClassPointerPdf?.active()||!live()||!writingAllowed('select')||!teacherConnection?.open)return null;
  send(teacherConnection,{type:'edit-highlights',action:'swap',ids:ids.slice(0,60),strokes:strokes.slice(0,60)});
  return [];
}
// Several of my own marks at once (a block of words moved together).
function editOwnHighlightShapes(list){
  if(!Array.isArray(list)||!list.length||!window.ClassPointerPdf?.active()||!live()||!writingAllowed('select')||!teacherConnection?.open)return false;
  send(teacherConnection,{type:'edit-highlights',action:'replace',changes:list.slice(0,60).map(([id,stroke])=>{const {image,...rest}=stroke||{};return{id,stroke:rest}})});
  return true;
}
// Small, fixed doorway used by PDF mode (pdf-mode.js). Nothing else reaches into this file.
window.ClassPointerBridge={isTeacher,send,fail,setNavigation,
  // What the lesson shows now: 'screen', 'pdf', 'webpage', 'whiteboard' or null (used by classroom-annotate.js).
  lessonKind:()=>state.sharing?'screen':state.pdf===true?(state.documentKind||'pdf'):null,
  ownerName:owner=>owner==='teacher'?'Teacher':state.members.find(m=>m.id===owner)?.name||'Student',
  sendTeacher:message=>{if(!teacherConnection?.open)return false;send(teacherConnection,message);return teacherConnection?.open===true},started:()=>started||window.ClassPointerTeacherTabs?.isCompanion?.()===true,
  // Student → teacher screen (Student boards, Screens mode). One-way: the teacher answers without sending video back.
  callTeacher:stream=>!isTeacher&&peer&&teacherConnection?.open?peer.call(room,stream,{metadata:{kind:'student-screen'}}):null,clearError,status,live,allowed,writingAllowed,selectsPieces:()=>!isTeacher&&toolAllowed('select'),submitStroke,redraw:drawPointers,members:()=>members,presence:()=>presence,sharing:()=>state.sharing,stopSharing,lessonReachesStudents,showLessonLarge,
  navigating:()=>navigating,
  refreshActivityMarks(){for(const entry of presence.values())if(entry.admitted)send(entry.connection,{type:'lesson-marks',points:state.points,strokes:highlightStore.strokes,members:state.members})},
  highlights:()=>highlightStore.strokes,
  // The teacher can edit any mark. A student can request an edit to their own highlight shape.
  // The whole mark list is sent again, exactly as after a new mark, so student pages need nothing new.
  eraseMark(id){if(!isTeacher)return editOwnHighlightShape(id);const before=highlightStore.strokes.length;highlightStore.group('teacher',()=>highlightStore.edit(markOwner(id),'erase',id));if(highlightStore.strokes.length===before)return false;publishHighlights();return true},
  // Erase several of the teacher's own marks (every line of one block of words). Sent to the class once.
  eraseMarks(ids){if(!isTeacher||!Array.isArray(ids))return false;const before=highlightStore.strokes.length;highlightStore.group('teacher',()=>{for(const id of ids)highlightStore.edit(markOwner(id),'erase',id)});if(highlightStore.strokes.length===before)return false;publishHighlights();return true},
  // Put new marks in the place of some of the teacher's own (a block of words laid out again). Returns the new ids or null.
  swapMarks(ids,strokes){if(!isTeacher)return editPieceWords(ids,strokes);if(!Array.isArray(ids)||!ids.length)return null;const owner=markOwner(ids[0]);if(!owner||ids.some(id=>markOwner(id)!==owner))return null;const made=highlightStore.group('teacher',()=>highlightStore.swap(owner,ids,strokes));if(made)publishHighlights();return made},
  // Teacher only: layers. Move marks (by id) to the front or back, or one step forward or backward. Sent to the class once.
  reorderMarks(ids,how){if(!isTeacher||!Array.isArray(ids)||!ids.length)return false;const changed=highlightStore.group('teacher',()=>highlightStore.reorder('teacher',ids,how));if(changed)publishHighlights();return changed},
  replaceMark(id,stroke){if(!isTeacher)return editOwnHighlightShape(id,stroke);if(!highlightStore.group('teacher',()=>highlightStore.replace(markOwner(id),id,stroke)))return false;publishHighlights();return true},
  // The same for several marks at once (the lines of one pasted text): [[id,stroke],...]. Sent to the class once.
  replaceMarks(list){if(!isTeacher)return editOwnHighlightShapes(list);if(!Array.isArray(list))return false;let changed=false;highlightStore.group('teacher',()=>{for(const [id,stroke] of list)changed=highlightStore.replace(markOwner(id),id,stroke)||changed});if(changed)publishHighlights();return changed},
  owner:()=>isTeacher?'teacher':'student:'+peer?.id,ownColor:()=>isTeacher?'#ffcc00':state.members.find(m=>m.id==='student:'+peer?.id)?.color||'#ffcc00',
  setPdf(on,kind='pdf'){state.pdf=on;state.documentKind=on?kind:null;state.points={};if(!on){highlightStore.reset();publishHighlights()}highlighter?.render();publish()},
  resetMarks(){state.points={};highlightStore.reset();publishHighlights();publish()},
  // Teacher only: a whiteboard that is open for the teacher alone (true) or shown to the class (false).
  setBoardPrivate(on){if(!isTeacher)return;on=on===true;if(boardPrivate===on)return;boardPrivate=on;publish();if(!on){publishHighlights();publishZones()}},
  // Teacher only: put the marks of a saved whiteboard back for everyone (pdf-mode.js importWhiteboard).
  restoreMarks(list){if(!isTeacher)return;state.points={};highlightStore.restore(list);publishHighlights();publish()},
  // Teacher only: the zones of the whiteboard page on show (none: the board is free). Every student is told which are theirs.
  setZones(list,locked){if(!isTeacher||!Z)return;zoneState=Array.isArray(list)&&list.length?{zones:list,locked:locked===true}:null;publishZones()},
  // The students who are here, for giving a zone to one of them: [{key,name}].
  zoneStudents(){
    const seen=new Map();
    for(const member of [...members.values(),...presence.values()])if(member.admitted){const key=Z?.keyOf(member);if(key&&!seen.has(key))seen.set(key,{key,name:member.name})}
    return Array.from(seen.values()).sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  }};
// Mouse mode comes from two places: holding Shift, and the toolbar's Pointer or Select tool. With the Pointer tool the page is used
// normally AND the class still sees the dot (navPointer); holding Shift is the plain mouse with no dot, as before.
function setNavigation(on,pointer=false){toolNav=!!on;toolPointer=!!pointer;applyNavigation()}
function applyNavigation(){
  const on=shiftNav||toolNav,withPointer=!shiftNav&&toolNav&&toolPointer;
  if(navigating===on&&navPointer===withPointer)return;
  navigating=on;navPointer=withPointer;cancelHover();hideOwnPointer();highlighter?.cancel();
  $('stage').classList.toggle('mouse-navigation',on);pointerPermission();
  const hint=$('navigationHint');if(hint)hint.textContent=on?'🖱 Mouse mode — release Shift to return to your tool':'Hold Shift for mouse navigation';
  document.dispatchEvent(new Event('class-pointer-navigation'));
}
document.addEventListener('keydown',event=>{
  if(event.key!=='Shift'||event.repeat||event.target.closest?.('input,select,textarea,[contenteditable],dialog[open]'))return;
  shiftNav=true;applyNavigation();
});
document.addEventListener('keyup',event=>{if(event.key==='Shift'||!event.shiftKey){shiftNav=false;applyNavigation()}});
window.addEventListener('blur',()=>{shiftNav=false;applyNavigation()});
document.addEventListener('visibilitychange',()=>{if(document.hidden){shiftNav=false;applyNavigation()}});
$('teacherPanel').hidden=!isTeacher;$('studentPanel').hidden=isTeacher;if(!isTeacher)status(autoJoin?'Connecting to your class…':'Join your teacher’s class.');
if(autoJoin){$('joinForm').hidden=true;$('leaveClass').hidden=true}
window.addEventListener('pagehide',()=>{if(isTeacher)endClass();else leaveClass()});
// A student whose tab or computer vanished without saying goodbye stops pinging (every 4 seconds). The browser can take
// a long time to notice the dead link, so the teacher drops anyone silent for a minute (a student still there reconnects by himself).
const SILENT_MS=60000;
// A Student Screens window (teacher-tabs.js) never drops anybody: its boys are copies of the teaching tab's list, and that tab decides. It used to
// drop every boy for good after a minute in the background, and his tile stayed "Reconnecting…" until the teacher refreshed (17 Dec 2026).
let linkDownSweeps=0;
// The link to the connection service, looked at every 5 s and not only when the teacher comes back to this tab: while it is down, a boy who
// changes page cannot get in. Two looks in a row, so a reconnect that is under way is left alone.
function checkTeacherLink(){
  const sock=peer&&peer.socket&&peer.socket._socket,down=started&&!!peer&&!peer.destroyed&&(peer.disconnected||!!sock&&sock.readyState>1);
  linkDownSweeps=down?linkDownSweeps+1:0;
  if(linkDownSweeps>=2){linkDownSweeps=0;teacherReconnectNow(false)}
}
if(isTeacher&&typeof setInterval==='function')setInterval(()=>{
  if(window.ClassPointerTeacherTabs?.isCompanion?.())return;
  const now=Date.now();
  // This timer runs every 5 s. A much longer gap means this whole page was asleep (laptop lid, frozen tab): wake up properly
  // first, so the boys are not dropped for the silence that happened while the teacher was away.
  if(now-lastSweepAt>12000)teacherWoke();
  lastSweepAt=now;checkTeacherLink();
  for(const m of Array.from(presence.values()))if(m.lastPing&&now-m.lastPing>SILENT_MS){sweepDrops++;try{m.connection.close()}catch{}dropPresence(m)}
  for(const m of Array.from(members.values()))if(m.lastPing&&now-m.lastPing>SILENT_MS){sweepDrops++;try{m.connection.close()}catch{}removeMember(m)}
},5000);
// Open teacher classroom is the only start action needed. Wait for class-scoped
// authorization in startClass, then establish and publish the session automatically.
// Browser screen capture itself must still be initiated by an explicit user click.
if(isTeacher)void startClass();
if(!isTeacher&&new URL(location.href).searchParams.get('dashboard')==='student'){
  let saved=null;try{saved=window.ClassPointerDashboardCore.handoff(JSON.parse(sessionStorage.getItem('classPointerDashboardJoin')),room)}catch{}
  let removedHere=false;try{removedHere=sessionStorage.getItem('classPointerRemovedRoom')===room}catch{}
  if(removedHere){status('Not connected.');fail('Your teacher removed you from the class.')}
  else if(saved){$('studentName').value=C.cleanName(saved.name);$('studentName').readOnly=true;const welcome=document.createElement('p');welcome.textContent='Signed in as '+$('studentName').value+'.';$('studentPanel').prepend(welcome);joinClass({preventDefault(){}})}
  // No class hand-off in this tab: the class page checks the sign-in and brings him straight back.
  else location.replace('dashboard.html');
}
