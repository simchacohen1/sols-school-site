/* Shorashim revamp: word pictures (pure, no DOM, no Firebase). A picture is stored as an https address (the database rules allow only that):
     - an emoji picture:  https://funtorahtools.com/shorashim/revamp/pics/emoji/<code points, e.g. 1f3e0 or 1f4e8-27a1-fe0f>
       shown as big emoji text (no file needed), so it works the same on the live site, on staging and on any preview;
     - a drawn picture in this folder (https://funtorahtools.com/shorashim/revamp/pics/<name>.svg|png|webp): loaded from the site it is on;
     - any other https picture address: loaded as it is.
   Boys only ever see an APPROVED picture (shorashimPictures/approved/<wordId>); suggestions (picture-suggestions.json) are for the owner page only. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimPics = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const HOME = 'https://funtorahtools.com/shorashim/revamp/pics/';
  const EMOJI = HOME + 'emoji/';
  const NONE = HOME + 'none';   // the owner chose "no picture for this word" (kept as a proposal, so the word stops asking for one)
  const HTTPS = /^https:\/\/[^ "'<>]{4,290}$/;
  const FILE = /^https:\/\/[a-z0-9.-]+\/shorashim\/revamp\/pics\/([a-z0-9-]{1,60}\.(svg|png|webp|jpg))$/;
  const EMOJI_RE = /^https:\/\/[a-z0-9.-]+\/shorashim\/revamp\/pics\/emoji\/([0-9a-f]{2,6}(-[0-9a-f]{2,6}){0,15})$/;
  // an emoji picture: 1 to 3 pictures, only emoji and the joiners that build them (no letters, no words)
  const EMOJI_TEXT = /^(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|[0-9#*]️?⃣|\p{Regional_Indicator}|️|‍|[\u{1F3FB}-\u{1F3FF}]|⃣)+$/u;

  /* how many pictures side by side (a joined emoji such as 👨‍👦 counts once, a keycap 1️⃣ once) */
  const count = t => (String(t).replace(/\u200D\p{Extended_Pictographic}/gu, '').match(/\p{Extended_Pictographic}|[0-9#*]\uFE0F?\u20E3|\p{Regional_Indicator}{2}/gu) || []).length || 1;
  const isEmojiText = t => { const s = String(t || '').trim(); return !!s && s.length <= 24 && EMOJI_TEXT.test(s); };
  function emojiUrl(text) {
    const s = String(text || '').trim();
    if (!isEmojiText(s)) return '';
    return EMOJI + Array.from(s).map(c => c.codePointAt(0).toString(16)).join('-');
  }
  /* what to show for a stored address: { emoji } or { src } (or null when it is not a picture address) */
  function parse(url) {
    const u = String(url || '');
    if (!HTTPS.test(u) || u === NONE) return null;
    const e = EMOJI_RE.exec(u);
    if (e) { try { const t = e[1].split('-').map(h => String.fromCodePoint(parseInt(h, 16))).join(''); return isEmojiText(t) ? { emoji: t } : null; } catch (x) { return null; } }
    const f = FILE.exec(u);
    if (f) return { src: '/shorashim/revamp/pics/' + f[1] };   // our own drawings: from the site the page is on (live, staging or a preview)
    return { src: u };
  }
  const escAttr = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  /* the HTML of a picture, or '' */
  function html(url, alt) {
    const p = parse(url);
    if (!p) return '';
    // 2 or 3 emoji side by side are drawn smaller, so the whole picture fits its spot
    if (p.emoji) return '<span class="picemoji n' + Math.min(3, count(p.emoji)) + '" role="img" aria-label="' + escAttr(alt || 'picture') + '"><span>' + escAttr(p.emoji) + '</span></span>';
    return '<img class="picimg" alt="' + escAttr(alt || '') + '" src="' + escAttr(p.src) + '" referrerpolicy="no-referrer" loading="lazy">';
  }
  /* the approved address of a word, or '' (only an approved https picture is ever shown to a boy) */
  const approvedOf = (approved, id) => { const p = approved && approved[id]; return p && parse(p.url) ? p.url : ''; };

  /* Pictures on the English answers of a Hebrew-to-English question (owner 2026-12-20): every answer shows the picture of ITS OWN word.
     All or nothing: if even one answer has no approved picture, the question shows none, so a picture can never point at the right answer.
     Returns { <wordId>: url } for every id, or null. */
  function choicePics(approved, ids) {
    const list = Array.isArray(ids) ? ids : [];
    if (list.length < 2) return null;
    const out = {};
    for (const id of list) { const u = approvedOf(approved, id); if (!u) return null; out[id] = u; }
    return out;
  }
  /* The picture inside an answer button. Decorative (aria-hidden) and without text inside, so the button's text and its spoken name stay
     exactly the English meaning: an emoji is drawn by CSS from data-e (.cpic::before), a drawing is an <img>. Every answer gets the same box. */
  function choicePicHTML(url) {
    const p = parse(url);
    if (!p) return '';
    if (p.emoji) return '<span class="cpic picemoji n' + Math.min(3, count(p.emoji)) + '" aria-hidden="true" data-e="' + escAttr(p.emoji) + '"></span>';
    return '<span class="cpic" aria-hidden="true"><img class="picimg" alt="" src="' + escAttr(p.src) + '" referrerpolicy="no-referrer" decoding="async"></span>';
  }

  return { HOME, EMOJI, NONE, HTTPS, count, isEmojiText, emojiUrl, parse, html, approvedOf, choicePics, choicePicHTML };
});
