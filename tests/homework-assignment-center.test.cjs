'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { seed, students, teachers, makeStore } = require('./fixtures/synthetic-class.cjs');
const { homeworkApi } = require('../backend/functions/homework-core.cjs');
const { teacherStatusCounts } = require('../assignment-center/homework-common.js');

let next = 0;
const call = (store, auth, body, now = 1000) =>
  homeworkApi(store, auth, body, now, () => 'assignment' + (++next));
const teacher = (store, body, now) => call(store, teachers.a, { classId: 'synth-a', ...body }, now);
const student = (store, body, now) => call(store, {}, { ...students.a1, ...body }, now);
const recordPath = id => 'assignmentCenter/workspaces/b3-2026/classes/synth-a/students/synthA1/assignments/' + id;

async function makeDraft(extra = {}) {
  const store = makeStore(seed());
  const result = await teacher(store, {
    action: 'create', type: 'shorashim', title: 'Practice roots', details: 'Use the assigned list.',
    assignedAt: 2000, dueAt: 8000, targetAmount: 12, targetUnit: 'minutes', studentIds: ['synthA1'], ...extra
  }, 1000);
  return { store, id: result.id };
}

test('draft review keeps work hidden and creates no student record until publish', async () => {
  const { store, id } = await makeDraft();
  const dashboard = await teacher(store, { action: 'teacherList' }, 1200);
  assert.equal(dashboard.assignments[0].id, id);
  assert.equal(dashboard.assignments[0].publicationState, 'draft');
  assert.equal(dashboard.assignments[0].targetAmount, 12);
  assert.equal(await store.get(recordPath(id)), null);
  assert.deepEqual((await student(store, { action: 'studentList' }, 1200)).assignments, []);
  await assert.rejects(student(store, { action: 'save', assignmentId: id, draft: 'early' }, 1200), { code: 404 });
});

test('publish respects audience and assigned date; unpublish revokes access without erasing progress', async () => {
  const { store, id } = await makeDraft({ type: 'weeklyQuiz', targetAmount: 8, targetUnit: 'questions' });
  await teacher(store, { action: 'publish', assignmentId: id }, 1300);
  assert.deepEqual((await student(store, { action: 'studentList' }, 1999)).assignments, []);
  assert.deepEqual((await call(store, {}, { ...students.a2, action: 'studentList' }, 2000)).assignments, []);
  let list = await student(store, { action: 'studentList' }, 2000);
  assert.equal(list.assignments.length, 1);
  assert.equal(list.assignments[0].status, 'assigned');
  assert.equal(list.assignments[0].targetUnit, 'questions');
  await student(store, { action: 'save', assignmentId: id, draft: 'halfway' }, 2100);
  await teacher(store, { action: 'unpublish', assignmentId: id }, 2200);
  assert.deepEqual((await student(store, { action: 'studentList' }, 2300)).assignments, []);
  await assert.rejects(student(store, { action: 'submit', assignmentId: id, answer: 'finished' }, 2300), { code: 404 });
  const saved = await store.get(recordPath(id));
  assert.equal(saved.status, 'in_progress');
  assert.equal(saved.draft, 'halfway');
  await teacher(store, { action: 'publish', assignmentId: id }, 2400);
  list = await student(store, { action: 'studentList' }, 2500);
  assert.equal(list.assignments[0].status, 'in_progress');
  assert.equal(list.assignments[0].draft, 'halfway');
});

test('archive hides assignments while preserving submitted work and scores', async () => {
  const { store, id } = await makeDraft();
  await teacher(store, { action: 'publish', assignmentId: id }, 1100);
  await student(store, { action: 'submit', assignmentId: id, answer: 'I practiced twelve minutes.', progress: 12 }, 3000);
  const before = await store.get(recordPath(id));
  await teacher(store, { action: 'archive', assignmentId: id }, 4000);
  assert.deepEqual((await student(store, { action: 'studentList' }, 5000)).assignments, []);
  assert.deepEqual(await store.get(recordPath(id)), before);
  const row = (await teacher(store, { action: 'teacherList' }, 5000)).assignments[0];
  assert.equal(row.publicationState, 'archived');
  assert.equal(row.students.synthA1.status, 'submitted');
});

test('due date before assigned date is rejected and edits preserve the selected class audience', async () => {
  const store = makeStore(seed());
  await assert.rejects(teacher(store, {
    action: 'create', type: 'weeklyQuiz', title: 'Quiz', assignedAt: 9000, dueAt: 8000
  }, 1000), { code: 400 });
  const { store: draftStore, id } = await makeDraft();
  await teacher(draftStore, { action: 'edit', assignmentId: id, title: 'Revised', assignedAt: 3000, dueAt: 9000 }, 1500);
  const row = (await teacher(draftStore, { action: 'teacherList' }, 1600)).assignments[0];
  assert.equal(row.title, 'Revised');
  assert.equal(row.assignedAt, 3000);
  assert.deepEqual(Object.keys(row.students), ['synthA1']);
});

test('teacher status totals separate missing, overdue, submitted, and completed work', () => {
  assert.deepEqual(teacherStatusCounts({
    notStartedLate: { status: 'assigned', late: true },
    inProgressLate: { status: 'in_progress', late: true },
    returnedOnTime: { status: 'returned', late: false },
    handedIn: { status: 'submitted', late: false },
    completed: { status: 'approved', late: false }
  }), { assigned: 1, submitted: 1, completed: 1, missing: 1, overdue: 2 });
});

test('homework runs only on the live site with live config, or on staging; activity links never submit on open', async () => {
  const live = { window: { location: { hostname: 'sols.tools', search: '' }, B3_FIREBASE_CONFIG: { projectId: 'b3-games' } }, URL };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../assignment-center/homework-common.js', 'utf8'), live);
  assert.equal(live.window.HomeworkCommon.API, 'https://us-central1-b3-games.cloudfunctions.net/homeworkPortal');
  assert.equal(live.window.HomeworkCommon.isStagingRuntime(), false);
  assert.equal(live.window.HomeworkCommon.isAllowedRuntime(), true);
  // live config on any other host, or staging config on a live host, is refused
  for (const [hostname, projectId] of [['evil.example.com', 'b3-games'], ['sols.tools', 'fun-torah-tools-staging']]) {
    const context = { window: { location: { hostname, search: '' }, B3_FIREBASE_CONFIG: { projectId } }, URL };
    vm.runInNewContext(fs.readFileSync(__dirname + '/../assignment-center/homework-common.js', 'utf8'), context);
    assert.equal(context.window.HomeworkCommon.API, '');
    assert.equal(context.window.HomeworkCommon.isAllowedRuntime(), false);
    await assert.rejects(context.window.HomeworkCommon.call({ action: 'studentList' }), /not available on this site/);
  }

  const html = fs.readFileSync(__dirname + '/../assignment-center/student.html', 'utf8');
  assert.match(html, /data-assignment-launch/);
  // The activity tab must inherit the student's sessionStorage sign-in; noopener blocks that copy.
  assert.match(html, /launch.rel='opener'/);
  assert.doesNotMatch(html, /launch.rel='noopener'/);
  assert.match(html, /press Hand In\. The activity does not send your homework/);
  const cardCode = html.slice(html.indexOf('function card(a)'), html.indexOf('async function refresh()'));
  const launchCode = cardCode.slice(cardCode.indexOf('var activityUrl'), cardCode.indexOf("if(a.status==='returned'"));
  assert.match(launchCode, /target='_blank'/);
  assert.doesNotMatch(launchCode, /call\(/);
});

test('staging guard accepts only the staging host/project and provides local activity targets', () => {
  const guard = fs.readFileSync(__dirname + '/../assignment-center/staging-guard.js', 'utf8');
  const common = fs.readFileSync(__dirname + '/../assignment-center/homework-common.js', 'utf8');
  const stage = { window: {
    location: { hostname: 'fun-torah-tools-staging.web.app', search: '', href: 'https://fun-torah-tools-staging.web.app/assignment-center/student.html' },
    B3_FIREBASE_CONFIG: { projectId: 'fun-torah-tools-staging' }
  }, URL };
  vm.runInNewContext(guard, stage);
  vm.runInNewContext(common, stage);
  assert.equal(stage.window.__B3_STAGING_BLOCKED__, false);
  assert.equal(stage.window.HomeworkCommon.API, 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/homeworkPortal');
  assert.equal(stage.window.HomeworkCommon.activityUrl('shorashim'), 'https://fun-torah-tools-staging.web.app/shorashim/revamp/index.html');

  const previewHost = 'fun-torah-tools-staging--homework-406-preview-ab12cd34.web.app';
  const preview = { window: {
    location: { hostname: previewHost, search: '', href: 'https://' + previewHost + '/assignment-center/student.html' },
    B3_FIREBASE_CONFIG: { projectId: 'fun-torah-tools-staging' }
  }, URL };
  vm.runInNewContext(guard, preview);
  vm.runInNewContext(common, preview);
  assert.equal(preview.window.__B3_STAGING_BLOCKED__, false);
  assert.equal(preview.window.HomeworkCommon.isStagingRuntime(), true);
  assert.equal(preview.window.HomeworkCommon.API, 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/homeworkPortal');
  assert.equal(preview.window.HomeworkCommon.activityUrl('shorashim'), 'https://' + previewHost + '/shorashim/revamp/index.html');

  const wrongChannel = { window: {
    location: { hostname: 'fun-torah-tools-staging--other-channel-ab12cd34.web.app', search: '', href: 'https://fun-torah-tools-staging--other-channel-ab12cd34.web.app/' },
    B3_FIREBASE_CONFIG: { projectId: 'fun-torah-tools-staging' }
  }, URL };
  vm.runInNewContext(guard, wrongChannel);
  vm.runInNewContext(common, wrongChannel);
  assert.equal(wrongChannel.window.__B3_STAGING_BLOCKED__, true);
  assert.equal(wrongChannel.window.HomeworkCommon.API, '');

  const production = { window: {
    location: { hostname: 'simchacohen1.github.io', search: '', href: 'https://simchacohen1.github.io/B3-games/assignment-center/student.html' },
    B3_FIREBASE_CONFIG: { projectId: 'b3-games' }
  } };
  vm.runInNewContext(guard, production);
  vm.runInNewContext(common, production);
  // On the live hosts with the live config the staging guard steps aside; the page then talks to the live function.
  assert.notEqual(production.window.__B3_STAGING_BLOCKED__, true);
  assert.equal(production.window.HomeworkCommon.API, 'https://us-central1-b3-games.cloudfunctions.net/homeworkPortal');
  // ...but live config on an unknown host is still blocked.
  const stranger = { window: { location: { hostname: 'evil.example.com', search: '', href: 'https://evil.example.com/' },
    B3_FIREBASE_CONFIG: { projectId: 'b3-games' } } };
  vm.runInNewContext(guard, stranger);
  vm.runInNewContext(common, stranger);
  assert.equal(stranger.window.__B3_STAGING_BLOCKED__, true);
  assert.equal(stranger.window.HomeworkCommon.API, '');
});

test('preview Firebase config and bootstrap stay isolated from production', () => {
  const configSource = fs.readFileSync(__dirname + '/../firebase-config.js', 'utf8');
  const homeSource = require('./render-home-html.cjs')();
  assert.match(homeSource, /id="homeworkCenterCard" href="assignment-center\/teacher\.html"[^>]*>[\s\S]*?Homework &amp; Assignments/,
    'the main Teacher Tools panel links directly to the Homework Center');
  assert.match(homeSource, /homework-406-preview\|pr-597-homework-notes/,
    'the signed-in student auth route recognizes only the staging Homework preview host');
  assert.match(homeSource, /return "https:\/\/us-central1-b3-games\.cloudfunctions\.net\/funTorahStudentAuth"/,
    'student auth keeps the production function target on production hosts');
  // The live pages never load the staging bootstrap. The preview copy gets it from
  // scripts/inject-preview-bootstrap.cjs, as a parser-blocking script ahead of the Firebase config.
  assert.doesNotMatch(homeSource, /preview-bootstrap/, 'the real home page never loads the staging bootstrap');
  const injected = require('../scripts/inject-preview-bootstrap.cjs').inject(homeSource);
  assert.ok(injected.indexOf('/staging/preview-bootstrap.js') >= 0 &&
    injected.indexOf('/staging/preview-bootstrap.js') < injected.indexOf('firebase-config.js'),
    'in the preview copy the staging bootstrap loads before the home page Firebase config');
  assert.doesNotMatch(injected, /<script[^>]*preview-bootstrap[^>]*defer/,
    'the staging bootstrap must not be deferred');
  assert.match(homeSource, /<script src="backend\/functions\/student-tool-policy\.js"><\/script>/,
    'the shared student access policy must load before inline dashboard code uses it');
  const proxyWrites = [];
  const previewHost = 'fun-torah-tools-staging--homework-406-preview-ab12cd34.web.app';
  const previewDocument = { currentScript: null, write: value => proxyWrites.push(value) };
  const stageConfig = { projectId: 'fun-torah-tools-staging' };
  const previewWindow = { location: { hostname: previewHost }, document: previewDocument, B3_STAGING_FIREBASE_CONFIG: stageConfig };
  const previewConfig = { window: previewWindow, location: previewWindow.location, document: previewDocument };
  vm.runInNewContext(configSource, previewConfig);
  assert.equal(previewWindow.B3_FIREBASE_CONFIG.projectId, 'fun-torah-tools-staging');
  assert.equal(proxyWrites.length, 0);

  const bootstrapSource = fs.readFileSync(__dirname + '/../staging/preview-bootstrap.js', 'utf8');
  const bootstrapWrites = [];
  const bootstrapAttributes = new Map();
  const bootstrapDocument = {
    documentElement: {
      getAttribute: name => bootstrapAttributes.get(name) || null,
      setAttribute: (name, value) => bootstrapAttributes.set(name, value),
    },
    write: value => bootstrapWrites.push(value),
  };
  const bootstrapWindow = { location: { hostname: previewHost } };
  vm.runInNewContext(bootstrapSource, { window: bootstrapWindow, document: bootstrapDocument });
  vm.runInNewContext(bootstrapSource, { window: bootstrapWindow, document: bootstrapDocument });
  assert.equal(bootstrapWrites.length, 2, 'staging config scripts are inserted once if the loader runs twice');
  assert.match(bootstrapWrites[0], /staging\/firebase-config\.generated\.js/);
  assert.match(bootstrapWrites[1], /staging\/staging-config\.js/);
  const productionWrites = [];
  vm.runInNewContext(bootstrapSource, { window: { location: { hostname: 'sols.tools' } }, document: { write: value => productionWrites.push(value) } });
  assert.equal(productionWrites.length, 0);

  const productionDocument = { currentScript: null, write: value => proxyWrites.push(value) };
  const productionConfig = { window: { location: { hostname: 'sols.tools' }, document: productionDocument }, location: { hostname: 'sols.tools' }, document: productionDocument };
  vm.runInNewContext(configSource, productionConfig);
  assert.equal(productionConfig.window.B3_FIREBASE_CONFIG.projectId, 'b3-games');
  assert.equal(proxyWrites.length, 0);

  const hosting = JSON.parse(fs.readFileSync(__dirname + '/../firebase.staging-preview.json', 'utf8'));
  assert.equal(hosting.hosting.site, 'fun-torah-tools-staging');
  assert(hosting.hosting.ignore.includes('**/staging/test-credentials.local.json'));
  assert(!hosting.hosting.ignore.includes('**/staging/**'));
  assert(hosting.hosting.ignore.includes('preview-pointer-repair/**'));
  assert(hosting.hosting.ignore.includes('preview-pr234/**'));
  assert(!hosting.hosting.ignore.includes('**/preview*/**'));
  assert.equal(hosting.functions[0].codebase, 'homework-staging');
  assert.equal(hosting.functions[0].source, 'backend/functions/homework-staging');
  const deploy = fs.readFileSync(__dirname + '/../scripts/deploy-homework-staging-preview.ps1', 'utf8');
  assert.match(deploy, /projects:list/);
  assert.match(deploy, /hosting:sites:list/);
  assert.match(deploy, /hosting:channel:deploy/);
  assert.match(deploy, /firebase-config\.generated\.js/);
  assert.match(deploy, /staging-config\.js/);
  assert.match(deploy, /functions:homework-staging/);
  assert.match(deploy, /FUNCTIONS_DISCOVERY_TIMEOUT = '30'/);
  assert.doesNotMatch(deploy, /--project\s+['"]?b3-games/i);
  assert.doesNotMatch(deploy, /deploy['"]?,\s*['"]--only['"],\s*['"]hosting['"]/);
  const stagingPages = ['index.html', 'weekly-quiz/index.html', 'chazara/index.html', 'shorashim/index.html', 'record_pesukim/student.html', 'rashi-letters/student.html', 'yiddish/index.html', 'game-show/player.html', 'class-gallery/index.html', 'student-rewards/index.html', 'halacha/index.html', 'teacher-home.html', 'student-report/index.html', 'assignment-center/teacher.html', 'assignment-center/student.html', 'chayus-meter/index.html', 'davening_student_app_et/index.html', 'davening_student_app_wt/index.html'];
  const injector = require('../scripts/inject-preview-bootstrap.cjs');
  assert.deepEqual([...injector.PAGES].sort(), [...new Set([...stagingPages, 'assignment-center/student.html', 'assignment-center/teacher.html'])].sort(),
    'the preview copy covers exactly the pages that need the staging guard');
  for (const file of injector.PAGES) {
    const html = fs.readFileSync(__dirname + '/../' + file, 'utf8');
    assert.doesNotMatch(html, /preview-bootstrap/, `${file} must not load the staging bootstrap on the live site`);
    assert.match(injector.inject(html), /<script src="\/staging\/preview-bootstrap\.js"><\/script>/, `${file} gets the staging guard in the preview copy`);
  }
  const fnSource = fs.readFileSync(__dirname + '/../backend/functions/homework.js', 'utf8');
  assert.match(fnSource, /cors:\['https:\/\/sols\.tools','https:\/\/www\.sols\.tools','https:\/\/simchacohen1\.github\.io'\]/, 'the live function answers only the live websites (sols.tools only; funtorahtools.com just redirects)');
  assert.doesNotMatch(fnSource, /fun-torah-tools-staging/, 'the live function never lists staging sites');
  for (const file of ['homework-policy.cjs', 'student-passcodes.cjs', 'auth-attempts.cjs']) {
    assert.equal(
      fs.readFileSync(__dirname + '/../backend/functions/homework-staging/' + file, 'utf8'),
      fs.readFileSync(__dirname + '/../backend/functions/' + file, 'utf8'),
      `${file} staging copy must match the canonical function source`,
    );
  }
  const stagingEndpoint = fs.readFileSync(__dirname + '/../backend/functions/homework-staging/homework.js', 'utf8');
  assert.match(stagingEndpoint, /voiceComment\?320000:20000/, 'staging endpoint permits bounded voice-note payloads');
  assert.match(fnSource, /voiceComment\?320000:20000/, 'live endpoint permits the same bounded voice-note payloads (100 KB audio, 6 per assignment)');
  const stagingCore = fs.readFileSync(__dirname + '/../backend/functions/homework-staging/homework-core.cjs', 'utf8');
  assert.doesNotMatch(stagingCore, /OWNER_EMAIL/, 'staging owner authorization is UID based');
  assert.match(stagingCore, /async function authorizedClasses\(store, identity\)/,
    'staging class listing is server authorized');
  const stagingLogin = fs.readFileSync(__dirname + '/../backend/functions/homework-staging/student-login-core.cjs', 'utf8');
  assert.match(stagingLogin, /requestedClass\?valid\.find\(v=>v\.classId===requestedClass\)/,
    'staging student login honors and validates the requested class');
  const e2eSource = fs.readFileSync(__dirname + '/../e2e-staging/staging-common.ts', 'utf8');
  assert.match(e2eSource, /FTT_STAGING_SITE must be the staging live site/);
  assert.match(e2eSource, /homework-406-preview\|pr-597-homework-notes/);
  const smokeSource = fs.readFileSync(__dirname + '/../e2e-staging/public-smoke.spec.ts', 'utf8');
  assert.match(smokeSource, /tool\.previewOnly && process\.env\.GITHUB_EVENT_NAME === 'pull_request'/);
});
