'use strict';
/*
 * Sign-in relay (filtered home internet, 21 Dec 2026).
 *
 * Some home internet filters block identitytoolkit.googleapis.com and securetoken.googleapis.com, so a boy whose
 * passcode was accepted still cannot finish signing in (Firebase swaps our custom token there, and keeps the login
 * fresh there). Those boys CAN reach our own functions address. The page first tries Google directly; only when
 * that fails does it send the same request here (see the "Sign-in relay" block in domain-redirect.js), and this
 * passes it on to Google unchanged and hands Google's answer back.
 *
 * Safety:
 *  - Only three Google calls are passed on: accounts:signInWithCustomToken, accounts:lookup and the token refresh.
 *    Anything else is refused (404). It is not a general proxy.
 *  - Only our own pages (allowed Origin) may use it, and only with this project's own web API key (checked once
 *    against Google, then remembered), so it cannot be used for another Firebase project.
 *  - Nothing is saved. Tokens and request bodies are never logged; the log line has only the route and the status.
 *  - Only a few plain headers are passed on (content type and Firebase's client headers); cookies and the boy's
 *    address are not.
 */

const ROUTES = Object.freeze({
  'it/v1/accounts:signInWithCustomToken': 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken',
  'it/v1/accounts:lookup': 'https://identitytoolkit.googleapis.com/v1/accounts:lookup',
  'st/v1/token': 'https://securetoken.googleapis.com/v1/token'
});
const KEY_FORMAT = /^AIza[0-9A-Za-z_-]{35}$/;
const MAX_BODY = 16 * 1024;
const UPSTREAM_TIMEOUT_MS = 15000;
const PASS_HEADERS = Object.freeze({ 'x-client-version': 200, 'x-firebase-gmpid': 120, 'x-firebase-client': 2000, 'x-firebase-locale': 40 });
const CONTENT_TYPES = /^(application\/json|application\/x-www-form-urlencoded)(\s*;\s*charset=utf-8)?$/i;

function routeFor(path) {
  const key = String(path || '').replace(/^\/+/, '');
  return Object.prototype.hasOwnProperty.call(ROUTES, key) ? { key, url: ROUTES[key] } : null;
}

function header(headers, name) {
  const v = headers ? headers[name] : undefined;
  return Array.isArray(v) ? String(v[0] || '') : String(v == null ? '' : v);
}

function answer(status, error) {
  return { status, contentType: 'application/json', body: JSON.stringify({ error: { code: status, message: error } }) };
}

async function withTimeout(fetchImpl, url, init, ms) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), ms) : null;
  try {
    return await fetchImpl(url, controller ? { ...init, signal: controller.signal } : init);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Remembers which API keys were checked: true = this project's key, false = another project's (or no) key.
// Google answers with the project NUMBER (for example 568530046190), so projectIds holds the number (and the name).
function makeKeyChecker({ fetchImpl, projectIds }) {
  const ids = (projectIds || []).map(String).filter(Boolean);
  const known = new Map();
  return async function keyIsOurs(key, referer) {
    if (!KEY_FORMAT.test(String(key || '')) || !ids.length) return false;
    if (known.has(key)) return known.get(key);
    let res;
    try {
      res = await withTimeout(fetchImpl, 'https://identitytoolkit.googleapis.com/v1/projects?key=' + encodeURIComponent(key),
        { method: 'GET', headers: referer ? { Referer: referer } : {} }, UPSTREAM_TIMEOUT_MS);
    } catch (e) {
      return false; // Google not reachable from here: do not remember, try again next time.
    }
    if (res.status >= 500) return false;
    let ours = false;
    try { ours = res.ok && ids.includes(String((await res.json()).projectId || '')); } catch (e) { ours = false; }
    known.set(key, ours);
    return ours;
  };
}

/*
 * req: { method, path, query: { key }, headers (lower-case names), rawBody: Buffer|string }
 * deps: { fetchImpl, keyIsOurs(key, referer), isAllowedOrigin(origin), log(entry) }
 * Returns { status, contentType, body }.
 */
async function relay(req, deps) {
  const route = routeFor(req.path);
  if (!route) return answer(404, 'NOT_FOUND');
  if (req.method !== 'POST') return answer(405, 'USE_POST');
  const origin = header(req.headers, 'origin');
  if (!origin || !deps.isAllowedOrigin(origin)) return answer(403, 'ORIGIN_NOT_ALLOWED');
  const key = String((req.query && req.query.key) || '');
  const body = req.rawBody == null ? '' : Buffer.isBuffer(req.rawBody) ? req.rawBody.toString('utf8') : String(req.rawBody);
  if (Buffer.byteLength(body) > MAX_BODY) return answer(413, 'TOO_LARGE');
  const contentType = header(req.headers, 'content-type');
  if (!CONTENT_TYPES.test(contentType.trim())) return answer(415, 'BAD_CONTENT_TYPE');
  const referer = origin + '/';
  if (!(await deps.keyIsOurs(key, referer))) return answer(403, 'KEY_NOT_ALLOWED');

  const headers = { 'Content-Type': contentType, Referer: referer };
  for (const [name, max] of Object.entries(PASS_HEADERS)) {
    const v = header(req.headers, name);
    if (v && v.length <= max && !/[\r\n]/.test(v)) headers[name] = v;
  }
  let res;
  try {
    res = await withTimeout(deps.fetchImpl, route.url + '?key=' + encodeURIComponent(key), { method: 'POST', headers, body }, UPSTREAM_TIMEOUT_MS);
  } catch (e) {
    if (deps.log) deps.log({ route: route.key, status: 504 });
    return answer(504, 'UPSTREAM_UNREACHABLE');
  }
  const text = await res.text();
  if (deps.log) deps.log({ route: route.key, status: res.status });
  return { status: res.status, contentType: 'application/json', body: text };
}

module.exports = { ROUTES, MAX_BODY, routeFor, relay, makeKeyChecker };
