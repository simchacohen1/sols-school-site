/* Yiddish teacher page: which boy knows which word (issue 1578). One row a boy, one column a word, both stories.
   It only draws what teacher.js already loaded with teacherLoad; it never reads or saves anything itself.
   Learned = 2 credits, Practicing = a saved record with fewer, Not started = open for him but no record yet. A step his teacher has
   not opened, or a word that is not in the lesson, is shown apart and never counted as missing.
   Pure functions plus the drawing; tests: tests/yiddish-word-chart.test.cjs. */
(function (root) {
  'use strict';
  const LABEL = {learned: 'Learned', practicing: 'Practicing', none: 'Not started', closed: 'Not opened yet', off: 'Not in the lesson', unknown: 'No information'};
  const ICON = {learned: '✓', practicing: '◐', none: '○', closed: '🔒', off: '–', unknown: '?'};
  const parts = s => Math.max(1, Math.ceil((s.words || []).length / 4));

  // The words of both stories in lesson order, each once: {id, yi, en, story, step (from 1, or null when not in the lesson)}.
  function plan(words1, words2, config, config2) {
    const out = [];
    [[1, words1, config], [2, words2, config2]].forEach(([story, words, cfg]) => {
      if (!cfg) return;
      const step = {}; let before = 0;
      for (const s of cfg.sections || []) { (s.words || []).forEach((id, i) => { if (!(id in step)) step[id] = before + Math.floor(i / 4) + 1; }); before += parts(s); }
      const list = words.map(w => ({id: w.id, yi: w.yiNikud || w.yi, plain: w.yi, en: w.en, story, step: step[w.id] || null}));
      out.push(...list.sort((a, b) => (a.step || 999) - (b.step || 999)));
    });
    return out;
  }
  // How many steps of a story are open for a class.
  function openSteps(cfg, classId) {
    const n = cfg && cfg.unlockedSteps && cfg.unlockedSteps[classId];
    if (Number.isInteger(n)) return n;
    return ((cfg && cfg.sections) || []).slice(0, Number(cfg && cfg.unlocked && cfg.unlocked[classId]) || 0).reduce((k, s) => k + parts(s), 0);
  }
  // A Story 1 word practiced again in Story 2 is one word: the better of his two records counts, as on the boy's own page.
  function record(word, boy) {
    const a = boy.one && boy.one[word.id], b = boy.two && boy.two[word.id];
    if (!a || !b) return a || b || null;
    return (Number(b.credits) || 0) > (Number(a.credits) || 0) ? b : a;
  }
  function status(word, boy) {
    const r = record(word, boy);
    if (r) return Number(r.credits) >= 2 ? 'learned' : 'practicing';
    if (!boy.one) return 'unknown';
    if (!word.step) return 'off';
    return word.step <= boy.open[word.story] ? 'none' : 'closed';
  }
  // Can he use the open steps of Story 2? The server says teacherOnly when the teacher's open steps alone decide (issue 1580). A server
  // without it still asks for a finished Story 1 round with every word, so an open step is then not open for him.
  function story2Steps(data, v, one) {
    const ids = ((data.config && data.config.sections) || []).flatMap(s => s.words || []);
    return data.teacherOnly === true || (ids.length && ids.every(id => Number(one && one[id] && one[id].rounds) >= 1)) ? openSteps(data.config2, v.classId) : 0;
  }
  // Every boy of the class, also one with no records. students[id] missing = his progress did not arrive.
  function boys(data) {
    return Object.entries(data.roster || {}).filter(([, v]) => v && v.classId && (!data.track || data.track === 'all' || data.track === v.classId))
      .map(([id, v]) => ({id, name: v.name || id, classId: v.classId, lastActive: Math.max(Number(data.students?.[id]?.lastActive) || 0, Number(data.students2?.[id]?.lastActive) || 0),
        one: data.students && data.students[id] ? data.students[id].words || {} : null, two: data.students2?.[id]?.words || {},
        open: {1: openSteps(data.config, v.classId), 2: story2Steps(data, v, data.students?.[id]?.words)}}))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  // Counts over the boys (or words) it applies to: open for him, or already practiced.
  function tally(list) {
    const c = {learned: 0, practicing: 0, none: 0, closed: 0, off: 0, unknown: 0};
    list.forEach(s => { c[s]++; });
    const total = c.learned + c.practicing + c.none;
    return {...c, total, percent: total ? Math.round(c.learned / total * 100) : null};
  }
  const bare = s => String(s).toLowerCase().replace(/[\u0591-\u05C7]/g, '');
  // What the filters leave: the words, the boys. A search finds a word, its meaning or a boy.
  function filtered(words, people, f) {
    const q = bare(f.search || '').trim();
    let w = words.filter(x => (f.story === 'all' || x.story === Number(f.story)) && (f.step === 'all' || x.step === Number(f.step)));
    let b = people;
    if (q) {
      const hitW = w.filter(x => bare(x.yi).includes(q) || bare(x.plain).includes(q) || bare(x.en).includes(q)), hitB = b.filter(x => bare(x.name).includes(q));
      if (hitW.length || !hitB.length) w = hitW; if (hitB.length) b = hitB;
    }
    if (f.show !== 'all') { w = w.filter(x => b.some(y => status(x, y) === f.show)); b = b.filter(y => w.some(x => status(x, y) === f.show)); }
    return {words: w, boys: b};
  }
  const api = {plan, openSteps, story2Steps, record, status, boys, tally, filtered, LABEL};
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.YiddishWordChart = api;
  if (typeof document === 'undefined') return;

  /* ---------- drawing ---------- */
  const f = {story: '1', step: 'all', show: 'all', search: ''};
  let data = null, words = [], people = [], view = null, scroll = [0, 0], from = null;   // view: null = the chart, or {word, boy}
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls, attrs) => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, v)); return n; };
  const badge = s => el('span', ICON[s] + ' ' + LABEL[s], 'wc-badge wc-' + s);
  const yi = (w, tag) => el(tag || 'span', w.yi, 'wc-yi', {lang: 'yi', dir: 'rtl'});
  const where = w => 'Story ' + w.story + (w.step ? ', step ' + w.step : ', not in the lesson');
  const share = t => t.total ? t.learned + '/' + t.total : '–';

  function chart(box) {
    const got = filtered(words, people, f), t = el('table', '', 'wc-table'), head = el('thead'), steps = el('tr'), names = el('tr'), sums = el('tr'), body = el('tbody');
    if (!got.words.length || !got.boys.length) { box.append(el('p', people.length ? 'Nothing matches these filters.' : 'This class has no boys yet.', 'wc-empty')); return; }
    steps.append(el('th', '', 'wc-name')); names.append(el('th', 'Boy', 'wc-name', {scope: 'col'})); sums.append(el('th', 'Boys who learned it', 'wc-name', {scope: 'row'}));
    const all = el('th', 'Learned', 'wc-sum', {scope: 'col'}); steps.append(el('th', '', 'wc-sum')); names.append(all); sums.append(el('td', '', 'wc-sum'));
    let last = null, group = null;
    got.words.forEach(w => {
      const key = w.story + ':' + w.step;
      if (key !== last) { group = el('th', (f.story === 'all' ? 'S' + w.story + ' · ' : '') + (w.step ? 'Step ' + w.step : 'Other'), 'wc-step', {colspan: 0, scope: 'colgroup', title: where(w)}); steps.append(group); }
      group.colSpan = Number(group.dataset.n = Number(group.dataset.n || 0) + 1);
      const th = el('th', '', 'wc-word' + (key !== last ? ' wc-first' : ''), {scope: 'col'}), b = el('button', '', '', {type: 'button', 'data-word': w.id, title: w.en, 'aria-label': w.yi + ', ' + w.en + ': see who knows it'});
      b.append(yi(w)); th.append(b); names.append(th);
      const s = tally(got.boys.map(x => status(w, x))); sums.append(el('td', share(s), key !== last ? 'wc-first' : '', {title: s.total ? s.percent + '% of ' + s.total + ' boys' : 'Not open for anyone yet'}));
      last = key;
    });
    got.boys.forEach(x => {
      const tr = el('tr'), th = el('th', '', 'wc-name', {scope: 'row'}); th.append(el('button', x.name, '', {type: 'button', 'data-boy': x.id})); tr.append(th);
      const mine = got.words.map(w => status(w, x)), s = tally(mine); tr.append(el('td', share(s), 'wc-sum', {title: s.total ? s.percent + '% of ' + s.total + ' words' : 'Nothing open yet'}));
      got.words.forEach((w, i) => {
        const td = el('td', '', (i && got.words[i - 1].step === w.step && got.words[i - 1].story === w.story ? '' : 'wc-first') + (f.show !== 'all' && mine[i] !== f.show ? ' wc-dim' : ''));
        td.append(el('button', ICON[mine[i]], 'wc-cell wc-' + mine[i], {type: 'button', 'data-boy': x.id, 'data-word': w.id, 'aria-label': x.name + ', ' + w.yi + ' (' + w.en + '): ' + LABEL[mine[i]], title: x.name + ' · ' + w.en + ' · ' + LABEL[mine[i]]}));
        tr.append(td);
      });
      body.append(tr);
    });
    head.append(steps, names, sums); t.append(head, body);
    const wrap = el('div', '', 'wc-scroll', {tabindex: '0', role: 'region', 'aria-label': 'Which boy knows which word'}); wrap.append(t); box.append(wrap);
    wrap.scrollLeft = scroll[0]; wrap.scrollTop = scroll[1]; wrap.onscroll = () => { scroll = [wrap.scrollLeft, wrap.scrollTop]; };
  }
  function opened(box) {
    const w = words.find(x => x.id === view.word), b = people.find(x => x.id === view.boy), back = el('button', '← Back to the chart', 'wc-back', {type: 'button'});
    back.onclick = () => { view = null; draw(); const q = from && [...$('wordChart').querySelectorAll('button')].find(x => (x.dataset.word || '') === from[0] && (x.dataset.boy || '') === from[1]); if (q) q.focus({preventScroll: true}); };
    box.append(back);
    const title = el('h3'); box.append(title);
    if (w && b) {
      title.append(b.name + ' · ', yi(w), ' · ' + w.en); const s = status(w, b), line = el('p'); line.append(badge(s), ' ' + where(w)); box.append(line);
      [[1, b.one && b.one[w.id]], [2, b.two[w.id]]].filter(([, r]) => r).forEach(([n, r]) => box.append(el('p', 'Practiced in Story ' + n + ': right on the first try ' + (Number(r.credits) || 0) + ' of the 2 times needed · ' + (Number(r.rounds) || 0) + ' finished round' + (Number(r.rounds) === 1 ? '' : 's') + (Number(r.lastSeen) > 0 ? ' · last on ' + new Date(Number(r.lastSeen)).toLocaleDateString() : ''))));
      if (!record(w, b)) box.append(el('p', {none: 'The step is open. He has not finished a round with this word yet.', closed: 'This step is not open for him yet.', off: 'This word is not in the lesson now.', unknown: 'His progress could not be loaded.'}[s]));
    } else if (w) {
      title.append(yi(w), ' · ' + w.en); const s = tally(people.map(x => status(w, x)));
      box.append(el('p', where(w) + ' · ' + (s.total ? s.learned + ' of ' + s.total + ' boys learned it (' + s.percent + '%)' : 'not open for anyone yet')));
      const cols = el('div', '', 'wc-cols');
      ['learned', 'practicing', 'none', 'closed', 'off', 'unknown'].forEach(k => { const list = people.filter(x => status(w, x) === k); if (!list.length) return; const c = el('div'); c.append(badge(k)); list.forEach(x => c.append(el('span', x.name, 'wc-item'))); cols.append(c); }); box.append(cols);
    } else {
      title.textContent = b.name; const s = tally(words.map(x => status(x, b)));
      box.append(el('p', s.learned + ' learned · ' + s.practicing + ' practicing · ' + s.none + ' not started' + (b.lastActive ? ' · last practiced ' + new Date(b.lastActive).toLocaleDateString() : '')));
      const cols = el('div', '', 'wc-cols');
      [1, 2].forEach(n => ['learned', 'practicing', 'none', 'closed', 'off', 'unknown'].forEach(k => { const list = words.filter(x => x.story === n && status(x, b) === k); if (!list.length) return; const c = el('div'); c.append(el('b', 'Story ' + n + ' '), badge(k), el('small', ' ' + list.length)); const p = el('p', '', 'wc-words'); list.forEach(x => { const i = el('span', '', 'wc-item', {title: where(x)}); i.append(yi(x), ' ' + x.en); p.append(i); }); c.append(p); cols.append(c); })); box.append(cols);
    }
  }
  function draw() {
    const box = $('wordChart'); if (!box) return;
    if (view && ((view.word && !words.some(w => w.id === view.word)) || (view.boy && !people.some(b => b.id === view.boy)))) view = null;   // another class, or no longer there
    $('wordFilters').hidden = !!view; $('wordLegend').hidden = !!view;
    box.replaceChildren(); if (!view) box.style.minHeight = ''; if (!data) return;
    if (view) opened(box); else chart(box);
  }
  function stepList() {
    const n = Math.max(0, ...words.filter(w => f.story === 'all' || w.story === Number(f.story)).map(w => w.step || 0)), sel = $('wcStep');
    sel.replaceChildren(el('option', 'All steps', '', {value: 'all'}), ...Array.from({length: n}, (_, i) => el('option', 'Step ' + (i + 1), '', {value: String(i + 1)})));
    if (f.step !== 'all' && Number(f.step) > n) f.step = 'all'; sel.value = f.step;
  }
  api.update = next => { data = next; words = plan(next.words1, next.words2, next.config, next.config2); people = boys(next); $('wcStory').querySelectorAll('[value="2"],[value="all"]').forEach(o => { o.disabled = !next.config2; }); stepList(); draw(); };
  api.clear = () => { data = null; words = []; people = []; view = null; scroll = [0, 0]; draw(); };
  $('wordLegend').append(...['learned', 'practicing', 'none', 'closed'].map(badge));
  const change = () => { scroll = [0, 0]; stepList(); draw(); };
  $('wcStory').onchange = e => { f.story = e.target.value; change(); };
  $('wcStep').onchange = e => { f.step = e.target.value; change(); };
  $('wcShow').onchange = e => { f.show = e.target.value; change(); };
  $('wcSearch').oninput = e => { f.search = e.target.value; change(); };
  $('wordChart').addEventListener('click', e => { const b = e.target.closest('button[data-word],button[data-boy]'); if (!b || view) return; from = [b.dataset.word || '', b.dataset.boy || '']; $('wordChart').style.minHeight = $('wordChart').offsetHeight + 'px';   // the page does not jump when the answer is shorter
    view = {word: b.dataset.word, boy: b.dataset.boy}; draw(); $('wordChart').querySelector('.wc-back').focus({preventScroll: true}); });
})(typeof window !== 'undefined' ? window : globalThis);
