/* Shorashim teacher page: the class view (Class tab).
   - A filter at the top: Today (default), This week, All time, plus the class picker. Everything on the page follows it.
   - "Right now": which boys are in Shorashim at this moment, and in which activity.
   - Class totals for the period: how many boys practised, activities done, words mastered, time, accuracy.
   - Sortable class table, one row per boy: which activities, words practised, words newly mastered, time, accuracy, last active.
   - Click a boy: his words (Mastered / Almost / Not practised), trouble words, path progress and a 2 week chart.
   Test and demo accounts are hidden from the list and the totals.
   All numbers come from class-metrics-core.js, which uses the same rules as the student page.
   Loaded after teacher.js, teacher-mastery.js and teacher-path.js (uses their globals: state, itemFor, esc, $, dateLabel, cardHTML). */
(function () {
  'use strict';
  const C = window.ShorashimClass, M = window.ShorashimMastery;
  if (!C || !M) return;

  const ACT = C.ACTIVITY_LABELS;
  const NOW_LABEL = { home: 'On the home screen', learn: 'Learning new words', review: 'Flashcard review', practice: 'Choosing an activity', games: 'Choosing a game' };
  const nowLabel = a => NOW_LABEL[a] || ACT[a] || 'In Shorashim';
  let period = 'today', sortKey = 'name', sortDir = 1, openId = null, cache = [], roster = null, rosterAt = 0, loading = false, classes = [], clsFilter = '', hiddenTest = 0;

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
  .cd-filter{display:flex;flex-wrap:wrap;align-items:center;gap:10px 18px;margin:0 0 14px;padding:10px 14px;background:#fff;border:2px solid #c7d2fe;border-radius:16px}
  .cd-seg{display:inline-flex;border:2px solid #4f46e5;border-radius:12px;overflow:hidden}
  .cd-seg button{border:0;background:#fff;color:#4338ca;font-weight:800;padding:8px 16px;cursor:pointer;font-size:.95rem}
  .cd-seg button+button{border-left:2px solid #4f46e5}.cd-seg button.on{background:#4f46e5;color:#fff}
  .cd-filter label{font-weight:800;color:#475569;font-size:.9rem}
  .cd-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:14px;margin:0 0 16px}
  .cd-card{background:#fff;border:2px solid #e2e8f0;border-radius:16px;padding:14px 16px}
  .cd-card h3{margin:0 0 8px;font-size:.95rem;color:#475569;text-transform:uppercase;letter-spacing:.04em}
  .cd-big{font-size:2.6rem;font-weight:900;line-height:1;color:#4f46e5}.cd-sub{color:#64748b;font-size:.88rem;margin-top:6px}
  .cd-now{margin:0;padding:0;list-style:none}.cd-now li{display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid #f1f5f9}
  .cd-dot{width:10px;height:10px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 3px #dcfce7;flex:none}
  .cd-now b{min-width:6em}.cd-now span.act{color:#334155;font-weight:700}
  .cd-hard{margin:0;padding:0;list-style:none;counter-reset:h}.cd-hard li{display:flex;align-items:baseline;gap:8px;padding:4px 0;border-bottom:1px solid #f1f5f9;counter-increment:h}
  .cd-hard li:before{content:counter(h);width:1.4em;color:#94a3b8;font-weight:800;font-size:.8rem}
  .cd-he{font-size:1.25rem;font-weight:900;min-width:4.5em}.cd-en{flex:1;color:#334155}.cd-n{color:#b45309;font-weight:800;font-size:.85rem;white-space:nowrap}
  .cd-chips{display:flex;flex-wrap:wrap;gap:8px}.cd-chip{background:#fee2e2;color:#991b1b;border:1px solid #fecaca;border-radius:999px;padding:5px 12px;font-weight:800;font-size:.9rem;cursor:pointer}
  .cd-ok{color:#166534;font-weight:800}
  .cd-rule{background:#eef2ff;border:2px solid #c7d2fe;border-radius:14px;padding:10px 14px;margin:0 0 14px;color:#312e81;font-size:.93rem}
  .cd-table{width:100%;border-collapse:collapse;font-size:.95rem}
  .cd-table th{position:sticky;top:0;background:#f8fafc;text-align:center;font-size:.72rem;text-transform:uppercase;letter-spacing:.04em;padding:9px 8px;border-bottom:2px solid #e2e8f0;cursor:pointer;white-space:nowrap;user-select:none}
  .cd-table th:first-child,.cd-table td:first-child{text-align:left}
  .cd-table th:hover{background:#eef2ff}.cd-table th .ar{color:#4f46e5;margin-left:3px}
  .cd-table td{text-align:center;padding:10px 8px;border-bottom:1px solid #eef0f4;vertical-align:middle}
  .cd-table td.cd-acts{text-align:left;min-width:220px;white-space:normal}
  .cd-table tbody tr{cursor:pointer}.cd-table tbody tr:hover{background:#f5f7ff}
  .cd-table tr.cd-idle td{background:#fafafa}.cd-table tr.cd-idle .cd-name{color:#64748b}
  .cd-name{font-weight:900;white-space:nowrap}.cd-late{color:#b91c1c;font-weight:800}.cd-dim{color:#94a3b8}
  .cd-trouble{color:#b45309;font-weight:800}.cd-mast{color:#15803d;font-weight:900}
  .cd-acc{font-weight:800}.cd-acc.hi{color:#15803d}.cd-acc.mid{color:#b45309}.cd-acc.lo{color:#b91c1c}
  .cd-act{display:inline-block;margin:2px 3px 2px 0;padding:2px 8px;border-radius:999px;background:#e0e7ff;color:#3730a3;font-size:.78rem;font-weight:800;white-space:nowrap}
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
  const clock = ts => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const lastText = (ts, since) => !ts ? 'Never' : since === 0 ? 'Today ' + clock(ts) : rel(ts, since);
  const dur = sec => { sec = Math.round(sec || 0); return !sec ? '0m' : sec < 60 ? sec + 's' : fmtSec(sec); };
  const dateText = ts => {
    if (!ts) return '';
    const d = new Date(ts), n = new Date();
    if (d.toDateString() === n.toDateString()) return 'today';
    if (d.toDateString() === new Date(n.getTime() - 86400000).toDateString()) return 'yesterday';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };
  const PERIOD_NAME = { today: 'today', week: 'this week', all: 'in total' };

  /* ---------- the filter ---------- */
  function filterHTML() {
    const picker = classes.length < 2 ? '' : `<label>Class <select id="cdClass"><option value="">All my classes</option>${classes.map(c => `<option value="${esc(c.id)}"${c.id === clsFilter ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>`;
    return `<div class="cd-filter"><div class="cd-seg" role="group" aria-label="Time period">${C.PERIODS.map(([k, label]) => `<button type="button" data-period="${k}" class="${k === period ? 'on' : ''}" aria-pressed="${k === period}">${label}</button>`).join('')}</div>${picker}</div>`;
  }

  /* ---------- "Right now" ---------- */
  function rightNowHTML() {
    const here = C.whoIsHere(cache, Date.now());
    const list = here.length
      ? `<ul class="cd-now">${here.map(h => `<li data-open="${esc(h.id)}"><span class="cd-dot"></span><b>${esc(h.name)}</b><span class="act">${esc(nowLabel(h.act))}</span></li>`).join('')}</ul>`
      : '<p class="cd-sub">No boys are in Shorashim right now.</p>';
    return `<div class="cd-card" id="cdNow"><h3>🟢 Right now · ${here.length} in Shorashim</h3>${list}</div>`;
  }
  function refreshNow() { const el = $('cdNow'); if (!el || !cache.length) return; const t = document.createElement('div'); t.innerHTML = rightNowHTML(); el.replaceWith(t.firstElementChild); }

  /* ---------- the class totals ---------- */
  function totalsHTML(t, reviewDone) {
    const name = PERIOD_NAME[period];
    const cards = [
      ['Boys who practised', `${t.practised}<small> of ${t.boys}</small>`, period === 'all' ? 'ever' : name],
      ['Activities done', t.activities, name],
      [period === 'all' ? 'Words mastered' : 'Words newly mastered', t.mastered, period === 'all' ? 'in total' : name],
      ['Time practising', dur(t.seconds), name],
      ['Accuracy', t.accuracy == null ? '—' : t.accuracy + '%', t.accuracy == null ? 'fills in as the boys answer' : name]
    ];
    if (period === 'today') cards.push(['Review complete today', `${reviewDone.done}<small> of ${reviewDone.of}</small>`, 'every word reviewed or practised, in any of the 7 activities']);
    return cards.map(([a, b, sub]) => `<div class="tstat"><span>${a}</span><b>${b}</b><span class="cd-sub" style="text-transform:none;letter-spacing:0">${esc(sub)}</span></div>`).join('');
  }

  function summaryHTML(rows, sum) {
    const quiet = rows.filter(r => !r.period.active);
    const nudge = quiet.length
      ? `<div class="cd-chips">${quiet.map(r => `<button type="button" class="cd-chip" data-open="${esc(r.id)}">${esc(r.name)}${r.lastActive ? ' · last ' + (r.daysSince === 0 ? 'today' : r.daysSince + 'd ago') : ' · never'}</button>`).join('')}</div>`
      : `<div class="cd-ok">✅ Every boy practised ${PERIOD_NAME[period] === 'in total' ? 'at some point' : PERIOD_NAME[period]}</div>`;
    const hard = sum.hardest.length
      ? `<details class="cd-sec" style="margin-top:6px"><summary>🔥 10 hardest words (all recorded answers)</summary><ol class="cd-hard">${sum.hardest.map(x => `<li><span class="cd-he" dir="rtl" lang="he">${esc(x.front)}</span><span class="cd-en">${esc(x.english)}</span><span class="cd-n">missed ${x.misses}× · ${x.boys} boy${x.boys === 1 ? '' : 's'}</span></li>`).join('')}</ol></details>`
      : '';
    return `<div class="cd-summary">${rightNowHTML()}<div class="cd-card"><h3>💤 Did not practise ${PERIOD_NAME[period]}</h3>${nudge}</div></div>${hard}`;
  }

  /* ---------- the class table ---------- */
  const COLS = [
    ['name', 'Boy', r => (r.name || '').toLowerCase()],
    ['acts', 'Activities done', r => r.period.activityTotal],
    ['words', 'Words practised', r => r.period.words],
    ['mastered', 'Words mastered', r => r.period.newlyMastered],
    ['time', 'Time', r => r.period.seconds],
    ['accuracy', 'Accuracy', r => r.period.accuracy == null ? -1 : r.period.accuracy],
    ['last', 'Last active', r => r.lastActive || 0]
  ];

  const actChips = m => {
    const ids = Object.keys(m.activities).filter(id => m.activities[id] > 0).sort((a, b) => m.activities[b] - m.activities[a]);
    return ids.length ? ids.map(id => `<span class="cd-act" title="${esc(ACT[id] || id)}: ${m.activities[id]} right answers or finishes">${esc(ACT[id] || id)} ×${m.activities[id]}</span>`).join('') : '<span class="cd-dim">—</span>';
  };

  function rowHTML(r) {
    const m = r.period;
    const acc = m.accuracy == null ? '<span class="cd-dim" title="Shows once the boy has answered questions">—</span>' : `<span class="cd-acc ${m.accuracy >= 85 ? 'hi' : m.accuracy >= 65 ? 'mid' : 'lo'}" title="${m.right} right of ${m.answers} answers">${m.accuracy}%</span>`;
    return `<tr class="cd-row${m.active ? '' : ' cd-idle'}" data-open="${esc(r.id)}">
      <td class="cd-name">${esc(r.name)}</td><td class="cd-acts">${actChips(m)}</td>
      <td>${m.words || '<span class="cd-dim">0</span>'}</td><td class="${m.newlyMastered ? 'cd-mast' : ''}">${m.newlyMastered || '<span class="cd-dim">0</span>'}</td>
      <td>${m.seconds ? dur(m.seconds) : '<span class="cd-dim">0m</span>'}</td><td>${acc}</td>
      <td class="${r.inactive ? 'cd-late' : ''}">${lastText(r.lastActive, r.daysSince)}</td></tr>`;
  }

  function tableHTML(rows) {
    const col = COLS.find(c => c[0] === sortKey) || COLS[0];
    const sorted = rows.slice().sort((a, b) => { const x = col[2](a), y = col[2](b); return (x < y ? -1 : x > y ? 1 : (a.name || '').localeCompare(b.name || '')) * sortDir; });
    const masteredLabel = period === 'all' ? 'Words mastered' : 'Newly mastered';
    return `<div style="overflow:auto"><table class="cd-table"><thead><tr>${COLS.map(([k, label]) => `<th data-sort="${k}">${k === 'mastered' ? masteredLabel : label}${k === sortKey ? `<span class="ar">${sortDir > 0 ? '▲' : '▼'}</span>` : ''}</th>`).join('')}</tr></thead>
      <tbody>${sorted.map(rowHTML).join('') || '<tr><td colspan="7" class="cd-dim">No students yet.</td></tr>'}</tbody></table></div>
      <p class="cd-note">Everything above is for <b>${PERIOD_NAME[period]}</b>. Activity counts are right answers, finished traces and matched pairs. Accuracy, time and activities are counted from the moment the boys' pages started keeping them, so they fill in as the boys practise. A grey row means no practice ${PERIOD_NAME[period]}.${hiddenTest ? ` ${hiddenTest} test/demo account${hiddenTest === 1 ? ' is' : 's are'} hidden from this page.` : ''}</p>`;
  }

  /* ---------- the whole page ---------- */
  function renderClass() {
    const now = Date.now(), all = source(), inClass = clsFilter ? new Set(((classes.find(c => c.id === clsFilter) || {}).studentIds) || []) : null;
    const entries = Object.entries(all).filter(([id]) => !inClass || inClass.has(id));
    const real = entries.filter(([id, s]) => !C.isTestAccount(id, s));
    hiddenTest = entries.length - real.length;
    cache = real.map(([id, s]) => { const b = C.boyMetrics(id, s, itemFor, now); b.period = C.periodMetrics(s, b.groups, period, now); b.review = C.reviewToday(s, b.groups, now); return b; });
    const sum = C.classSummary(cache, now), tot = C.periodTotals(cache);
    let bar = $('cdFilter');
    if (!bar) { bar = document.createElement('div'); bar.id = 'cdFilter'; const tab = $('tab-dashboard'); tab.insertBefore(bar, tab.firstChild); }
    bar.innerHTML = filterHTML();
    $('teacherStats').innerHTML = totalsHTML(tot, { done: cache.filter(b => b.review.complete).length, of: cache.length });
    $('classSummary').innerHTML = summaryHTML(cache, sum);
    $('classTable').innerHTML = `<div class="cd-rule">🎯 <b>Mastery rule:</b> a word counts as mastered once the boy has gotten it right in <b>${M.MASTERY_NEEDED} different activities</b> (any ${M.MASTERY_NEEDED} of Matching, Multiple Choice, Tracing, Match, Target Shoot, Whack-a-Word, Word Race). Doing the same activity again does not add to it.</div>` + tableHTML(cache);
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
      const when = kind === 'fresh' ? (r.p.learnedAt ? 'learned ' + dateText(r.p.learnedAt) : '') : (r.p.last ? 'practised ' + dateText(r.p.last) : '');
      const bar = kind === 'almost' ? `<span class="cd-mini" title="${r.p.done} of ${r.p.total} different activities"><span style="width:${Math.round(r.p.done / r.p.total * 100)}%"></span></span><span class="cd-when">${r.p.done} of ${r.p.total} activities · done: ${esc(r.p.doneIds.map(id => ACT[id] || id).join(', '))}</span>` : '';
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
      <div class="teacher-grid">${[['Words mastered', b.mastered], ['Almost mastered', b.almost], ['Not practised yet', b.fresh], ['Accuracy (2 weeks)', b.accuracy == null ? '—' : b.accuracy + '%'], ["This week's time", b.weekKnown ? dur(b.weekSeconds) : '—'], ['Last active', lastText(b.lastActive, b.daysSince)]].map(([a, v]) => `<div class="tstat"><span>${a}</span><b>${v}</b></div>`).join('')}</div>
      <div class="cd-detail-grid">
        <div class="cd-card"><h3>🧭 Path progress</h3>${pathBlock}</div>
        <div class="cd-card"><h3>📈 Last 2 weeks</h3>${chartSVG(days)}<div class="cd-sub">Bars are active time per day; the number above a bar is answers. ${total14 || mins14 ? `${mins14} min and ${total14} answers in 14 days.` : 'No activity recorded yet. It fills in as the boy practises.'}</div></div>
        <div class="cd-card"><h3>⚠️ Trouble words</h3>${trouble}</div>
      </div>
      <details class="cd-sec" open><summary>🏆 Mastered <span class="cd-count">${cat.mastered.length}</span></summary>${wordList(cat.mastered, 'mastered')}</details>
      <details class="cd-sec" open><summary>🚀 Almost mastered <span class="cd-count">${cat.almost.length}</span></summary>${wordList(cat.almost, 'almost')}</details>
      <details class="cd-sec" open><summary>🌱 Not practised yet <span class="cd-count">${cat.fresh.length}</span></summary>${wordList(cat.fresh, 'fresh')}</details>
      <details class="cd-sec"><summary>Learning history and card gallery <span class="cd-count">${cards.length}</span></summary>
        <div>${cards.slice().sort((a, c) => c.learnedAt - a.learnedAt).map(c => { const i = itemFor(c.itemKey); return `<div class="history-row-cloud"><b dir="rtl">${esc(i && i.front || c.itemId)}</b><span>${esc(i && i.english || '')}</span><span>${esc(c.itemType)}</span><span>${dateLabel(c.learnedAt)}</span><span>${reviewCountText(c)}</span></div>`; }).join('') || '<p>No learned cards yet.</p>'}</div>
        <div class="teacher-gallery">${cards.map(cardHTML).join('')}</div></details>`;
    $('closeStudentCloud').onclick = () => { openId = null; box.classList.add('hidden'); };
    if (!quiet) box.scrollIntoView({ behavior: 'smooth' });
  }

  /* ---------- wiring ---------- */
  document.addEventListener('click', e => {
    const pb = e.target.closest && e.target.closest('#cdFilter [data-period]');
    if (pb) { period = pb.dataset.period; renderClass(); return; }
    const th = e.target.closest && e.target.closest('.cd-table th[data-sort]');
    if (th) { const k = th.dataset.sort; if (k === sortKey) sortDir = -sortDir; else { sortKey = k; sortDir = k === 'name' ? 1 : -1; } renderClass(); return; }
    const o = e.target.closest && e.target.closest('[data-open]');
    if (o && ($('tab-dashboard') || document).contains(o)) openBoy(o.dataset.open);
  });

  document.addEventListener('change', e => { if (e.target && e.target.id === 'cdClass') { clsFilter = e.target.value; renderClass(); } });
  renderDashboard = function classRenderDashboard() { try { renderClass(); loadRoster(); } catch (err) { console.error('Class view failed', err); } };
  openStudent = function classOpenStudent(id) { openBoy(id); };
  // The "Right now" list ages out on its own, even when no new data arrives.
  setInterval(() => { try { refreshNow(); } catch (e) { /* page not ready */ } }, 20000);
  window.B3ClassView = { render: renderClass, open: openBoy, metrics: () => cache, setPeriod: p => { period = p; renderClass(); } };
  if (typeof state !== 'undefined' && state && state.students && Object.keys(state.students).length) renderClass(); else setTimeout(loadRoster, 1500);
})();
