# Local change to rrweb.umd.min.js (2026-12-08)

One condition changed, in the parent page's `handleMessage` for cross-origin iframes:

    t.origin!==t.data.origin            (original)
    t.origin!==t.data.origin&&t.origin!=="null"    (ours)

Why: a Class Activity frame is sandboxed without allow-same-origin, so the browser reports the message origin as `"null"`
while rrweb puts the frame's address in `data.origin`; the original check rejects every message from such a frame.
Still safe: the parent only accepts a message whose `source` is the window of an iframe it is already recording
(`crossOriginIframeMap`), so the origin check added nothing here. A test keeps this patch in place and keeps the copy under
`backend/functions*/mirror-frame/` identical.
