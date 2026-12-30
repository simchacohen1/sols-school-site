/* "Who did it?" tab of the Posuk Practice teacher page: one grid, boys down the side, pesukim across.
   It also owns THE RULE for being behind, which the Class Report, Roster and "More" use too (no second copy of it anywhere):

     A boy is missing a pasuk when MORE THAN HALF of the class recorded it and he did not.
     How many days went by never matters, and a pasuk most of the class has not reached is not counted against anyone.

   READ ONLY: nothing here writes to the database. Everything the page already knows (students, grades, perek lengths) comes in
   through `page`, see the B3WhoDidIt.create call in teacher.html. */
(function(root){
  'use strict';

  /* ---------- The rule (plain functions, no page) ---------- */
  function isReached(recorded, total){ return total > 0 && recorded * 2 > total; }

  // The newest recording of every pasuk for one boy: { posukKey: submission }. Deleted ones do not count.
  function newestByPosuk(subs, keysOf){
    const out = {};
    Object.values(subs || {}).forEach(s => {
      if(!s || !s.id || s.status === 'deleted') return;
      keysOf(s).forEach(k => { if(!out[k] || (Number(s.submittedAt) || 0) > (Number(out[k].submittedAt) || 0)) out[k] = s; });
    });
    return out;
  }
  // students {id: name}, columns [{key}], cellOf(sid, column) -> a truthy cell when he recorded it.
  // Rows come back with the most missing on top, then A to Z.
  function tally(students, columns, cellOf){
    const ids = Object.keys(students || {}), cells = {}, recorded = {};
    ids.forEach(sid => { cells[sid] = {}; });
    columns.forEach(c => {
      recorded[c.key] = 0;
      ids.forEach(sid => { const cell = cellOf(sid, c); if(cell){ cells[sid][c.key] = cell; recorded[c.key]++; } });
    });
    const due = columns.filter(c => isReached(recorded[c.key], ids.length));
    const rows = ids.map(sid => ({ sid, name:String(students[sid] || sid), cells:cells[sid], missing:due.filter(c => !cells[sid][c.key]) }))
      .sort((a, b) => b.missing.length - a.missing.length || a.name.localeCompare(b.name));
    return { rows, recorded, total:ids.length, due:new Set(due.map(c => c.key)) };
  }
  // "41:3, 41:4 +2 more"
  function refsText(columns, max){
    const n = max || 6, shown = columns.slice(0, n).map(c => c.perek + ':' + c.posuk).join(', ');
    return shown + (columns.length > n ? ' +' + (columns.length - n) + ' more' : '');
  }
  /* One perek always fits across the screen. Longer ranges keep a comfortable square and scroll sideways in their own box. */
  // longest = the width the longest name needs: names are shown in full, unless a very long perek needs the room.
  function sizes(width, height, boys, columns, fit, headH, longest){
    const miss = 98, n = Math.max(1, columns), need = Math.max(90, Math.min(210, longest || 132));
    const share = name => Math.floor((width - name - miss - 2) / n);
    let name = fit && share(need) < 16 ? Math.min(need, 120) : need;
    const col = Math.max(fit ? 14 : 30, Math.min(46, share(name)));
    name = Math.max(name, Math.min(need, width - miss - columns * col - 2));   // pixels left over go to the names
    const total = name + miss + columns * col;
    const row = Math.max(19, Math.min(40, Math.floor((height - headH - (total > width ? 16 : 2)) / Math.max(1, boys))));
    return { name, miss, col, row, width:total };
  }

  /* ---------- This week's parsha (Hebcal, the same calendar the Chossid/Lamdan page uses) ---------- */
  const PARSHA_HE = {
    'בראשית':'Bereishis', 'נח':'Noach', 'לך לך':'Lech Lecha', 'וירא':'Vayeira', 'חיי שרה':'Chayei Sarah', 'תולדות':'Toldos', 'תולדת':'Toldos', 'ויצא':'Vayeitzei', 'וישלח':'Vayishlach',
    'וישב':'Vayeishev', 'מקץ':'Mikeitz', 'ויגש':'Vayigash', 'ויחי':'Vayechi', 'שמות':'Shemos', 'וארא':'Vaeira', 'בא':'Bo', 'בשלח':'Beshalach', 'יתרו':'Yisro', 'משפטים':'Mishpatim',
    'תרומה':'Terumah', 'תצוה':'Tetzaveh', 'כי תשא':'Ki Sisa', 'ויקהל':'Vayakhel', 'פקודי':'Pekudei', 'ויקרא':'Vayikra', 'צו':'Tzav', 'שמיני':'Shemini', 'תזריע':'Tazria', 'מצרע':'Metzora', 'מצורע':'Metzora',
    'אחרי מות':'Acharei Mos', 'קדשים':'Kedoshim', 'קדושים':'Kedoshim', 'אמר':'Emor', 'אמור':'Emor', 'בהר':'Behar', 'בחקתי':'Bechukosai', 'בחוקתי':'Bechukosai',
    'במדבר':'Bamidbar', 'נשא':'Naso', 'בהעלתך':'Behaaloscha', 'בהעלותך':'Behaaloscha', 'שלח':'Shelach', 'שלח לך':'Shelach', 'קרח':'Korach', 'קורח':'Korach', 'חקת':'Chukas', 'חוקת':'Chukas',
    'בלק':'Balak', 'פינחס':'Pinchas', 'פנחס':'Pinchas', 'מטות':'Matos', 'מסעי':'Masei', 'דברים':'Devarim', 'ואתחנן':'Vaeschanan', 'עקב':'Eikev', 'ראה':'Reeh', 'שפטים':'Shoftim', 'שופטים':'Shoftim',
    'כי תצא':'Ki Seitzei', 'כי תבוא':'Ki Savo', 'נצבים':'Nitzavim', 'ניצבים':'Nitzavim', 'וילך':'Vayeilech', 'האזינו':'Haazinu'
  };
  // A double parsha gives both names; a title we do not know gives [].
  function parshaNames(hebrew){
    const plain = String(hebrew || '').replace(/[֑-ֽֿ-ׇ]/g, '').replace(/^פרשת\s+/, '').trim();
    const names = plain.split(/\s*[-־–]\s*/).map(x => PARSHA_HE[x]);
    return names.length && names.every(Boolean) ? names : [];
  }
  function ymd(d){ return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  let weekAsked = null;
  // The parsha of the coming Shabbos (on a Yom Tov Shabbos: the next parsha after it).
  function thisParsha(){
    const today = new Date(), key = ymd(today);
    if(weekAsked && weekAsked.key === key) return weekAsked.promise;
    const promise = (async () => {
      const store = 'posukPractice_weekParsha';
      try{ const c = JSON.parse(localStorage.getItem(store) || 'null'); if(c && c.key === key && c.names.length) return c.names; }catch(_e){}
      const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 6000);
      try{
        const end = new Date(today); end.setDate(end.getDate() + 28);
        const r = await fetch('https://www.hebcal.com/hebcal?v=1&cfg=json&s=on&i=off&start=' + key + '&end=' + ymd(end), { signal:stop.signal });
        const item = ((await r.json()).items || []).find(i => i && i.category === 'parashat' && i.date >= key);
        const names = item ? parshaNames(item.hebrew) : [];
        if(names.length) try{ localStorage.setItem(store, JSON.stringify({ key, names })); }catch(_e){}
        return names;
      }catch(err){ console.warn('This week’s parsha could not be looked up', err); return []; }
      finally{ clearTimeout(timer); }
    })();
    weekAsked = { key, promise };
    promise.then(n => { if(!n.length) weekAsked = null; });   // ask again next time
    return promise;
  }

  /* ---------- The tab ----------
     page: { students() {id:name}, sefer(), setSefer(name), seferOfParsha(name), parshiyos() [{name, slug, perakim}], perakim() [n],
             perekRange(n) {min,max}, slugFor(perek, posuk), letters(n), esc(v), load() {subs}, keysOf(sub), isPending(sub),
             gradeOf(subOrReview), view() -> the Class Reports filters or null, olderKeys(inRange) -> [posukKey], older(sid, column) -> {review, audio}|null, setSource(audio, path, url), openBoy(sid), isShown() } */
  function create(page){
    const esc = page.esc, PLAY_WAIT_MS = 10000;
    const st = { range:null, sefer:'', subs:{}, newest:{}, columns:[], tally:null, pickedBoy:'', run:0 };
    // A principal who changes the class keeps the pesukim he chose, as long as they are in this sefer (teacher.html, principalView).
    const start = page.startRange ? page.startRange() : null, perekOk = n => page.perakim().includes(n);
    if(start && start.sefer === page.sefer() && ((start.mode === 'perek' && perekOk(start.perek)) || (start.mode === 'custom' && start.from && start.to && perekOk(start.from.perek) && perekOk(start.to.perek)) ||
      (start.mode === 'parsha' && Array.isArray(start.names) && start.names.length && start.names.every(n => page.seferOfParsha(n) === start.sefer)))){ const { sefer, ...range } = start; st.range = range; st.sefer = sefer; }
    let host = null, playing = null;   // playing: { sid, key, audio }

    /* ----- which pesukim ----- */
    const view = () => (page.view && page.view()) || null;   // Class Reports' shared filters (shared/report-view.js), or null
    // The boys to show. The rule above always counts the WHOLE class; the filters only leave rows out.
    const shownRows = () => { const v = view(); return !v ? st.tally.rows : st.tally.rows.filter(r => v.keep(r.sid, r.name) && (!v.filters().problems || r.missing.length)); };
    const slugsOfSefer = () => new Set(page.parshiyos().map(p => p.slug));
    function latestPerek(){
      const mine = slugsOfSefer();
      let best = null, ts = -1;
      Object.values(st.newest).forEach(m => Object.entries(m).forEach(([k, s]) => {
        const p = k.split('_'), t = Number(s.submittedAt) || 0;
        if(mine.has(p[0]) && t > ts){ ts = t; best = Number(p[1]); }
      }));
      return best;
    }
    function anyoneRecorded(names){
      const slugs = new Set(names.map(n => n.replace(/\s+/g, '')));
      return Object.values(st.newest).some(m => Object.keys(m).some(k => slugs.has(k.split('_')[0])));
    }
    // Class Reports: a searched pasuk wins, then "this perek", then the dates. False = no such filter, start as usual.
    function rangeFromView(v){
      const f = v.filters(), key = JSON.stringify([f.time, f.from, f.to, f.item, page.sefer()]);
      if(st.viewKey === key && st.range && !st.range.wantParsha) return true;   // the same filters: keep what he picked here since
      const parsha = st.range && st.range.wantParsha, ref = v.ref();
      st.viewKey = key;
      if(parsha) return false;
      if(ref) st.range = ref.pasuk ? { mode:'custom', from:{ perek:ref.perek, posuk:ref.pasuk }, to:{ perek:ref.perek, posuk:ref.pasuk } } : { mode:'perek', perek:ref.perek };
      else if(f.perek) st.range = { mode:'perek', perek:latestPerek() || page.perakim()[0] };
      else if(v.hasRange()) st.range = { mode:'days' };
      else { st.range = null; return false; }
      st.sefer = page.sefer(); st.pickedBoy = '';
      return true;
    }
    // The pesukim anybody in the class recorded in the chosen days, in order.
    function columnsOfDays(){
      const v = view(), mine = slugsOfSefer(), out = {};
      const add = key => {   // "Vayigash_44_18", or a few pesukim recorded together: "Vayigash_44_18-20"
        const p = key.split('_'), perek = Number(p[1]), m = /^(\d+)(?:-(\d+))?$/.exec(p[2] || '');
        if(!mine.has(p[0]) || !perek || !m) return;
        for(let posuk = Number(m[1]); posuk <= Number(m[2] || m[1]); posuk++){ const k = p[0] + '_' + perek + '_' + posuk; out[k] = { key:k, slug:p[0], perek, posuk }; }
      };
      Object.keys(page.students()).forEach(sid => Object.values(st.subs[sid] || {}).forEach(s => { if(s && s.status !== 'deleted' && v.inRange(s.submittedAt)) page.keysOf(s).forEach(add); }));
      if(page.olderKeys) page.olderKeys(v.inRange).forEach(add);
      return Object.values(out).sort((a, b) => a.perek - b.perek || a.posuk - b.posuk);
    }
    async function chooseRange(){
      const v = view();
      if(v && rangeFromView(v)) return;
      if(st.range && st.sefer === page.sefer()) return;
      const wanted = !!(st.range && st.range.wantParsha);
      const names = (await thisParsha()).filter(n => page.seferOfParsha(n) === page.sefer());
      st.sefer = page.sefer(); st.pickedBoy = '';
      // When the class is not on this week's parsha (or another sefer is picked), start on the perek it recorded last.
      st.range = names.length && (wanted || anyoneRecorded(names)) ? { mode:'parsha', names } : { mode:'perek', perek:latestPerek() || page.perakim()[0] };
    }
    async function perekSize(perek){
      const r = await page.perekRange(perek), min = Number.isFinite(r.min) ? r.min : 1;
      let max = r.max;
      if(!Number.isFinite(max) || max < min){   // the perek length could not be looked up: at least every pasuk somebody recorded
        const mine = slugsOfSefer();
        max = min;
        Object.values(st.newest).forEach(m => Object.keys(m).forEach(k => { const p = k.split('_'); if(mine.has(p[0]) && Number(p[1]) === perek) max = Math.max(max, Number(p[2]) || 0); }));
      }
      return { min, max };
    }
    async function columnsFor(range){
      if(range.mode === 'days') return columnsOfDays();
      let perakim, keep = () => true;
      if(range.mode === 'perek') perakim = [range.perek];
      else if(range.mode === 'parsha'){
        const hits = page.parshiyos().filter(p => range.names.includes(p.name)), slugs = new Set(hits.map(p => p.slug));
        perakim = [...new Set([].concat(...hits.map(p => p.perakim)))];
        keep = c => slugs.has(c.slug);
      }else{
        const a = range.from, b = range.to;
        perakim = page.perakim().filter(n => n >= a.perek && n <= b.perek);
        keep = c => !(c.perek === a.perek && c.posuk < a.posuk) && !(c.perek === b.perek && c.posuk > b.posuk);
      }
      const out = [], size = await Promise.all(perakim.map(perekSize));
      perakim.forEach((perek, i) => {
        for(let posuk = size[i].min; posuk <= size[i].max; posuk++){
          const slug = page.slugFor(perek, posuk), c = { key:slug + '_' + perek + '_' + posuk, slug, perek, posuk };
          if(slug && keep(c)) out.push(c);
        }
      });
      return out;
    }
    function rangeLabel(){
      const r = st.range;
      if(!r) return '';
      if(r.mode === 'parsha') return r.names.join('–');
      if(r.mode === 'perek') return 'Perek ' + r.perek;
      if(r.mode === 'days') return view().text();
      return r.from.perek + ':' + r.from.posuk + ' – ' + r.to.perek + ':' + r.to.posuk;
    }

    /* ----- what each boy did ----- */
    function cellOf(sid, c){
      const s = (st.newest[sid] || {})[c.key];
      if(s) return { wait:page.isPending(s), redo:s.status === 'redo', grade:page.gradeOf(s), sub:s };
      const old = page.older(sid, c);   // practiced before recordings were sent for marking
      if(!old) return null;
      const rv = old.review;
      return { wait:!!rv && rv.status === 'pending', redo:!!rv && rv.status === 'redo', grade:rv ? page.gradeOf(rv) : null, audio:old.audio };
    }
    function soundOf(cell){
      const s = cell.sub, a = cell.audio;
      if(s && Array.isArray(s.partAudio)){ const parts = s.partAudio.filter(p => p && p.path).map(p => ({ path:p.path })); if(parts.length) return parts; }
      if(s && s.audioStoragePath) return [{ path:s.audioStoragePath }];
      return a && (a.path || a.url) ? [a] : [];
    }
    async function recount(){
      const run = ++st.run;
      await chooseRange();
      const columns = await columnsFor(st.range);
      if(run !== st.run) return false;   // he already picked something else
      st.columns = columns;
      st.tally = tally(page.students(), columns, cellOf);
      return true;
    }
    // Loads the recordings and counts. The other tabs call this too, then read missingOf().
    async function load(force){
      const data = await page.load(force);
      st.subs = data.subs || {}; st.newest = {};
      Object.keys(page.students()).forEach(sid => { st.newest[sid] = newestByPosuk(st.subs[sid], page.keysOf); });
      await recount();
      return data;
    }
    function missingOf(sid){ const r = st.tally && st.tally.rows.find(x => x.sid === sid); return r ? r.missing : []; }

    /* ----- drawing ----- */
    function options(list, value){ return list.map(n => '<option value="' + n + '"' + (n === value ? ' selected' : '') + '>' + n + '</option>').join(''); }
    async function barHtml(){
      const r = st.range, perakim = page.perakim(), on = m => ' aria-pressed="' + (r.mode === m) + '"';
      let custom = '';
      if(r.mode === 'custom'){
        const seq = x => Array.from({ length:x.max - x.min + 1 }, (_, i) => x.min + i), a = seq(await perekSize(r.from.perek)), b = seq(await perekSize(r.to.perek));
        custom = '<span class="wdi-custom">from <select data-c="fp" aria-label="From perek">' + options(perakim, r.from.perek) + '</select>:<select data-c="fv" aria-label="From pasuk">' + options(a, r.from.posuk) +
          '</select> to <select data-c="tp" aria-label="To perek">' + options(perakim, r.to.perek) + '</select>:<select data-c="tv" aria-label="To pasuk">' + options(b, r.to.posuk) + '</select></span>';
      }
      return '<h2>Who did it?</h2><span class="wdi-modes" role="group" aria-label="Which pesukim">' +
        '<button type="button" data-mode="parsha"' + on('parsha') + '>This parsha' + (r.mode === 'parsha' ? ' · ' + esc(rangeLabel()) : '') + '</button>' +
        '<label class="' + (r.mode === 'perek' ? 'on' : '') + '">Perek <select data-perek aria-label="Perek">' + (r.mode === 'perek' ? '' : '<option value="" selected>–</option>') + options(perakim, r.mode === 'perek' ? r.perek : null) + '</select></label>' +
        '<button type="button" data-mode="custom"' + on('custom') + '>Custom</button></span>' + custom +
        '<span class="wdi-sp"></span><button type="button" class="wdi-link" data-refresh title="Load the latest recordings">↻ Refresh</button>';
    }
    const gradeText = cell => typeof cell.grade === 'number' ? String(Math.round(cell.grade * 10) / 10) : '';
    function cellHtml(row, c){
      const cell = row.cells[c.key], who = row.name + ', ' + c.perek + ':' + c.posuk;
      if(!cell) return st.tally.due.has(c.key)
        ? '<td class="wdi-x" title="' + esc(who + ': missing. Most of the class recorded it.') + '"><span role="img" aria-label="missing">✗</span></td>'
        : '<td class="wdi-none" title="' + esc(who + ': not recorded') + '"></td>';
      const grade = gradeText(cell), small = cell.wait ? '' : grade || (cell.redo ? '↩' : '');
      const say = who + ': ' + (cell.wait ? 'waiting to mark' : 'recorded' + (grade ? ', ' + grade + '/10' : cell.redo ? ', sent back to redo' : '')) + '. Tap to play.';
      return '<td class="' + (cell.wait ? 'wdi-wait' : 'wdi-done') + '"><button type="button" data-play="' + esc(c.key) + '" data-sid="' + esc(row.sid) + '" title="' + esc(say) + '" aria-label="' + esc(say) + '"><span>' +
        (cell.wait ? '⏳' : '✓') + '</span>' + (small ? '<small>' + small + '</small>' : '') + '</button></td>';
    }
    function gridHtml(){
      const t = st.tally, cols = st.columns, groups = [], rows = shownRows();
      if(!t.total) return '<div class="empty-msg">No students in this class yet.</div>';
      if(!cols.length) return '<div class="empty-msg">' + (st.range.mode === 'days' ? 'Nobody recorded a pasuk in these days (' + esc(rangeLabel()) + ').' : 'No pesukim in this range.') + '</div>';
      if(!rows.length) return '<div class="empty-msg">' + esc(view().emptyText()) + '</div>';
      cols.forEach(c => { const g = groups[groups.length - 1]; if(g && g.perek === c.perek) g.n++; else groups.push({ perek:c.perek, n:1 }); });
      const many = groups.length > 1;
      return '<table class="wdi-t' + (many ? ' many' : '') + '"><colgroup><col class="wdi-cn">' + cols.map(() => '<col class="wdi-cp">').join('') + '<col class="wdi-cm"></colgroup><thead>' +
        (many ? '<tr class="wdi-groups"><th class="wdi-n"></th>' + groups.map(g => '<th colspan="' + g.n + '"><span>' + (g.n > 1 ? 'Perek ' : '') + g.perek + '</span></th>').join('') + '<th class="wdi-m"></th></tr>' : '') +
        '<tr class="wdi-nums"><th class="wdi-n">Boy</th>' + cols.map(c => '<th title="' + esc(c.perek + ':' + c.posuk + ' · ' + t.recorded[c.key] + ' of ' + t.total + ' boys recorded it') + '"' + (t.due.has(c.key) ? ' class="due"' : '') + '>' + esc(page.letters(c.posuk)) + '</th>').join('') +
        '<th class="wdi-m">Missing</th></tr></thead><tbody>' +
        rows.map(r => '<tr data-boy="' + esc(r.sid) + '"><th scope="row" class="wdi-n"><button type="button" data-boyname="' + esc(r.sid) + '" title="' + esc(r.name) + ': see his missing pesukim">' + esc(r.name) + '</button></th>' +
          cols.map(c => cellHtml(r, c)).join('') +
          '<td class="wdi-m' + (r.missing.length ? ' bad' : '') + '">' + (r.missing.length ? 'Missing ' + r.missing.length : '✓') + '</td></tr>').join('') + '</tbody></table>';
    }
    const LEGEND = '<span class="wdi-key"><i class="wdi-done">✓</i>recorded (small number = grade)</span><span class="wdi-key"><i class="wdi-wait">⏳</i>waiting to mark</span>' +
      '<span class="wdi-key"><i class="wdi-x">✗</i>missing: most of the class recorded it</span><span class="wdi-key"><i></i>not recorded</span><span class="wdi-tip">Tap a square to play it. Tap a boy for his list.</span>';
    function foot(html){ const f = host && host.querySelector('.wdi-foot'); if(f){ f.innerHTML = html || LEGEND; layout(); } }
    function mark(){
      if(!host) return;
      host.querySelectorAll('tbody tr').forEach(tr => tr.classList.toggle('sel', tr.dataset.boy === st.pickedBoy));
      host.querySelectorAll('[data-play]').forEach(b => b.classList.toggle('playing', !!playing && b.dataset.play === playing.key && b.dataset.sid === playing.sid));
    }
    function showBoy(sid){
      const r = st.tally.rows.find(x => x.sid === sid);
      if(!r) return;
      st.pickedBoy = sid;
      foot('<b class="wdi-who">' + esc(r.name) + '</b><span>' + (r.missing.length ? 'is missing ' + r.missing.length + (r.missing.length === 1 ? ' pasuk:' : ' pesukim:') : 'is not missing any pasuk here ✓') + '</span>' +
        r.missing.map(c => '<span class="wdi-chip">' + c.perek + ':' + c.posuk + '</span>').join('') +
        '<span class="wdi-sp"></span><button type="button" class="wdi-link" data-open="' + esc(sid) + '">📈 Open his progress</button><button type="button" class="wdi-link" data-close aria-label="Close his list">✕</button>');
      mark();
    }
    function longestName(t){
      const b = t.querySelector('[data-boyname]'), pen = document.createElement('canvas').getContext('2d');
      pen.font = getComputedStyle(b).font;
      return Math.ceil(Math.max(...shownRows().map(r => pen.measureText(r.name).width))) + 20;
    }
    function layout(){
      const box = host && host.querySelector('.wdi-grid'), t = box && box.querySelector('table');
      if(!t) return;
      const s = sizes(box.clientWidth, box.clientHeight, shownRows().length, st.columns.length, st.range.mode === 'perek', t.tHead.offsetHeight, longestName(t));
      t.style.width = s.width + 'px';
      t.querySelector('.wdi-cn').style.width = s.name + 'px'; t.querySelector('.wdi-cm').style.width = s.miss + 'px';
      t.querySelectorAll('.wdi-cp').forEach(c => { c.style.width = s.col + 'px'; });
      t.style.setProperty('--rh', s.row + 'px');
      t.classList.toggle('tight', s.col < 26); t.classList.toggle('tiny', s.col < 19); t.classList.toggle('short', s.row < 25);
      // A longer range slides sideways under the names and the Missing column, which stay put on purpose (solid background).
      const slides = s.width > box.clientWidth;
      t.querySelectorAll('.wdi-n,.wdi-m').forEach(x => { if(slides) x.dataset.overlapOk = 'names and totals stay put while the pesukim scroll sideways'; else delete x.dataset.overlapOk; });
    }
    async function draw(){
      const run = st.run, bar = await barHtml();
      if(run !== st.run || !host || !page.isShown()) return;
      host.innerHTML = '<div class="wdi" id="whoDidIt"><div class="wdi-bar">' + bar + '</div><div class="wdi-grid">' + gridHtml() + '</div><div class="wdi-foot" aria-live="polite">' + LEGEND + '</div></div>';
      const el = host.firstElementChild;
      el.onclick = onClick; el.onchange = onChange;
      layout();
      if(st.pickedBoy) showBoy(st.pickedBoy);
    }
    async function setRange(range){
      stop(); st.range = range; st.sefer = page.sefer();
      if(page.keepRange) page.keepRange(range, st.sefer);
      if(await recount()) await draw();
    }
    async function open(el, force){
      host = el;
      el.innerHTML = '<div class="loading">Loading the class…</div>';
      try{ await load(force); await draw(); }
      catch(err){ console.error(err); if(page.isShown()) el.innerHTML = '<div class="empty-msg">Could not load the recordings. Tap the tab to try again.</div>'; }
    }
    async function onClick(e){
      const hit = s => e.target.closest(s);
      const play = hit('[data-play]'), boy = hit('[data-boyname]') || (hit('td.wdi-m') && hit('tr[data-boy]')), mode = hit('[data-mode]'), go = hit('[data-open]');
      if(play) return playCell(play.dataset.sid, play.dataset.play);
      if(boy){ stop(); return showBoy(boy.dataset.boyname || boy.dataset.boy); }
      if(hit('[data-close]')){ st.pickedBoy = ''; mark(); return foot(''); }
      if(hit('[data-stop]')) return stop(true);
      if(go) return page.openBoy(go.dataset.open);
      if(hit('[data-refresh]')){ stop(); return open(host, true); }
      if(mode && mode.dataset.mode === 'parsha'){
        const names = await thisParsha();
        if(!page.isShown()) return;
        if(!names.length) return foot('<span class="wdi-warn">This week’s parsha could not be looked up. Choose a perek instead.</span>');
        const sefer = page.seferOfParsha(names[0]);
        if(sefer === page.sefer()) return setRange({ mode:'parsha', names });
        stop(); st.range = { wantParsha:true }; st.sefer = '';
        return page.setSefer(sefer);   // changes the sefer picker and opens this tab again
      }
      if(mode && mode.dataset.mode === 'custom' && st.range.mode !== 'custom'){
        const f = st.columns[0], l = st.columns[st.columns.length - 1], none = { perek:page.perakim()[0], posuk:1 };
        return setRange({ mode:'custom', from:f ? { perek:f.perek, posuk:f.posuk } : { ...none }, to:l ? { perek:l.perek, posuk:l.posuk } : { ...none } });
      }
    }
    async function onChange(e){
      const t = e.target, v = Number(t.value), which = t.dataset.c;
      if(t.matches('[data-perek]')) return v ? setRange({ mode:'perek', perek:v }) : undefined;
      if(!which) return;
      const r = { mode:'custom', from:{ ...st.range.from }, to:{ ...st.range.to } };
      if(which === 'fp') r.from = { perek:v, posuk:(await perekSize(v)).min };
      if(which === 'fv') r.from.posuk = v;
      if(which === 'tp') r.to = { perek:v, posuk:(await perekSize(v)).max };
      if(which === 'tv') r.to.posuk = v;
      if(r.from.perek > r.to.perek || (r.from.perek === r.to.perek && r.from.posuk > r.to.posuk)){   // the end came before the start: move the other one
        if(which[0] === 'f') r.to = { perek:r.from.perek, posuk:(await perekSize(r.from.perek)).max };
        else r.from = { perek:r.to.perek, posuk:(await perekSize(r.to.perek)).min };
      }
      return setRange(r);
    }

    /* ----- playing: only because he tapped a square. A recording that loads late, or after he left the tab, does not start. ----- */
    function stop(redraw){
      const p = playing;
      playing = null;
      if(!p) return;
      try{ p.audio.pause(); }catch(_e){}
      p.audio.remove();
      mark();
      if(redraw) foot('');
    }
    async function playCell(sid, key){
      if(playing && playing.sid === sid && playing.key === key) return stop(true);   // the same square again = stop
      stop();
      const row = st.tally.rows.find(r => r.sid === sid), c = st.columns.find(x => x.key === key), cell = row && row.cells[key];
      if(!cell || !c) return;
      st.pickedBoy = '';
      const about = cell.wait ? ' · ⏳ waiting to mark' : gradeText(cell) ? ' · ' + gradeText(cell) + '/10' : '';
      const say = (text, canStop) => foot('<b class="wdi-who">' + esc(row.name) + '</b><span>' + c.perek + ':' + c.posuk + about + '</span><span class="wdi-say">' + text + '</span>' +
        (canStop ? '<button type="button" class="wdi-link" data-stop>⏹ Stop</button>' : ''));
      const parts = soundOf(cell);
      if(!parts.length){ mark(); return say('No recording was saved for this one.'); }
      const audio = document.createElement('audio'), me = { sid, key, audio }, asked = Date.now();
      audio.preload = 'auto'; audio.hidden = true;
      host.appendChild(audio);
      playing = me; mark(); say('Loading…', true);
      const mine = () => playing === me && audio.isConnected && page.isShown();
      const failed = err => { if(playing !== me) return; console.warn(err); stop(); say('Could not play this recording.'); };
      const start = async i => {
        await page.setSource(audio, parts[i].path || '', parts[i].url || '');
        if(!mine()) return;
        if(i === 0 && Date.now() - asked > PLAY_WAIT_MS){ stop(); return say('That took long to load. Tap the square again to play it.'); }
        audio.onended = () => { if(!mine()) return; if(i + 1 < parts.length) start(i + 1).catch(failed); else stop(true); };
        await audio.play();
        if(mine()) say('▶ Playing' + (parts.length > 1 ? ' part ' + (i + 1) + ' of ' + parts.length : ''), true);
      };
      audio.onpause = () => { if(playing === me && !audio.ended) stop(true); };   // another recording on the page took over
      start(0).catch(failed);
    }

    let timer = null;
    root.addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(() => { if(page.isShown()) layout(); }, 80); });
    // Class Reports' filters changed: count again and redraw, from what is already loaded.
    if(view()) view().onChange(async () => {
      if(!host || !st.tally || !page.isShown()) return;
      stop(); st.pickedBoy = '';
      if(await recount()) await draw();
    });
    return { open, load, missingOf, rangeLabel, stop:() => stop() };
  }

  const api = { isReached, newestByPosuk, tally, refsText, sizes, parshaNames, thisParsha, create };
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.B3WhoDidIt = api;
})(typeof self !== 'undefined' ? self : this);
