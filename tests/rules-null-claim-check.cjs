'use strict';
// Finds rule expressions that build a path from auth.token.<claim> where an earlier && step does not first prove the claim is set.
// In Realtime Database rules, 'a' + null is an error and an error refuses the whole rule (later || branches never run),
// so a teacher (no b3 claims) hitting such a branch first is refused even when a later teacher branch would allow him.
// Used by tests/hardened-rules-static.test.cjs.
function tokenize(s) {
  const t = []; let i = 0, cur = '';
  const flush = () => { if (cur.trim()) t.push({ k: 'atom', v: cur }); cur = ''; };
  while (i < s.length) {
    const c = s[i];
    if (c === "'" || c === '"') { let j = i + 1; while (j < s.length && s[j] !== c) { if (s[j] === '\\') j++; j++; } cur += s.slice(i, j + 1); i = j + 1; continue; }
    if (s.startsWith('&&', i)) { flush(); t.push({ k: '&&' }); i += 2; continue; }
    if (s.startsWith('||', i)) { flush(); t.push({ k: '||' }); i += 2; continue; }
    if (c === '(') {
      // a call's parentheses (root.child( ... )) stay inside the atom; a grouping parenthesis opens a group
      if (/[A-Za-z0-9_.]$/.test(cur.trimEnd()) && cur.trim()) { let d = 0, j = i; for (; j < s.length; j++) { if (s[j] === "'") { const q = s.indexOf("'", j + 1); if (q < 0) break; j = q; continue; } if (s[j] === '(') d++; else if (s[j] === ')') { d--; if (!d) break; } } cur += s.slice(i, j + 1); i = j + 1; continue; }
      flush(); t.push({ k: '(' }); i++; continue;
    }
    if (c === ')') { flush(); t.push({ k: ')' }); i++; continue; }
    cur += c; i++;
  }
  flush(); return t;
}
function parse(tokens) {
  let p = 0;
  const or = () => { const xs = [and()]; while (p < tokens.length && tokens[p].k === '||') { p++; xs.push(and()); } return xs.length > 1 ? { op: '||', xs } : xs[0]; };
  const and = () => { const xs = [prim()]; while (tokens[p] && tokens[p].k === '&&') { p++; xs.push(prim()); } return xs.length > 1 ? { op: '&&', xs } : xs[0]; };
  const prim = () => { if (tokens[p] && tokens[p].k === ')') return { atom: '' }; const t = tokens[p++]; if (!t) return { atom: '' }; if (t.k === '(') { const e = or(); p++; return e; } if (t.k === 'atom') return { atom: t.v }; return { atom: '' }; };
  return or();
}
const guardsOf = (atom) => { const g = new Set(); const re = /auth\.token\.(\w+)\s*(!=\s*null|==\s*[^=]|===)|[^!=]==\s*auth\.token\.(\w+)/g; let m; while ((m = re.exec(atom))) g.add(m[1] || m[3]);
  // A boy's sign-in token always carries b3StudentId, b3ClassId and b3StudentRole together (backend/functions/student-auth.js), so proving one proves all three.
  if (g.has('b3StudentId') || g.has('b3StudentRole') || g.has('b3ClassId')) ['b3StudentId', 'b3ClassId', 'b3StudentRole'].forEach(c => g.add(c));
  return g; };
const unsafe = (atom, guarded) => { const out = []; const re = /\+\s*auth\.token\.(\w+)|auth\.token\.(\w+)\s*\+/g; let m; while ((m = re.exec(atom))) { const c = m[1] || m[2]; if (!guarded.has(c)) out.push(c); } return out; };
// Guards proven by a node when it is true (used to protect later && siblings).
function provenBy(node) {
  if (node.atom !== undefined) return guardsOf(node.atom);
  if (node.op === '&&') { const g = new Set(); node.xs.forEach(x => provenBy(x).forEach(v => g.add(v))); return g; }
  // ||: only what every branch proves
  const sets = node.xs.map(provenBy); return new Set([...sets[0]].filter(v => sets.every(s => s.has(v))));
}
function check(node, guarded, hits) {
  if (node.atom !== undefined) { unsafe(node.atom, guarded).forEach(c => hits.add(c)); return; }
  if (node.op === '||') { node.xs.forEach(x => check(x, guarded, hits)); return; }
  let g = new Set(guarded);
  for (const x of node.xs) { check(x, g, hits); provenBy(x).forEach(v => g.add(v)); }
}
function unprovenClaimPaths(rules) {
  const found = [];
  (function walk(o, path) {
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (['.read', '.write', '.validate'].includes(k) && typeof v === 'string') {
        const hits = new Set(); check(parse(tokenize(v)), new Set(), hits);
        if (hits.size) found.push(path.concat(k).join('/'));
      } else if (v && typeof v === 'object') walk(v, path.concat(k));
    }
  })(rules, []);
  return found;
}
module.exports = { unprovenClaimPaths };
