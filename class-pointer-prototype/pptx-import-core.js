'use strict';
// Class Pointer: read a PowerPoint (.pptx) file into plain slide data. Nothing here touches the page or the network, so it
// runs the same in the browser and in node tests. A Google Slides deck works too: File > Download > Microsoft PowerPoint (.pptx).
//
// parsePptx(bytes, {inflate}) -> Promise<{size:{w,h}, slides:[{n, bg, items}], skipped:{...}}>
// `inflate(bytes, maxLength)` gives back raw-deflate decompressed bytes (the browser passes DecompressionStream, node passes zlib).
// Every item is in fractions of the slide (x, y, w, h each 0..1), listed back to front:
//   {kind:'text',  x,y,w,h, anchor:'t'|'ctr'|'b', wrap, insets:{l,t,r,b}, paragraphs:[{align:'l'|'ctr'|'r'|'just'|'', rtl, runs:[{t,size,bold,color,font}]}]}
//   {kind:'picture', x,y,w,h, rot, flipH, flipV, crop:{l,t,r,b}, mime, bytes}
//   {kind:'shape', shape:'rect'|'ellipse'|'triangle'|'line'|'arrow', x,y,w,h, flipH, flipV, fill, line, lineW}
// Sizes of letters are in points; `slidePt` is the slide's width in points so the page can scale them.
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.ClassPointerPptx=api;
})(typeof window!=='undefined'?window:null,function(){
  const LIMITS={entries:6000,entryBytes:60*1024*1024,totalBytes:300*1024*1024,slides:200,items:600};
  const EMU_PT=12700;
  const fail=message=>{const error=new Error(message);error.friendly=true;return error};

  // ---------- A small, strict XML reader (PowerPoint files only need elements, attributes and text) ----------
  const ENTITY={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
  const unescapeXml=text=>text.indexOf('&')<0?text:text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi,(whole,name)=>{
    if(name[0]==='#'){const code=name[1]==='x'||name[1]==='X'?parseInt(name.slice(2),16):parseInt(name.slice(1),10);try{return String.fromCodePoint(code)}catch(_){return ''}}
    return Object.prototype.hasOwnProperty.call(ENTITY,name)?ENTITY[name]:whole;
  });
  function parseXml(source){
    const text=String(source).replace(/^﻿/,'');
    const root={n:'#root',a:{},c:[],text:''},stack=[root];
    let i=0;const length=text.length;let count=0;
    while(i<length){
      const lt=text.indexOf('<',i);
      if(lt<0)break;
      if(lt>i){const chunk=text.slice(i,lt);stack[stack.length-1].text+=unescapeXml(chunk)}
      if(text.startsWith('<!--',lt)){const end=text.indexOf('-->',lt+4);if(end<0)throw fail('This file has broken slide data.');i=end+3;continue}
      if(text.startsWith('<![CDATA[',lt)){const end=text.indexOf(']]>',lt+9);if(end<0)throw fail('This file has broken slide data.');stack[stack.length-1].text+=text.slice(lt+9,end);i=end+3;continue}
      if(text[lt+1]==='?'){const end=text.indexOf('?>',lt+2);if(end<0)throw fail('This file has broken slide data.');i=end+2;continue}
      if(text[lt+1]==='!'){const end=text.indexOf('>',lt+2);if(end<0)throw fail('This file has broken slide data.');i=end+1;continue}
      // A tag: find its end, skipping > inside quoted attribute values.
      let j=lt+1,quote='';
      while(j<length){const ch=text[j];if(quote){if(ch===quote)quote=''}else if(ch==='"'||ch==="'")quote=ch;else if(ch==='>')break;j++}
      if(j>=length)throw fail('This file has broken slide data.');
      let tag=text.slice(lt+1,j);i=j+1;
      if(tag[0]==='/'){if(stack.length>1)stack.pop();continue}
      const selfClose=tag.endsWith('/');if(selfClose)tag=tag.slice(0,-1);
      const space=tag.search(/\s/),name=space<0?tag:tag.slice(0,space),attrs={};
      if(space>=0){const re=/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;let m;const rest=tag.slice(space);while((m=re.exec(rest)))attrs[m[1]]=unescapeXml(m[3]!==undefined?m[3]:m[4])}
      if(++count>400000)throw fail('This file has too much slide data.');
      const node={n:name,a:attrs,c:[],text:''};
      stack[stack.length-1].c.push(node);
      if(!selfClose)stack.push(node);
    }
    return root.c[0]||null;
  }
  const kid=(node,name)=>node?node.c.find(child=>child.n===name)||null:null;
  const kids=(node,name)=>node?node.c.filter(child=>child.n===name):[];
  const path=(node,...names)=>{let at=node;for(const name of names){at=kid(at,name);if(!at)return null}return at};
  const num=(value,fallback=0)=>{const n=Number(value);return Number.isFinite(n)?n:fallback};

  // ---------- ZIP (a .pptx is a zip file) ----------
  function readZip(bytes,inflate){
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    let end=-1;
    for(let i=bytes.length-22;i>=Math.max(0,bytes.length-22-65535);i--){if(view.getUint32(i,true)===0x06054b50){end=i;break}}
    if(end<0)throw fail('That is not a PowerPoint (.pptx) file.');
    const count=view.getUint16(end+10,true),dirAt=view.getUint32(end+16,true);
    if(count>LIMITS.entries||dirAt>=bytes.length)throw fail('That PowerPoint file could not be read.');
    const entries=new Map(),decoder=new TextDecoder('utf-8');
    let at=dirAt,total=0;
    for(let n=0;n<count;n++){
      if(at+46>bytes.length||view.getUint32(at,true)!==0x02014b50)throw fail('That PowerPoint file could not be read.');
      const flags=view.getUint16(at+8,true),method=view.getUint16(at+10,true),csize=view.getUint32(at+20,true),usize=view.getUint32(at+24,true);
      const nameLen=view.getUint16(at+28,true),extraLen=view.getUint16(at+30,true),commentLen=view.getUint16(at+32,true),offset=view.getUint32(at+42,true);
      const name=decoder.decode(bytes.subarray(at+46,at+46+nameLen));
      if(!(flags&1)&&!name.endsWith('/')&&!name.includes('..'))entries.set(name,{method,csize,usize,offset});
      total+=usize;at+=46+nameLen+extraLen+commentLen;
    }
    if(total>LIMITS.totalBytes*4)throw fail('That PowerPoint file is too big to open here.');
    let budget=LIMITS.totalBytes;
    return{
      has:name=>entries.has(name),
      names:()=>Array.from(entries.keys()),
      async read(name){
        const entry=entries.get(name);if(!entry)return null;
        if(entry.usize>LIMITS.entryBytes)return null;
        const o=entry.offset;
        if(o+30>bytes.length||view.getUint32(o,true)!==0x04034b50)return null;
        const start=o+30+view.getUint16(o+26,true)+view.getUint16(o+28,true),raw=bytes.subarray(start,start+entry.csize);
        let out;
        if(entry.method===0)out=raw;
        else if(entry.method===8)out=await inflate(raw,entry.usize+1024);
        else return null;
        budget-=out.length;
        if(budget<0)throw fail('That PowerPoint file is too big to open here.');
        return out;
      },
      async text(name){const data=await this.read(name);return data?decoder.decode(data):null}
    };
  }

  // ---------- Relationships and names of parts ----------
  const dirOf=file=>file.slice(0,file.lastIndexOf('/')+1);
  function resolve(base,target){
    if(!target)return '';
    if(target.startsWith('/'))return target.slice(1);
    const parts=(dirOf(base)+target).split('/'),out=[];
    for(const part of parts){if(part==='..')out.pop();else if(part&&part!=='.')out.push(part)}
    return out.join('/');
  }
  async function readRels(zip,file){
    const relFile=dirOf(file)+'_rels/'+file.slice(file.lastIndexOf('/')+1)+'.rels',xml=await zip.text(relFile),map=new Map();
    if(!xml)return map;
    const doc=parseXml(xml);
    for(const rel of kids(doc,'Relationship')){
      if(rel.a.TargetMode==='External')continue;
      map.set(rel.a.Id,{type:String(rel.a.Type||'').split('/').pop(),target:resolve(file,rel.a.Target)});
    }
    return map;
  }

  // ---------- Colors ----------
  const PRESET={black:'#000000',white:'#ffffff',red:'#ff0000',green:'#008000',blue:'#0000ff',yellow:'#ffff00',gray:'#808080',grey:'#808080',orange:'#ffa500',purple:'#800080',pink:'#ffc0cb',brown:'#a52a2a',cyan:'#00ffff',magenta:'#ff00ff',lime:'#00ff00',navy:'#000080',teal:'#008080',maroon:'#800000',silver:'#c0c0c0',gold:'#ffd700',darkblue:'#00008b',lightgray:'#d3d3d3',lightgrey:'#d3d3d3',darkgray:'#a9a9a9',darkgrey:'#a9a9a9',darkred:'#8b0000',darkgreen:'#006400',lightblue:'#add8e6',lightgreen:'#90ee90',skyblue:'#87ceeb'};
  const hex2=n=>Math.max(0,Math.min(255,Math.round(n))).toString(16).padStart(2,'0');
  function toHsl(r,g,b){
    r/=255;g/=255;b/=255;const max=Math.max(r,g,b),min=Math.min(r,g,b),l=(max+min)/2;let h=0,s=0;
    if(max!==min){const d=max-min;s=l>.5?d/(2-max-min):d/(max+min);h=max===r?(g-b)/d+(g<b?6:0):max===g?(b-r)/d+2:(r-g)/d+4;h/=6}
    return[h,s,l];
  }
  function fromHsl(h,s,l){
    const f=(p,q,t)=>{if(t<0)t+=1;if(t>1)t-=1;return t<1/6?p+(q-p)*6*t:t<1/2?q:t<2/3?p+(q-p)*(2/3-t)*6:p};
    if(s===0)return[l*255,l*255,l*255];
    const q=l<.5?l*(1+s):l+s-l*s,p=2*l-q;
    return[f(p,q,h+1/3)*255,f(p,q,h)*255,f(p,q,h-1/3)*255];
  }
  function applyMods(rgb,node){
    let[r,g,b]=rgb;
    for(const mod of node.c){
      const v=num(mod.a.val,100000)/100000;
      if(mod.n==='a:lumMod'||mod.n==='a:lumOff'||mod.n==='a:satMod'){
        let[h,s,l]=toHsl(r,g,b);
        if(mod.n==='a:lumMod')l=Math.min(1,l*v);else if(mod.n==='a:lumOff')l=Math.min(1,Math.max(0,l+v));else s=Math.min(1,s*v);
        [r,g,b]=fromHsl(h,s,l);
      }else if(mod.n==='a:tint'){r=255-(255-r)*v;g=255-(255-g)*v;b=255-(255-b)*v}
      else if(mod.n==='a:shade'){r*=v;g*=v;b*=v}
    }
    return[r,g,b];
  }
  const hexToRgb=hex=>{const m=/^#?([0-9a-f]{6})$/i.exec(hex||'');if(!m)return null;const n=parseInt(m[1],16);return[n>>16,(n>>8)&255,n&255]};
  // The color inside a fill or color node ({srgbClr|schemeClr|sysClr|prstClr}), as #rrggbb, or null.
  function colorOf(node,theme,phColor){
    const c=node&&node.c.find(child=>/^a:(srgbClr|schemeClr|sysClr|prstClr|scrgbClr|hslClr)$/.test(child.n));
    if(!c)return null;
    let rgb=null;
    if(c.n==='a:srgbClr')rgb=hexToRgb(c.a.val);
    else if(c.n==='a:sysClr')rgb=hexToRgb(c.a.lastClr)||(c.a.val==='window'?[255,255,255]:[0,0,0]);
    else if(c.n==='a:prstClr')rgb=hexToRgb(PRESET[String(c.a.val||'').toLowerCase()]);
    else if(c.n==='a:scrgbClr')rgb=[num(c.a.r)/1000*2.55,num(c.a.g)/1000*2.55,num(c.a.b)/1000*2.55];
    else if(c.n==='a:schemeClr'){
      const name=c.a.val;
      if(name==='phClr')rgb=hexToRgb(phColor);
      else rgb=hexToRgb(theme.colors[theme.map[name]||name]);
    }
    if(!rgb)return null;
    return '#'+applyMods(rgb,c).map(hex2).join('');
  }
  // A fill element's first real color ({solidFill|gradFill|...} under spPr), or {none:true}, or null when it says nothing.
  function fillOf(node,theme,phColor){
    if(!node)return null;
    for(const child of node.c){
      if(child.n==='a:noFill')return{none:true};
      if(child.n==='a:solidFill'){const color=colorOf(child,theme,phColor);return color?{color}:null}
      if(child.n==='a:gradFill'){const stop=path(child,'a:gsLst');const first=stop&&kid(stop,'a:gs');const color=first?colorOf(first,theme,phColor):null;return color?{color}:null}
      if(child.n==='a:pattFill'){const fg=kid(child,'a:fgClr'),color=fg?colorOf(fg,theme,phColor):null;return color?{color}:null}
      if(child.n==='a:blipFill')return{blip:kid(child,'a:blip')};
    }
    return null;
  }

  // ---------- Theme ----------
  async function readTheme(zip,masterFile,masterRels){
    const rel=Array.from(masterRels.values()).find(item=>item.type==='theme'),theme={colors:{},map:{},fonts:{}};
    const xml=rel&&await zip.text(rel.target);
    if(xml){
      const scheme=path(parseXml(xml),'a:themeElements','a:clrScheme');
      for(const slot of scheme?scheme.c:[]){
        const inner=slot.c[0];
        if(inner)theme.colors[slot.n.replace('a:','')]=inner.n==='a:sysClr'?(inner.a.lastClr?'#'+inner.a.lastClr:slot.n==='a:lt1'?'#ffffff':'#000000'):'#'+(inner.a.val||'000000');
      }
      const fonts=path(parseXml(xml),'a:themeElements','a:fontScheme');
      theme.fonts={major:kid(kid(fonts,'a:majorFont'),'a:latin')?.a.typeface||'',minor:kid(kid(fonts,'a:minorFont'),'a:latin')?.a.typeface||''};
    }
    return theme;
  }

  // ---------- Positions ----------
  // A shape's frame in slide EMU, after the groups around it.
  const identity={ox:0,oy:0,sx:1,sy:1};
  function frameOf(xfrm,tx){
    if(!xfrm)return null;
    const off=kid(xfrm,'a:off'),ext=kid(xfrm,'a:ext');
    if(!off||!ext)return null;
    const x=num(off.a.x),y=num(off.a.y),w=num(ext.a.cx),h=num(ext.a.cy);
    return{x:tx.ox+x*tx.sx,y:tx.oy+y*tx.sy,w:w*tx.sx,h:h*tx.sy,rot:num(xfrm.a.rot)/60000,flipH:xfrm.a.flipH==='1',flipV:xfrm.a.flipV==='1'};
  }
  function groupTransform(grpSpPr,tx){
    const xfrm=kid(grpSpPr,'a:xfrm'),off=kid(xfrm,'a:off'),ext=kid(xfrm,'a:ext'),choff=kid(xfrm,'a:chOff'),chext=kid(xfrm,'a:chExt');
    if(!off||!ext||!choff||!chext)return tx;
    const cw=num(chext.a.cx)||1,ch=num(chext.a.cy)||1,sx=num(ext.a.cx)/cw,sy=num(ext.a.cy)/ch;
    const gx=tx.ox+num(off.a.x)*tx.sx,gy=tx.oy+num(off.a.y)*tx.sy;
    return{ox:gx-num(choff.a.x)*sx*tx.sx,oy:gy-num(choff.a.y)*sy*tx.sy,sx:sx*tx.sx,sy:sy*tx.sy};
  }

  // ---------- Text ----------
  const phKey=ph=>ph?{type:ph.a.type||'body',idx:ph.a.idx==null?'':String(ph.a.idx)}:null;
  const lvlNode=(lst,level)=>lst?kid(lst,'a:lvl'+(level+1)+'pPr'):null;
  // The first value of a setting found in a list of text-style nodes, nearest first.
  function inherit(chain,level,get){
    for(const lst of chain){const v=get(lvlNode(lst,level),lst);if(v!==undefined&&v!==null&&v!=='')return v}
    return undefined;
  }
  const serifFont=name=>/times|georgia|garamond|david|frank|serif|miriam|narkisim|cambria|book/i.test(name||'')&&!/sans/i.test(name||'');
  function readText(txBody,ctx,styleColor){
    const chain=ctx.chain,body=kid(txBody,'a:bodyPr'),fit=kid(body,'a:normAutofit');
    const scale=fit&&fit.a.fontScale?num(fit.a.fontScale)/100000:1;
    const paragraphs=[];
    for(const p of kids(txBody,'a:p')){
      const pPr=kid(p,'a:pPr'),level=Math.min(8,Math.max(0,num(pPr&&pPr.a.lvl)));
      const algn=(pPr&&pPr.a.algn)||inherit(chain,level,n=>n&&n.a.algn)||'';
      const rtlAttr=(pPr&&pPr.a.rtl)||inherit(chain,level,n=>n&&n.a.rtl);
      const bullet=(()=>{
        if(pPr&&kid(pPr,'a:buNone'))return '';
        const own=pPr&&kid(pPr,'a:buChar');if(own)return own.a.char||'•';
        if(pPr&&kid(pPr,'a:buAutoNum'))return '•';
        const got=inherit(chain,level,n=>{if(!n)return undefined;if(kid(n,'a:buNone'))return '';const b=kid(n,'a:buChar');return b?(b.a.char||'•'):undefined});
        return got||'';
      })();
      const runs=[];
      const addRun=(rPr,text)=>{
        if(!text)return;
        const base=(get)=>inherit(chain,level,(n)=>get(kid(n,'a:defRPr')));
        const size=rPr&&rPr.a.sz?num(rPr.a.sz)/100:base(d=>d&&d.a.sz?num(d.a.sz)/100:undefined)||18;
        const boldAttr=rPr&&rPr.a.b!==undefined?rPr.a.b:base(d=>d&&d.a.b!==undefined?d.a.b:undefined);
        const own=rPr?fillOf(rPr,ctx.theme,null):null;
        const inheritedColor=base(d=>{const f=d&&fillOf(d,ctx.theme,null);return f&&f.color});
        const color=own&&own.color||inheritedColor||styleColor||ctx.defaultText;
        const latin=(rPr&&kid(rPr,'a:latin')?.a.typeface)||base(d=>d&&kid(d,'a:latin')?.a.typeface)||'';
        const face=latin==='+mj-lt'?ctx.theme.fonts.major:latin==='+mn-lt'?ctx.theme.fonts.minor:latin;
        runs.push({t:text,size:Math.round(size*scale*10)/10,bold:boldAttr==='1'||boldAttr==='true',color,font:serifFont(face)?'serif':'sans'});
      };
      for(const node of p.c){
        if(node.n==='a:r'||node.n==='a:fld'){addRun(kid(node,'a:rPr'),(kid(node,'a:t')?.text||'').replace(/[\u0000-\u0008\u000b-\u001f]/g,''))}
        else if(node.n==='a:br')addRun(kid(node,'a:rPr'),'\n');
      }
      if(bullet&&runs.length&&runs.some(run=>run.t.trim()))runs.unshift({...runs[0],t:bullet+' '});
      const joined=runs.map(run=>run.t).join('');
      paragraphs.push({align:algn,rtl:rtlAttr==='1'||rtlAttr==='true'||/[֐-׿؀-ۿ]/.test(joined),runs,empty:!joined.trim()});
    }
    // Empty paragraphs at the very start or end are only spacing.
    while(paragraphs.length&&paragraphs[0].empty)paragraphs.shift();
    while(paragraphs.length&&paragraphs[paragraphs.length-1].empty)paragraphs.pop();
    if(!paragraphs.length)return null;
    const num2=name=>body&&body.a[name]!==undefined?num(body.a[name]):undefined;
    return{
      anchor:body&&['ctr','b'].includes(body.a.anchor)?body.a.anchor:'t',
      wrap:!(body&&body.a.wrap==='none'),
      insets:{l:num2('lIns')??91440,t:num2('tIns')??45720,r:num2('rIns')??91440,b:num2('bIns')??45720},
      paragraphs
    };
  }

  // ---------- Slides ----------
  const SHAPES={rect:'rect',roundRect:'rect',round1Rect:'rect',round2SameRect:'rect',snip1Rect:'rect',flowChartProcess:'rect',flowChartAlternateProcess:'rect',plaque:'rect',frame:'rect',
    ellipse:'ellipse',flowChartConnector:'ellipse',donut:'ellipse',triangle:'triangle',isosTriangle:'triangle',rtTriangle:'triangle',flowChartMerge:'triangle',
    line:'line',straightConnector1:'line',curvedConnector2:'line',curvedConnector3:'line',bentConnector2:'line',bentConnector3:'line',
    rightArrow:'arrow-block',leftArrow:'arrow-block',upArrow:'arrow-block',downArrow:'arrow-block'};
  async function readPresentation(zip){
    const presentationXml=await zip.text('ppt/presentation.xml');
    if(!presentationXml)throw fail('That is not a PowerPoint (.pptx) file.');
    const presentation=parseXml(presentationXml),sz=kid(presentation,'p:sldSz');
    const size={w:num(sz&&sz.a.cx,9144000),h:num(sz&&sz.a.cy,6858000)};
    const rels=await readRels(zip,'ppt/presentation.xml'),list=[];
    for(const id of kids(kid(presentation,'p:sldIdLst'),'p:sldId')){
      const rel=rels.get(id.a['r:id']);
      if(rel&&rel.type==='slide'&&zip.has(rel.target))list.push(rel.target);
    }
    return{size,list,defaultText:kid(presentation,'p:defaultTextStyle')};
  }
  async function loadLayoutChain(zip,slideFile,cache){
    const rels=await readRels(zip,slideFile),layoutRel=Array.from(rels.values()).find(item=>item.type==='slideLayout');
    if(!layoutRel)return{rels,layout:null,master:null,theme:{colors:{},map:{},fonts:{}}};
    if(!cache.has(layoutRel.target)){
      const layout=parseXml(await zip.text(layoutRel.target)||'<x/>'),layoutRels=await readRels(zip,layoutRel.target);
      const masterRel=Array.from(layoutRels.values()).find(item=>item.type==='slideMaster');
      let master=null,masterRels=new Map(),theme={colors:{},map:{},fonts:{}};
      if(masterRel){
        master=parseXml(await zip.text(masterRel.target)||'<x/>');masterRels=await readRels(zip,masterRel.target);
        theme=await readTheme(zip,masterRel.target,masterRels);
        const map=kid(master,'p:clrMap');if(map)theme.map={...map.a};
      }
      cache.set(layoutRel.target,{layout,master,theme,layoutFile:layoutRel.target,layoutRels});
    }
    return{rels,...cache.get(layoutRel.target)};
  }
  const shapesOf=part=>{const tree=path(part,'p:cSld','p:spTree');return tree?tree.c.filter(n=>/^p:(sp|pic|grpSp|cxnSp|graphicFrame)$/.test(n.n)):[]};
  function findPlaceholder(part,key){
    if(!part||!key)return null;
    const all=[];
    const walk=list=>{for(const n of list){if(n.n==='p:sp')all.push(n);else if(n.n==='p:grpSp')walk(n.c.filter(m=>/^p:(sp|grpSp)$/.test(m.n)))}};
    walk(shapesOf(part));
    const typeOf=sp=>phKey(path(sp,'p:nvSpPr','p:nvPr','p:ph'));
    const same=t=>t==='ctrTitle'?'title':t==='subTitle'?'body':t;
    return all.find(sp=>{const k=typeOf(sp);return k&&key.idx!==''&&k.idx===key.idx&&same(k.type)===same(key.type)})
      ||all.find(sp=>{const k=typeOf(sp);return k&&same(k.type)===same(key.type)&&k.idx===''})
      ||all.find(sp=>{const k=typeOf(sp);return k&&key.idx!==''&&k.idx===key.idx})
      ||all.find(sp=>{const k=typeOf(sp);return k&&same(k.type)===same(key.type)})||null;
  }
  async function parseSlide(zip,slideFile,deck,cache,n){
    const slide=parseXml(await zip.text(slideFile));
    if(!slide)throw fail('A slide in that file could not be read.');
    const{rels,layout,master,theme}=await loadLayoutChain(zip,slideFile,cache);
    const skipped={};const skip=name=>{skipped[name]=(skipped[name]||0)+1};
    const slideW=deck.size.w,slideH=deck.size.h;
    const defaultText=colorOf({c:[{n:'a:schemeClr',a:{val:'tx1'},c:[],text:''}]},theme)||'#000000';
    // Background: the slide's own, else the layout's, else the master's.
    let bg=null,bgPicture=null;
    for(const part of [slide,layout,master]){
      const props=path(part,'p:cSld','p:bg');
      if(!props)continue;
      const pr=kid(props,'p:bgPr');let fill=null;
      if(pr)fill=fillOf(pr,theme,null);
      else{const ref=kid(props,'p:bgRef');const color=ref&&colorOf(ref,theme,null);if(color)fill={color}}
      if(fill&&fill.color){bg=fill.color;break}
      if(fill&&fill.blip&&part===slide){const rel=rels.get(fill.blip.a['r:embed']);if(rel)bgPicture=rel}
      if(fill)break;
    }
    const items=[];
    const frac=f=>({x:f.x/slideW,y:f.y/slideH,w:f.w/slideW,h:f.h/slideH});
    async function picture(f,blipNode,node,cropNode){
      if(!blipNode)return;
      const rel=rels.get(blipNode.a['r:embed']);
      if(!rel||!zip.has(rel.target)){skip('missing picture');return}
      const ext=rel.target.split('.').pop().toLowerCase(),mime={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',bmp:'image/bmp',svg:'image/svg+xml'}[ext];
      if(!mime){skip('picture in an unsupported format (emf/wmf/tiff)');return}
      const data=await zip.read(rel.target);
      if(!data){skip('missing picture');return}
      const src=cropNode||null,pct=name=>src?num(src.a[name])/100000:0;
      items.push({kind:'picture',...frac(f),rot:f.rot,flipH:f.flipH,flipV:f.flipV,crop:{l:pct('l'),t:pct('t'),r:pct('r'),b:pct('b')},mime,bytes:data});
    }
    function textItem(f,txBody,ctx,styleColor){
      const text=readText(txBody,ctx,styleColor);
      if(text)items.push({kind:'text',...frac(f),...text});
    }
    async function visit(node,tx,depth){
      if(items.length>=LIMITS.items||depth>8)return;
      if(node.n==='p:grpSp'){
        const inner=groupTransform(kid(node,'p:grpSpPr'),tx);
        for(const child of node.c)if(/^p:(sp|pic|grpSp|cxnSp|graphicFrame)$/.test(child.n))await visit(child,inner,depth+1);
        return;
      }
      if(node.n==='p:pic'){
        const f=frameOf(path(node,'p:spPr','a:xfrm'),tx);
        if(!f){skip('picture without a position');return}
        await picture(f,path(node,'p:blipFill','a:blip'),node,path(node,'p:blipFill','a:srcRect'));
        return;
      }
      if(node.n==='p:graphicFrame'){
        const f=frameOf(kid(node,'p:xfrm'),tx),table=path(node,'a:graphic','a:graphicData','a:tbl');
        if(!f)return;
        if(!table){skip('chart, diagram or embedded object');return}
        const cols=kids(kid(table,'a:tblGrid'),'a:gridCol').map(c=>num(c.a.w)*tx.sx),rows=kids(table,'a:tr');
        const scaleX=f.w/(cols.reduce((a,b)=>a+b,0)||f.w);
        let y=f.y;
        for(const row of rows){
          const h=num(row.a.h)*tx.sy;let x=f.x,col=0;
          for(const cell of kids(row,'a:tc')){
            const w=(cols[col]||0)*scaleX;col+=Math.max(1,num(cell.a.gridSpan,1));
            const pr=kid(cell,'a:tcPr'),fill=fillOf(pr,theme,null);
            if(fill&&fill.color)items.push({kind:'shape',shape:'rect',...frac({x,y,w,h}),flipH:false,flipV:false,fill:fill.color,line:null,lineW:0});
            const body=kid(cell,'a:txBody');
            if(body)textItem({x,y,w,h},body,{chain:[deck.defaultText].filter(Boolean),theme,defaultText},null);
            x+=w;
          }
          y+=h;
        }
        return;
      }
      // p:sp and p:cxnSp
      const spPr=kid(node,'p:spPr'),nv=kid(node,'p:nvSpPr')||kid(node,'p:nvCxnSpPr'),ph=phKey(path(nv,'p:nvPr','p:ph'));
      let f=frameOf(kid(spPr,'a:xfrm'),tx);
      let layoutShape=null,masterShape=null;
      if(ph){
        layoutShape=findPlaceholder(layout,ph);masterShape=findPlaceholder(master,ph)||findPlaceholder(master,{type:ph.type==='ctrTitle'?'title':ph.type,idx:''});
        if(!f)f=frameOf(path(layoutShape,'p:spPr','a:xfrm'),identity)||frameOf(path(masterShape,'p:spPr','a:xfrm'),identity);
      }
      if(!f)return;
      const style=kid(node,'p:style');
      const styleFill=(name)=>{const ref=kid(style,name);return ref&&num(ref.a.idx)>0?colorOf(ref,theme,null):null};
      const fill=fillOf(spPr,theme,null),ln=kid(spPr,'a:ln'),lnFill=ln?fillOf(ln,theme,null):null;
      const geom=path(spPr,'a:prstGeom'),preset=geom?geom.a.prst:(kid(spPr,'a:custGeom')?'rect':null);
      let fillColor=fill&&fill.color||(!fill&&style?styleFill('a:fillRef'):null)||null;
      let lineColor=lnFill&&lnFill.color||(!lnFill&&!(ln&&kid(ln,'a:noFill'))&&style?styleFill('a:lnRef'):null)||null;
      if(fill&&fill.blip)fillColor=null;
      const isLine=node.n==='p:cxnSp'||preset==='line'||preset==='straightConnector1';
      const kind=SHAPES[preset]||(preset?'rect':null);
      const hasText=!!kid(node,'p:txBody');
      const isTextBox=kid(nv,'p:cNvSpPr')?.a.txBox==='1';
      if(isLine){
        if(lineColor||!ln)items.push({kind:'shape',shape:kid(ln,'a:tailEnd')&&kid(ln,'a:tailEnd').a.type&&kid(ln,'a:tailEnd').a.type!=='none'||kid(ln,'a:headEnd')&&kid(ln,'a:headEnd').a.type&&kid(ln,'a:headEnd').a.type!=='none'?'arrow':'line',...frac(f),flipH:f.flipH,flipV:f.flipV,fill:null,line:lineColor||'#000000',lineW:Math.max(.001,(num(ln&&ln.a.w,12700)/slideW))});
        return;
      }
      if(!isTextBox&&kind&&(fillColor||lineColor)){
        items.push({kind:'shape',shape:kind==='arrow-block'?'rect':kind==='line'?'rect':kind,...frac(f),flipH:f.flipH,flipV:f.flipV,fill:fillColor,line:fillColor?null:lineColor,lineW:Math.max(.001,num(ln&&ln.a.w,12700)/slideW)});
      }else if(fill&&fill.blip&&kind){
        await picture(f,fill.blip,node,null);
      }else if(isTextBox&&(fillColor||lineColor)){
        items.push({kind:'shape',shape:'rect',...frac(f),flipH:false,flipV:false,fill:fillColor,line:fillColor?null:lineColor,lineW:Math.max(.001,num(ln&&ln.a.w,12700)/slideW)});
      }
      if(hasText){
        const lstOf=part=>kid(kid(part,'p:txBody'),'a:lstStyle');
        const master_tx=kid(master,'p:txStyles');
        const group=ph?(ph.type==='title'||ph.type==='ctrTitle'?'p:titleStyle':'p:bodyStyle'):'p:otherStyle';
        const chain=[lstOf(node),ph?lstOf(layoutShape):null,ph?lstOf(masterShape):null,kid(master_tx,group),deck.defaultText].filter(Boolean);
        const fontRef=kid(style,'a:fontRef'),styleColor=fontRef?colorOf(fontRef,theme,null):null;
        textItem(f,kid(node,'p:txBody'),{chain,theme,defaultText},styleColor);
      }
    }
    if(bgPicture&&zip.has(bgPicture.target)){
      await picture({x:0,y:0,w:slideW,h:slideH,rot:0,flipH:false,flipV:false},{a:{'r:embed':Array.from(rels.entries()).find(([,v])=>v===bgPicture)?.[0]}},null,null);
    }
    for(const node of shapesOf(slide)){
      // Hidden shapes are not shown on the slide, so they are not imported.
      const nv=kid(node,'p:nvSpPr')||kid(node,'p:nvPicPr')||kid(node,'p:nvCxnSpPr')||kid(node,'p:nvGrpSpPr')||kid(node,'p:nvGraphicFramePr');
      if(kid(nv,'p:cNvPr')?.a.hidden==='1')continue;
      await visit(node,identity,0);
    }
    return{n,bg,items,skipped};
  }

  async function parsePptx(bytes,options={}){
    const inflate=options.inflate;
    if(!(bytes instanceof Uint8Array)||bytes.length<100||typeof inflate!=='function')throw fail('That is not a PowerPoint (.pptx) file.');
    const zip=readZip(bytes,inflate);
    const deck=await readPresentation(zip);
    if(!deck.list.length)throw fail('That PowerPoint file has no slides.');
    const cache=new Map(),slides=[],skipped={};
    for(const file of deck.list.slice(0,LIMITS.slides)){
      const slide=await parseSlide(zip,file,deck,cache,slides.length+1);
      slides.push(slide);
      for(const key in slide.skipped)skipped[key]=(skipped[key]||0)+slide.skipped[key];
    }
    return{size:deck.size,slidePt:deck.size.w/EMU_PT,slides,skipped,tooMany:deck.list.length>LIMITS.slides?deck.list.length:0};
  }

  // The id in a Google Slides link (docs.google.com/presentation/d/<id>/...), or ''.
  function googleSlidesId(link){
    const m=/^https:\/\/docs\.google\.com\/presentation\/d\/(?:e\/)?([A-Za-z0-9_-]{15,120})(?:[/?#]|$)/.exec(String(link||'').trim());
    return m?m[1]:'';
  }
  // The address that downloads that deck as a .pptx (works for the signed-in owner, or when the deck is shared with a link).
  const googleExportUrl=id=>id?'https://docs.google.com/presentation/d/'+id+'/export/pptx':'';

  return{LIMITS,parseXml,readZip,parsePptx,colorOf,googleSlidesId,googleExportUrl};
});
