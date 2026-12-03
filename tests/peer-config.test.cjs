const test = require('node:test');
const assert = require('node:assert');

function load(fetchImpl) {
  delete require.cache[require.resolve('../class-pointer-prototype/peer-config.js')];
  const saved = globalThis.fetch; globalThis.fetch = fetchImpl;
  const api = require('../class-pointer-prototype/peer-config.js');
  globalThis.fetch = saved;
  return api;
}
const json = (body, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(body) });

test('our server healthy: Peer uses it and gets the relay servers', async () => {
  const api = load(url => url.endsWith('/health') ? json({ ok: true }) : json({ iceServers: [{ urls: ['turns:turn.cloudflare.com:443?transport=tcp'], username: 'u', credential: 'c' }] }));
  await api.ready;
  const o = api.options();
  assert.strictEqual(o.host, 'peer.sols.tools'); assert.strictEqual(o.secure, true); assert.strictEqual(o.port, 443); assert.strictEqual(o.path, '/peerjs');
  assert.ok(o.config.iceServers.some(s => String(s.urls).includes('turns:')));
  assert.ok(o.config.iceServers.some(s => String(s.urls).startsWith('stun:')));
});
test('our server down: falls back to the free public service, no custom host', async () => {
  const api = load(() => Promise.reject(new Error('down')));
  await api.ready;
  assert.deepStrictEqual(api.options(), {});
});
test('our server answers but no relay credentials: still uses our server, default connection settings', async () => {
  const api = load(url => url.endsWith('/health') ? json({ ok: true }) : json({ iceServers: [] }));
  await api.ready;
  const o = api.options(); assert.strictEqual(o.host, 'peer.sols.tools'); assert.strictEqual(o.config, undefined);
});
test('health check returns an error status: falls back', async () => {
  const api = load(url => url.endsWith('/health') ? json({}, false) : json({ iceServers: [] }));
  await api.ready; assert.deepStrictEqual(api.options(), {});
});
test('a student who cannot find the teacher flips to the other service and back again', async () => {
  const api = load(url => url.endsWith('/health') ? json({ ok: true }) : json({ iceServers: [{ urls: ['turns:turn.cloudflare.com:443?transport=tcp'], username: 'u', credential: 'c' }] }));
  await api.ready;
  assert.strictEqual(api.options().host, 'peer.sols.tools');
  api.flip();
  assert.strictEqual(api.options().host, undefined, 'flipped: the free public service (no custom host)');
  api.flip();
  assert.strictEqual(api.options().host, 'peer.sols.tools');
});
test('our server unreachable for this page: flipping tries ours instead of the free service', async () => {
  const api = load(() => Promise.reject(new Error('down')));
  await api.ready;
  assert.deepStrictEqual(api.options(), {});
  api.flip();
  assert.strictEqual(api.options().host, 'peer.sols.tools');
});
test('a boy goes straight to the side the teacher is on (peerSide), and an unchanged side keeps a flip made since', async () => {
  const api = load(url => url.endsWith('/health') ? json({ ok: true }) : json({ iceServers: [{ urls: ['turns:turn.cloudflare.com:443?transport=tcp'], username: 'u', credential: 'c' }] }));
  await api.ready;
  assert.strictEqual(api.side(), 'ours');
  assert.strictEqual(api.useSide('public'), 'public');
  assert.strictEqual(api.options().host, undefined, 'teacher on the free service: the boy uses it at once');
  assert.strictEqual(api.useSide('ours'), 'ours');
  const o = api.options(); assert.strictEqual(o.host, 'peer.sols.tools'); assert.ok(o.config.iceServers.some(s => String(s.urls).includes('turns:')), 'with the relay servers');
  api.flip(); assert.strictEqual(api.side(), 'public');
  api.useSide('ours'); assert.strictEqual(api.side(), 'public', 'same side asked again: the flip stays');
  api.useSide('bogus'); assert.strictEqual(api.side(), 'public', 'an unknown value changes nothing');
});
test('this page reports which side it is on, for the teacher’s lesson record', async () => {
  const down = load(() => Promise.reject(new Error('down'))); await down.ready;
  assert.strictEqual(down.side(), 'public');
  const up = load(url => url.endsWith('/health') ? json({ ok: true }) : json({ iceServers: [] })); await up.ready;
  assert.strictEqual(up.side(), 'ours');
});
