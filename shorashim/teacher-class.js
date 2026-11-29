/* Shorashim teacher page: the class view.
   - Class summary (mastered this week, the 10 hardest words, boys who have not practised in 3+ days)
   - Sortable class table, one row per boy
   - Click a boy: his words (Mastered / Almost / Not reviewed, like My Words), trouble words, path progress and a 2 week chart
   All numbers come from class-metrics-core.js, which uses the same rule as the student page.
   Loaded after teacher.js, teacher-mastery.js and teacher-path.js (uses their globals: state, itemFor, esc, $, fmtSec, dateLabel, cardHTML). */
(function () {
  'use strict';
  const C = window.ShorashimClass, M = window.ShorashimMastery;
  if (!C || !M) return;

  const STAGE_NAME = { learned: 'Learned', trace: 'Tracing', mc: 'Multiple choice', match: 'Matching' };
  let sortKey = 'name', sortDir = 1, openId = null, cache = [], roster = null, rosterAt = 0, loading = false, classes = [], clsFilter = '';

  /* A teacher whose rules do not allow reading the whole student list gets her boys the way the Mastery tab does:
     the class rosters, then each boy's record. Owners and principals still use state.students. */
  const haveAll = () => !!(state.students && Object.keys(state.students).length);
  const source = () => haveAll() ? state.students : (roster || {});
  async function loadRoster() {
    if (haveAll() || loading || (roster && Date.now() - rosterAt < 60000)) return;
    loading = true;
    try {
      if (window.B3TeacherClassRosters && window.B3TeacherClassRosters.load) {
        const r = await window.B3TeacherClassRosters.load();
        classes = ((r && r.classes) || []).map(c => ({ id: c.id, name: c.name, studentIds: c.studentIds || [] }));
      }
      const ids = [...new Set(classes.flatMap(c => c.studentIds))], got = {};
      await Promise.all(ids.map(async id => { try { const v = (await db.ref(`${SPACE}/students/${id}`).once('value')).val(); if (v) got[id] = v; } catch (e) { /* not readable: skip */ } }));
      roster = got; rosterAt = Date.now();
    } catch (e) { console.warn('Class view: could not load the class list', e); }
    loading = false; renderClass();
  }

  const style = document.createElement('style');
  style.textContent = `
  .cd-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:14px;margin:0 0 16px}
  .cd-card{background:#fff;border:2px solid #e2e8f0;border-radius:16px;padding:14px 16px}
  .cd-card h3{margin:0 0 8px;font-size:.95rem;color:#475569;text-transform:uppercase;letter-spacing:.04em}
  .cd-big{font-size:2.6rem;font-weight:900;line-height:1;color:#4f46e5}.cd-sub{color:#64748b;font-size:.88rem;margin-top:6px}
  .cd-hard{margin:0;padding:0;list-style:none;counter-reset:h}.cd-hard li{display:flex;align-items:baseline;gap:8px;padding:4px 0;border-bottom:1px solid #f1f5f9;counter-increment:h}
  .cd-hard li:before{content:counter(h);width:1.4em;color:#94a3b8;font-weight:800;font-size:.8rem}
  .cd-he{font-size:1.25rem;font-weight:900;min-width:4.5em}.cd-en{flex:1;color:#334155}.cd-n{color:#b45309;font-weight:800;font-size:.85rem;white-space:nowrap}
  .cd-chips{display:flex;flex-wrap:wrap;gap:8px}.cd-chip{background:#fee2e2;color:#991b1b;border:1px solid #fecaca;border-radius:999px;padding:5px 12px;font-weight:800;font-size:.9rem;cursor:pointer}
  .cd-ok{color:#166534;font-weight:800}
  .cd-table{width:100%;border-collapse:collapse;font-size:.95rem}
  .cd-table th{position:sticky;top:0;background:#f8fafc;text-align:center;font-size:.72rem;text-transform:uppercase;letter-spacing:.04em;padding:9px 8px;border-bottom:2px solid #e2e8f0;cursor:pointer;white-space:nowrap;user-select:none}
  .cd-table th:first-child,.cd-table td:first-child{text-align:left}
  .cd-table th:hover{background:#eef2ff}.cd-table th .ar{color:#4f46e5;margin-left:3px}
  .cd-table td{text-align:center;padding:10px 8px;border-bottom:1px solid #eef0f4;white-space:nowrap}
  .cd-table tbody tr{cursor:pointer}.cd-table tbody tr:hover{background:#f5f7ff}
  .cd-table tr.cd-inactive td{background:#fff5f5}.cd-table tr.cd-inactive:hover td{background:#fee2e2}
  .cd-name{font-weight:900}.cd-late{color:#b91c1c;font-weight:800}.cd-dim{color:#94a3b8}
  .cd-trouble{color:#b45309;font-weight:800}.cd-mast{color:#15803d;font-weight:900}
  .cd-acc{font-weight:800}.cd-acc.hi{color:#15803d}.cd-acc.mid{color:#b45309}.cd-acc.lo{color:#b91c1c}
  .cd-path small{display:block;color:#64748b;font-size:.78rem}
  .cd-note{color:#64748b;font-size:.85rem;margin:8px 2px 0}
  .cd-detail-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px;margin:14px 0}
  .cd-bar{height:12px;border-radius:999px;background:#e2e8f0;overflow:hidden;margin:6px 0}.cd-bar span{display:block;height:100%;background:linear-gradient(90deg,#6366f1,#16a34a)}
  .cd-chart text{font-size:10px;fill:#64748b}.cd-chart .today{fill:#4f46e5}.cd-chart rect.bar{fill:#a5b4fc}.cd-chart rect.today{fill:#4f46e5}
  .cd-words{list-style:none;margin:0;padding:0;max-height:340px;overflow-y:auto;overflow-x:hidden}
  .cd-words li{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;padding:6px 2px;border-bottom:1px solid #f1f5f9}
  .cd-words .cd-en{min-width:6em}
  .cd-words .cd-when{color:#94a3b8;font-size:.78rem;white-space:nowrap}
  .cd-mini{width:70px;height:7px;border-radius:99px;background:#e2e8f0;overflow:hidden;flex:none}.cd-mini span{display:block;height:100%;background:#6366f1}
  .cd-sec summary{cursor:pointer;font-weight:900;font-size:1.05rem;padding:6px 0}.cd-sec .cd-count{background:#eef2ff;color:#4338ca;border-radius:99px;padding:1px 9px;font-size:.85rem;margin-left:6px}
  `;
  document.head.appendChild(style);

  const rel = (ts, since) => !ts ? 'Never' : since === 0 ? 'Today' : since === 1 ? 'Yesterday' : since + ' days ago';
  const dateText = ts => {
    if (!ts) return '';
    const d = new Date(ts), n = new Date();
    if (d.toDateString() === n.toDateString()) return 'today';
    if (d.toDateString() === new Date(n.getTime() - 86400000).toDateString()) return 'yesterday';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };

  /* ---------- the class summary ---------- */
  function summaryHTML(boys, sum) {
    const hard = sum.hardest.length
      ? `<ol class="cd-hard">${sum.hardest.map(x => `<li><span class="cd-he" dir="rtl" lang="he">${esc(x.front)}</span><span class="cd-en">${esc(x.english)}</span><span class="cd-n">missed ${x.misses}× · ${x.boys} boy${x.boys === 1 ? '' : 's'}</span></li>`).join('')}</ol>`
      : `<p class="cd-sub">No data yet. This fills in as the boys practise.</p>`;
    const nudge = sum.inactive.length
      ? `<div class="cd-chips">${sum.inactive.map(b => `<button type="button" class="cd-chip" data-open="${esc(b.id)}">${esc(b.name)} · ${b.daysSince == null ? 'never' : b.daysSince + ' days'}</button>`).join('')}</div>`
      : `<div class="cd-ok">✅ Everyone practised in the last ${C.INACTIVE_DAYS} days</div>`;
    return `<div class="cd-summary">
      <div class="cd-card"><h3>🏆 Mastered this week</h3><div class="cd-big">${sum.masteredThisWeek}</div><div class="cd-sub">${sum.anyStats ? 'words across the class since Sunday' : 'Counting starts as the boys practise.'}</div></div>
      <div class="cd-card"><h3>🔥 10 hardest words</h3>${hard}</div>
      <div class="cd-card"><h3>💤 Not practised in ${C.INACTIVE_DAYS}+ days</h3>${nudge}</div></div>`;
  }

  /* ---------- the class table ---------- */
  const COLS = [
    ['name', 'Boy', b => (b.name || '').toLowerCase()],
    ['learned', 'Learned', b => b.learned], ['mastered', 'Mastered', b => b.mastered], ['almost', 'Almost mastered', b => b.almost],
    ['path', 'Path', b => b.path ? b.path.batch * 1000 + b.path.percent : -1],
    ['trouble', 'Trouble words', b => b.troubleCount],
    ['week', "This week's time", b => b.weekKnown ? b.weekSeconds : -1],
    ['accuracy', 'Accuracy', b => b.accuracy == null ? -1 : b.accuracy],
    ['last', 'Last active', b => b.lastActive || 0]
  ];

  function rowHTML(b) {
    const acc = b.accuracy == null ? '<span class="cd-dim" title="Shows once the boy has answered questions">—</span>' : `<span class="cd-acc ${b.accuracy >= 85 ? 'hi' : b.accuracy >= 65 ? 'mid' : 'lo'}" title="${b.accuracyAnswers} answers in the last 2 weeks">${b.accuracy}%</span>`;
    const path = b.path ? `${'Batch ' + b.path.batch}<small>${esc(b.path.step || '')}</small>` : '<span class="cd-dim">Not started</span>';
    return `<tr class="cd-row${b.inactive ? ' cd-inactive' : ''}" data-open="${esc(b.id)}">
      <td class="cd-name">${esc(b.name)}</td><td>${b.learned}</td><td class="cd-mast">${b.mastered}</td><td>${b.almost}</td>
      <td class="cd-path">${path}</td><td class="${b.troubleCount ? 'cd-trouble' : 'cd-dim'}">${b.troubleCount || '—'}</td>
      <td>${b.weekKnown ? (b.weekSeconds ? fmtSec(b.weekSeconds) : '0m') : '<span class="cd-dim">—</span>'}</td><td>${acc}</td>
      <td class="${b.inactive ? 'cd-late' : ''}">${rel(b.lastActive, b.daysSince)}</td></tr>`;
  }

  function tableHTML(boys) {
    const col = COLS.find(c => c[0] === sortKey) || COLS[0];
    const sorted = boys.slice().sort((a, b) => { const x = col[2](a), y = col[2](b); return (x < y ? -1 : x > y ? 1 : (a.name || '').localeCompare(b.name || '')) * sortDir; });
    return `<div style="overflow:auto"><table class="cd-table"><thead><tr>${COLS.map(([k, label]) => `<th data-sort="${k}">${label}${k === sortKey ? `<span class="ar">${sortDir > 0 ? '▲' : '▼'}</span>` : ''}</th>`).join('')}</tr></thead>
      <tbody>${sorted.map(rowHTML).join('') || '<tr><td colspan="9" class="cd-dim">No students yet.</td></tr>'}</tbody></table></div>
      <p class="cd-note">Learned and Mastered use the same count as the student's own page. Accuracy, trouble words and time are counted from the moment the boys' pages started keeping them, so they fill in as the boys practise. A shaded row means no practice for ${C.INACTIVE_DAYS}+ days.</p>`;
  }

  function classPicker() {
    if (classes.length < 2) return '';
    return `<label class="cd-note" style="display:block;margin:0 0 8px">Class <select id="cdClass"><option value="">All my classes</option>${classes.map(c => `<option value="${esc(c.id)}"${c.id === clsFilter ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>`;
  }

  function renderClass() {
    const now = Date.now(), all = source(), inClass = clsFilter ? new Set(((classes.find(c => c.id === clsFilter) || {}).studentIds) || []) : null, entries = Object.entries(all).filter(([id]) => !inClass || inClass.has(id));
    cache = entries.map(([id, s]) => C.boyMetrics(id, s, itemFor, now));
    const sum = C.classSummary(cache, now);
    const totalTime = entries.reduce((n, [, s]) => n + (s.totalActiveSeconds || 0), 0);
    const done = entries.filter(([, s]) => reviewDone(s).complete).length;
    $('teacherStats').innerHTML = [['Students', entries.length], ['Learned words', cache.reduce((n, b) => n + b.learned, 0)], ['Mastered words', cache.reduce((n, b) => n + b.mastered, 0)], ['Class study time', fmtSec(totalTime)], ['Review complete today', `${done}/${entries.length}`]]
      .map(([a, b]) => `<div class="tstat"><span>${a}</span><b>${b}</b></div>`).join('');
    $('classSummary').innerHTML = summaryHTML(cache, sum);
    $('classTable').innerHTML = classPicker() + tableHTML(cache);
    if (openId && source()[openId]) openBoy(openId, true);
  }

  /* ---------- one boy ---------- */
  function chartSVG(days) {
    const maxS = Math.max(60, ...days.map(d => d.seconds)), W = 560, H = 140, pad = 24, bw = (W - pad) / days.length;
    const bars = days.map((d, i) => {
      const h = d.seconds ? Math.max(3, Math.round(d.seconds / maxS * (H - 36))) : 0, x = pad + i * bw + 3, y = H - 22 - h, dt = new Date(d.ts), last = i === days.length - 1;
      const tip = `${dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}: ${d.seconds ? fmtSec(d.seconds) : 'no time recorded'}${d.answers ? ', ' + d.answers + ' answers (' + d.right + ' right)' : ''}`;
      return `<g><title>${esc(tip)}</title><rect class="bar${last ? ' today' : ''}" x="${x}" y="${y}" width="${Math.max(4, bw - 6)}" height="${h}" rx="3"/>
        ${d.answers ? `<text x="${x + (bw - 6) / 2}" y="${y - 3}" text-anchor="middle">${d.answers}</text>` : ''}
        <text x="${x + (bw - 6) / 2}" y="${H - 8}" text-anchor="middle">${'SMTWTFS'[dt.getDay()]}${dt.getDate()}</text></g>`;
    }).join('');
    return `<svg class="cd-chart" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Daily activity, last 2 weeks"><line x1="${pad}" y1="${H - 22}" x2="${W}" y2="${H - 22}" stroke="#e2e8f0"/>${bars}</svg>`;
  }

  function wordList(rows, kind) {
    if (!rows.length) return '<p class="cd-sub">None yet.</p>';
    return `<ul class="cd-words">${rows.map(r => {
      const when = kind === 'fresh' ? (r.p.learnedAt ? 'learned ' + dateText(r.p.learnedAt) : '') : (r.p.last ? 'reviewed ' + dateText(r.p.last) : '');
      const bar = kind === 'almost' ? `<span class="cd-mini" title="${r.p.done} of ${r.p.total} steps"><span style="width:${Math.round(r.p.done / r.p.total * 100)}%"></span></span><span class="cd-when">${esc(M.MASTERY_STAGES.filter(id => !r.p.doneIds.includes(id)).map(id => STAGE_NAME[id]).join(', '))} to do</span>` : '';
      return `<li><span class="cd-he" dir="rtl" lang="he">${esc(r.front)}</span><span class="cd-en">${esc(r.english)}</span>${bar}<span class="cd-when">${esc(when)}</span></li>`;
    }).join('')}</ul>`;
  }

  function openBoy(id, quiet) {
    const b = cache.find(x => x.id === id) || C.boyMetrics(id, source()[id], itemFor, Date.now()); if (!b) return;
    openId = id; const s = b.rec, box = $('studentDetail'), now = Date.now(), days = C.dailyActivity(s, now, 14), cat = b.cat;
    const total14 = days.reduce((n, d) => n + d.answers, 0), mins14 = Math.round(days.reduce((n, d) => n + d.seconds, 0) / 60);
    const pathBlock = b.path
      ? `<div class="cd-sub"><b>Batch ${b.path.batch}</b> · ${esc(b.path.step || '')}</div><div class="cd-bar"><span style="width:${b.path.percent}%"></span></div><div class="cd-sub">${b.path.wordsDone} of ${b.path.size} words mastered in this batch · ${b.path.batchesDone} batch${b.path.batchesDone === 1 ? '' : 'es'} finished${b.path.weak ? ` · ${b.path.weak} missed word${b.path.weak === 1 ? '' : 's'} coming back` : ''}${b.path.at ? ' · last on path ' + dateText(b.path.at) : ''}</div>`
      : '<p class="cd-sub">Has not started the guided path yet.</p>';
    const trouble = b.trouble.length
      ? `<ul class="cd-words">${b.trouble.slice(0, 12).map(t => `<li><span class="cd-he" dir="rtl" lang="he">${esc(t.front)}</span><span class="cd-en">${esc(t.english)}</span><span class="cd-n">missed ${t.misses}× of ${t.tries} (${t.rate}%)</span></li>`).join('')}</ul>`
      : '<p class="cd-sub">No trouble words yet. Words missed 2 or more times show here.</p>';
    const cards = learned(s);
    box.classList.remove('hidden');
    box.innerHTML = `<div class="student-detail-head"><div><div class="eyebrow">Student details</div><h2>${esc(b.name)}</h2></div><button id="closeStudentCloud" class="ghost">Close</button></div>
      <div class="teacher-grid">${[['Learned', b.learned], ['Mastered', b.mastered], ['Almost mastered', b.almost], ['Not reviewed yet', b.fresh], ['Accuracy', b.accuracy == null ? '—' : b.accuracy + '%'], ["This week's time", b.weekKnown ? fmtSec(b.weekSeconds) : '—'], ['Last active', rel(b.lastActive, b.daysSince)]].map(([a, v]) => `<div class="tstat"><span>${a}</span><b>${v}</b></div>`).join('')}</div>
      <div class="cd-detail-grid">
        <div class="cd-card"><h3>🧭 Path progress</h3>${pathBlock}</div>
        <div class="cd-card"><h3>📈 Last 2 weeks</h3>${chartSVG(days)}<div class="cd-sub">Bars are active time per day; the number above a bar is answers. ${total14 || mins14 ? `${mins14} min and ${total14} answers in 14 days.` : 'No activity recorded yet. It fills in as the boy practises.'}</div></div>
        <div class="cd-card"><h3>⚠️ Trouble words</h3>${trouble}</div>
      </div>
      <details class="cd-sec" open><summary>🏆 Mastered <span class="cd-count">${cat.mastered.length}</span></summary>${wordList(cat.mastered, 'mastered')}</details>
      <details class="cd-sec" open><summary>🚀 Almost mastered <span class="cd-count">${cat.almost.length}</span></summary>${wordList(cat.almost, 'almost')}</details>
      <details class="cd-sec" open><summary>🌱 Not reviewed yet <span class="cd-count">${cat.fresh.length}</span></summary>${wordList(cat.fresh, 'fresh')}</details>
      <details class="cd-sec"><summary>Learning history and card gallery <span class="cd-count">${cards.length}</span></summary>
        <div>${cards.slice().sort((a, c) => c.learnedAt - a.learnedAt).map(c => { const i = itemFor(c.itemKey); return `<div class="history-row-cloud"><b dir="rtl">${esc(i && i.front || c.itemId)}</b><span>${esc(i && i.english || '')}</span><span>${esc(c.itemType)}</span><span>${dateLabel(c.learnedAt)}</span><span>${reviewCountText(c)}</span></div>`; }).join('') || '<p>No learned cards yet.</p>'}</div>
        <div class="teacher-gallery">${cards.map(cardHTML).join('')}</div></details>`;
    $('closeStudentCloud').onclick = () => { openId = null; box.classList.add('hidden'); };
    if (!quiet) box.scrollIntoView({ behavior: 'smooth' });
  }

  /* ---------- wiring ---------- */
  document.addEventListener('click', e => {
    const th = e.target.closest && e.target.closest('.cd-table th[data-sort]');
    if (th) { const k = th.dataset.sort; if (k === sortKey) sortDir = -sortDir; else { sortKey = k; sortDir = k === 'name' ? 1 : -1; } $('classTable').innerHTML = classPicker() + tableHTML(cache); return; }
    const o = e.target.closest && e.target.closest('[data-open]');
    if (o && ($('tab-dashboard') || document).contains(o)) openBoy(o.dataset.open);
  });

  document.addEventListener('change', e => { if (e.target && e.target.id === 'cdClass') { clsFilter = e.target.value; renderClass(); } });
  renderDashboard = function classRenderDashboard() { try { renderClass(); loadRoster(); } catch (err) { console.error('Class view failed', err); } };
  openStudent = function classOpenStudent(id) { openBoy(id); };
  window.B3ClassView = { render: renderClass, open: openBoy, metrics: () => cache };
  if (typeof state !== 'undefined' && state && state.students && Object.keys(state.students).length) renderClass(); else setTimeout(loadRoster, 1500);
})();
