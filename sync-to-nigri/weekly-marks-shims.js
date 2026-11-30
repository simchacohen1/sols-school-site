/* Helpers the Weekly marks page needs from the Posuk Practice teacher page (same logic, copied so this page stands alone).
   effComprehensionScore is the dispute-aware chidon score that record_pesukim/weekly-nigri.js averages. */
function questionResultEntries(results){
  if(Array.isArray(results)){
    return results.map((q,i) => [i,q]).filter(([,q]) => q && typeof q === 'object');
  }
  if(results && typeof results === 'object'){
    return Object.keys(results)
      .filter(k => /^\d+$/.test(k))
      .sort((a,b) => Number(a) - Number(b))
      .map(k => [Number(k), results[k]])
      .filter(([,q]) => q && typeof q === 'object');
  }
  return [];
}
function effQuestionScore(record){
  if(!record) return null;
  const entries = questionResultEntries(record.questionResults);
  if(entries.length){
    const maxIndex = Math.max(...entries.map(([idx,q]) => Number.isInteger(q.questionIndex) ? q.questionIndex : idx)) + 1;
    const total = Math.max(Number(record.questionTotal) || 0, maxIndex, entries.length);
    const correct = entries.filter(([,q]) => (q.finalVerdict || q.verdict) === 'correct').length;
    return Math.round((correct / total) * 100);
  }

  // Backward compatibility for a record that has only the stored aggregate.
  if(typeof record.questionScore === 'number' && Number.isFinite(record.questionScore)){
    return Math.max(0, Math.min(100, Math.round(record.questionScore)));
  }
  if(typeof record.questionScore === 'string'){
    const n = parseFloat(record.questionScore.replace('%','').trim());
    if(Number.isFinite(n)) return Math.max(0, Math.min(100, Math.round(n)));
  }
  return null;
}
function effComprehensionScore(record){
  // Question mode is the primary comprehension grade whenever it exists.
  const qScore = effQuestionScore(record);
  if(typeof qScore === 'number') return qScore;

  // Otherwise fall back to the optional freehand/bonus score.
  return (record && typeof record.comprehensionScore === 'number') ? record.comprehensionScore : null;
}

const db = firebase.database();
const WS_ID = 'b3-2026';
let studentsMap = {}; // id -> name (Posuk Practice students of B3 ET and B3 WT)
async function scopedStudentData(path, ids) {
  ids = ids || Object.keys(studentsMap);
  const entries = await Promise.all(ids.map(async id => [id, (await db.ref(path + '/' + id).once('value')).val() || {}]));
  return { val: () => Object.fromEntries(entries) };
}
// The boys of B3 ET and B3 WT, from each class's member list (the same list Posuk Practice uses).
async function loadStudents() {
  studentsMap = {};
  for (const id of ['et', 'wt']) {
    try {
      const row = (await db.ref('b3Games/workspaces/' + WS_ID + '/classes/' + id).once('value')).val();
      if (!row || row.active === false) continue;
      Object.entries(row.members || {}).forEach(([sid, m]) => { if (m && m.active !== false) studentsMap[sid] = (m && m.name) || sid; });
    } catch (e) { /* a class this account cannot read is skipped */ }
  }
}
