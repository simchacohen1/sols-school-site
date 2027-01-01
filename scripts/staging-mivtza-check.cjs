#!/usr/bin/env node
'use strict';
// The whole mivtza check on STAGING, without a browser, from this computer. It makes 23 made-up sections and removes them again, also when it fails.
//   node scripts/staging-mivtza-check.cjs run [--file <the private approved file>]     (without --file: the public sample)
//   node scripts/staging-mivtza-check.cjs clean <run>                                    (only after a run that was cut off)
// Needs: staging classActivities + classActivityServe from this branch, FTT_STAGING_CREDENTIALS_FILE, and gcloud (or ACCESS_TOKEN).
// The private file is only sent to staging and deleted there. Its name and fingerprint are never printed.
const fs = require('node:fs'), path = require('node:path'), { execSync } = require('node:child_process');
const lib = require('./staging-mivtza-lib.cjs');
const [cmd, ...rest] = process.argv.slice(2), at = rest.indexOf('--file');
(async () => {
  if (cmd !== 'run' && !(cmd === 'clean' && rest[0])) throw new Error('usage: run [--file <html>] | clean <run>');
  const credentials = JSON.parse(fs.readFileSync(process.env.FTT_STAGING_CREDENTIALS_FILE || '', 'utf8'));
  const token = process.env.ACCESS_TOKEN || execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
  const s = await lib.connect({ credentials, token });
  if (cmd === 'clean') { console.log('Clean:', JSON.stringify(await lib.clean({ ...s, run: rest[0] }))); return; }
  const html = fs.readFileSync(at < 0 ? path.join(__dirname, '../e2e-staging/fixtures/class-activity-approval.html') : rest[at + 1], 'utf8'), run = 'l' + Date.now().toString(36);
  await s.ready();
  let made = null, bad = null;
  // Ctrl+C: the steps below stop at their next call, and the cleanup still runs.
  let stop = false; process.on('SIGINT', () => { stop = true; }); const call = (w, b) => stop && b.action !== 'delete' ? Promise.reject(new Error('stopped')) : s.call(w, b);
  try {
    console.log('Run', run); made = await lib.seed({ ...s, run, html }); await s.boys(made.ids); const x = { ...s, call, html, ...made };
    await lib.before(x); console.log('OK  refusals before the upload');
    for (const w of ['camp', 'rebbi', 'a1']) for (const p of ['teacherAddons/campaign', 'teacherAddons/campaignActivity', 'teacherAddons/campaignHistory']) if (![401, 403].includes(await s.direct(w, p))) throw new Error(`${w} can read ${p}`);
    x.id = await lib.upload(x); console.log('OK  one upload to 23 sections');
    console.log('OK  opening, locks, approval, privacy, history, report:', JSON.stringify(await lib.after(x)));
    await lib.coordinator(x); console.log('OK  one coordinator reads the report, changes nothing, and is out when removed');
  } catch (e) { bad = e; }
  console.log('Clean:', JSON.stringify(await lib.clean({ ...s, run, before: made && made.before })));
  if (bad) throw bad;
  console.log('PASSED');
})().catch(e => { console.error('FAILED:', String(e.message || e).slice(0, 600)); process.exit(1); });
