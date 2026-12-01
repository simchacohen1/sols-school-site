'use strict';
// Regression: Tue 1 Dec 2026, B3 ET at 8:45. The class lock hours (site settings, 08:45-10:17) hid every tile on the home page,
// including the Chayus Meter ("Davening") tile that is meant to open by itself 8:45-9:45, because the home page only
// looked at stars and student exceptions. The home page must also let a tool through while its own open window is on.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../student-lock-core.js');

const root = path.join(__dirname, '..');
const ny = (iso) => Date.parse(iso); // iso with an explicit -05:00 offset (December = EST)
// The live ET record on 1 Dec 2026: only the teacher's opened mark and two temporary overrides, no open schedule saved.
const liveEt = { opened: { t: 1 }, overrides: { 'class-pointer': { state: 'open', until: 1, by: 't' } } };

test('Davening / Chayus Meter is open by itself for ET 8:45-9:45 and WT 12:20-13:10 on a school day', () => {
  const chayus = core.FEATURES.find(f => f.id === 'chayus-meter');
  const et = core.withDefaults(liveEt, 'et'), wt = core.withDefaults({}, 'wt');
  assert.equal(core.featureState(et, chayus, ny('2026-12-01T08:45:00-05:00')).kind, 'scheduled-open');
  assert.equal(core.featureState(et, chayus, ny('2026-12-01T09:44:00-05:00')).locked, false);
  assert.equal(core.featureState(et, chayus, ny('2026-12-01T09:45:00-05:00')).kind, 'open');
  assert.equal(core.featureState(wt, chayus, ny('2026-12-01T12:20:00-05:00')).kind, 'scheduled-open');
  assert.equal(core.featureState(wt, chayus, ny('2026-12-01T13:10:00-05:00')).kind, 'open');
});

test('the home page lets a tool in its open window through the class lock hours (ET/WT branch)', () => {
  const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(home, /const exceptionAllowed=studentHasOverride\(game\.id\)\|\|classHasLockedGameOverride\(game\.id,myClassId\)\|\|scheduledOpenNow\(game\.id\)/);
  assert.match(home, /function scheduledOpenNow\(gameId\)\{try\{return window\.B3StudentLock\?\.scheduledOpen\?\.\(gameId,myClassId\)===true/);
  assert.match(home, /watchScheduledOpen\(\);/);
  const lockJs = fs.readFileSync(path.join(root, 'student-lock.js'), 'utf8');
  assert.match(lockJs, /scheduledOpen: function \(id, classId\)/);
});
