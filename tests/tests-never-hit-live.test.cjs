const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
// Guard: tests must only ever use staging (or fully fake/intercepted traffic), never the live Firebase project b3-games.
// Live incident 2026-12-08: a browser test loaded a real page with fake tokens and called the LIVE studentRewardsTeacher
// function, causing bursts of 500s in the live logs. Two rules:
//  1. Any test file naming a live b3-games address must be on a reviewed list (each only asserts on a string or intercepts
//     the request). A new file naming the live project fails here until someone reviews it.
//  2. Every browser-launching test in tests/ must call blockLiveNetwork() (tests/helpers/block-live-network.cjs).
const ROOT=path.resolve(__dirname,'..');
const walk=d=>fs.existsSync(d)?fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?(e.name==='node_modules'?[]:walk(path.join(d,e.name))):[path.join(d,e.name)]):[];
const rel=f=>path.relative(ROOT,f).split(path.sep).join('/');
const files=['tests','e2e','e2e-staging'].flatMap(d=>walk(path.join(ROOT,d))).filter(f=>/\.(cjs|js|mjs|ts)$/.test(f));
const LIVE=/b3-games\.cloudfunctions\.net|b3-games-default-rtdb|b3-games\.firebaseio|b3-games\.firebaseapp|b3-games\.web\.app|projects\/b3-games\b/;
const REVIEWED_LIVE_MENTIONS={
 'tests/tests-never-hit-live.test.cjs':'this guard',
 'tests/helpers/block-live-network.cjs':'the blocker',
 'tests/bug-report-core.test.cjs':'sample string, no request','tests/gallery-version-check.test.cjs':'asserts trigger config',
 'tests/homework-assignment-center.test.cjs':'asserts a constant','tests/paid-api.test.cjs':'sample string',
 'tests/report-bug-client.test.cjs':'asserts a constant','tests/sols-auth-domain.test.cjs':'asserts source text',
 'tests/staging-class-pointer-test-data.test.cjs':'asserts live name is absent','tests/staging-paid-api-allowlist.test.cjs':'asserts live URL is refused',
 'e2e/class-pointer-student-select.spec.cjs':'intercepted by page.route','e2e/class-pointer-teacher-workspace.spec.ts':'intercepted by page.route',
 'e2e/class-pointer-zones-student-view.spec.cjs':'intercepted by page.route','e2e/pointer-join-ticket-two-browser.spec.cjs':'intercepted by page.route',
 'e2e/follow-teacher.spec.ts':'intercepted by page.route','e2e/helpers/synthetic-firebase.ts':'intercepts, aborts all else',
 'e2e/synthetic-multiteacher-classroom.spec.ts':'intercepted by page.route','e2e-staging/staging-common.ts':'refuses live, staging only',
};
test('no test file names the live project unless it was reviewed',()=>{
 const bad=files.map(rel).filter(f=>LIVE.test(fs.readFileSync(path.join(ROOT,f),'utf8'))&&!(f in REVIEWED_LIVE_MENTIONS));
 assert.deepEqual(bad,[],'These tests name the live b3-games project. Use staging, or intercept the request and add the file to REVIEWED_LIVE_MENTIONS with a reason: '+bad.join(', '));
});
// Browser tests in tests/ not yet converted. Shrink this list, never grow it.
const BROWSER_TESTS_NOT_YET_BLOCKING=['tests/approval-queue-browser.test.cjs','tests/class-pointer-share-window-browser.test.cjs','tests/firebase-bandwidth.test.cjs','tests/halacha-studio.browser.cjs','tests/student-lock-browser.test.cjs','tests/student-lock-retry-browser.test.cjs','tests/yiddish-unlock-save-browser.test.cjs'];
test('every browser test in tests/ blocks live network (blockLiveNetwork) or is on the shrinking to-do list',()=>{
 const browser=files.map(rel).filter(f=>f.startsWith('tests/')&&!f.startsWith('tests/helpers/')&&f!=='tests/tests-never-hit-live.test.cjs'&&/chromium\.launch|require\(['"](@playwright\/test|playwright)['"]\)/.test(fs.readFileSync(path.join(ROOT,f),'utf8')));
 const bad=browser.filter(f=>!/blockLiveNetwork\(/.test(fs.readFileSync(path.join(ROOT,f),'utf8'))&&!BROWSER_TESTS_NOT_YET_BLOCKING.includes(f));
 assert.deepEqual(bad,[],'Browser tests must call blockLiveNetwork(page) first: '+bad.join(', '));
 const stale=BROWSER_TESTS_NOT_YET_BLOCKING.filter(f=>!browser.includes(f)||/blockLiveNetwork\(/.test(fs.readFileSync(path.join(ROOT,f),'utf8')));
 assert.deepEqual(stale,[],'Remove from the to-do list (now converted or gone): '+stale.join(', '));
});
test('the culprit test uses the blocker on every page it opens',()=>{
 const src=fs.readFileSync(path.join(ROOT,'tests/teacher-center-auth-browser.test.cjs'),'utf8');
 const pages=(src.match(/browser\.newPage\(\)/g)||[]).length,blocked=(src.match(/browser\.newPage\(\);await blockLiveNetwork\(page\)/g)||[]).length;
 assert.ok(pages>0);assert.equal(blocked,pages);
});
