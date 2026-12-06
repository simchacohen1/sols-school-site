/*
 * Class Dashboard: "Message selected parents" over WhatsApp click-to-chat (free, no WhatsApp API).
 *
 * This file holds NO student or parent data. The numbers come from the owner-only
 * studentRewards/privateClassDashboard record after the owner signs in, are used in memory,
 * and are never written to localStorage, GitHub or any test file.
 */
(function (root) {
  'use strict';

  var RECENT_KEY = 'b3DashboardRecentParentMessages';   // message wording only, never names or numbers
  var RECENT_MAX = 8;
  var NAME_TOKEN = /\{name\}/i, NAME_ALL = /\{name\}/gi;

  // Same rules the cards already use for their WhatsApp buttons (digits only for wa.me).
  function normalizePhone(raw) {
    if (!raw) return null;
    var text = String(raw).trim();
    var digits = text.replace(/[^\d]/g, '');
    if (!digits) return null;
    if (text.charAt(0) === '+') return digits;
    if (digits.length === 11 && digits.charAt(0) === '1') return digits;
    if (digits.length === 10) return '1' + digits;
    return digits;
  }

  function firstNameOf(student) {
    var first = String(student && student.first || '').trim();
    return first.split(/\s+/)[0] || '';
  }

  // "{name}" is replaced by the boy's first name. With no {name} in the message the name goes first,
  // so "didn't finish Chumash page 12 in class today." reads "Mendy didn't finish Chumash page 12 ...".
  function buildMessage(template, student) {
    var text = String(template == null ? '' : template).trim();
    var name = firstNameOf(student);
    if (!text) return '';
    if (NAME_TOKEN.test(text)) return text.replace(NAME_ALL, name);
    return name ? name + ' ' + text : text;
  }

  // who: 'father' | 'mother' | 'both'. Returns { items, skipped }.
  // A parent with no usable number is skipped with a note; the same number is never queued twice for one boy.
  function buildQueue(students, who, template) {
    var items = [], skipped = [];
    var roles = who === 'father' ? ['father'] : who === 'mother' ? ['mother'] : ['father', 'mother'];
    (students || []).forEach(function (s) {
      var seen = {};
      roles.forEach(function (role) {
        var phone = normalizePhone(s[role + 'Phone']);
        var label = String(s[role] || '').trim();
        var display = (label ? label + ' (' + role + ')' : role);
        if (!phone) { skipped.push({ id: s.id, first: firstNameOf(s), role: role, parent: label, reason: 'no number' }); return; }
        if (seen[phone]) return;
        seen[phone] = true;
        items.push({ id: s.id, first: firstNameOf(s), role: role, parent: label, who: display, phone: phone, text: buildMessage(template, s) });
      });
    });
    return { items: items, skipped: skipped };
  }

  // wa.me opens WhatsApp Desktop when it is installed (the browser asks once), otherwise WhatsApp Web.
  function waUrl(phone, text) {
    return 'https://wa.me/' + String(phone || '').replace(/[^\d]/g, '') + '?text=' + encodeURIComponent(text || '');
  }

  function readRecent(storage) {
    try {
      var list = JSON.parse(storage.getItem(RECENT_KEY) || '[]');
      return Array.isArray(list) ? list.filter(function (t) { return typeof t === 'string' && t.trim(); }).slice(0, RECENT_MAX) : [];
    } catch (e) { return []; }
  }
  function rememberMessage(storage, template) {
    var text = String(template == null ? '' : template).trim();
    if (!text) return readRecent(storage);
    var list = readRecent(storage).filter(function (t) { return t !== text; });
    list.unshift(text);
    list = list.slice(0, RECENT_MAX);
    try { storage.setItem(RECENT_KEY, JSON.stringify(list)); } catch (e) {}
    return list;
  }

  var api = {
    RECENT_KEY: RECENT_KEY, RECENT_MAX: RECENT_MAX,
    normalizePhone: normalizePhone, firstNameOf: firstNameOf, buildMessage: buildMessage,
    buildQueue: buildQueue, waUrl: waUrl, readRecent: readRecent, rememberMessage: rememberMessage
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.B3ParentMessages = api;
})(typeof window === 'undefined' ? globalThis : window);
