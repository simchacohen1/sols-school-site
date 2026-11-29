/* "My own picture": a student pastes a screenshot (Ctrl+V), uploads a file or takes a snapshot.
   The picture replaces the regular pictures on that word's card, for this student only, with no approval.
   It is kept on the student's own record (myPictures) so the teacher can list and remove it. */
(function(){
  'use strict';
  const MAX_SIDE=520, QUALITY=0.82, MAX_CHARS=180000;
  let dlg=null, stream=null, pending='';

  function shrink(source){
    // source: an Image/ImageBitmap/Video element -> JPEG data URL no larger than MAX_SIDE
    const w=source.videoWidth||source.naturalWidth||source.width, h=source.videoHeight||source.naturalHeight||source.height;
    if(!w||!h)throw new Error('empty image');
    const k=Math.min(1,MAX_SIDE/Math.max(w,h));
    const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));
    const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(source,0,0,c.width,c.height);
    let q=QUALITY,out=c.toDataURL('image/jpeg',q);
    while(out.length>MAX_CHARS&&q>0.35){q-=0.12;out=c.toDataURL('image/jpeg',q);}
    return out;
  }
  function fromBlob(blob){
    return new Promise((resolve,reject)=>{
      if(!blob||!/^image\//.test(blob.type))return reject(new Error('not an image'));
      const url=URL.createObjectURL(blob),img=new Image();
      img.onload=()=>{try{resolve(shrink(img));}catch(e){reject(e);}finally{URL.revokeObjectURL(url);}};
      img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('could not read the image'));};
      img.src=url;
    });
  }
  const $=id=>document.getElementById(id);
  function say(t){const m=$('ownPicMsg');if(m)m.textContent=t||'';}
  function show(dataUrl){
    pending=dataUrl||'';
    const p=$('ownPicPreview'),b=$('ownPicUse');
    if(p){p.src=pending;p.classList.toggle('hidden',!pending);}
    if(b)b.disabled=!pending;
  }
  function stopCamera(){
    if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}
    const v=$('ownPicVideo');if(v){v.srcObject=null;v.classList.add('hidden');}
    const s=$('ownPicSnap');if(s)s.classList.add('hidden');
  }
  async function take(blob){try{say('');show(await fromBlob(blob));}catch(e){say('That did not work as a picture. Try another one.');show('');}}
  function build(){
    if(dlg)return dlg;
    dlg=document.createElement('dialog');dlg.id='ownPictureDialog';
    dlg.innerHTML='<form method="dialog" class="dialog-card wide" id="ownPicForm"><h3>📷 My own picture</h3>'
      +'<p class="mini-note">Only you will see it. It takes the place of the regular picture on this word.</p>'
      +'<div id="ownPicPaste" tabindex="0" style="border:2px dashed #8b96c9;border-radius:12px;padding:16px;text-align:center;background:#f6f7ff;cursor:text">Click here, then press <b>Ctrl+V</b> to paste a screenshot</div>'
      +'<div class="button-row" style="margin:10px 0"><label class="ghost small" style="cursor:pointer;display:inline-block;padding:8px 12px;border:1px solid #c5cbe6;border-radius:10px">📁 Upload a file<input id="ownPicFile" type="file" accept="image/*" style="display:none"></label>'
      +'<button type="button" id="ownPicCam" class="ghost small">📸 Take a snapshot</button><button type="button" id="ownPicSnap" class="primary small hidden">Take it now</button></div>'
      +'<video id="ownPicVideo" class="hidden" playsinline muted style="max-width:100%;max-height:240px;border-radius:10px"></video>'
      +'<img id="ownPicPreview" class="hidden" alt="Your picture" style="max-width:100%;max-height:240px;border-radius:10px;display:block;margin:8px 0">'
      +'<p id="ownPicMsg" class="mini-note" role="status"></p>'
      +'<div class="dialog-actions"><button type="button" id="ownPicRemove" class="danger hidden">Remove my picture</button><button type="button" id="ownPicCancel" class="ghost">Cancel</button><button type="button" id="ownPicUse" class="primary" disabled>Use this picture</button></div></form>';
    document.body.appendChild(dlg);
    dlg.addEventListener('paste',e=>{
      const items=[...(e.clipboardData&&e.clipboardData.items||[])].filter(i=>i.kind==='file'&&/^image\//.test(i.type));
      if(!items.length){say('No picture found on the clipboard. Take a screenshot first, then press Ctrl+V.');return;}
      e.preventDefault();take(items[0].getAsFile());
    });
    $('ownPicFile').onchange=e=>{const f=e.target.files&&e.target.files[0];if(f)take(f);e.target.value='';};
    $('ownPicCam').onclick=async()=>{
      try{
        stopCamera();say('');
        stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false});
        const v=$('ownPicVideo');v.srcObject=stream;v.classList.remove('hidden');await v.play();$('ownPicSnap').classList.remove('hidden');
      }catch(e){stopCamera();say('The camera is not available here. You can paste or upload a picture instead.');}
    };
    $('ownPicSnap').onclick=()=>{try{const v=$('ownPicVideo');show(shrink(v));}catch(e){say('Could not take the snapshot. Try again.');}stopCamera();};
    $('ownPicCancel').onclick=()=>{stopCamera();dlg.close();};
    dlg.addEventListener('close',stopCamera);
    $('ownPicUse').onclick=()=>{if(!pending)return;useOwnPicture(pending);stopCamera();dlg.close();};
    $('ownPicRemove').onclick=()=>{removeOwnPicture();stopCamera();dlg.close();};
    return dlg;
  }
  function ownKey(){return typeof selectedItemKey!=='undefined'?selectedItemKey:null;}
  function useOwnPicture(src){
    const key=ownKey(),s=student();if(!key||!s)return;
    s.myPictures=s.myPictures&&typeof s.myPictures==='object'?s.myPictures:{};
    s.myPictures[key]={src,at:Date.now()};
    const art={kind:'illustration',value:src,label:'My own picture',left:50,top:62,size:200};
    renderEditorArts([art]);          // shows right away, in place of the regular pictures
    markShorashimEditorDirty();
    const c=s.cards&&s.cards[key];     // an already-saved card is updated at once, no extra step
    if(c){c.design=normalizeDesign(c.design);c.design.arts=[art];}
    saveDB();
    if(typeof renderAll==='function'&&c)try{renderAll();}catch(_){}
  }
  function removeOwnPicture(){
    const key=ownKey(),s=student();if(!key||!s||!s.myPictures||!s.myPictures[key])return;
    const src=s.myPictures[key].src;delete s.myPictures[key];
    document.querySelectorAll('#approvedArtLayer .art-item').forEach(el=>{if(el.dataset.value===src)el.remove();});
    const c=s.cards&&s.cards[key];if(c&&c.design&&Array.isArray(c.design.arts))c.design.arts=c.design.arts.filter(a=>a.value!==src);
    markShorashimEditorDirty();saveDB();
  }
  function open(){
    const key=ownKey(),s=student();if(!key||!s){return;}
    build();stopCamera();show('');say('');
    const mine=s.myPictures&&s.myPictures[key];
    $('ownPicRemove').classList.toggle('hidden',!mine);
    if(mine)say('You already have a picture here. A new one will replace it.');
    dlg.showModal();$('ownPicPaste').focus();
  }
  function install(){
    const box=$('illustrationChoices');
    if(!box||$('ownPictureBtn'))return;
    const b=document.createElement('button');b.type='button';b.id='ownPictureBtn';b.className='ghost small';b.textContent='📷 My own picture';b.style.margin='8px 0';
    b.onclick=open;box.parentNode.insertBefore(b,box.nextSibling);
  }
  window.FTT_OWN_PICTURE={shrink,fromBlob,install};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install);else install();
})();
