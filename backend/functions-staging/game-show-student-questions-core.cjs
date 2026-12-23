'use strict';
const oneLockServer=require('./one-lock-server.cjs');

function safeQuestion(q){
  if(typeof q==='string')return q;
  if(!q||typeof q!=='object')return null;
  const out={};
  for(const key of ['q','question','choices','options','image','audio'])if(q[key]!==undefined)out[key]=q[key];
  // Students may see the prompt and choices, but never the answer or answer key.
  return out;
}

// lockOpen = the one lock says Game Show is open for this boy right now (openByOneLock below).
function isActiveStudentAccess(identity,classSnap,memberSnap,lockOpen=false){
  return identity?.b3StudentRole==='student'
    && Boolean(identity.b3StudentId)
    && Boolean(identity.b3ClassId)
    && classSnap?.exists?.()
    && classSnap.child('active').val()===true
    && (lockOpen===true||classSnap.child('toolGrants/game-show').val()===true)
    && memberSnap?.exists?.()
    && memberSnap.child('active').val()===true;
}

// "What's open, when" decides which boys see Game Show, but the server only looked at the older per-class tool switch
// (toolGrants). 18 classes never had that switch, so their boys got the page and every question and buzz was refused
// (bug reports, 22 Dec 2026). The old switch still counts too. The lock cannot be read: not open.
async function openByOneLock(store,{workspaceId,classId,studentId,now=Date.now()}){
  try{
    if(!await oneLockServer.isOn(store,workspaceId,classId))return false;
    return (await oneLockServer.forBoy(store,{workspaceId,studentId,classId,item:'game-show',now})).open===true;
  }catch(error){console.warn('Game Show one lock',error?.message);return false;}
}

function canAcceptStudentBuzz(current,now){
  return Boolean(current)
    && current.roundActive===true
    && !current.buzzedBy
    && current.narrationLocked!==true
    && Number(now)>=(Number(current.buzzUnlockAt)||0);
}

// ---- Fair buzzer: the earliest PRESS wins, not the earliest arrival ----
const BUZZ_WINDOW_MS=300;   // how long to keep collecting presses after the first one arrives
const MAX_PRESS_LAG_MS=2000; // a press is never credited as older than this, so a made-up time gains little
const CLOCK_SLACK_MS=500;   // a page's estimate of the server clock may run slightly ahead

// The press time to credit, or null when the claimed time must be refused.
function creditedPressTime(current,claimed,now){
  const openAt=Number(current?.buzzUnlockAt)||0;
  if(claimed===undefined||claimed===null)return now; // a page loaded before this change
  if(typeof claimed!=='number'||!Number.isFinite(claimed))return null;
  if(claimed<openAt||claimed>now+CLOCK_SLACK_MS)return null;
  return Math.min(now,Math.max(claimed,now-MAX_PRESS_LAG_MS));
}

// Same split as teamsFor() in game-show/team-modes.js.
function teamOf(name,current){
  const i=Object.keys(current.scores||{}).sort((a,b)=>a.localeCompare(b)).indexOf(name);
  return i<0?null:i%2===0?'A':'B';
}
function teamAllowsBuzz(current,name){
  if(!current.teamMode)return true;
  const c=current.contestants;
  if(!c||(c.A!==name&&c.B!==name))return false;
  return !current.stealTeam||teamOf(name,current)===current.stealTeam;
}
const buzzRound=current=>String(current.roundToken||(String(current.buzzOpenAt||0)+':'+(current.qIndex||0)));

// Records one press. Returns the updated game, or undefined when it is refused.
function recordBuzz(current,name,claimed,now){
  if(!canAcceptStudentBuzz(current,now)||!teamAllowsBuzz(current,name))return undefined;
  const at=creditedPressTime(current,claimed,now);
  if(at===null)return undefined;
  if(current.revealDelayOn&&!current.teamMode){
    // The teacher's screen picks from this pool after its own window.
    current.buzzPool=current.buzzPool||{};
    if(current.buzzPool[name])return undefined;
    current.buzzPool[name]=at;
    return current;
  }
  const round=buzzRound(current);
  if(!current.buzzWindow||current.buzzWindow.round!==round)current.buzzWindow={round,openedAt:now,presses:{}};
  current.buzzWindow.presses=current.buzzWindow.presses||{};
  if(current.buzzWindow.presses[name]===undefined)current.buzzWindow.presses[name]=at;
  return current;
}

// Ends the window and names the earliest press. Returns undefined when there is nothing left to settle.
function settleBuzz(current){
  const w=current?.buzzWindow;
  if(!w||current.roundActive!==true||current.buzzedBy||w.round!==buzzRound(current))return undefined;
  const order=Object.entries(w.presses||{}).sort((a,b)=>a[1]-b[1]||a[0].localeCompare(b[0]));
  if(!order.length)return undefined;
  const name=order[0][0],round=String(current.buzzOpenAt||0)+':'+(current.qIndex||0);
  if(current.lastWinnerRound!==round){current.lastWinnerStreak=current.lastWinner===name?(Number(current.lastWinnerStreak)||0)+1:1;current.lastWinner=name;current.lastWinnerRound=round;}
  current.buzzedBy=name;current.selectedPlayer=name;
  if(current.teamMode)current.helperName=null;
  else{current.answeredPlayers=current.answeredPlayers||{};current.answeredPlayers[name]=true;}
  current.buzzWindow=null;
  return current;
}

// ---- Answers and helpers: boys cannot write the live game, so the server does it ----
function canAnswer(current,name){
  if(!current||current.roundActive!==true||current.multipleChoice!==true||current.answerState||current.narrationLocked)return false;
  return (current.teamMode&&current.helperName?current.helperName:current.buzzedBy)===name;
}
// A tap meant for an earlier question or round must never count for this one.
const sameRound=(current,claim)=>Number(claim.qIndex)===(Number(current.qIndex)||0)&&String(claim.roundToken||'')===String(current.roundToken||'');

// +10 right, -5 wrong. A team's first miss opens one steal for the other team. Undefined when refused.
function answerChoice(current,name,claim,correctIndex,now){
  if(!canAnswer(current,name)||!sameRound(current,claim))return undefined;
  const team=teamOf(name,current);
  if(current.teamMode&&!team)return undefined;
  const correct=claim.choice===correctIndex,points=correct?10:-5;
  if(current.teamMode){
    current.teamScores={A:0,B:0,...(current.teamScores||{})};
    current.teamScores[team]=(Number(current.teamScores[team])||0)+points;
  }else{
    current.scores=current.scores||{};
    current.scores[name]=(Number(current.scores[name])||0)+points;
  }
  const outcome={outcome:correct?'correct':'incorrect',by:name,team:team||null,choice:claim.choice,at:now};
  if(!correct&&current.teamMode&&!current.stealUsed){
    current.lastAnswerState=outcome;current.answerState=null;
    current.stealTeam=team==='A'?'B':'A';current.stealUsed=true;
    current.buzzedBy=null;current.selectedPlayer=null;current.helperName=null;
  }else{
    current.answerState=outcome;current.revealed=true;current.stealTeam=null;
  }
  return current;
}

// The boy who buzzed may hand the answer to one teammate.
function chooseHelper(current,name,claim){
  const helper=claim.helper;
  if(!current||!current.teamMode||current.multipleChoice!==true||current.roundActive!==true||current.answerState
    ||current.buzzedBy!==name||current.helperName||!sameRound(current,claim))return undefined;
  if(typeof helper!=='string'||helper===name||!teamOf(helper,current)||teamOf(helper,current)!==teamOf(name,current))return undefined;
  current.helperName=helper;
  return current;
}

module.exports={safeQuestion,isActiveStudentAccess,openByOneLock,canAcceptStudentBuzz,BUZZ_WINDOW_MS,creditedPressTime,recordBuzz,settleBuzz,answerChoice,chooseHelper};
