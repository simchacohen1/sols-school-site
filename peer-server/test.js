'use strict';
const assert = require('node:assert');
const http = require('node:http');
const { createApp, originOk } = require('./server');
assert.ok(originOk('https://sols.tools') && originOk(undefined) && originOk('https://fun-torah-tools-staging--x-1.web.app'));
assert.ok(!originOk('https://evil.example'));
const { server } = createApp();
server.listen(0, async () => {
  const port = server.address().port;
  const get = p => new Promise((res, rej) => http.get({ port, path: p }, r => { let b = ''; r.on('data', c => b += c); r.on('end', () => res({ status: r.statusCode, body: b })); }).on('error', rej));
  try {
    assert.deepStrictEqual(JSON.parse((await get('/health')).body), { ok: true });
    const ice = JSON.parse((await get('/ice')).body); assert.deepStrictEqual(ice, { iceServers: [] });
    const root = await get('/peerjs');
    assert.strictEqual(root.status, 200);
    const id = await get('/peerjs/peerjs/id');
    console.log('peerjs root', root.body.slice(0, 80), '| id', id.status);
    console.log('peer-server test OK');
  } catch (e) { console.error(e); process.exitCode = 1; } finally { server.close(); }
});
