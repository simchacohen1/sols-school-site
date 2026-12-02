# Our own PeerJS server (peer.sols.tools) and TURN relay

Why: the free public service (0.peerjs.com) failed whole classes on 2 Dec 2026 (every boy stuck on "connection service could not be reached"). Everything the teacher sends live (screen share, polls, pointer, drawings, whiteboards, lesson state) rides one PeerJS connection, so when the service is unreachable the boys see nothing.

## How it works
- `peer-server/` is a small Node server on Render (Starter plan, always on, $7/month): PeerJS signalling at `/peerjs`, `GET /health`, and `GET /ice` (short-lived Cloudflare TURN relay credentials; the Cloudflare secret stays on this server).
- `class-pointer-prototype/peer-config.js`: every page checks `https://peer.sols.tools/health` first (2.5 s). Up = use ours (plus relay servers). Down = use 0.peerjs.com exactly as before. The choice is cached for 60 s per tab.
- The lesson itself still goes directly browser to browser. The server only introduces them; no student data is stored. TURN relays video only for boys whose network blocks direct connections.

## One-time setup (owner)
1. **Cloudflare TURN key**: Cloudflare dashboard > Realtime > TURN Server > Create. Note the **Key ID** and **API Token**. (Free allowance first, then about $0.05/GB.)
2. **Render** (existing account): Dashboard > New > Blueprint > pick this repo, branch `main` (file `render.yaml`) > it creates service `class-pointer-peer` on the Starter plan. In the service > Environment add `TURN_KEY_ID` and `TURN_KEY_API_TOKEN` (the two values from step 1). Deploy.
3. **Custom domain**: Render service > Settings > Custom Domains > Add `peer.sols.tools`. Render shows a CNAME target (like `class-pointer-peer.onrender.com`).
4. **Cloudflare DNS** (sols.tools zone): Add record: Type CNAME, Name `peer`, Target = the Render value, **Proxy status: DNS only (grey cloud)**. Back in Render click Verify; it issues the HTTPS certificate in a few minutes.
5. Check: open `https://peer.sols.tools/health` (shows `{"ok":true}`) and `https://peer.sols.tools/peerjs` (shows PeerJS Server).

## Going back
Switch off: in Render suspend the service (pages fall back to 0.peerjs.com on their own within a minute), or set `PEER_HOST=''` in `peer-config.js`.

## What is NOT covered (and the plan)
- If our server dies in the middle of a lesson, connections already open keep working; a boy who must rebuild goes to the free service and cannot find a teacher who is still on ours. Reopening the class re-checks and brings everybody together.
- Polls ride the same PeerJS connection. A Firebase backup for polls (teacher writes the open poll to the class record, boys read it and write answers) is possible, needs database rule changes (HIGH RISK), and is planned as a separate PR. Screen share, pointer and drawings cannot go through Firebase (video and live strokes).
