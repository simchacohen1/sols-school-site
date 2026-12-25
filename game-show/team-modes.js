/* Game Show team and multiple-choice round behavior.
 * UI helpers are opt-in through the teacher's independent mode switches.
 * Team assignment is balanced deterministically from the live roster.
 */
(function () {
  "use strict";
  const isTeacher = /teacher\.html$/i.test(location.pathname);
  // Fixed colors make verbal answers unambiguous when the teacher shares the screen.
  const choiceColors = Object.freeze([
    { label: "Red", bg: "#b42332", fg: "#ffffff" },
    { label: "Blue", bg: "#2056bd", fg: "#ffffff" },
    { label: "Green", bg: "#176b48", fg: "#ffffff" },
    { label: "Yellow", bg: "#ffd842", fg: "#172638" }
  ]);
  const choiceLabel = (choice, i) => (choiceColors[i]?.label || "Choice " + (i + 1)) + ": " + String(choice);
  function spokenQuestion(q) {
    return q && q.q ? "Question: " + q.q + "." : "";
  }
  // Read separately, only once someone has buzzed in.
  function spokenChoices(q) {
    if (!q || !Array.isArray(q.choices) || !q.choices.length) return "";
    return q.choices.map((choice, i) => choiceLabel(choice, i)).join(". ") + ".";
  }
  // The colored choices stay off every screen until someone buzzes in. During a
  // steal they stay up, so the other team can see them before buzzing.
  function choicesOpen(data) {
    return !!(data && data.multipleChoice && data.roundActive === true && (data.buzzedBy || data.stealTeam));
  }
  const rosterOf = data => Object.keys((data && data.scores) || {}).sort((a,b)=>a.localeCompare(b));
  function teamsFor(data) {
    const roster = rosterOf(data);
    return { A: roster.filter((_,i)=>i%2===0), B: roster.filter((_,i)=>i%2===1) };
  }
  function teamFor(name,data) {
    const teams=teamsFor(data);
    return teams.A.includes(name)?"A":teams.B.includes(name)?"B":null;
  }
  function contestantsFor(data,qIndex) {
    const teams=teamsFor(data);
    return {A:teams.A.length?teams.A[qIndex%teams.A.length]:null,
            B:teams.B.length?teams.B[qIndex%teams.B.length]:null};
  }
  function canAnswerChoice(data, name) {
    if (!data || data.roundActive !== true || data.multipleChoice !== true || (data.answerState || data.narrationLocked)) return false;
    if (data.teamMode) return data.helperName ? data.helperName === name : data.buzzedBy === name;
    return data.buzzedBy === name;
  }

  // What a boy needs to know in team mode: his team, who is up now, and when his own turn comes. (Owner 2026-12-23: "What team am I on?", "There's no buzzer!")
  // Returns null outside team mode, else { team, up, line, why }: line is always shown; why says why he cannot buzz ("" when he can).
  function turnInfo(data, name) {
    if (!data || !data.teamMode) return null;
    const team = teamFor(name, data), c = data.contestants || {}, live = data.roundActive === true && !!(c.A && c.B);
    const inRound = live && !!team && c[team] === name;
    const mine = team ? "You are on Team " + team + ". " : "";
    if (!live) return { team, up: false, line: mine + "Waiting for the next question.", why: "" };
    const versus = c.A + " (Team A) vs " + c.B + " (Team B)";
    if (data.answerState) return { team, up: false, line: mine + "This round was " + versus + ".", why: "" };
    if (data.stealTeam) {
      const who = c[data.stealTeam], my = who === name;
      return { team, up: my, line: my ? "Steal! " + mine + "It is your turn." : mine + "Steal: it is " + who + "'s turn, for Team " + data.stealTeam + ".",
        why: my ? "" : "Only " + who + " can buzz now." };
    }
    if (inRound) return { team, up: true, line: "Your turn! " + mine + "You play against " + c[team === "A" ? "B" : "A"] + ".", why: "" };
    let wait = -1; const from = Number(data.teamRoundCount) || 0, most = Math.ceil(rosterOf(data).length / 2);
    for (let k = 0; k < most && wait < 0; k++) { const next = contestantsFor(data, from + k); if (next.A === name || next.B === name) wait = k; }
    return { team, up: false, line: mine + "This round: " + versus + ".",
      why: "Only " + c.A + " and " + c.B + " can buzz now." + (wait === 0 ? " You are next!" : wait > 0 ? " Your turn is in " + (wait + 1) + " rounds." : "") };
  }
  // In multiple choice the server gives the points for an answer. The teacher's button would give them a second time (15 instead of 10, 2026-12-23).
  function alreadyScored(data) { return !!(data && data.teamMode && data.multipleChoice && (data.answerState || data.lastAnswerState)); }

  // Expose pure helpers for regression tests and diagnostics.
  window.GameShowTeamModeLogic = { turnInfo, alreadyScored, teamsFor, teamFor, contestantsFor, canAnswerChoice, choiceColors, choiceLabel, spokenQuestion, spokenChoices, choicesOpen };
  function questionAt(data) {
    return Array.isArray(questions) ? questions[Number(data?.qIndex)||0] : null;
  }

  if (isTeacher) {
    const setup=document.querySelector("#tabSetup .setup-grid");
    const buzzerCard=[...setup.querySelectorAll(".card")].find(el=>el.querySelector("#delayToggle"));
    const teamModeMount=document.getElementById("teamModeMount");
    if (setup && buzzerCard) {
      const card=document.createElement("section");
      card.className="card";
      card.innerHTML='<h3>Game modes</h3><p class="hint">Choose each mode independently. Team contestants rotate through the class roster.</p>'+
        '<label class="setting"><span class="label"><b>Team Mode</b><span>Two balanced teams; one contestant per team each round.</span></span><span class="ctrl"><input type="checkbox" class="switch" id="teamModeToggle" aria-label="Team Mode"></span></label>'+
        '<label class="setting"><span class="label"><b>Multiple Choice</b><span>Students choose from the answers you add to each question.</span></span><span class="ctrl"><input type="checkbox" class="switch" id="multipleChoiceToggle" aria-label="Multiple Choice"></span></label>'+
        '<label class="setting"><span class="label"><b>Read question and colored choices aloud</b><span>Reads the question first (buzzers lock until it ends), then the choices once someone buzzes in.</span></span><span class="ctrl"><input type="checkbox" class="switch" id="readChoicesToggle" aria-label="Read question and colored choices aloud"></span></label>'+
        '<label class="setting"><span class="label"><b>Play a little music during announcements</b><span>Original gentle game-show jingle; off by default</span></span><span class="ctrl"><input type="checkbox" class="switch" id="regularJingleToggle" aria-label="Music during game show announcements"></span></label>'+
        '<button class="btn" type="button" id="stopNarrationBtn">Stop reading and open buzzers</button>'+
        '<div id="teamModeSummary" class="status-line" aria-live="polite"></div>';
      if (teamModeMount && typeof teamModeMount.replaceWith === "function") teamModeMount.replaceWith(card);
      else buzzerCard.insertAdjacentElement("afterend",card);
      const save=()=>gameRef.update({
        teamMode:document.getElementById("teamModeToggle").checked,
        multipleChoice:document.getElementById("multipleChoiceToggle").checked,
        readChoices:document.getElementById("readChoicesToggle").checked,
        regularJingle:document.getElementById("regularJingleToggle").checked
      }).catch(()=>{document.getElementById("teamModeSummary").textContent="Could not save game modes.";});
      document.getElementById("teamModeToggle").addEventListener("change",save);
      document.getElementById("multipleChoiceToggle").addEventListener("change",save);
      document.getElementById("readChoicesToggle").addEventListener("change",save);
      document.getElementById("regularJingleToggle").addEventListener("change",save);
    }

    // Extend the existing question editor without changing legacy questions.
    const originalCreate=window.createQuestionRow;
    const originalSave=window.saveEditor;
    window.createQuestionRow=function(q,ans,choices,correctIndex){
      return originalCreate(q||"",ans||"",choices,correctIndex);
    };
    window.renderEditor=function(data){
      const list=document.getElementById("editorList");list.replaceChildren();
      (data||[]).forEach(item=>list.appendChild(window.createQuestionRow(item.q,item.ans,item.choices,item.correctIndex)));
    };
    window.saveEditor=function(){
      const rows=[...document.querySelectorAll("#editorList > .editor-row")];
      const next=rows.map(row=>{
        const choices=(row.querySelector(".row-choices")?.value||"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
        const correct=Number(row.querySelector(".row-correct")?.value);
        const item={q:row.querySelector(".row-q").value.trim(),ans:row.querySelector(".row-ans").value.trim()};
        if(choices.length){item.choices=choices;if(Number.isInteger(correct)&&correct>0&&correct<=choices.length)item.correctIndex=correct-1;}
        return item;
      }).filter(item=>item.q||item.ans);
      if(!next.length){alert("There's nothing to save - add at least one question first.");return;}
      if(document.getElementById("multipleChoiceToggle")?.checked&&next.some(q=>!q.choices?.length||!Number.isInteger(q.correctIndex))){
        alert("For Multiple Choice, add answer choices and the correct choice number to every question.");return;
      }
      setRef.set({title:ACTIVE_SET_TITLE,questions:next}).then(()=>{
        document.getElementById("soundStatus").textContent="Saved ("+next.length+" questions)";
        closeEditor();
      }).catch(err=>{document.getElementById("soundStatus").textContent="Save error: "+err.message;});
    };

    const teacherBoard = document.createElement("div");
    teacherBoard.id = "teacherColorChoices";
    teacherBoard.setAttribute("aria-label", "Multiple-choice answer colors");
    teacherBoard.style.cssText = "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;width:100%;margin:10px auto;max-width:950px;";
    const questionCard = document.querySelector("#tabPlay .qcard");
    if (questionCard) questionCard.insertBefore(teacherBoard, questionCard.querySelector("#answer"));
    const colorsCss = choiceColors.map((c, i) => ".gs-color-choice:nth-child(" + (i + 1) + "){background:" + c.bg + ";color:" + c.fg + ";}").join("");
    const style = document.createElement("style");
    style.textContent = "#teacherColorChoices[hidden]{display:none!important}.gs-color-choice{border-radius:12px;padding:12px;min-width:0;font-weight:800;font-size:clamp(15px,1.6vw,24px);overflow-wrap:anywhere;text-align:center;border:2px solid #fff8;}" + colorsCss;
    document.head.appendChild(style);
    function renderTeacherChoices(data) {
      const q = questionAt(data);
      teacherBoard.replaceChildren();
      teacherBoard.hidden = !(choicesOpen(data) && q?.choices?.length);
      if (teacherBoard.hidden) return;
      q.choices.forEach((answer, i) => {
        const cell = document.createElement("div");
        cell.className = "gs-color-choice";
        cell.textContent = choiceLabel(answer, i);
        teacherBoard.appendChild(cell);
      });
    }

    let currentSpeech = null;
    let cloudSpeechToken = null;
    let narrationTimeout = null;
    let readingChoices = false;
    let myRoundToken = null; // only the screen that opened the round reads its choices
    let lastBuzzKey = null;
    function cancelSpeech() {
      readingChoices = false;
      cloudSpeechToken = null;
      window.GameShowPartyAudio?.stopSpeech();
      window.GameShowPartyAudio?.music(false);
      if (narrationTimeout) clearTimeout(narrationTimeout);
      narrationTimeout = null;
      currentSpeech = null;
      try { window.speechSynthesis?.cancel(); } catch (_) {}
    }
    function releaseNarration(token) {
      if (!token) return;
      if (narrationTimeout) clearTimeout(narrationTimeout);
      narrationTimeout = null;
      currentSpeech = null;
      cloudSpeechToken = null;
      window.GameShowPartyAudio?.music(false);
      const delay = document.getElementById("delayToggle")?.checked
        ? (Number(document.getElementById("delaySeconds")?.value) || 10) * 1000 : 0;
      gameRef.transaction(current => {
        if (!current || current.roundToken !== token || !current.narrationLocked) return;
        const unlockAt = serverNow() + delay;
        current.narrationLocked = false;
        current.buzzUnlockAt = unlockAt;
        current.buzzOpenAt = unlockAt;
        return current;
      }, (err, committed) => {
        if (err) document.getElementById("soundStatus").textContent = "Could not open buzzers after reading. Use the stop-reading button.";
        else if (committed) document.getElementById("soundStatus").textContent = delay
          ? "Reading complete. Buzzer countdown started." : "Reading complete. Buzzers open!";
      });
    }
    function speakAndRelease(q,token) {
      if(!token)return;
      const status=document.getElementById("soundStatus");
      const content="Alright contestants, here we go! "+spokenQuestion(q)+" Get ready to buzz in!";
      if(!content){releaseNarration(token);return;}
      cancelSpeech();
      status.textContent="🎤 Game-show host is reading the question. Buzzers locked.";
      const engine=window.GameShowPartyAudio;
      if(engine) {
        const localToken={token};cloudSpeechToken=localToken;
        if(document.getElementById("regularJingleToggle")?.checked)engine.music(true);
        narrationTimeout=setTimeout(()=>{
          if(cloudSpeechToken!==localToken)return;
          cancelSpeech();status.textContent="Announcer timed out. Opening buzzers.";
          releaseNarration(token);
        },90000);
        engine.speak(content).then(()=>{
          if(cloudSpeechToken===localToken)releaseNarration(token);
        }).catch(()=>{
          if(cloudSpeechToken===localToken)releaseNarration(token);
        });
        return;
      }
      if(!window.speechSynthesis || !window.SpeechSynthesisUtterance){
        status.textContent="Voice unavailable. Opening buzzers.";releaseNarration(token);return;
      }
      const utterance=new SpeechSynthesisUtterance(content);
      utterance.lang="en-US";utterance.rate=1.02;
      currentSpeech=utterance;
      utterance.onend=()=>{if(currentSpeech===utterance)releaseNarration(token);};
      utterance.onerror=()=>{if(currentSpeech===utterance)releaseNarration(token);};
      narrationTimeout=setTimeout(()=>{if(currentSpeech===utterance){cancelSpeech();releaseNarration(token);}},90000);
      try{window.speechSynthesis.speak(utterance);}catch(_){releaseNarration(token);}
    }
    function readChoicesAloud(q) {
      const text = spokenChoices(q);
      if (!text) return;
      cancelSpeech();
      const status = document.getElementById("soundStatus");
      const content = "Here are the choices. " + text;
      const token = {};
      const finish = () => {
        if (cloudSpeechToken !== token) return;
        cancelSpeech();
        status.textContent = "";
      };
      cloudSpeechToken = token;
      readingChoices = true;
      status.textContent = "🎤 Reading the colored choices.";
      narrationTimeout = setTimeout(finish, 90000);
      const engine = window.GameShowPartyAudio;
      if (engine) {
        if (document.getElementById("regularJingleToggle")?.checked) engine.music(true);
        engine.speak(content).then(finish, finish);
        return;
      }
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) { finish(); return; }
      const utterance = new SpeechSynthesisUtterance(content);
      utterance.lang = "en-US"; utterance.rate = 1.02;
      utterance.onend = utterance.onerror = finish;
      currentSpeech = utterance;
      try { window.speechSynthesis.speak(utterance); } catch (_) { finish(); }
    }
    // Each new buzz (a steal too) reads the choices; answering or clearing the buzzer stops the reading.
    function followBuzz(data) {
      const key = choicesOpen(data) && data.buzzedBy && !data.answerState
        ? data.roundToken + "|" + (data.stealTeam || "") + "|" + data.buzzedBy : null;
      if (key === lastBuzzKey) return;
      lastBuzzKey = key;
      if (key && data.readChoices && myRoundToken && data.roundToken === myRoundToken) readChoicesAloud(questionAt(data));
      else if (readingChoices) cancelSpeech();
    }
    document.getElementById("stopNarrationBtn")?.addEventListener("click", () => {
      cancelSpeech();
      const token = lastGameData?.roundToken;
      releaseNarration(token);
    });

    // The teacher opens a round only after assigning the fair rotating contestants.
    window.startQuestion=function(options={}){
      ensureAudioAwake();
      const data=lastGameData||{};
      const qIndex=Number.isInteger(options.qIndex)?options.qIndex:(Number(data.qIndex)||0), q=questions?.[qIndex];
      if(!q){document.getElementById("soundStatus").textContent="Add a question before starting the round.";return;}
      const teamMode=!!document.getElementById("teamModeToggle")?.checked;
      const mc=!!document.getElementById("multipleChoiceToggle")?.checked;
      const shouldStart = options.startImmediately !== false;
      const narrate = shouldStart && mc && !!document.getElementById("readChoicesToggle")?.checked;
      const roundToken = serverNow() + ":" + qIndex + ":" + (Number(data.teamRoundCount)||0);
      if(mc&&(!q.choices?.length||!Number.isInteger(q.correctIndex))){
        document.getElementById("soundStatus").textContent="Add choices and mark the correct choice before starting.";return;
      }
      const now=serverNow(),delayOn=document.getElementById("delayToggle").checked;
      const unlockAt=delayOn?now+(parseInt(document.getElementById("delaySeconds").value)||10)*1000:now;
      const rotation=Number(data.teamRoundCount)||0;
      const contestants=teamMode?contestantsFor(data,rotation):null;
      if(shouldStart&&teamMode&&(!contestants.A||!contestants.B)){
        document.getElementById("soundStatus").textContent="Team Mode needs at least two students in the game.";return;
      }
      cancelSpeech();
      myRoundToken = shouldStart ? roundToken : null;
      gameRef.update({
        qIndex,showStarted:options.showStarted === true ? true : !!data.showStarted,
        roundActive:shouldStart,revealed:false,buzzedBy:null,selectedPlayer:null,buzzPool:null,
        buzzUnlockAt:narrate ? 0 : (shouldStart ? unlockAt : 0),
        buzzOpenAt:narrate ? 0 : (shouldStart ? unlockAt : 0),
        narrationLocked:narrate,roundToken,readChoices:!!document.getElementById("readChoicesToggle")?.checked,
        teamMode,multipleChoice:mc,contestants:shouldStart?contestants:null,
        teamRoundCount:teamMode&&shouldStart?rotation+1:rotation,
        helperName:null,answerState:null,lastAnswerState:null,stealTeam:null,stealUsed:false
      }).then(() => {
        if (narrate) speakAndRelease(q, roundToken);
      }).catch(err => {
        document.getElementById("soundStatus").textContent = "Could not start round: " + err.message;
      });
    };
    // Do not open the next buzzer for even a moment before narration starts.
    window.startGameShow=function(){
      window.startQuestion({showStarted:true});
    };
    window.goToQuestion=function(index){
      if (document.getElementById("jumpMenu")) document.getElementById("jumpMenu").open=false;
      window.startQuestion({qIndex:index,startImmediately:!!lastGameData?.showStarted});
    };
    const originalAdjust=window.adjustSelectedScore;
    window.adjustSelectedScore=function(delta){
      const data=lastGameData||{};
      if(!data.teamMode){originalAdjust(delta);return;}
      const selected=data.selectedPlayer;
      const team=teamFor(selected,data);
      if(!team){alert("Select a contestant on a team first.");return;}
      const amount=delta>0?10:-5;
      if(alreadyScored(data)&&!confirm("The points for this answer were already added by themselves.\n\nGive Team "+team+" "+(amount>0?"another +":"another ")+amount+"?"))return;
      gameRef.child("teamScores/"+team).transaction(n=>(Number(n)||0)+amount);
      document.getElementById("soundStatus").textContent="Team "+team+" gets "+(amount>0?"+":"")+amount+" points.";
    };
    gameRef.on("value",snap=>{
      const data=snap.val()||{};
      const setupStart=document.getElementById("setupStartGameBtn");
      if(setupStart)setupStart.hidden=!!data.showStarted;
      const team=document.getElementById("teamModeToggle");
      const mc=document.getElementById("multipleChoiceToggle");
      if(team)team.checked=!!data.teamMode;if(mc)mc.checked=!!data.multipleChoice;
      const reader=document.getElementById("readChoicesToggle");
      if(reader)reader.checked=!!data.readChoices;
      const jingle=document.getElementById("regularJingleToggle");
      if(jingle)jingle.checked=!!data.regularJingle;
      renderTeacherChoices(data);
      followBuzz(data);
      // In team mode the two buttons give 10 and take 5, so that is what they say.
      document.querySelectorAll(".score-btn").forEach((b,i)=>{b.textContent=data.teamMode?(i?"−5":"+10"):(i?"−1":"+1");b.setAttribute("aria-label",data.teamMode?(i?"Take 5 points from the team":"Give the team 10 points"):(i?"Subtract one point":"Add one point"));});
      const summary=document.getElementById("teamModeSummary");
      if(summary){
        if(data.teamMode){
          const teams=teamsFor(data);
          summary.textContent="Team A ("+(data.teamScores?.A||0)+"): "+(teams.A.join(", ")||"waiting")+
            " · Team B ("+(data.teamScores?.B||0)+"): "+(teams.B.join(", ")||"waiting");
          if(data.contestants)summary.textContent+=" · This round: "+(data.contestants.A||"—")+" vs "+(data.contestants.B||"—");
          if(alreadyScored(data))summary.textContent+=" · Points were added by themselves.";
        }else summary.textContent="";
      }
    });
  } else {
    const panel=document.querySelector("#gameArea .panel");
    if(panel){
      const area=document.createElement("section");
      area.id="answerChoiceArea";area.className="answer-choice-area";area.hidden=true;
      area.innerHTML='<div class="team-label" id="myTeamLabel"></div><div id="helperPicker" hidden><label for="helperSelect">Choose one teammate to help</label><select id="helperSelect"></select><button type="button" id="askHelperBtn">Ask this teammate</button></div><div id="choiceButtons"></div><div id="answerFeedback" aria-live="polite"></div>';
      const style=document.createElement("style");
      style.textContent="#answerChoiceArea{margin-top:16px;padding:14px;border:2px solid #7ec8ff;border-radius:16px;background:#09203c}#answerChoiceArea[hidden],[hidden]{display:none!important}#answerChoiceArea button,#answerChoiceArea select{font:700 16px Arial,sans-serif;margin:5px;padding:10px 14px;border-radius:10px;cursor:pointer}#answerChoiceArea #choiceButtons{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}#answerChoiceArea #choiceButtons button{width:100%;margin:0;padding:14px;font-size:18px;overflow-wrap:anywhere;text-align:left;background:#f4f9ff;color:#10243d;border:2px solid #7ec8ff}.team-label{font-weight:800;margin-bottom:8px}#answerFeedback{font-weight:800;margin-top:8px}"+
        // All four choices must fit without scrolling: the buzzer steps aside once it is used, and shrinks during a steal.
        ".choices-open .buzz-wrap{width:112px;height:112px}.choices-open .buzz-btn{font-size:17px;inset:10px}.choices-open .key-hint,.choices-open.buzz-taken .buzz-wrap{display:none}";
      style.textContent+="#turnLine{margin:8px 0 0;padding:7px 12px;border-radius:10px;background:#12345a;color:#fff;font:700 17px/1.35 Arial,sans-serif;overflow-wrap:anywhere}#turnLine.up{background:#ffd76a;color:#3a2500}#turnLine[hidden]{display:none}@media(max-height:760px){#answerChoiceArea{margin-top:6px;padding:8px}#answerChoiceArea #choiceButtons{gap:7px}#answerChoiceArea #choiceButtons button{padding:8px 12px}#turnLine{margin-top:4px;padding:5px 12px;font-size:16px}#answerFeedback{margin-top:4px}}";
      document.head.appendChild(style);panel.appendChild(area);
      // Whose turn it is, right under the question, for every boy, all the time.
      const turn=document.createElement("div");turn.id="turnLine";turn.hidden=true;turn.setAttribute("aria-live","polite");
      const under=document.getElementById("qtext");if(under)under.insertAdjacentElement("afterend",turn);else panel.prepend(turn);
      document.getElementById("askHelperBtn").addEventListener("click",()=>{
        const helper=document.getElementById("helperSelect").value;
        if(helper)sendTurn({action:"helper",helper});
      });
    }
    const originalBuzz=window.buzzIn;
    window.buzzIn=function(){
      const data=lastData||{};
      if(!data.teamMode){originalBuzz();return;}
      if(!data.roundActive||!data.contestants||![data.contestants.A,data.contestants.B].includes(myName))return;
      if(data.stealTeam&&teamFor(myName,data)!==data.stealTeam)return;
      if(data.buzzedBy||!myName)return;
      // The server checks the turn again and picks the earliest press.
      originalBuzz();
    };

    // The server checks whose turn it is, knows the right answer and keeps the score.
    let sending=false;
    function sendTurn(body){
      // A teacher's demo: his answer stays on his screen and never goes to the class game.
      if(typeof teacherPreview!=="undefined"&&teacherPreview){document.getElementById("answerFeedback").textContent="Teacher demo: your answer shows only here and never scores.";return;}
      if(sending)return;
      sending=true;
      const feedback=document.getElementById("answerFeedback");
      const data=lastData||{};
      postGameShowAction({...body,qIndex:Number(data.qIndex)||0,roundToken:data.roundToken||""}).then(({ok,result})=>{
        if(!ok)feedback.textContent=result.error||"Could not submit. Try again.";
      }).catch(()=>{feedback.textContent="Could not submit. Try again.";}).finally(()=>{sending=false;});
    }

    function updateChoices(data){
      const area=document.getElementById("answerChoiceArea");if(!area)return;
      const q=questionAt(data),team=teamFor(myName,data);
      const eligibleContestant=!!(data.contestants&&data.contestants[team]===myName);
      const isHelper=data.helperName===myName;
      const myTeamLabel=document.getElementById("myTeamLabel");
      myTeamLabel.textContent=data.teamMode&&!team?"Waiting for team assignment.":"";   // his team is in the turn line
      const info=turnInfo(data,myName),turn=document.getElementById("turnLine");
      if(turn){turn.hidden=!info;turn.textContent=info?info.line:"";turn.classList.toggle("up",!!(info&&info.up));}
      const choiceActor=canAnswerChoice(data,myName);
      const choicesShown=choicesOpen(data)&&!!q?.choices?.length;
      document.body.classList.toggle("choices-open",choicesShown);
      document.body.classList.toggle("buzz-taken",!!data.buzzedBy);
      // Before a buzz nothing shows here, never the choices.
      area.hidden=!(choicesShown||!!myTeamLabel.textContent);
      if(!choicesShown){
        document.getElementById("choiceButtons").replaceChildren();
        document.getElementById("helperPicker").hidden=true;
        document.getElementById("answerFeedback").textContent="";
        return;
      }
      const picker=document.getElementById("helperPicker");
      picker.hidden=!(data.teamMode&&data.multipleChoice&&data.buzzedBy===myName&&!data.helperName&&!data.answerState);
      const select=document.getElementById("helperSelect");
      if(picker.hidden===false){
        const teamRoster=teamsFor(data)[team]||[];
        select.replaceChildren(...teamRoster.filter(n=>n!==myName).map(name=>{const o=document.createElement("option");o.value=name;o.textContent=name;return o;}));
        document.getElementById("askHelperBtn").disabled=!select.options.length;
      }
      const buttons=document.getElementById("choiceButtons");buttons.replaceChildren();
      q.choices.forEach((choice,index)=>{
        const button=document.createElement("button");
        button.type="button";
        button.textContent=choiceLabel(choice,index);
        const color=choiceColors[index];
        if(color){button.style.background=color.bg;button.style.color=color.fg;button.style.borderColor=color.fg;}
        button.style.fontWeight="900";
        button.disabled=!choiceActor;
        button.setAttribute("aria-label",choiceLabel(choice,index));
        button.addEventListener("click",()=>sendTurn({action:"answer",choice:index}));
        buttons.appendChild(button);
      });
      document.getElementById("answerFeedback").textContent=data.answerState
        ? (data.answerState.outcome==="correct"?"Correct! Points were added automatically.":"Not quite. The answer is revealed.")
        : choiceActor ? (isHelper?"You are helping. Choose an answer for your team.":data.stealTeam?"The other team missed. Choose an answer to steal.":"Choose an answer, or ask one teammate to help.")
        : data.buzzedBy ? "Waiting for the selected player to answer."
        : "Team "+data.stealTeam+" can buzz in to steal.";
    }
    const originalRender=window.renderGameSnapshot;
    window.renderGameSnapshot=function(snapshot){originalRender(snapshot);updateChoices(snapshot.val()||{});};
    gameRef.on("value",snap=>updateChoices(snap.val()||{}));
    const originalAvail=window.updateBuzzAvailability;
    window.updateBuzzAvailability=function(){
      originalAvail();
      const data=lastData||{};
      if (data.narrationLocked) {
        const b=document.getElementById("buzzBtn");
        b.disabled=true;
        document.getElementById("countdown").textContent="Listen to the question…";
      }
      if(data.teamMode){
        const team=teamFor(myName,data);
        const eligible=!!(data.contestants&&data.contestants[team]===myName&&(!data.stealTeam||data.stealTeam===team));
        if(!eligible){const b=document.getElementById("buzzBtn");b.disabled=true;const info=turnInfo(data,myName);document.getElementById("countdown").textContent=data.buzzedBy?"":(info?info.why:"");}
      }
    };
  }
})();

// Show the team score summary on the Play screen, just above Contestants.
(function moveTeamSummaryToPlay(){
  if(typeof setInterval!=="function"||typeof document==="undefined"||!document||typeof document.getElementById!=="function")return;
  let tries=0;
  const timer=setInterval(()=>{
    const summary=document.getElementById('teamModeSummary');
    const board=document.getElementById('board');
    if(summary&&board&&board.parentElement){
      board.parentElement.insertBefore(summary,board);
      summary.style.fontWeight='800';
      summary.style.fontSize='20px';
      summary.style.margin='8px 0 12px';
      summary.style.color='#fff';
      clearInterval(timer);
    }else if(++tries>40){clearInterval(timer);}
  },250);
})();

// Early-buzz penalty (student screen only): pressing BUZZ before the round
// opens locks that student out until 1.5 seconds AFTER the round opens.
(function earlyBuzzPenalty(){
  if(typeof window==="undefined"||typeof document==="undefined"||!document||typeof document.getElementById!=="function")return;
  const btn=document.getElementById("buzzBtn");
  if(!btn||typeof window.buzzIn!=="function")return;
  const PENALTY_MS=1500;
  let earlyAt=0, earlyRound=null;
  const now=()=>(typeof serverNow==="function"?serverNow():Date.now());
  const data=()=>{try{return lastData;}catch(e){return null;}};
  const roundKey=d=>d&&d.roundActive===true?String(d.roundToken||((d.buzzOpenAt||0)+":"+(d.qIndex||0))):null;
  const openAt=d=>Number(d&&d.buzzUnlockAt)||Number(d&&d.buzzOpenAt)||0;
  const isOpen=(d,t)=>!!d&&d.roundActive===true&&!d.buzzedBy&&!d.narrationLocked&&t>=openAt(d);
  function penaltyEndsAt(d){
    if(!earlyAt||!d||d.roundActive!==true)return 0;
    const key=roundKey(d);
    const applies=(earlyRound!==null&&earlyRound===key)||(earlyRound===null&&openAt(d)>=earlyAt);
    if(!applies)return 0;
    if(d.narrationLocked||now()<openAt(d))return Infinity;
    return openAt(d)+PENALTY_MS;
  }
  function say(text){const s=document.getElementById("status");if(s)s.textContent=text;}
  // Keep the button clickable so an early press can be caught; show it dimmed instead.
  const style=document.createElement("style");
  style.textContent=".buzz-btn.buzz-locked{opacity:.45;filter:grayscale(.7);}";
  document.head.appendChild(style);
  Object.defineProperty(btn,"disabled",{configurable:true,get(){return false;},set(v){btn.classList.toggle("buzz-locked",!!v);}});
  const inner=window.buzzIn;
  window.buzzIn=function(){
    const d=data(), t=now();
    if(d&&d.buzzedBy)return inner();
    const until=penaltyEndsAt(d);
    if(t<until){say("Too early! You can buzz 1.5 seconds after it opens.");return;}
    if(!isOpen(d,t)){
      earlyAt=t; earlyRound=roundKey(d);
      btn.classList.add("buzz-locked");
      say("Too early! Wait until 1.5 seconds after the buzzer opens.");
      return;
    }
    return inner();
  };
  setInterval(()=>{
    const d=data(), until=penaltyEndsAt(d), t=now();
    if(until&&t<until){btn.classList.add("buzz-locked");}
    else if(earlyAt&&until&&t>=until){earlyAt=0;earlyRound=null;say("");}
  },200);
})();
