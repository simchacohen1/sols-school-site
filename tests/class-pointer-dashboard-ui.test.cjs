const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

test('compact dashboard keeps existing permission controls and teaching material actions',()=>{
  const ui=read('class-pointer-prototype/teacher-dashboard.js');
  const css=read('class-pointer-prototype/teacher-dashboard.css');
  const tabs=read('class-pointer-prototype/workspace-layout.js');
  for(const id of ['tbStudentsMenu','shareScreen','openWhiteboard','openPdf','openWebpage','cpShareEnabled'])assert.ok(ui.includes(id));
  for(const name of ['My Whiteboard','Student Whiteboards','Student Screens'])assert.ok(tabs.includes(name));
  assert.doesNotMatch(ui,/Choose Student Activity|teacherActivitiesButton/);
  assert.match(ui,/Can use on my screen/);
  assert.match(ui,/What are you teaching from\?/);
  assert.match(css,/position:fixed/);
});

test('activity screen-sharing uses the small button without a duplicate consent dialog',()=>{
  const activity=read('class-pointer-prototype/activity-share.js');
  assert.doesNotMatch(activity,/fttShareRequestOverlay|Open Sharing Window|Your teacher would like to see your screen/);
  assert.match(activity,/btn\.addEventListener\('click',shareClick\)/);
  assert.match(activity,/navigator\.mediaDevices\.getDisplayMedia/);
  assert.match(activity,/permission\?\.screenSharingDenied!==true/);
});
test('persistent screen sharing asks for Entire Screen and contains no browser-tab share control',()=>{
  const boards=read('class-pointer-prototype/student-boards.js');
  const activity=read('class-pointer-prototype/activity-share.js');
  const shareWindow=read('class-pointer-prototype/student-share-window.html');
  assert.match(boards,/displaySurface:'monitor'/);
  assert.match(boards,/surface!=='monitor'/);
  assert.doesNotMatch(boards,/Share a browser tab/);
  assert.doesNotMatch(boards,/startShare\('tab'\)/);
  assert.match(activity,/Please choose Entire Screen in the browser picker/);
  // Young students: the sharing tab says almost nothing. While sharing it is a title, one short line and Stop Sharing;
  // otherwise one big button. No explanation paragraphs anywhere in the page.
  assert.match(activity,/Sharing your screen ✅/);
  assert.match(activity,/Keep this tab open/);
  assert.doesNotMatch(shareWindow,/<p(?![^>]*\bclass="line")[^>]*>[^<]/);
  assert.doesNotMatch(shareWindow,/Your teacher sees your screen|Getting ready|not available right now|You can visit any page/);
  assert.match(shareWindow,/id="fttShareHeadline"/);assert.match(shareWindow,/id="fttShareControlArea"/);
  assert.match(activity,/displaySurface:'monitor'/);
  assert.match(activity,/displaySurface&&displaySurface!=='monitor'/);
});
