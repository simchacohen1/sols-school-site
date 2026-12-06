'use strict';
// Regression: "My files" opens in a new tab with no lesson in it. That tab did not know which class the boy is in, so a boy in
// several classes was covered by "Locked by your teacher" when ANY other class had Class Pointer locked. The opener now adds
// ?liveClass=<class> and student-lock.js uses it as the live class on class-pointer pages.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const lock=read('student-lock.js'),saved=read('class-pointer-prototype/saved-work.js');
const core=require('../student-lock-core.js');

test('the pages that open My files pass the live class in the address (a class id only, never a student id)',()=>{
  assert.match(saved,/function myFilesUrl\(\)/);
  assert.match(saved,/searchParams\.set\('liveClass',live\)/);
  assert.equal((saved.match(/window\.open\(new URL\('my-files\.html'/g)||[]).length,0,'no opener may skip the live class');
  assert.equal((saved.match(/window\.open\(myFilesUrl\(\),'_blank'\)/g)||[]).length,3);
  assert.ok(!/studentId/.test(saved.slice(saved.indexOf('function myFilesUrl'),saved.indexOf('function openDialog'))));
});

test('student-lock.js uses the class from the address on class-pointer pages only, and only a plain class id',()=>{
  assert.match(lock,/function openerClass\(\)/);
  assert.match(lock,/String\(window\.ClassPointerLiveClass \|\| openerClass\(\)\)/);
  assert.match(lock,/if \(feature !== 'class-pointer'\) return ''/);
  assert.match(lock,/\[A-Za-z0-9_-\]\{1,100\}/);
});

test('with the live class known, another locked class does not cover the page',()=>{
  const now=Date.UTC(2026,11,3,17,0);
  const locks={open:core.withDefaults({},'open'),shut:core.withDefaults({all:{locked:true}},'shut')};
  const without=core.contextClass(locks,'',now);
  assert.equal(without,null,'no class is known, so every class counts');
  assert.equal(core.contextClass(locks,'open',now),'open');
});
