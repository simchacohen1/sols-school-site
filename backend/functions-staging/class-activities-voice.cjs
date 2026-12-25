'use strict';
// Puts the natural-voice script (class-activities-voice-frame.js) first in a served Class Activity. The teacher's saved file is not
// changed, and the sandbox and policy are not changed: the script only talks to the page around it by postMessage.
// The same file is kept, byte for byte, in backend/functions and backend/functions-staging (a test checks that).
const fs = require('node:fs');
const path = require('node:path');
let cache = null;
function snippet() {
  if (!cache) cache = '<script data-b3-voice="1">' + fs.readFileSync(path.join(__dirname, 'class-activities-voice-frame.js'), 'utf8').replace(/<\/(script)/gi, '<\\/$1') + '</script>';
  return cache;
}
// After <head> (or <html>, or the doctype). Never throws: on any problem the page is served unchanged.
function inject(html) {
  try {
    const text = Buffer.isBuffer(html) ? html.toString('utf8') : String(html);
    const at = /<head(\s[^>]*)?>/i.exec(text) || /<html(\s[^>]*)?>/i.exec(text) || /^\s*<!doctype[^>]*>/i.exec(text);
    const end = at ? at.index + at[0].length : 0;
    return text.slice(0, end) + snippet() + text.slice(end);
  } catch { return html; }
}
module.exports = { inject, snippet };
