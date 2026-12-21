'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const core=require('../backend/functions/rashi-recording-core.cjs');
const catalog=require('../backend/functions/vayeira-rashi.json');
const publicCatalog=require('../rashi-letters/data/vayeira-rashi.json');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');

test('the exact 36 owner-reviewed Rashis appear identically in server and public catalog',()=>{
  assert.deepEqual(catalog,publicCatalog);
  assert.equal(catalog.ownerReviewed,true);
  assert.equal(catalog.passages.length,36);
  assert.equal(new Set(catalog.passages.map(p=>p.id)).size,36);
  assert.equal(new Set(catalog.passages.map(p=>p.sourcePage)).size,35);
  assert.ok(catalog.passages.every(p=>/^vayeira-(18|19|20|21|22)-\d+$/.test(p.id)&&p.text.trim().length>0));
});
test('server recognizes the 36 Rashis and all legacy reading IDs, rejects arbitrary IDs',()=>{
  for(const p of catalog.passages){
    assert.equal(core.isSection(p.id),true);
    assert.equal(core.sectionText(p.id),p.text);
    assert.deepEqual(core.readingWords(p.id,'UNTRUSTED'),[p.text]);
    assert.equal(core.sectionLabel(p.id),`Vayeira ${p.perek}:${p.pasuk}`);
  }
  for(const id of Object.keys(core.SECTIONS))assert.equal(core.isSection(id),true);
  for(const id of ['vayeira-999-1','vayeira-18-100','__proto__','not-in-catalog'])assert.equal(core.isSection(id),false);
});
test('legacy words still sanitise; Vayeira text is never truncated to twelve words',()=>{
  assert.deepEqual(core.readingWords('alef',['אָב','בֵּן']),['אָב','בֵּן']);
  const longest=catalog.passages.reduce((a,b)=>a.text.length>b.text.length?a:b);
  assert.ok(longest.text.trim().split(/\s+/).length>12,'longest Rashi passage must exceed the legacy 12-word limit');
  assert.equal(core.readingWords(longest.id,[])[0],longest.text);
});
test('each Vayeira reading maintains a distinct pending/approved/rejected attempt',()=>{
  const ids=catalog.passages.map(p=>core.requestIdFor('student-test',p.id,'attempt-1'));
  assert.equal(new Set(ids).size,36);
  const seed={sectionId:catalog.passages[0].id,status:'pending',attempt:1,attemptId:'try1'};
  assert.equal(core.claim(null,seed).write.attempt,1);
  assert.equal(core.claim(seed,seed).block,'pending');
  assert.equal(core.claim({...seed,status:'approved'},seed).block,'approved');
  const retry=core.claim({...seed,status:'rejected'}, {...seed,attemptId:'try2'}).write;
  assert.equal(retry.attempt,2);
  assert.equal(retry.previousAttemptId,'try1');
});
test('student tile, passage browser and teacher scoring are wired',()=>{
  const student=read('rashi-letters/student.html'),mic=read('rashi-letters/recordings.js'),teacher=read('rashi-letters/teacher.html'),backend=read('backend/functions/student-rewards-auto-award.js');
  assert.match(student,/openVayeiraHub\(\)/);
  assert.match(mic,/vayeira:\{file:'data\/vayeira-rashi\.json'/);
  assert.match(mic,/fetch\(book\.file\)/);
  assert.match(mic,/isPassageId\(sectionId\)\?'':/);
  assert.match(mic,/dailyFull\(\)/);
  assert.match(teacher,/data-l="/);
  assert.match(teacher,/rashi-letter-marks/);
  assert.match(teacher,/rashi-letter-stats/);
  assert.doesNotMatch(teacher,/class="rashi-grade"|class="rashi-feedback"|data-pts=/);
  assert.match(teacher,/approveLegacyAllBtn/);
  assert.match(teacher,/pendingLegacyIds=rows\.filter\(r=>!r\.v2&&!\/\^\[a-z\]\+-\\d\+-\\d\+\$\/\.test\(String\(r\.sectionId/);
  assert.match(backend,/rashiCore\.readingWords\(sectionId,req\.query\.words\)/);
  assert.match(backend,/rashiReserveDaily\(studentId,dailyDate\)/);
  assert.match(backend,/rashiReleaseDaily\(studentId,dailyDate\)/);
  assert.match(backend,/rashiCore\.sectionText\(request\.sectionId\)/);
  assert.match(backend,/rashiRecordRef\(request\.practiceStudentId,request\.sectionId\)\.transaction/);
});
test('student receives grades only with status, without mutating the original record',()=>{
  const row={status:'approved',grade:94,feedback:'Very good!',attempt:1};
  assert.equal(core.publicStatus(row,'approved').grade,94);
  assert.equal(core.publicStatus(row,'approved').feedback,'Very good!');
  assert.equal(row.status,'approved');
});


test('staging keeps the same canonical passages and explicitly rejects production Firebase',()=>{
  assert.deepEqual(require('../backend/functions-staging/vayeira-rashi.json'),catalog);
  const stagingCore=require('../backend/functions-staging/rashi-recording-core.cjs');
  assert.equal(stagingCore.isSection(catalog.passages[0].id),true);
  assert.deepEqual(stagingCore.readingWords(catalog.passages[0].id,'client input'),[catalog.passages[0].text]);
  const staging=read('backend/functions-staging/student-rewards-auto-award.js');
  assert.match(staging,/assertNoProductionFirebaseTarget\(admin\.apps\[0\]\)/);
  assert.match(staging,/const rashiBucket=\(\)=>admin\.storage\(\)\.bucket\(\)/);
  assert.doesNotMatch(staging,/const RASHI_BUCKET='b3-games/);
  assert.match(staging,/rashiReserveDaily\(studentId,dailyDate\)/);
  assert.match(staging,/rashiCore\.readingWords\(sectionId,req\.query\.words\)/);
  const client=read('rashi-letters/recordings.js');
  assert.match(client,/if\(STAGING\(\)\)throw new Error\('Recording rewards are disabled on staging\.'\)/);
});


test('all 36 Vayeira passages have readable whole-word Hebrew and correct Rashi example 18:8',()=>{
  const all=require('../rashi-letters/data/vayeira-rashi.json').passages;
  assert.equal(all.length,36);
  assert.equal(new Set(all.map(p=>p.id)).size,36);
  assert.deepEqual(all,require('../backend/functions/vayeira-rashi.json').passages);
  assert.deepEqual(all,require('../backend/functions-staging/vayeira-rashi.json').passages);
  for(const p of all){
    const t=p.text;
    assert.equal(t,t.trim(),p.id+' must be trimmed');
    assert.ok(!/[ \t]{2,}/.test(t),p.id+' repeated spaces');
    assert.ok(!/(?:^|[\\s.,:;!?])[\u0591-\u05bd\u05bf-\u05c7]/u.test(t),p.id+' standalone niqqud');
    assert.ok(!/\b(?:g)\b/i.test(t),p.id+' stray extracted letter');
    assert.ok(/[:]/.test(t),p.id+' dibbur hamaschil separator');
    assert.ok(t.length>20,p.id+' suspiciously truncated Rashi');
  }
  const passage=all.find(p=>p.id==='vayeira-18-8');
  assert.equal(passage.text,'וַיֹּאכֵלוּ: נִרְאוּ כְּמוֹ שֶׁאָכְלוּ, מִכָּאן שֶׁלֹּא יְשַׁנֶּה אָדָם מִן הַמִּנְהָג.');
  assert.ok(all.find(p=>p.id==='vayeira-22-14').text.endsWith("לְעַמּוֹ'."));
  assert.ok(all.find(p=>p.id==='vayeira-19-24').text.includes('"וַה\'"'));
});
