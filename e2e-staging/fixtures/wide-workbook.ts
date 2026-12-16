// A stand-in for a teacher's workbook file, laid out like the real Chayei Sarah one: a header, a sticky row of buttons, a page
// limited to 840 px with a picture, blanks to type in and a canvas for the pen, its own Fit page / Fit width button, and a notes box.
// `padKb` makes it a large file. Every tap on the page is written down in window.__taps as a percent of the page.
export function wideWorkbook(pages = 12, padKb = 2500): string {
  const svg = (n: number) => 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 612 792"><rect width="612" height="792" fill="#fff"/><rect x="8" y="8" width="596" height="776" fill="none" stroke="#1d65ab" stroke-width="3"/><text x="306" y="60" font-size="26" text-anchor="middle" font-family="Arial">Workbook page ${n}</text>${Array.from({ length: 22 }, (_, i) => `<text x="40" y="${110 + i * 30}" font-size="13" font-family="Arial">${i + 1}. A line of normal worksheet text, the size of a printed page.</text>`).join('')}</svg>`).toString('base64');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Wide workbook</title><style>
*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif;background:#e8eff8}header{background:#16477d;color:#fff;padding:9px 14px;display:flex}#state{margin-left:auto}
#controls{position:sticky;top:0;z-index:10;background:#f8fbff;padding:8px;display:flex;gap:7px;flex-wrap:wrap;justify-content:center;align-items:center}button{padding:9px 12px;min-height:40px;font:bold 16px Arial}
#workspace{padding:12px;overflow:auto;display:flex;flex-direction:column;align-items:center}
#paper{position:relative;width:min(100%,840px);aspect-ratio:612/792;background:#fff;box-shadow:0 3px 18px #142b4355;container-type:inline-size;flex-shrink:0}#paper.fit{width:min(100%,var(--fitwidth,520px))}
#paper img{display:block;width:100%;height:100%;pointer-events:none}#ink{position:absolute;inset:0;width:100%;height:100%;touch-action:none}
#blank{position:absolute;left:60%;top:40%;width:20%;height:3%;border:0;border-bottom:1px solid #3193d8;background:#e7f4ff;font-size:2.25cqw}#notes{width:min(100%,840px);background:#fff;padding:12px;margin-top:12px}textarea{width:100%}
</style></head><body><header><b>Interactive Workbook</b><span id="state">Ready</span></header><div id="controls"><button id="back">◀ Back</button><span id="pageNum"></span><button id="next">Next ▶</button><button id="zoom">Fit page</button></div>
<div id="workspace"><div id="info">Click a blue blank to type.</div><div id="paper"><img id="sheet" alt="page"><canvas id="ink" width="1000" height="1294"></canvas><input id="blank" aria-label="Blank 1"></div><div id="notes"><textarea id="note"></textarea></div></div><script>
var IMAGES=${JSON.stringify(Array.from({ length: pages }, (_, i) => svg(i + 1)))},page=1,total=IMAGES.length,fit=false,$=function(i){return document.getElementById(i)},paper=$('paper'),ink=$('ink'),ctx=ink.getContext('2d');window.__taps=[];
function show(n){page=Math.max(1,Math.min(total,n));$('sheet').src=IMAGES[page-1];$('pageNum').textContent=page+' / '+total;scrollTo(0,0);if(window.SolsLab)SolsLab.page(page,total).catch(function(){})}
$('back').onclick=function(){show(page-1)};$('next').onclick=function(){show(page+1)};
function calcFit(){paper.style.setProperty('--fitwidth',Math.max(220,(innerHeight-$('controls').offsetHeight-105)*612/792)+'px')}
$('zoom').onclick=function(){fit=!fit;paper.classList.toggle('fit',fit);$('zoom').textContent=fit?'Fit width':'Fit page';calcFit()};addEventListener('resize',calcFit);calcFit();
ink.addEventListener('pointerdown',function(e){var r=ink.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*100,y=(e.clientY-r.top)/r.height*100;window.__taps.push([x,y]);ctx.fillStyle='#dc2626';ctx.beginPath();ctx.arc(x*10,y*12.94,12,0,7);ctx.fill()});
if(window.SolsLab)SolsLab.onGoToPage(show);show(1);
</script><!--${'x'.repeat(padKb * 1024)}--></body></html>`;
}

// A workbook that fits its own page to the window by itself (the same one as in class-pointer-interactive-fit.spec.ts): it must be left alone.
export const selfFitWorkbook = `<!doctype html><html><head><meta charset="utf-8"><title>Workbook</title><style>
html,body{margin:0;height:100%;font:15px system-ui,sans-serif}body{display:flex;flex-direction:column}
#t{background:#1e3a8a;color:#fff;padding:8px 12px;font-weight:800}#tb{display:flex;gap:8px;padding:6px 12px;background:#e2e8f0}
#tb button{padding:6px 12px}#hint{padding:3px 12px;background:#fef9c3;font-size:13px}
#area{flex:1;min-height:0;overflow:auto;background:#64748b;display:flex;justify-content:center;align-items:flex-start}
#page{background:#fff;border:10px solid #2563eb;box-sizing:border-box;position:relative;flex:none}
#page b{position:absolute;left:0;right:0;text-align:center;font-size:28px}#top{top:8px}#bot{bottom:8px}
</style></head><body><div id="t">Interactive Workbook · B3 ET</div>
<div id="tb"><button id="prev">◀</button><span id="pg">Page 7</span><button id="next">▶</button><button id="out">−</button><button id="in">+</button><button id="fit">Fit page</button></div>
<div id="hint">Tap an answer box to type. Use Fit page to see the whole page.</div>
<div id="area"><div id="page"><b id="top">TOP of page 7</b><b id="bot">BOTTOM of page 7</b></div></div>
<script>
var z=1,mode='fit',area=document.getElementById('area'),page=document.getElementById('page');
function fitSize(){var w=area.clientWidth-16,h=area.clientHeight-16;return Math.max(50,Math.min(w,h/(11/8.5)))}
function draw(){var w=mode==='fit'?fitSize():fitSize()*z;page.style.width=w+'px';page.style.height=(w*11/8.5)+'px';page.style.margin='8px'}
document.getElementById('fit').onclick=function(){mode='fit';z=1;draw();area.scrollTop=0};
document.getElementById('in').onclick=function(){mode='zoom';z*=1.5;draw()};
document.getElementById('out').onclick=function(){mode='zoom';z/=1.5;draw()};
addEventListener('resize',function(){if(mode==='fit')draw()});draw();
</script></body></html>`;
