'use strict';
// Our own PeerJS signalling server. It only introduces browsers to each other (who is where); the lesson itself
// (pointer, drawings, polls, screens) still goes directly browser-to-browser, never through here. No student data is stored.
// It also hands out short-lived relay (TURN) credentials from Cloudflare, so the Cloudflare secret never reaches a browser.
const http = require('node:http');
const express = require('express');
const { ExpressPeerServer } = require('peer');

const ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://sols.tools,https://www.sols.tools,https://fun-torah-tools-staging.web.app')
  .split(',').map(s => s.trim()).filter(Boolean);
// Staging preview channels look like https://fun-torah-tools-staging--<channel>.web.app
const originOk = origin => !origin || ORIGINS.includes(origin) || /^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/.test(origin);

let relayCache = null;
async function relayServers() {
  const id = process.env.TURN_KEY_ID, token = process.env.TURN_KEY_API_TOKEN;
  if (!id || !token) return [];
  if (relayCache && relayCache.until > Date.now()) return relayCache.servers;
  const r = await fetch('https://rtc.live.cloudflare.com/v1/turn/keys/' + encodeURIComponent(id) + '/credentials/generate-ice-servers', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 86400 })
  });
  if (!r.ok) throw new Error('Cloudflare answered ' + r.status);
  const j = await r.json();
  // Keep only relay entries; the pages add their own STUN servers.
  const servers = (j.iceServers || [])
    .map(s => ({ urls: [].concat(s.urls).filter(u => /^turns?:/.test(u)), username: s.username, credential: s.credential }))
    .filter(s => s.urls.length && s.username);
  relayCache = { servers, until: Date.now() + 6 * 3600 * 1000 };
  return servers;
}

function createApp() {
  const app = express();
  app.set('trust proxy', true);
  // Other websites may not read these answers (CORS), and one address is limited to 3000 asks a minute (a whole school can share one address).
  const hits = new Map();
  setInterval(() => hits.clear(), 60000).unref();
  const guard = (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && !originOk(origin)) return res.status(403).json({ error: 'Not allowed.' });
    if (origin) { res.set('Access-Control-Allow-Origin', origin); res.set('Vary', 'Origin'); }
    // A whole school can sit behind ONE address (every boy of every class at class change). The check is tiny, so the limit is high:
    // a refusal here sends a boy to the other connection service and away from his teacher.
    const n = (hits.get(req.ip) || 0) + 1; hits.set(req.ip, n);
    if (n > Number(process.env.RATE_LIMIT_PER_MINUTE || 3000)) return res.status(429).json({ error: 'Too many.' });
    next();
  };
  app.get('/health', guard, (req, res) => res.json({ ok: true }));
  app.get('/ice', guard, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json({ iceServers: await relayServers() }); } catch (e) { console.error('ice', e.message); res.json({ iceServers: [] }); }
  });
  const server = http.createServer(app);
  const peerServer = ExpressPeerServer(server, {
    path: '/',
    proxied: true,
    allow_discovery: false,          // nobody can list who is connected
    concurrent_limit: Number(process.env.CONCURRENT_LIMIT || 500),
    corsOptions: { origin: (origin, cb) => cb(null, originOk(origin)) }
  });
  app.use('/peerjs', peerServer);
  return { app, server, peerServer };
}

if (require.main === module) {
  const { server } = createApp();
  const port = Number(process.env.PORT || 9000);
  server.listen(port, () => console.log('Class Pointer PeerJS server listening on ' + port));
}
module.exports = { createApp, originOk };
