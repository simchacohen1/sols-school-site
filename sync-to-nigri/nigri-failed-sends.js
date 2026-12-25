/* Sync to Nigri: "Sends that did not go through". Shows what nigri-auth.js kept when Nigri refused a send, saved only part of it, or never
 * answered. A teacher sees his own; the owner sees everyone's. It only reads: nothing here sends anything to Nigri.
 * A record holds codes and counts only (no boys' names, no text from Nigri); the plain words for each code are here.
 * Put <div data-nigri-failed hidden></div> on the page after nigri-auth.js and nigri-school-gate.js. */
(function () {
  'use strict';
  const RECENT_MS = 14 * 24 * 60 * 60 * 1000, SHOW = 50;
  const LABEL = { refused: 'Not saved', partial: 'Saved partly', unknown: 'Not sure: check Nigri' };
  const ACTION = { marks: 'Marks', attendance: 'Attendance', reports: 'PDF reports', classtime: 'Classtime marks' };
  const REASON = {
    'signed-out': 'Nobody was signed in, so nothing was sent.',
    'asleep': 'The sync service did not wake up, so nothing was sent.',
    'no-answer': 'The connection broke while sending. Look in Nigri before sending again.',
    'not-allowed': 'The sync service did not accept the sign-in.',
    'nigri-login': 'Could not log in to Nigri.',
    'class': 'Nigri could not find the class.',
    'topic': 'Nigri could not find the topic.',
    'period': 'Nigri could not save one of the periods.',
    'form': 'Nigri\'s page did not take the mark.',
    'some-boys': 'Some boys were not saved. Open the mark in Nigri to see who is missing.',
    'not-finished': 'The marks were saved, but the mark was not set to done.',
    'server': 'The sync service had an error.',
    'rejected': 'The sync service did not accept what was sent.',
    'other': 'It did not go through. Look in Nigri.'
  };
  const what = a => (ACTION[String(a).replace('-check', '')] || 'Marks') + (/-check$/.test(a) ? ' (check only)' : '');
  const day = d => new Date(d + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' });
  const el = (tag, text, css) => { const n = document.createElement(tag); if (text) n.textContent = text; if (css) n.style.cssText = css; return n; };
  const when = at => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const boys = n => n + (n === 1 ? ' boy' : ' boys');

  function draw(host, data, owner) {
    const recent = data.list.filter(x => Date.now() - x.at < RECENT_MS), older = data.list.length - recent.length;
    host.textContent = ''; host.hidden = false; host.style.cssText = 'margin:10px 0;font-size:14px';
    const btn = el('button', recent.length ? '⚠ Sends that did not go through (' + recent.length + ' in the last 2 weeks)' : 'Sends that did not go through: none in the last 2 weeks',
      'padding:8px 14px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer;color:#18324a;border:1px solid ' + (recent.length ? '#d9b94a;background:#fff4cf' : '#c9dfef;background:#fff'));
    btn.type = 'button'; btn.id = 'nigriFailedBtn'; btn.setAttribute('aria-expanded', 'false');
    const box = el('div', '', 'margin-top:8px;border:1px solid #c9dfef;border-radius:10px;background:#fff;max-height:260px;overflow:auto;text-align:left'); box.id = 'nigriFailedList'; box.hidden = true;
    let all = false;
    const fill = () => {
      box.textContent = '';
      if (data.error) box.appendChild(el('div', 'The shared list could not be read, so this shows only what this browser kept.', 'padding:8px 12px;color:#a1303c'));
      const list = (all ? data.list : recent).slice(0, SHOW);
      if (!list.length) box.appendChild(el('div', 'Nothing here. A send that Nigri refuses is listed here with the reason.', 'padding:10px 12px;color:#667b8c'));
      list.forEach(x => {
        const row = el('div', '', 'padding:9px 12px;border-bottom:1px solid #dce7ef'); row.className = 'nigri-failed-row';
        const top = el('div'); top.append(el('b', LABEL[x.result] || 'Not saved'), document.createTextNode(' · ' + [what(x.action), x.section, x.date ? 'for ' + day(x.date) : '', x.boys ? boys(x.boys) + (x.result === 'partial' && x.failed ? ', ' + x.failed + ' not saved' : '') : '', x.testId ? 'mark #' + x.testId : ''].filter(Boolean).join(' · ')));
        row.append(top, el('div', REASON[x.reason] || REASON.other, 'overflow-wrap:anywhere'),
          el('div', when(x.at) + (owner && x.who ? ' · ' + x.who : '') + (x.onlyHere ? ' · kept in this browser only' : ''), 'font-size:12px;color:#667b8c'));
        box.appendChild(row);
      });
      if (!all && older) { const more = el('button', 'Show older (' + older + ')', 'margin:8px 12px;padding:6px 12px;border:0;border-radius:8px;background:#e8f1f7;font:inherit;cursor:pointer'); more.type = 'button'; more.onclick = () => { all = true; fill(); }; box.appendChild(more); }
    };
    btn.onclick = () => { box.hidden = !box.hidden; btn.setAttribute('aria-expanded', String(!box.hidden)); };
    fill(); host.append(btn, box);
  }

  async function start() {
    const host = document.querySelector('[data-nigri-failed]'), G = window.B3NigriGate, A = window.NigriAuth;
    if (!host || !G || !A || !A.failedSends) return;
    let r = await G.ready;
    // The gate can answer "signed out" while the saved sign-in is still being restored; wait for the real answer.
    for (let i = 0; i < 60 && !(r && r.allowed); i++) { r = G.result || r; if (r && (r.allowed || r.reason !== 'signed-out')) break; await new Promise(res => setTimeout(res, 250)); }
    if (!(r && r.allowed)) return;
    const owner = r.reason === 'owner';
    draw(host, await A.failedSends(owner), owner);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
