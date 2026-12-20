// Regression (18 Dec 2026, B3 ET Shoroshim Week 12): "Send marks to Nigri" showed "Could not send: Failed to fetch".
// Render could not wake the sleeping sync service (503 "hibernate-wake-error", no CORS header, so the browser only
// says "Failed to fetch"). The page sent anyway after the wake gave up, the teacher path never retried, and a wake from
// earlier in the day was trusted forever. Now: wait for the wake, retry only when the marks surely never arrived,
// and say plainly what happened.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const authSrc = fs.readFileSync(__dirname + '/../sync-to-nigri/nigri-auth.js', 'utf8');
const connectSrc = fs.readFileSync(__dirname + '/../sync-to-nigri/nigri-connect.js', 'utf8');
const quizSrc = fs.readFileSync(__dirname + '/../weekly-quiz/nigri-quiz-marks.js', 'utf8');

// Fake clock: every timer fires at once and moves the clock forward, so a 2-minute wait takes no real time.
function boot({ health, post }) {
  let now = 1e12;
  class FakeDate extends Date { static now() { return now; } }
  const setT = (fn, ms) => { now += ms || 0; Promise.resolve().then(fn); return 0; };
  const calls = [];
  const fetchImpl = async (url, opts) => {
    const method = (opts && opts.method) || 'GET';
    calls.push({ url, method });
    if (url.endsWith('/health')) return health(calls.filter(c => c.url.endsWith('/health')).length);
    return post(calls.filter(c => c.method === 'POST').length);
  };
  const user = { getIdToken: async () => 'tok' };
  const window = { firebase: { apps: [1], app: () => ({ auth: () => ({ currentUser: user }) }), auth: () => {} } };
  const sandbox = { window, fetch: fetchImpl, setTimeout: setT, clearTimeout: () => {}, AbortController, Date: FakeDate,
    document: { readyState: 'complete', querySelectorAll: () => [], getElementById: () => null } };
  vm.createContext(sandbox);
  vm.runInContext(authSrc, sandbox);
  return { window, calls, posts: () => calls.filter(c => c.method === 'POST').length, tick: ms => { now += ms; } };
}
const down = () => { throw new TypeError('Failed to fetch'); };
const up = () => ({ status: 200, ok: true });
const ok = () => ({ status: 200, ok: true, json: async () => ({ status: 'success' }) });

test('service that never wakes: nothing is sent and the message is plain, not "Failed to fetch"', async () => {
  const t = boot({ health: down, post: ok });
  await assert.rejects(t.window.NigriAuth.fetchWhenAwake('https://nigrisync.onrender.com/sync-marks', { method: 'POST' }),
    e => e.code === 'nigri-asleep' && /not answering/.test(e.message) && /Nothing was sent/.test(e.message) && !/Failed to fetch/.test(e.message));
  assert.equal(t.posts(), 0, 'no marks are sent to a service that is not answering');
});

test('owner path (NigriAuth.request) also refuses to send when the service never wakes', async () => {
  const t = boot({ health: down, post: ok });
  await assert.rejects(t.window.NigriAuth.request('/sync-marks', { method: 'POST', body: '{}' }), e => e.code === 'nigri-asleep');
  assert.equal(t.posts(), 0);
});

test('slow wake: waits, tells the page once, then sends exactly once', async () => {
  const t = boot({ health: n => (n <= 5 ? down() : up()), post: ok });
  let waiting = 0;
  const res = await t.window.NigriAuth.fetchWhenAwake('https://nigrisync.onrender.com/sync-marks', { method: 'POST' }, () => { waiting++; });
  assert.equal(res.status, 200);
  assert.equal(t.posts(), 1);
  assert.equal(waiting, 1, 'the page shows "Waking up…" once');
});

test('network failure while the service is down: waits for it and retries once', async () => {
  // health: 1st = page-load wake (up), 2nd = check right after the failure (down, so it never arrived), 3rd = woke again
  const t = boot({ health: n => (n === 2 ? down() : up()), post: n => { if (n === 1) throw new TypeError('Failed to fetch'); return ok(); } });
  const res = await t.window.NigriAuth.fetchWhenAwake('https://nigrisync.onrender.com/sync-marks', { method: 'POST' });
  assert.equal(res.status, 200);
  assert.equal(t.posts(), 2);
});

test('network failure while the service IS up: never resent blindly (no double marks)', async () => {
  const t = boot({ health: up, post: () => { throw new TypeError('Failed to fetch'); } });
  await assert.rejects(t.window.NigriAuth.fetchWhenAwake('https://nigrisync.onrender.com/sync-marks', { method: 'POST' }),
    e => e.code === 'nigri-unclear' && /Look in Nigri/.test(e.message));
  assert.equal(t.posts(), 1, 'sent once only');
});

test('a wake from earlier in the day is checked again before sending', async () => {
  const t = boot({ health: up, post: ok });
  await t.window.NigriAuth.wake();
  const before = t.calls.filter(c => c.url.endsWith('/health')).length;
  t.tick(30 * 60 * 1000);
  await t.window.NigriAuth.fetchWhenAwake('https://nigrisync.onrender.com/sync-marks', { method: 'POST' });
  assert.ok(t.calls.filter(c => c.url.endsWith('/health')).length > before, 'health is asked again after 30 minutes');
});

test('teacher send uses the waiting, retrying fetch; Quiz Center shows a waking message and never raw "Failed to fetch"', () => {
  assert.match(connectSrc, /fetchWhenAwake\(base\(\) \+ path, init, onWaiting\)/); assert.match(connectSrc, /sendMarks\(body, ownerSend, onWaiting\) \{ return postToService\('\/sync-marks'/);
  assert.match(quizSrc, /sendMarks\(body, ownerSend\(body\), onWaiting\)/);
  assert.match(quizSrc, /Waking up the Nigri sync service/);
  assert.match(quizSrc, /failed to fetch\|load failed/);
  assert.match(quizSrc, /6 \* 60 \* 1000/, 'the send claim outlasts the longest wait');
});
