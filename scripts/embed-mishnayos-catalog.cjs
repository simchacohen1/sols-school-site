#!/usr/bin/env node
/* Copies record-mishnayos/data/masechtos.json into the MASECHTOS_CATALOG line of the Mishnayos student and teacher pages:
   [file key, label used in keys, Sefaria title, Hebrew name, seder, perakim, hasEnglish]. Run after scripts/fetch-mishnayos.cjs. */
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const cat = JSON.parse(fs.readFileSync(path.join(root, 'record-mishnayos/data/masechtos.json'), 'utf8'));
const rows = cat.map(m => {
  const en = JSON.parse(fs.readFileSync(path.join(root, 'backend/functions/_answer-key/mishnayos', m.key + '.en.json'), 'utf8'));
  const hasEnglish = en.perakim.some(p => p.mishnayos.some(x => x.translation));
  return [m.key, m.english.replace(/[^A-Za-z0-9]/g, ''), m.sefariaTitle, m.hebrew, m.seder, m.perakim, hasEnglish ? 1 : 0];
});
for (const f of ['record-mishnayos/student.html', 'record-mishnayos/teacher.html']) {
  const p = path.join(root, f); let s = fs.readFileSync(p, 'utf8');
  const next = s.replace(/\/\*CATALOG\*\/[\s\S]*?\/\*END\*\//, () => '/*CATALOG*/' + JSON.stringify(rows) + '/*END*/');
  if (next === s && !s.includes(JSON.stringify(rows))) throw new Error('marker missing in ' + f);
  fs.writeFileSync(p, next);
}
console.log('embedded', rows.length, 'masechtos;', rows.filter(r => !r[6]).length, 'without English');
