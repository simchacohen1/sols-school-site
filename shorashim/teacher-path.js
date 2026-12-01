/* Shorashim teacher page: class settings for the new activities and the guided path.
   - On/off switch for Find the Shoresh and for Spot the Words (settings.practiceModes). These are free-practice activities, not path steps.
   - Guided path batch size, 3 to 10, default 5 (settings.pathBatchSize).
   - "Guided path" table on the Mastery tab: where each boy is (batch, words mastered, step, missed words).
   Loaded after teacher.js and teacher-mastery.js (uses their globals: state, db, teacherSettingsPath, status, esc, $). */
(function () {
  'use strict';
  const C = window.ShorashimPathCore;
  if (!C) return;

  const MODES = [['findShoresh', 'Find the Shoresh', 'Show a real Chumash word and pick its shoresh from 4 choices.'], ['spotWords', 'Spot the Words', 'Show one shoresh and 4 real words; tap every word that has it.']];
  const modeOn = id => !!(state.settings && state.settings.practiceModes && state.settings.practiceModes[id] === true); // off until the teacher turns it on

  const style = document.createElement('style');
  style.textContent = `
  #teacherPathSettings{margin:16px 0;padding:14px 16px;border:2px solid #c7d2fe;border-radius:16px;background:#f8faff}
  #teacherPathSettings h3{margin:0 0 6px}
  .tp-row{display:flex;gap:10px;align-items:flex-start;margin:8px 0}.tp-row input[type=checkbox]{width:20px;height:20px;margin-top:2px}
  .tp-row label{font-weight:800}.tp-row small{display:block;font-weight:400;color:#64748b}
  .tp-batch{display:flex;gap:10px;align-items:center;margin-top:10px;font-weight:800}
  .tp-saved{margin-left:8px;font-size:.85rem;color:#16a34a;font-weight:700}
  #teacherPathProgress{margin:0 0 20px}
  .tp-table{border-collapse:collapse;width:100%;font-size:.9rem}.tp-table th,.tp-table td{padding:7px 9px;border-bottom:1px solid #eef0f4;text-align:center;white-space:nowrap}
  .tp-table th{background:#f8fafc;font-size:.72rem;text-transform:uppercase;letter-spacing:.04em}.tp-table td:first-child,.tp-table th:first-child{text-align:left;font-weight:800}
  .tp-bar{display:inline-block;width:90px;height:10px;border-radius:999px;background:#e2e8f0;overflow:hidden;vertical-align:middle;margin-right:6px}.tp-bar span{display:block;height:100%;background:linear-gradient(90deg,#6366f1,#16a34a)}
  .tp-weak{color:#b45309;font-weight:800}.tp-none{color:#94a3b8}`;
  document.head.appendChild(style);

  async function saveSetting(path, value) {
    status('☁️ Saving…', 'syncing');
    await db.ref(`${teacherSettingsPath()}/${path}`).set(value);
    status('☁️ Saved');
  }

  function renderSettings() {
    const host = document.querySelector('#tab-access .teacher-panel'); if (!host) return;
    let box = $('teacherPathSettings');
    if (!box) {
      box = document.createElement('div'); box.id = 'teacherPathSettings';
      const hr = host.querySelector('hr'); host.insertBefore(box, hr || null);
    }
    const size = C.batchSizeOf(state.settings);
    box.innerHTML = `<h3>🧩 Practice activities &amp; guided path</h3>
      <p class="mini-note">These apply to this class. Both are extra activities for free practice (they are not part of the guided path). They are off until you turn them on, and only use shorashim the boy has already learned.</p>
      ${MODES.map(([id, name, note]) => `<div class="tp-row"><input type="checkbox" id="tpMode-${id}" ${modeOn(id) ? 'checked' : ''}><label for="tpMode-${id}">${esc(name)}<small>${esc(note)}</small></label></div>`).join('')}
      <div class="tp-batch"><label for="tpBatch">Guided path batch size</label><select id="tpBatch">${[3, 4, 5, 6, 7, 8, 9, 10].map(n => `<option value="${n}"${n === size ? ' selected' : ''}>${n} words${n === 5 ? ' (default)' : ''}</option>`).join('')}</select><span class="tp-saved" id="tpSaved" aria-live="polite"></span></div>
      <p class="mini-note">A boy learns one batch, then practises it in activities picked at random (Matching, Multiple Choice, Tracing, Match, Target Shoot, Whack-a-Word, Word Race, never the same one twice in a row). A word is mastered once it is right in 5 different activities. Only when every word is mastered does he get the next batch. A batch he is already working on keeps its size.</p>`;
    MODES.forEach(([id]) => { $(`tpMode-${id}`).onchange = async e => {
      state.settings.practiceModes = { ...(state.settings.practiceModes || {}), [id]: e.target.checked };
      await saveSetting(`practiceModes/${id}`, e.target.checked); $('tpSaved').textContent = 'Saved';
    }; });
    $('tpBatch').onchange = async e => {
      state.settings.pathBatchSize = +e.target.value;
      await saveSetting('pathBatchSize', +e.target.value); $('tpSaved').textContent = 'Saved';
    };
  }

  const ago = ts => { if (!ts) return '–'; const d = Math.floor((Date.now() - ts) / 86400000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; };

  // boys: [{ id, name, rec }] as shown in the Mastery tab (it applies the class / boy filters).
  window.renderShorashimPathProgress = function (boys) {
    const tab = $('tab-mastery'); if (!tab) return;
    let box = $('teacherPathProgress');
    if (!box) { box = document.createElement('div'); box.id = 'teacherPathProgress'; const body = $('masteryBody'); body.parentNode.insertBefore(box, body); }
    const rows = (boys || []).map(b => {
      const p = b.rec && b.rec.path, s = p && p.summary;
      if (!s) return `<tr><td>${esc(b.name)}</td><td colspan="6" class="tp-none">Has not started the guided path yet</td></tr>`;
      return `<tr><td>${esc(b.name)}</td><td>${s.batch}</td><td>${s.wordsDone} of ${s.size}</td><td><span class="tp-bar"><span style="width:${s.percent}%"></span></span>${s.percent}%</td><td>${esc(s.step || '–')}</td><td>${s.batchesDone || 0}</td><td class="${s.weak ? 'tp-weak' : 'tp-none'}">${s.weak || 0}</td><td>${ago(s.at)}</td></tr>`;
    }).join('');
    box.innerHTML = `<h3>🧭 Guided path</h3><div class="tm-note">Where each boy is on his path. <b>Words mastered</b> counts the words of his current batch; <b>Missed words</b> are words he got wrong that are coming back more often.</div>
      <div class="tm-wrap"><table class="tp-table"><thead><tr><th>Boy</th><th>Batch</th><th>Words mastered</th><th>Close to mastered</th><th>Next step</th><th>Batches done</th><th>Missed words</th><th>Last on path</th></tr></thead><tbody>${rows || '<tr><td colspan="8" class="tp-none">No boys match.</td></tr>'}</tbody></table></div>`;
  };

  // Keep the settings panel in step with the class settings.
  const origSite = typeof renderStudentSiteControl === 'function' ? renderStudentSiteControl : null;
  if (origSite) renderStudentSiteControl = function pathAwareSiteControl() { const r = origSite.apply(this, arguments); try { renderSettings(); } catch (e) { /* page still loading */ } return r; };
  const init = () => { try { renderSettings(); } catch (e) { /* not signed in yet */ } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
