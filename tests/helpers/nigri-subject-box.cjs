// The B3 "Nigri subject" box in tests with a fake page: presses "Use this subject" (with the suggested subject, or the one in `pick`),
// or Cancel when pick is null. What each box showed is kept in the returned list.
module.exports = function answerSubjectBox(document, pick = '') {
  const made = [], shown = [], create = document.createElement, body = document.body || (document.body = { appendChild() {} }), add = body.appendChild.bind(body);
  document.createElement = tag => {
    const e = create.call(document, tag); for (const k of ['append', 'appendChild', 'setAttribute', 'addEventListener', 'focus', 'remove']) e[k] = e[k] || (() => {});
    e.tag = tag; made.push(e); return e;
  };
  document.removeEventListener = document.removeEventListener || (() => {});
  body.appendChild = over => {
    if (over.id !== 'fttNigriTopicDialog') return add(over);
    const mine = made.splice(0), sel = mine.find(e => e.id === 'fttNigriTopicSelect'), press = t => mine.find(e => e.textContent === t).onclick();
    shown.push({ title: mine.find(e => e.tag === 'h3').textContent, text: mine.find(e => e.tag === 'p').textContent, suggested: sel.value || '', options: mine.filter(e => e.tag === 'option').map(o => o.value).filter(Boolean) });
    const p = typeof pick === 'function' ? pick(shown.length) : pick;
    if (p === null) return press('Cancel');
    if (p) sel.value = p;
    press('Use this subject');
  };
  return shown;
};
