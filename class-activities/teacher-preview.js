/* Class Activities (teacher page): makes the small picture shown on an activity's card.
 * The teacher's own browser draws the activity once, in a hidden box that cannot use the internet, cookies or this page
 * (sandbox="allow-scripts" with no same-origin), and the box sends back one small JPEG by postMessage. Nothing is sent to
 * any other site. If the browser cannot make the picture, capture() resolves '' and the card shows its icon instead. */
(function () {
  'use strict';
  var W = 960, H = 600, TIMEOUT = 9000, MAX_CHARS = 70000;

  // Runs inside the hidden box after the activity has loaded. Plain ES5; it copies the page into an SVG image and draws that.
  function inner(key) {
    return '<script>(function(){var sent=false,KEY=' + JSON.stringify(key) + ';'
      + 'function send(v){if(sent)return;sent=true;try{parent.postMessage({type:"sols-preview",key:KEY,image:v||""},"*")}catch(e){}}'
      + 'function go(){try{var W=' + W + ',H=' + H + ';var clone=document.documentElement.cloneNode(true);'
      + 'var rm=clone.querySelectorAll("script,iframe,video,audio,object,embed,link,noscript"),i;for(i=0;i<rm.length;i++)rm[i].parentNode.removeChild(rm[i]);'
      + 'var cv=document.querySelectorAll("canvas"),cc=clone.querySelectorAll("canvas");'
      + 'for(i=0;i<cv.length;i++){try{var im=document.createElement("img");im.setAttribute("src",cv[i].toDataURL("image/png"));im.setAttribute("style","width:"+cv[i].clientWidth+"px;height:"+cv[i].clientHeight+"px");cc[i].parentNode.replaceChild(im,cc[i])}catch(e){}}'
      + 'var xml=new XMLSerializer().serializeToString(clone);'
      + 'var svg=\'<svg xmlns="http://www.w3.org/2000/svg" width="\'+W+\'" height="\'+H+\'"><foreignObject x="0" y="0" width="\'+W+\'" height="\'+H+\'">\'+xml+"</foreignObject></svg>";'
      + 'var img=new Image();img.onload=function(){try{var c=document.createElement("canvas");c.width=480;c.height=300;var x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,480,300);x.drawImage(img,0,0,480,300);'
      + 'var q=[0.62,0.45,0.3],out="";for(var k=0;k<q.length;k++){out=c.toDataURL("image/jpeg",q[k]);if(out.length<' + MAX_CHARS + ')break}send(out.length<' + MAX_CHARS + '?out:"")}catch(e){send("")}};'
      + 'img.onerror=function(){send("")};img.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg)}catch(e){send("")}}'
      + 'function later(){setTimeout(go,1200)}if(document.readyState==="complete")later();else window.addEventListener("load",later)})();<\/script>';
  }

  function capture(html) {
    return new Promise(function (resolve) {
      var key = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2), done = false, frame = document.createElement('iframe');
      function finish(v) {
        if (done) return; done = true; window.removeEventListener('message', onMessage); clearTimeout(timer);
        try { frame.parentNode.removeChild(frame); } catch (e) { /* already gone */ }
        resolve(v || '');
      }
      function onMessage(e) {
        if (e.source !== frame.contentWindow || !e.data || e.data.type !== 'sols-preview' || e.data.key !== key) return;
        var img = String(e.data.image || '');
        finish(/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(img) && img.length < MAX_CHARS ? img : '');
      }
      window.addEventListener('message', onMessage);
      var timer = setTimeout(function () { finish(''); }, TIMEOUT);
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('aria-hidden', 'true'); frame.setAttribute('tabindex', '-1'); frame.setAttribute('title', 'picture maker');
      frame.setAttribute('data-overlap-ok', 'hidden off-screen box that draws the picture');
      frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:' + W + 'px;height:' + H + 'px;border:0;visibility:hidden;pointer-events:none';
      frame.srcdoc = html + inner(key);
      document.body.appendChild(frame);
    });
  }

  window.ActivityPreview = { capture: capture };
})();
