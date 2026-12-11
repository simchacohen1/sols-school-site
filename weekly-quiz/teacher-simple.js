// Presentation only: tab order, the Reports menu, and the fit-the-window measure for Home. (The home page, giving a quiz and
// the control panel live in teacher-builder.js and teacher-control.js.)
(() => {
  const $ = id => document.getElementById(id);
  const tabs = document.querySelector('.tabs');
  tabs.insertBefore($('tabSetup'), $('tabLive'));
  const more = document.createElement('details');
  more.className = 'menu section-more';
  more.id = 'reportsMenu';
  more.innerHTML = '<summary><span class="tab-ico" aria-hidden="true">\u{1F4CA}</span>Reports \u25BE</summary><div class="menu-list"></div>';
  more.lastElementChild.append($('tabResults'), $('tabProgress'));
  tabs.append(more);
  for (const button of more.querySelectorAll('button')) {
    button.addEventListener('click', () => { more.open = false; });
  }
  document.addEventListener('click', e => { if (more.open && !more.contains(e.target)) more.open = false; });
  $('tabSetup').innerHTML = '<span class="tab-ico">\u2302</span>Home';
  $('tabLive').innerHTML = '<span class="tab-ico">\u25B7</span>Quiz control';
  // The Reports button shows as the open section while Results or Student Progress is open.
  const baseShowTab = window.showTab;
  window.showTab = function (name) { const r = baseShowTab.apply(this, arguments); more.classList.toggle('active', name === 'results' || name === 'progress'); if (typeof fillLiveClassSelect === 'function') fillLiveClassSelect(); return r; };
  // Home fits the window: --qc-top is where the Home grid starts, so the quiz list scrolls inside its own box.
  function fit() {
    const g = document.querySelector('#stepLibrary .home-grid'); if (!g || !g.offsetParent) return;
    document.documentElement.style.setProperty('--qc-top', Math.round(g.getBoundingClientRect().top + (window.pageYOffset || 0)) + 'px');
  }
  window.addEventListener('resize', fit); window.addEventListener('load', fit);
  if (window.ResizeObserver) new ResizeObserver(fit).observe(document.body);
  setTimeout(fit, 400); setTimeout(fit, 1500);
  showTab('setup');
  showSetupStep('library');
})();
