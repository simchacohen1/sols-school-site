/* Shorashim "My Words": opened by tapping the Learned or Mastered badge (or the My Words button).
   Lists every word the student has learned, in three groups:
     Mastered / Almost Mastered (with a progress bar) / Not Reviewed Yet
   Each row shows the Hebrew, the picture, the meaning and the date it was last reviewed.
   Read-only: nothing here changes progress. Loaded after app.js, mastery-core.js, shorashim-words.js. */
(function () {
  'use strict';
  const M = window.ShorashimMastery;
  if (!M || !window.B3Words) return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const STAGE_NAME = { trace: 'Tracing', mc: 'Multiple Choice', match: 'Matching', g_match: 'Match', g_shoot: 'Target Shoot', g_whack: 'Whack-a-Word', g_race: 'Word Race' };
  let focus = '';

  function dateText(ts) {
    if (!ts) return '';
    const d = new Date(ts), n = new Date();
    if (d.toDateString() === n.toDateString()) return 'today';
    const y = new Date(n.getTime() - 86400000);
    if (d.toDateString() === y.toDateString()) return 'yesterday';
    return d.toLocaleDateString(undefined, d.getFullYear() === n.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
  }

  // The picture the student put on the card (first emoji or drawing), else the first suggested picture.
  function pictureHTML(rec, group, item) {
    for (const k of group.keys) {
      const c = rec.cards && rec.cards[k], arts = c && c.design && Array.isArray(c.design.arts) ? c.design.arts : [];
      const a = arts.find(x => x && x.value);
      if (a) return a.kind === 'illustration' ? `<img class="mw-pic" src="${esc(a.value)}" alt="">` : `<span class="mw-pic mw-emoji">${esc(a.value)}</span>`;
    }
    const art = item && Array.isArray(item.art) ? item.art.find(v => v && !/^(data:|https?:)/.test(String(v))) : null;
    return art ? `<span class="mw-pic mw-emoji mw-faint">${esc(art)}</span>` : '<span class="mw-pic mw-emoji mw-faint">📖</span>';
  }

  function build() {
    const rec = student(), groups = window.B3Words.groups('shorashim', rec);
    const rows = groups.map(g => {
      const p = M.groupProgress(rec, g), it = (typeof getItem === 'function' && getItem(g.keys[0])) || {};
      const front = g.front || it.front || '';
      return { g, p, front, english: g.english || it.english || '', it, html: '' };
    });
    const mastered = rows.filter(r => r.p.mastered).sort((a, b) => b.p.last - a.p.last);
    const almost = rows.filter(r => !r.p.mastered && r.p.started).sort((a, b) => b.p.done - a.p.done || b.p.last - a.p.last);
    const fresh = rows.filter(r => !r.p.mastered && !r.p.started).sort((a, b) => b.p.learnedAt - a.p.learnedAt);
    return { rec, rows, mastered, almost, fresh };
  }

  function rowHTML(r, rec, kind) {
    const when = kind === 'fresh' ? (r.p.learnedAt ? 'Learned ' + dateText(r.p.learnedAt) + ' · not reviewed yet' : 'Not reviewed yet') : (r.p.last ? 'Last reviewed ' + dateText(r.p.last) : 'Not reviewed yet');
    let bar = '';
    if (kind === 'almost') {
      const pct = Math.round(r.p.done / r.p.total * 100), todo = M.MASTERY_ACTIVITIES.filter(id => !r.p.doneIds.includes(id)).map(id => STAGE_NAME[id]);
      bar = `<div class="mw-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${r.p.total}" aria-valuenow="${r.p.done}" aria-label="${r.p.done} of ${r.p.total} activities to mastered"><span style="width:${pct}%"></span></div><div class="mw-sub">${r.p.done} of ${r.p.total} different activities done · any ${r.p.total - r.p.done} more of: ${esc(todo.join(', '))}</div>`;
    }
    return `<li class="mw-row ${kind}"><div class="mw-he" dir="rtl" lang="he">${esc(r.front)}</div>${pictureHTML(rec, r.g, r.it)}<div class="mw-mid"><div class="mw-en">${esc(r.english)}</div><div class="mw-when">${esc(when)}</div>${bar}</div></li>`;
  }

  function section(id, icon, title, list, kind, rec, note) {
    return `<section class="mw-group ${kind}" id="${id}"><h3>${icon} ${title} <span class="mw-count">${list.length}</span></h3>${note ? `<p class="mw-note">${note}</p>` : ''}${list.length ? `<ul class="mw-list">${list.map(r => rowHTML(r, rec, kind)).join('')}</ul>` : '<p class="mw-empty">None yet.</p>'}</section>`;
  }

  function render() {
    const box = $('myWordsBody'); if (!box) return;
    const b = build();
    $('myWordsSummary').innerHTML = `<b>${b.rows.length}</b> learned · <b>${b.mastered.length}</b> mastered`;
    box.innerHTML =
      section('mwMastered', '🏆', 'Mastered', b.mastered, 'mastered', b.rec, 'Learned, and gotten right in 5 different activities.') +
      section('mwAlmost', '🚀', 'Almost Mastered', b.almost, 'almost', b.rec, 'Keep practising these to master them.') +
      section('mwFresh', '🌱', 'Not Reviewed Yet', b.fresh, 'fresh', b.rec, 'Learned, but not practised or reviewed yet.');
    if (focus) { const t = $(focus === 'mastered' ? 'mwMastered' : 'mwAlmost'); if (t && focus === 'mastered') requestAnimationFrame(() => t.scrollIntoView({ block: 'start' })); }
    focus = '';
  }

  function ensureScreen() {
    if ($('myWordsScreen')) return;
    const home = $('studentHome'); if (!home || !home.parentNode) return;
    const sec = document.createElement('section');
    sec.id = 'myWordsScreen'; sec.className = 'screen';
    sec.innerHTML = '<div class="section-head"><button type="button" class="backBtn ghost" id="myWordsBack">← Home</button><div><div class="eyebrow">My progress</div><h2>My Words</h2></div></div><p id="myWordsSummary" class="mw-summary" aria-live="polite"></p><div id="myWordsBody"></div>';
    home.parentNode.appendChild(sec);
    $('myWordsBack').addEventListener('click', () => goScreen('studentHome'));
  }

  function open(kind) {
    ensureScreen();
    focus = kind === 'mastered' ? 'mastered' : '';
    goScreen('myWordsScreen');
  }

  const origGo = goScreen;
  goScreen = function myWordsGo(id) {
    const r = origGo.apply(this, arguments);
    if (id === 'myWordsScreen') render();
    return r;
  };

  const style = document.createElement('style');
  style.textContent = `
  .mw-summary{margin:4px 0 12px;font-size:1.15rem}
  .mw-group{margin:0 0 22px}
  .mw-group h3{margin:0 0 4px;font-size:1.3rem}
  .mw-count{display:inline-block;min-width:1.7em;text-align:center;padding:1px 9px;border-radius:999px;background:#e2e8f0;font-size:.85em}
  .mw-group.mastered .mw-count{background:#bbf7d0;color:#14532d}.mw-group.almost .mw-count{background:#fde68a;color:#78350f}
  .mw-note{margin:0 0 8px;color:#64748b;font-size:.95rem}.mw-empty{color:#94a3b8;margin:6px 0}
  .mw-list{list-style:none;margin:0;padding:0;display:grid;gap:10px}
  .mw-row{display:grid;grid-template-columns:minmax(90px,150px) 64px 1fr;gap:12px;align-items:center;padding:10px 14px;border:2px solid #e2e8f0;border-radius:16px;background:#fff}
  .mw-row.mastered{border-color:#86efac;background:#f0fdf4}.mw-row.almost{border-color:#fcd34d;background:#fffbeb}
  .mw-he{font-size:2rem;font-weight:800;line-height:1.2}
  .mw-pic{width:56px;height:56px;object-fit:contain;border-radius:12px;background:#fff8dc}.mw-emoji{display:flex;align-items:center;justify-content:center;font-size:2.2rem}.mw-faint{opacity:.45}
  .mw-en{font-size:1.15rem;font-weight:700}.mw-when{color:#64748b;font-size:.9rem;margin-top:2px}
  .mw-bar{height:12px;border-radius:999px;background:#e2e8f0;overflow:hidden;margin-top:8px}.mw-bar span{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#f59e0b,#16a34a)}
  .mw-sub{font-size:.82rem;color:#92400e;margin-top:3px}
  @media (max-width:560px){.mw-row{grid-template-columns:1fr 52px}.mw-mid{grid-column:1 / -1}.mw-he{font-size:1.7rem}}`;
  document.head.appendChild(style);

  window.B3MyWords = { open, render };
  const init = () => ensureScreen();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
