'use strict';
// Student Screens (Live Screens) for Class Activities. A Class Activity runs in a sandboxed frame the boy's page cannot see into,
// so the served page records itself: this adds the same recorder the boy's page uses (rrweb + live-mirror-frame.js), inline, to the
// served HTML. It stays silent until the boy's page asks by postMessage, and it only ever talks to that page by postMessage.
// The sandbox and the policy in pageHeaders are NOT changed: no network, no new permission (inline script is already allowed).
// mirror-frame/*.js are byte copies of class-pointer-prototype/vendor/rrweb.umd.min.js and class-pointer-prototype/live-mirror-frame.js (a test checks that).
// The same file is kept, byte for byte, in backend/functions and backend/functions-staging (a test checks that).
const fs=require('node:fs');
const path=require('node:path');
let cache=null;
function snippet(){
  if(cache)return cache;
  const read=name=>fs.readFileSync(path.join(__dirname,'mirror-frame',name),'utf8');
  // A script may not contain a closing script tag.
  const safe=text=>text.replace(/<\/(script)/gi,'<\\/$1');
  cache='<script data-b3-mirror="1">'+safe(read('rrweb.umd.min.js'))+'\n</script><script data-b3-mirror="2">'+safe(read('live-mirror-frame.js'))+'\n</script>';
  return cache;
}
// Put the recorder right after <head> (or <html>, or the doctype) so it is the first thing that runs. Never throws: on any problem the page is served unchanged.
function inject(html){
  try{
    const text=Buffer.isBuffer(html)?html.toString('utf8'):String(html);
    const add=snippet();
    const head=/<head(\s[^>]*)?>/i.exec(text);
    if(head)return text.slice(0,head.index+head[0].length)+add+text.slice(head.index+head[0].length);
    const open=/<html(\s[^>]*)?>/i.exec(text);
    if(open)return text.slice(0,open.index+open[0].length)+add+text.slice(open.index+open[0].length);
    const doctype=/^\s*<!doctype[^>]*>/i.exec(text);
    if(doctype)return text.slice(0,doctype[0].length)+add+text.slice(doctype[0].length);
    return add+text;
  }catch{return html}
}
module.exports={inject,snippet};
