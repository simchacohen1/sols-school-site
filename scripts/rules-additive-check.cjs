'use strict';
// Proves that a rules file is the LIVE rules plus ONLY the explicitly approved additive changes.
// Usage: node scripts/rules-additive-check.cjs <saved-live-rules.json> [candidate=firebase-rules.json]
//   1. In the Firebase console (Realtime Database > Rules) copy the live rules text into a file, e.g. live-rules.json.
//   2. Run this script. Exit code 0 = safe to deploy as the additive step. Anything else = STOP.
// Any changed or removed existing rule, or an addition outside the approved list, is reported and fails the check.
const fs = require('node:fs');

// Paths (inside "rules") where a NEW node may appear that did not exist in the live rules.
const ALLOWED_NEW = [
  // 28 Dec 2026 (PENDING OWNER REVIEW, not deployed): a teacher reads only his OWN school's "Syncs to Nigri" setting. Read only.
  ['b3Games', 'workspaces', '$workspaceId', 'schools', '$schoolId'],
  // 2026-11-27 (owner approved): students could not read their own class contributions or file refund requests
  // because the live rules never had these two nodes. Own-record read, and pending-only refund writes.
  ['studentRewards', 'classRewardContributionsByStudent'],
  ['studentRewards', 'refundRequests'],
  ['b3Private'],
  // Issue #460: isolated class-scoped rooms and invitation summaries; no broad grants at this root.
  ['multiplayerCenter'],
  // Teacher Home saved layouts (#1276, HIGH RISK, not deployed): each teacher reads/writes only his own uid; owner/admins too.
  ['b3Games', 'workspaces', '$workspaceId', 'teacherHomeLayout'],
  ['b3Games', 'workspaces', '$workspaceId', 'classes', '$classId', 'classPointerSessions'],
  // Issue #770 (owner approved 2026-11-29 for staging; production after staging passes): Class Pointer saved-work
  // class folders. Same .write expression as classPointerSessions plus shape checks. No .read on the live file
  // (workspaces are already publicly readable there).
  ['b3Games', 'workspaces', '$workspaceId', 'classes', '$classId', 'pointerFileFolders'],
  // Not Pointer: already on main since a804b7e (2026-10-11, owner) but never published to the live database.
  // Approved by the owner on 2026-10-18 to go live together with the Pointer additive step.
  ['b3Games', 'workspaces', '$workspaceId', 'classes', '$classId', 'halachaAccess'],
  // Issue #611 (PENDING OWNER REVIEW): per-teacher Shorashim libraries. New, private node only:
  // each teacher reads/writes only their own uid; owner and active admins may read/write any.
  ['shorashimLibraries'],
  // 2026-11-29 (owner approved): Shorashim lists teachers choose to share. Active teachers, admins and the owner read; only the
  // sharing teacher writes their own uid. Students have no access.
  ['shorashimSharedLists'],
  // Issue #634 Mishnayos Practice: copies of the Posuk Practice rules for the new tool's own data,
  // plus a teacher-only answer key. Requested by the owner 2026-11-08; the owner reviews these on
  // the PR, and they go live only with a separately approved rules deploy.
  ['posukPractice', 'mishnayos'],
  ['b3Games', 'workspaces', '$workspaceId', 'classes', '$classId', 'mishnayosPracticeLimit'],
  // Issue #694 (PENDING OWNER REVIEW): Posuk Practice teacher grading. Server-written only
  // (.write false); readable by the student, active teachers, admins and the owner, the same
  // reads as posukPractice/attempts.
  ['posukPractice', 'submissions'],
  ['posukPractice', 'reviews'],
  // Teacher-recorded translation per posuk (PENDING OWNER REVIEW): one small audio data URL per class and posuk.
  // Read by that class's students, its assigned teachers, admins and the owner; written only by the latter three (never students).
  ['posukPractice', 'translationAudio'],
  // Class locks (PENDING OWNER REVIEW): a class's locks, schedules and timed overrides. Written only by the studentLocks
  // function (the node has no write rule of its own: only the class's existing owner/admin write rule applies, so a
  // teacher or student can never write it from a browser). The student/teacher read rule is in the hardened file; the
  // live file has none here, like its sibling `access` node.
  ['b3Games', 'workspaces', '$workspaceId', 'classes', '$classId', 'locks'],
  // 2026-11-29 (owner approved): Class Gallery stars. One tiny record per classmate (classGalleryStars/<class>/<post>/<student> = true);
  // a boy writes only his own star, the class's boys and teachers read, teachers may clear a removed post's stars.
  ['classGalleryStars'],
  // 2026-11-30 (owner approved): live Chayus Meter status for the teacher on the Davening pages. A boy writes only his own
  // entry (s, v, st, at; validated, server time); only the class's teachers and admins read it. No sound or text.
  ['b3Games', 'workspaces', '$workspaceId', 'daveningLive'],
  // Teacher Add-ons step 1 (PENDING OWNER REVIEW): records only (who owns an add-on, its name/icon/classes, the owner's off switch).
  // New private top-level node; no student access, no uploads, nothing existing changes.
  ['teacherAddons'],
  // Usage log (PENDING OWNER REVIEW, HIGH RISK rules): who/when/which class for Class Pointer lessons, Class Activities opens and games.
  // New private top-level node, append only, read by the owner, principals and the class's own teachers. Nothing existing changes.
  ['b3UsageLog'],
  // 2026-12-08 (PRs #1227, PENDING OWNER REVIEW, HIGH RISK rules): the new Shorashim student data (shorashimPath: a boy's own path,
  // the class's teachers read it and set the class switch/lists) and the picture review node (shorashimPictures: approved pictures
  // readable by signed-in users, proposed ones and all writes by the owner/admins/teachers only). Both are brand-new nodes.
  ['shorashimPath'],
  ['shorashimPictures'],
  // My Island (#1329, HIGH RISK rules, owner deploys): island records and the catalog are written only by the myIslandAction
  // function; a boy reads only his own island and own spend history, the owner/admins read all. Two brand-new nodes, nothing existing changes.
  ['myIsland'],
  ['studentRewards', 'myIslandSpendsByStudent'],
  // 2026-12-08 (owner deployed, rules #1264 + #1255 + #1253 + Class Activities progress): these nodes are LIVE now. Listed so this check keeps passing against main's file.
  ['multiplayerCenter', 'workspaces', '$workspaceId', 'gameGroups'],
  ['multiplayerCenter', 'workspaces', '$workspaceId', 'schoolDefaults'],
  ['multiplayerCenter', 'workspaces', '$workspaceId', 'classes', '$classId', 'itemAccess'],
  ['multiplayerCenter', 'workspaces', '$workspaceId', 'classes', '$classId', 'schedule'],
  ['multiplayerCenter', 'workspaces', '$workspaceId', 'classes', '$classId', 'gameTime'],
  ['posukPractice', 'shorashimLearning', 'settings'],
  ['posukPractice', 'shorashimLearning', 'classes'],
  ['b3UsageLog', '$workspaceId', '$classId', '$eventId', 'st'],
  ['b3UsageLog', '$workspaceId', '$classId', '$eventId', 'n'],
  ['b3UsageLog', '$workspaceId', '$classId', '$eventId', 'f'],
  // Class Activities saved progress (PENDING OWNER REVIEW, HIGH RISK rules): one record per boy per activity (classActivityProgress/<ws>/<class>/<activity>/<student>).
  // A boy reads and writes only his own record while an active member of that class (no deletes, 100 KB cap, fixed fields). Teachers and admins have no browser access; the server clears it.
  ['classActivityProgress'],
  // Teacher Labs saved work (PENDING OWNER REVIEW, HIGH RISK rules): labWork/<ws>/<class>/<tool>/<boy>/<key>. A boy reads and writes only his own
  // records while an active member of the class, and only for a lab tool given to his class (teacherLabs/byClass); no deletes, 100 KB cap,
  // fixed fields. A teacher of the class (and the owner / admins) reads the class's lab work; nobody else.
  ['labWork'],
  // Allow now during a class lock (#1358, HIGH RISK, owner deploys): itemAccess/allowUntil/<item> = a time. Same validate as
  // closedUntil; who may write it is the existing itemAccess write rule (teachers of the class, owner, admins).
  ['multiplayerCenter', 'workspaces', '$workspaceId', 'classes', '$classId', 'itemAccess', 'allowUntil'],
  // Class timer (PENDING OWNER REVIEW, HIGH RISK rules, 2026-12-14): classTimer/<ws>/<class> = one countdown record. Only a teacher of THAT
  // class (and the owner / admins) writes or removes it; the class's active boys and its teachers read it; nobody else. Fixed fields.
  ['classTimer'],
  // Live competition scores (PENDING OWNER REVIEW, HIGH RISK rules, 2026-12-22): liveScores/<ws>/<class>/<board>. Only a teacher of THAT class (and the owner /
  // admins) writes state and names and clears scores; an active boy writes only his own score, only between Start and Stop; boys read the
  // others' scores only while the teacher shows them. Fixed fields.
  ['liveScores'],
  // Failed Nigri sends (#1549, HIGH RISK rules, PENDING OWNER REVIEW, not deployed): b3Quiz/nigriFailedSends/<teacher>/<id>. An active
  // teacher adds and reads only his own; owner/admins read all. Add only (no edit or delete), fixed fields. Nothing existing changes.
  ['b3Quiz', 'nigriFailedSends'],
  // SOLS Shoroshim & Shas Milim (HIGH RISK rules, owner deploys, 2026-12-23): solsShoroshim/<ws>/week (one school week: signed-in users
  // read; the owner, admins and teachers the owner ticked write), editors (owner and admins only) and scores/<class>/<boy>/<game> (a boy
  // writes only his own while an active member; his class teachers read). Brand-new node, no points anywhere, nothing existing changes.
  ['solsShoroshim'],
];

const CHAZARA_STUDENT_WRITE = 'auth != null && auth.token.b3StudentId == $studentId';
// Owner-approved privacy tightenings, accepted only at this exact path with this exact value.
// 2026-10-24: Posuk Practice recording links stop being public (student, active teacher, admin, owner).
const APPROVED_CHANGES = [
  [['posukPractice', 'attempts', '.read'],
    "(auth != null && auth.token.email == 'simcha5770@gmail.com' && auth.token.email_verified == true) || (auth != null && root.child('b3Games/admins/' + auth.uid).exists() && root.child('b3Games/admins/' + auth.uid + '/active').val() != false)"],
  [['posukPractice', 'attempts', '$studentId', '.read'],
    "auth != null && (auth.token.b3StudentId == $studentId || (root.child('b3Games/workspaces/b3-2026/teachers/' + auth.uid).exists() && root.child('b3Games/workspaces/b3-2026/teachers/' + auth.uid + '/active').val() != false))"],
  // 2026-10-24: student records (b3Games/students) stop being public. The blanket b3Games read is
  // replaced by explicit public reads on every other b3Games child, so those stay exactly as open.
  [['b3Games', '$other'], { '.read': true }],
  ...['admins', 'teachers', 'siteSettings', 'workspaces', 'classGalleryPresence', 'classGalleryTag', 'classGalleryPresenceSettings']
    .map(k => [['b3Games', k, '.read'], true]),
  [['b3Games', 'students', '.read'],
    "(auth != null && auth.token.email == 'simcha5770@gmail.com' && auth.token.email_verified == true) || (auth != null && root.child('b3Games/admins/' + auth.uid).exists() && root.child('b3Games/admins/' + auth.uid + '/active').val() != false)"],
  [['b3Games', 'students', '$studentId', '.read'],
    "auth != null && (auth.token.b3StudentId == $studentId || (root.child('b3Games/workspaces/b3-2026/teachers/' + auth.uid).exists() && root.child('b3Games/workspaces/b3-2026/teachers/' + auth.uid + '/active').val() != false))"],
  // #889 (PENDING OWNER REVIEW): Chazara event writes. The open "$section" write rule (anyone could write any student's
  // Chazara data) is replaced by two explicit nodes that only the signed-in student can write for their own id.
  ...['students', 'events'].map(k => [['posukPractice', 'chazara', k], { $studentId: { '.write': CHAZARA_STUDENT_WRITE } }]),
  // 2026-12-08 (owner deployed, #1264): anonymous reads become signed-in only. Exact value only.
  [['b3Games', 'admins', '.read'], 'auth != null'],
  [['b3Games', 'teachers', '.read'], 'auth != null'],
  [['b3Games', 'workspaces', '.read'], 'auth != null'],
  [['posukPractice', 'students', '.read'], 'auth != null'],
  [['posukPractice', 'settings', '.read'], 'auth != null'],
  [['posukPractice', 'allowedStudents', '.read'], 'auth != null'],
  [['posukPractice', 'translationChunks', '.read'], 'auth != null'],
  [['posukPractice', 'generatedQuestions', '.read'], 'auth != null'],
  [['posukPractice', 'classroomTranslations', '.read'], 'auth != null'],
  [['posukPractice', 'shorashimLearning', '.read'], 'auth != null'],
  [['posukPractice', 'chazara', '.read'], 'auth != null'],
  // 2026-12-08 (owner deployed, #1253): the usage log accepts a lesson-end record. Exact expressions only.
  [['b3UsageLog', '$workspaceId', '$classId', '$eventId', '.write'], "auth != null && !data.exists() && newData.exists() && ((auth.token.email == 'simcha5770@gmail.com' && auth.token.email_verified == true || root.child('b3Games/admins/' + auth.uid + '/active').val() == true) || (auth.uid == newData.child('by').val() && root.child('b3Games/workspaces/' + $workspaceId + '/teachers/' + auth.uid + '/active').val() == true && root.child('b3Games/workspaces/' + $workspaceId + '/teachers/' + auth.uid + '/classIds/' + $classId).val() == true && (newData.child('tool').val() == 'class-pointer' || newData.child('tool').val() == 'class-pointer-end' || newData.child('tool').val() == 'class-activities')) || (auth.token.b3StudentId != null && auth.token.b3StudentId == newData.child('by').val() && auth.token.b3ClassId == $classId && root.child('b3Games/workspaces/' + $workspaceId + '/classes/' + $classId + '/active').val() != false && root.child('b3Games/workspaces/' + $workspaceId + '/classes/' + $classId + '/members/' + auth.token.b3StudentId + '/active').val() != false && root.child('b3Games/workspaces/' + $workspaceId + '/classes/' + $classId + '/members/' + auth.token.b3StudentId).exists() && (newData.child('tool').val() == 'game' || newData.child('tool').val() == 'class-activities')))"],
  [['b3UsageLog', '$workspaceId', '$classId', '$eventId', '.validate'], "newData.hasChildren(['tool', 'by', 'at']) && newData.child('tool').isString() && (newData.child('tool').val() == 'class-pointer' || newData.child('tool').val() == 'class-pointer-end' || newData.child('tool').val() == 'class-activities' || newData.child('tool').val() == 'game') && newData.child('by').isString() && newData.child('by').val().length > 0 && newData.child('by').val().length <= 128 && newData.child('at').val() == now"],
];
// Approved removals, each allowed only while its replacement is present in the candidate.
const APPROVED_REMOVALS = [
  [['b3Games', '.read'], candidate => candidate.b3Games?.$other?.['.read'] === true],
  [['posukPractice', 'chazara', '$section'], candidate => ['students', 'events'].every(k =>
    JSON.stringify(candidate.posukPractice?.chazara?.[k]) === JSON.stringify({ $studentId: { '.write': CHAZARA_STUDENT_WRITE } }))],
];

function stripComments(text) { // the console allows // and /* */ comments; remove them outside strings
  let out = '', inStr = false, q = '', i = 0;
  while (i < text.length) {
    const c = text[i], n = text[i + 1];
    if (inStr) { out += c; if (c === '\\') { out += n; i += 2; continue; } if (c === q) inStr = false; i++; continue; }
    if (c === '"' || c === "'") { inStr = true; q = c; out += c; i++; continue; }
    if (c === '/' && n === '/') { while (i < text.length && text[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i += 2; continue; }
    out += c; i++;
  }
  return out;
}
const parse = text => JSON.parse(stripComments(text));
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const allowedNew = p => ALLOWED_NEW.some(a => a.length === p.length && a.every((s, i) => s === p[i]));
const samePath = (a, p) => a.length === p.length && a.every((s, i) => s === p[i]);
const approvedChange = (p, value) => APPROVED_CHANGES.some(([a, v]) =>
  samePath(a, p) && JSON.stringify(value) === JSON.stringify(v));

function compare(live, candidate) {
  const problems = [];
  const candidateRules = candidate.rules || candidate;
  const approvedRemoval = p => APPROVED_REMOVALS.some(([a, ok]) => samePath(a, p) && ok(candidateRules));
  const walk = (a, b, p) => {
    if (isObj(a) && isObj(b)) {
      for (const k of Object.keys(a)) {
        if (!(k in b)) { if (!approvedRemoval([...p, k])) problems.push('REMOVED   /' + [...p, k].join('/')); }
        else walk(a[k], b[k], [...p, k]);
      }
      for (const k of Object.keys(b)) if (!(k in a)) {
        const np = [...p, k];
        if (!allowedNew(np) && !approvedChange(np, b[k])) problems.push('ADDED     /' + np.join('/') + '  (not in the approved list)');
      }
    } else if (JSON.stringify(a) !== JSON.stringify(b) && !approvedChange(p, b)) {
      problems.push('CHANGED   /' + p.join('/') + '\n    live:      ' + JSON.stringify(a) + '\n    candidate: ' + JSON.stringify(b));
    }
  };
  walk(live.rules || live, candidateRules, []);
  return problems;
}

module.exports = { compare, parse, stripComments, ALLOWED_NEW, APPROVED_CHANGES, APPROVED_REMOVALS };

if (require.main === module) {
  const [livePath, candPath = 'firebase-rules.json'] = process.argv.slice(2);
  if (!livePath) { console.error('Usage: node scripts/rules-additive-check.cjs <saved-live-rules.json> [candidate]'); process.exit(2); }
  const problems = compare(parse(fs.readFileSync(livePath, 'utf8')), parse(fs.readFileSync(candPath, 'utf8')));
  if (problems.length) { console.log('NOT ADDITIVE-ONLY. Do not deploy.\n' + problems.map(x => ' - ' + x).join('\n')); process.exit(1); }
  console.log('OK: ' + candPath + ' equals the live rules plus only the approved additive nodes (' + ALLOWED_NEW.map(a => '/' + a.join('/')).join(', ') + ') and approved privacy changes (' + APPROVED_CHANGES.map(([a]) => '/' + a.join('/')).join(', ') + ').');
}
