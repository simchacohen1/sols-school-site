// Presentation only: reuse existing quiz, class, and launch handlers.
(() => {
  const $ = id => document.getElementById(id);
  function disclosure(title, parent, nodes) {
    const details = document.createElement('details');
    details.className = 'simple-options';
    const summary = document.createElement('summary');
    summary.textContent = title;
    details.append(summary);
    nodes.filter(Boolean).forEach(node => details.append(node));
    parent.append(details);
    return details;
  }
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

  // The home page (Create a quiz + My quizzes) is built in teacher-builder.js.
  $('tabSetup').innerHTML = '<span class="tab-ico">⌂</span>Home';

  // Hide specialist launch options until requested, while retaining all inputs.
  const makeupCard = $('deliveryCardMakeup');
  const deliveryStep = makeupCard.closest('.launch-step');
  disclosure('Make-up test', deliveryStep, [makeupCard]);
  const targetPills = $('launchTargetPills');
  disclosure('Choose individual students', targetPills.parentElement, [targetPills]);
  const optionsStep = $('launchModeWrap').closest('.launch-step');
  optionsStep.querySelector('.step-title').textContent = 'How should questions appear?';
  const note = $('launchNote').closest('label');
  disclosure('Score, note & other options', optionsStep, [note, $('launchShowScore').closest('label'), $('launchTypeHelp')]);
  for (const id of ['modeSelect', 'launchMode']) {
    const select = $(id);
    select.options[0].textContent = 'Together — you choose the question';
    select.options[1].textContent = 'At their own pace — all questions available';
  }
  $('deliveryCardLive').querySelector('.launch-mode-desc').textContent = 'Run a class quiz together or let students answer at their own pace.';
  $('deliveryCardAnytime').querySelector('.launch-mode-desc').textContent = 'Leave a quiz available for students to complete independently.';

  const panel = $('panelLive');
  const topCard = panel.querySelector('.card');
  const actions = topCard.querySelector('.live-actions');
  const start = actions.querySelector('[onclick="startLaunch()"]');
  const finish = actions.querySelector('[onclick="stopLaunch()"]');
  const link = actions.querySelector('[onclick="copyStudentLink()"]');
  start.textContent = 'Start class quiz'; finish.textContent = 'Finish quiz';
  link.textContent = 'Copy student link';
  disclosure('Score & session options', topCard, [$('scoreReleaseBtn')]);
  const empty = document.createElement('div');
  empty.className = 'live-empty';
  empty.innerHTML = '<h2>Ready to give a quiz?</h2><p>Choose a saved quiz and use <b>Give to class</b>.</p><button type="button" class="primary btn-lg">Choose a quiz →</button>';
  empty.querySelector('button').onclick = () => { showTab('setup'); showSetupStep('library'); };
  topCard.append(empty);
  const questionCard = panel.querySelector('.question-card');
  const controls = questionCard.querySelector('.q-controls');
  const previous = controls.querySelector('[onclick="prevQuestion()"]');
  const next = controls.querySelector('[onclick="nextQuestion()"]');
  controls.insertBefore(next, controls.firstChild);
  disclosure('Question controls', questionCard, [previous, $('openBtn'), $('lockBtn'), $('questionStrip')]);
  const answersCard = $('liveGrid').closest('.card');
  function syncLive() {
    const ready = !!liveLaunch && liveQuestions().length > 0;
    const running = ready && !!liveLaunch.started;
    empty.hidden = ready;
    actions.hidden = !ready;
    topCard.querySelector('.simple-options').hidden = !ready;
    $('modeSelect').closest('label').hidden = !ready;
    questionCard.hidden = !running;
    answersCard.hidden = !running;
    start.hidden = running;
    finish.hidden = !running;
    $('liveStatus').hidden = !ready;
    $('liveQuizTitle').textContent = ready ? (liveLaunch.quizSnapshot.title || 'Class quiz') : 'Live Class';
    next.disabled = !running || currentQ >= liveQuestions().length - 1;
    previous.disabled = !running || currentQ <= 0;
    if (ready) next.textContent = liveLaunch.mode === 'test' ? 'Next question →' : 'Open next question →';
  }
  const originalLive = window.renderLive;
  window.renderLive = function(...args) { const result = originalLive.apply(this, args); syncLive(); return result; };
  const originalTab = window.showTab;
  window.showTab = function(name) { const result = originalTab(name); if (name === 'live') syncLive(); return result; };
  syncLive();
  showTab('setup');
  showSetupStep('library');
})();
