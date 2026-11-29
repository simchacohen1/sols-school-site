// Presentation only: tab order and the Reports menu. (The home page, giving a quiz and the control panel live in
// teacher-builder.js and teacher-control.js.)
(() => {
  const $ = id => document.getElementById(id);
  const tabs = document.querySelector('.tabs');
  tabs.insertBefore($('tabSetup'), $('tabLive'));
  const more = document.createElement('details');
  more.className = 'menu section-more';
  more.innerHTML = '<summary>Reports ▾</summary><div class="menu-list"></div>';
  more.lastElementChild.append($('tabResults'), $('tabProgress'));
  tabs.append(more);
  for (const button of more.querySelectorAll('button')) {
    button.addEventListener('click', () => { more.open = false; });
  }
  $('tabSetup').innerHTML = '<span class="tab-ico">⌂</span>Home';
  $('tabLive').innerHTML = '<span class="tab-ico">●</span>Quiz control';
  showTab('setup');
  showSetupStep('library');
})();
