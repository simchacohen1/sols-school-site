/* Staging only (fun-torah-tools-staging): the live Yiddish function is never called. Practice runs here in
   the browser tab and is kept in sessionStorage, so both stories can be tried with fictional accounts.
   Add ?stagingStory1Done=1 to the page address to start as a boy who has finished Story 1 (Story 2 does not need it).
   Story 2 steps start closed, as on live until the teacher opens them. Add ?stagingStory2Open=N (0 to 8) to
   play a teacher who opened the first N steps; it is remembered in this tab. */
window.YiddishStagingFixture=(function(){
  const KEY='yiddishStagingProgress';
  const load=()=>{try{return JSON.parse(sessionStorage.getItem(KEY))||{}}catch(e){return {}}};
  const save=v=>{try{sessionStorage.setItem(KEY,JSON.stringify(v))}catch(e){}};
  const shuffle=a=>a.map(v=>({v,n:Math.random()})).sort((x,y)=>x.n-y.n).map(x=>x.v);
  function story1Config(classId){
    const words=window.YIDDISH_CONTENT?.words||[];
    const sections=Array.from({length:4},(_,g)=>({start:g*300,end:g===3?1194:(g+1)*300,first:[0,10,17,26][g],last:[9,16,25,35][g],verified:true,words:words.filter(w=>w.group===g).map(w=>w.id)}));
    return {version:0,sections,unlocked:{[classId]:4},unlockedSteps:{[classId]:8}};
  }
  function story2Config(classId){
    const s=window.YIDDISH_STORY_2_CONTENT;if(!s)return null;
    const q=new URLSearchParams(location.search).get('stagingStory2Open');
    if(q!==null&&/^\d+$/.test(q)){try{sessionStorage.setItem('yiddishStagingStory2Open',String(Math.min(Number(q),s.steps.length)))}catch(e){}}
    let open=0;try{open=Math.min(Number(sessionStorage.getItem('yiddishStagingStory2Open'))||0,s.steps.length)}catch(e){}
    const sectionsOpen=s.sections.reduce((acc,sec)=>{const before=s.sections.slice(0,acc.i).reduce((k,x)=>k+Math.max(1,Math.ceil(x.words.length/4)),0);if(open>before)acc.n=acc.i+1;acc.i++;return acc},{i:0,n:0}).n;
    return {version:0,sections:structuredClone(s.sections),unlocked:{[classId]:sectionsOpen},unlockedSteps:{[classId]:open}};
  }
  const done=(c,p)=>{const ids=c.sections.flatMap(s=>s.words);return ids.length>0&&ids.every(id=>Number(p?.[id]?.rounds)>=1)};
  const pub=r=>r&&{id:r.id,group:r.group,part:r.part,index:r.index,total:r.items.length,finished:r.index===r.items.length,question:r.items[r.index]||null};
  return async function call(action,data){
    const classId=String(data.classId||sessionStorage.getItem('b3Games_studentClass')||'TEST-ALEF');
    const studentId=String(data.studentId||sessionStorage.getItem('b3Games_studentId')||'staging-student');
    const student={id:studentId,name:sessionStorage.getItem('b3Games_studentName')||'Staging Student',classId};
    if(action==='login')return {token:'staging-yiddish-session',student};
    if(action==='teacherStory1Words')return {classId,story1Words:story1Config(classId).sections.flatMap(s=>s.words)};
    if(action.startsWith('teacher'))throw new Error('This Yiddish action is not enabled on staging.');
    const all=load(),c1=story1Config(classId),c2=story2Config(classId);
    all[1]=all[1]||{words:{}};all[2]=all[2]||{words:{}};
    if(new URLSearchParams(location.search).get('stagingStory1Done')==='1'&&!done(c1,all[1].words)){for(const id of c1.sections.flatMap(s=>s.words))all[1].words[id]=all[1].words[id]||{credits:1,rounds:1};save(all)}
    // As on the server: the teacher's open steps alone open Story 2; finishing Story 1 is only reported.
    const finished=done(c1,all[1].words),open2=c2?Number(c2.unlockedSteps[classId])||0:0;
    const lastStep=(g,part)=>c2.sections.slice(0,g).reduce((k,s)=>k+Math.ceil(s.words.length/4),0)+(Number.isInteger(part)?part+1:Math.ceil(c2.sections[g].words.length/4));
    const n=data.story===2?2:1,c=n===2?c2:c1,p=all[n];
    if(action==='status'){
      if(n===1)return {student,config:c1,progress:all[1].words,round:pub(all[1].round),story1Done:finished,story2Open:open2>0};
      return {student,story:2,locked:open2<1,story1Done:finished,config:c2,story1Words:c1.sections.flatMap(s=>s.words),progress:all[2].words,story1Progress:all[1].words,round:all[2].round&&lastStep(all[2].round.group,all[2].round.part)<=open2?pub(all[2].round):null};
    }
    if(n===2&&open2<1)throw Object.assign(new Error('Your teacher has not opened Story 2 yet.'),{status:403});
    if(action==='storyAnswer'){if(n===2&&window.YIDDISH_STORY_2_CONTENT.steps.findIndex(s=>data.paragraph>=s.first&&data.paragraph<=s.last)>=open2)throw Object.assign(new Error('This step is not open yet.'),{status:403});return {ok:true}}
    if(action==='start'){
      const sec=c.sections[data.group];if(!sec)throw new Error('Choose a story section.');
      const part=Number(data.part)||0,fresh=sec.words.slice(part*4,part*4+4);
      const earlier=[...c.sections.slice(0,data.group).flatMap(s=>s.words),...sec.words.slice(0,part*4)];
      const step=c.sections.slice(0,data.group).reduce((k,s)=>k+Math.ceil(s.words.length/4),0)+part;
      if(n===2&&step+1>Number(c.unlockedSteps[classId]||0))throw Object.assign(new Error('This step is not open yet.'),{status:403});
      const cred=x=>Number((p.words[x]||all[1].words[x])?.credits||0),review=[];
      const add=l=>{for(const x of l)if(review.length<4&&!review.includes(x))review.push(x)};
      if(n===2)add(shuffle(window.YIDDISH_STORY_2_CONTENT.known[step]||[]));
      add(shuffle(earlier).sort((a,b)=>cred(a)-cred(b)));
      if(n===2)add(shuffle(c1.sections.flatMap(s=>s.words)).sort((a,b)=>cred(a)-cred(b)));
      const pool=[...(window.YIDDISH_CONTENT?.words||[]),...(n===2?window.YIDDISH_STORY_2_CONTENT.words:[])];
      const yi=id=>pool.find(w=>w.id===id)?.yi;
      const items=shuffle([...fresh,...review]).map(wordId=>({wordId,choices:shuffle([wordId,...shuffle(pool.filter(w=>w.id!==wordId&&w.yi!==yi(wordId)).map(w=>w.id)).slice(0,3)])}));
      p.round={id:'staging-'+Date.now(),group:data.group,part,index:0,items,missed:[]};save(all);
      return {round:pub(p.round)};
    }
    if(action==='answer'){
      const r=p.round,q=r?.items[r.index];
      if(!q||data.roundId!==r.id||data.index!==r.index)throw Object.assign(new Error('This answer is no longer current.'),{status:409});
      if(n===2&&lastStep(r.group,r.part)>open2)throw Object.assign(new Error('Your teacher closed this step.'),{status:409});
      const correct=data.answer===q.wordId;
      if(!correct&&!r.missed.includes(q.wordId))r.missed.push(q.wordId);
      const firstTry=!r.missed.includes(q.wordId);
      if(correct){r.index++;if(r.index===r.items.length)for(const it of r.items){const v=p.words[it.wordId]||{credits:0,rounds:0};v.rounds++;if(!r.missed.includes(it.wordId))v.credits=Math.min(2,v.credits+1);p.words[it.wordId]=v}}
      save(all);
      return {correct,firstTry,round:pub(r),progress:p.words};
    }
    throw new Error('This Yiddish action is not enabled on staging.');
  };
})();
window.YiddishAPI={async call(action,data={}){
  if(window.B3_STAGING_FIREBASE_CONFIG?.projectId==='fun-torah-tools-staging'&&window.B3_STAGING_TEST_FIXTURES===true)return window.YiddishStagingFixture(action,data);
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{const response=await fetch('https://us-central1-b3-games.cloudfunctions.net/yiddishApi',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,token:sessionStorage.getItem('yiddishSession'),...data}),signal:controller.signal});let body;try{body=await response.json()}catch(e){throw Error('Yiddish is not connected yet. Ask your teacher to finish setup.')}if(!response.ok){const e=Error(body.error||'Could not connect.');e.status=response.status;e.details=body.details||null;throw e}return body}catch(e){if(e.name==='AbortError')throw Error('Connection timed out. Please try again.');throw e}finally{clearTimeout(timer)}
}};
