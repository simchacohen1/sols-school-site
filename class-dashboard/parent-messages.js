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

  function rolesFor(who) { return who === 'father' ? ['father'] : who === 'mother' ? ['mother'] : ['father', 'mother']; }
  function validWho(w) { return w === 'father' || w === 'mother' || w === 'both'; }

  // who: 'father' | 'mother' | 'both' for everyone; overrides: { <student id>: who } for single boys.
  // Returns { items, skipped }. A parent with no usable number is skipped with a note;
  // the same number is never queued twice for one boy.
  function buildQueue(students, who, template, overrides) {
    var items = [], skipped = [];
    (students || []).forEach(function (s) {
      var seen = {};
      var pick = overrides && Object.prototype.hasOwnProperty.call(overrides, s.id) && validWho(overrides[s.id]) ? overrides[s.id] : who;
      var roles = rolesFor(pick);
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

  /* ---------- Saved messages (wording only, never numbers or parent data) ---------- */
  var TEMPLATE_MAX = 100, NAME_MAX = 60, TEXT_MAX = 1000;
  // Seven or more digits in a row (even with spaces, dots, dashes or a +) looks like a phone number.
  function looksLikeNumber(text) { return /\+?\d[\d\s().-]{5,}\d/.test(String(text || '')); }
  function cleanTemplate(t) {
    if (!t || typeof t !== 'object') return null;
    var name = String(t.name == null ? '' : t.name).trim().slice(0, NAME_MAX);
    var text = String(t.text == null ? '' : t.text).trim().slice(0, TEXT_MAX);
    var id = String(t.id == null ? '' : t.id).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
    if (!name || !text || !id) return null;
    return { id: id, name: name, text: text, updatedAt: Number(t.updatedAt) || 0 };
  }
  // Whatever comes back from storage (a list or a keyed object) becomes a clean, sorted list.
  function normalizeTemplates(raw) {
    var list = Array.isArray(raw) ? raw : (raw && typeof raw === 'object' ? Object.keys(raw).map(function (k) { var v = raw[k]; return v && typeof v === 'object' ? Object.assign({ id: k }, v) : null; }) : []);
    return list.map(cleanTemplate).filter(Boolean)
      .sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0; })
      .slice(0, TEMPLATE_MAX);
  }
  function newTemplateId(now) { return 't' + (now || Date.now()).toString(36) + Math.floor(Math.random() * 1296).toString(36); }
  // Returns { list, error }. Pass id to edit an existing one; a name already used by another one is refused.
  function saveTemplate(list, input, now) {
    var name = String(input && input.name || '').trim(), text = String(input && input.text || '').trim();
    var cur = normalizeTemplates(list);
    if (!name) return { list: cur, error: 'Give the message a name.' };
    if (!text) return { list: cur, error: 'Type the message first.' };
    if (looksLikeNumber(text) || looksLikeNumber(name)) return { list: cur, error: 'Saved messages hold wording only: take out any phone number.' };
    var id = input.id && cur.some(function (t) { return t.id === input.id; }) ? input.id : '';
    if (cur.some(function (t) { return t.id !== id && t.name.toLowerCase() === name.toLowerCase(); })) return { list: cur, error: 'A saved message called "' + name + '" already exists. Pick another name or edit that one.' };
    if (!id && cur.length >= TEMPLATE_MAX) return { list: cur, error: 'Too many saved messages. Delete one first.' };
    var row = { id: id || newTemplateId(now), name: name.slice(0, NAME_MAX), text: text.slice(0, TEXT_MAX), updatedAt: now || Date.now() };
    var next = cur.filter(function (t) { return t.id !== row.id; }).concat([row]);
    return { list: normalizeTemplates(next), error: '', saved: row };
  }
  function deleteTemplate(list, id) { return normalizeTemplates(list).filter(function (t) { return t.id !== id; }); }
  // What is written to the teacher's record: a keyed object of {name, text, updatedAt} and nothing else.
  function templatesForStorage(list) {
    var out = {};
    normalizeTemplates(list).forEach(function (t) { out[t.id] = { name: t.name, text: t.text, updatedAt: t.updatedAt }; });
    return out;
  }

  var api = {
    rolesFor: rolesFor, validWho: validWho, looksLikeNumber: looksLikeNumber, normalizeTemplates: normalizeTemplates,
    saveTemplate: saveTemplate, deleteTemplate: deleteTemplate, templatesForStorage: templatesForStorage,
    TEMPLATE_MAX: TEMPLATE_MAX,
    RECENT_KEY: RECENT_KEY, RECENT_MAX: RECENT_MAX,
    normalizePhone: normalizePhone, firstNameOf: firstNameOf, buildMessage: buildMessage,
    buildQueue: buildQueue, waUrl: waUrl, readRecent: readRecent, rememberMessage: rememberMessage
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.B3ParentMessages = api;
})(typeof window === 'undefined' ? globalThis : window);
