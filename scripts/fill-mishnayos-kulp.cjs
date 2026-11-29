#!/usr/bin/env node
/*
 * Fills the English answer key for masechtos that have no Rabbi Shraga Silverstein translation on Sefaria
 * with "Mishnah Yomit by Dr. Joshua Kulp" (CC-BY, Sefaria). Silverstein stays the first choice: any Mishnah that
 * already has a Silverstein translation is never touched.
 *
 *   node scripts/fill-mishnayos-kulp.cjs            fill every empty mishnah in all 63 answer-key files
 *   node scripts/fill-mishnayos-kulp.cjs peah       one masechta
 *
 * Each filled Mishnah gets translationSource:"kulp". The file's source.englishKulp records the credit. Kulp's own
 * square brackets are part of his translation (they supply words the Hebrew leaves out), so they are KEPT, unlike
 * Bartenura's brackets in the Silverstein text. Footnotes and HTML are stripped. The Hebrew and section splits are untouched.
 * Students never call Sefaria; this answer key stays under backend/functions/_answer-key (never on the public site).
 */
const fs = require('fs');
const path = require('path');
const { LIST, MASECHTOS } = require('./mishnayos-catalog.cjs');
const ROOT = path.resolve(__dirname, '..');
const KULP = 'Mishnah Yomit by Dr. Joshua Kulp';
const KULP_CREDIT = 'Dr. Joshua Kulp, "Mishnah Yomit" (Sefaria, CC-BY)';

function clean(raw) {
  return String(raw || '')
    .replace(/<sup[^>]*>[\s\S]*?<\/sup>/gi, '')
    .replace(/<i class="footnote"[^>]*>[\s\S]*?<\/i>/gi, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ').trim();
}
async function getJson(url) {
  for (let a = 1; a <= 8; a++) {
    try { const r = await fetch(url, { headers: { Accept: 'application/json' } }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (e) { if (a === 8) throw e; await new Promise(r => setTimeout(r, 3000 * a)); }
  }
}
async function fill(key) {
  const file = path.join(ROOT, 'backend', 'functions', '_answer-key', 'mishnayos', key + '.en.json');
  const en = JSON.parse(fs.readFileSync(file, 'utf8'));
  let filled = 0, missing = [];
  for (const p of en.perakim) {
    if (p.mishnayos.every(m => m.translation)) continue;
    const ref = MASECHTOS[key].sefaria + ' ' + p.perek;
    const d = await getJson('https://www.sefaria.org/api/v3/texts/' + encodeURIComponent(ref) + '?version=' + encodeURIComponent('english|' + KULP));
    const v = (d.versions || []).find(x => x.versionTitle === KULP);
    const arr = v && Array.isArray(v.text) ? v.text : [];
    p.mishnayos.forEach((m, i) => {
      if (m.translation) return;
      const t = clean(arr[i]);
      if (!t) { missing.push(p.perek + ':' + m.mishnah); return; }
      m.translation = t; m.withBartenura = ''; m.translationSource = 'kulp'; filled++;
    });
    if (arr.length !== p.mishnayos.length) console.warn(key + ' perek ' + p.perek + ': ' + arr.length + ' Kulp vs ' + p.mishnayos.length + ' Hebrew mishnayos');
    await new Promise(r => setTimeout(r, 300));
  }
  if (filled) {
    en.source = en.source || {};
    en.source.englishKulp = KULP_CREDIT;
    fs.writeFileSync(file, JSON.stringify(en, null, 1) + '\n');
  }
  console.log(key + ': filled ' + filled + (missing.length ? ', STILL MISSING ' + missing.join(',') : ''));
  return missing.length;
}
(async () => {
  const arg = (process.argv[2] || 'all').toLowerCase();
  const keys = arg === 'all' ? LIST.map(r => r[0]) : [arg];
  let bad = 0;
  for (const k of keys) bad += await fill(k);
  if (bad) { console.error(bad + ' mishnayos still have no English'); process.exit(2); }
})().catch(e => { console.error(e); process.exit(1); });
