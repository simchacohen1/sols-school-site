/* Admin > Activities: the owner's SCHOOL-WIDE defaults for every game and tool (starts open or closed, daily minutes, and each
   game's category: Learning Games or Recess Games). It shows the same compact settings table teachers use (games-tools-settings.html)
   in school mode. Each teacher can change these for his own classes and reset to them. Owner only (the database rules enforce it).
   Saved at multiplayerCenter/workspaces/<workspace>/schoolDefaults/* and gameGroups/<game>. */
(function (root) {
  'use strict';
  function mount(doc, db, workspaceId) {
    var host = doc && doc.getElementById('admin-section-activities');
    if (!host || doc.getElementById('gameGroupsCard')) return;
    var card = doc.createElement('div');
    card.id = 'gameGroupsCard';
    card.style.cssText = 'margin:14px 0;padding:10px 12px;border:1px solid #cbd5e1;border-radius:14px;background:#f8fafc';
    var h = doc.createElement('h3');
    h.textContent = 'School-wide games & tools defaults';
    h.style.margin = '0 0 4px';
    var help = doc.createElement('p');
    help.className = 'admin-message';
    help.textContent = 'For every game and tool: does it start the day open or closed, how many minutes a day a boy may play it, and (games) is it a Learning Game or a Recess Game. Each teacher can change these for his own classes and reset to these.';
    var frame = doc.createElement('iframe');
    frame.id = 'schoolDefaultsFrame';
    frame.title = 'School-wide games and tools defaults';
    frame.src = 'games-tools-settings.html?scope=school&embedded=1&workspace=' + encodeURIComponent(workspaceId || 'b3-2026');
    frame.style.cssText = 'width:100%;height:min(520px,62vh);border:1px solid #cbd5e1;border-radius:10px;background:#f1f5f9';
    card.append(h, help, frame);
    host.insertBefore(card, host.firstChild);
  }
  root.B3AdminGameGroups = { mount: mount };
})(typeof window !== 'undefined' ? window : this);
