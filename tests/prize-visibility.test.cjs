const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const store=require('../backend/functions/rewards-store.cjs');
const read=p=>fs.readFileSync(require('node:path').join(__dirname,'..',p),'utf8');
const root={classes:{et:{name:'B3 ET',b3ClassId:'et'},cls1:{name:'Mine',b3ClassId:'b3_x'}}};

test('shared store (ET) shows unowned prizes and prizes opened to that class',()=>{
 assert.equal(store.itemInStore(root,'et',{id:'a'}),true);
 assert.equal(store.itemInStore(root,'et',{id:'b',ownerClassId:'cls1',ownerClassIds:{cls1:true,et:true}}),true);
 assert.equal(store.itemInStore(root,'et',{id:'c',ownerClassId:'et'}),true);
});
test('shared store still hides another class\'s own prizes',()=>{
 assert.equal(store.itemInStore(root,'et',{id:'d',ownerClassId:'cls1',ownerClassIds:{cls1:true}}),false);
});
test('teacher store still shows only prizes opened to it',()=>{
 assert.equal(store.itemInStore(root,'cls1',{id:'a'}),false);
 assert.equal(store.itemInStore(root,'cls1',{id:'b',ownerClassIds:{cls1:true}}),true);
});
test('class prize open for students follows the prize\'s own Available flag',()=>{
 const src=read('backend/functions/student-rewards-auto-award.js');
 assert.match(src,/const available=typeof item\.available==='boolean'\?item\.available:settingsAvailable!==false;/);
});
test('teacher page: class bar stays top center and no empty History bar',()=>{
 assert.doesNotMatch(read('student-rewards/brightpath.css'),/#fttTeacherQuickBar:not\(\.docked\)\{top:auto/);
 assert.doesNotMatch(read('student-rewards/teacher.html'),/activity-history\/tab\.js/);
});
