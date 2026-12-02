'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {isStale,parseLock,STALE_MS}=require('../scripts/pw-lock.cjs');
const now=Date.UTC(2026,11,1,22,0,0);
const ago=minutes=>now-minutes*60000;

test('a lock is stale only when it is over 45 minutes old AND no Playwright process is running',()=>{
  assert.equal(STALE_MS,45*60*1000);
  assert.equal(isStale({heldSince:ago(46),now,playwrightRunning:false}),true);
  assert.equal(isStale({heldSince:ago(44),now,playwrightRunning:false}),false,'not old enough');
  assert.equal(isStale({heldSince:ago(45),now,playwrightRunning:false}),false,'exactly 45 minutes is not over');
  assert.equal(isStale({heldSince:ago(300),now,playwrightRunning:true}),false,'a running Playwright keeps the lock, however old');
  assert.equal(isStale({heldSince:NaN,now,playwrightRunning:false}),false,'an unreadable time is never stolen');
});
test('the lock file text is read as "<who> <ISO time>", falling back to the file time',()=>{
  const at='2026-12-01T21:12:14-0500';
  assert.deepEqual(parseLock('claude-site-wide '+at,5),{who:'claude-site-wide',heldSince:Date.parse(at)});
  assert.deepEqual(parseLock('garbage',1234),{who:'garbage',heldSince:1234});
  assert.equal(parseLock('',9).heldSince,9);
});
test('the rule is written in AGENTS.md and CLAUDE.md, and the helper never stops a process',()=>{
  const root=path.resolve(__dirname,'..');
  for(const file of ['AGENTS.md','CLAUDE.md']){
    const text=fs.readFileSync(path.join(root,file),'utf8');
    assert.match(text,/45 minutes/,file);assert.match(text,/pw-lock\.cjs/,file);
  }
  const helper=fs.readFileSync(path.join(root,'scripts/pw-lock.cjs'),'utf8');
  assert.doesNotMatch(helper,/Stop-Process|taskkill|process\.kill|pkill/);
});
