'use strict';
// Class Pointer: starter whiteboard templates that every teacher gets (nothing is stored or uploaded).
//
//   • Chumash word boxes: room for the pasuk on top, twelve numbered word boxes (right to left, like Hebrew) and a line for
//     the translation.
//   • Amdat (Mishnah breakdown): room for the Mishnah text on top, then five labeled boxes right to left:
//     כותרת (title, optional), אומר (speaker), מקרה (case), דין (halacha), טעם (reason, optional).
//
// Each template is a normal one-page saved whiteboard ({version:1, kind:'lesson-whiteboard'}) made only of rectangles and
// Hebrew words, so it opens, edits, saves, "Send to students" and "Make template" exactly like any whiteboard the teacher
// made. Positions are fractions of the 16:9 board: x across its width, y down its height. Words that run right to left have
// their first point at the right edge (the same as words the whiteboard makes itself).
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.ClassPointerStarterTemplates=api;
})(typeof window!=='undefined'?window:null,function(){
  const ASPECT=16/9;
  // Letter heights as a fraction of the board width (the whiteboard allows .003 to .08).
  // Sizes here are how tall the letters LOOK (a fraction of the board width). The whiteboard draws a word about 2.2 times
  // larger than its stored size, so the stored size is this divided by EM.
  const EM=2.2;
  const SIZE={title:.034,label:.032,small:.02,number:.02};
  const COLOR={ink:'#1f2937',box:'#1e3a8a',optional:'#9db4d6',guide:'#c3cddd',note:'#64748b'};
  const LINE={thin:0.004,normal:0.008};   // 0.004 is the hairline size added for these templates
  const round=n=>Math.round(n*1e5)/1e5;
  const clamp=n=>Math.min(1,Math.max(0,n));
  const isHebrew=text=>/[֐-׿]/.test(text);
  // About how wide a word is (a fraction of the board width); the whiteboard measures it properly when it draws.
  const widthOf=(text,size)=>Math.min(.95,Math.max(size,[...text].filter(c=>!/[֑-ׇ]/.test(c)).length*size*.56));   // size = how tall the letters look

  const rect=(x1,y1,x2,y2,color,size)=>({owner:'teacher',tool:'rectangle',color,size,points:[{x:round(clamp(x1)),y:round(clamp(y1))},{x:round(clamp(x2)),y:round(clamp(y2))}]});
  // One line of words centered on cx, with its top at y. Hebrew goes right to left.
  function words(text,cx,y,size,color,bold){
    const w=widthOf(text,size),h=size*1.25*ASPECT,rtl=isHebrew(text);
    const left=cx-w/2,right=cx+w/2;
    return{owner:'teacher',tool:'text',color,size:round(size/EM),text,...(bold?{bold:true}:{}),
      points:[{x:round(clamp(rtl?right:left)),y:round(clamp(y))},{x:round(clamp(rtl?left:right)),y:round(clamp(y+h))}]};
  }

  // ---------- Chumash word boxes ----------
  function chumash(){
    const strokes=[],cols=6,rows=2,gap=.012,w=.14,h=.17,total=cols*w+(cols-1)*gap,rightEdge=.5+total/2;
    // The pasuk.
    strokes.push(words('פסוק',.93,.045,SIZE.small,COLOR.note,true));
    strokes.push(rect(.04,.03,.96,.25,COLOR.guide,LINE.thin));
    // Twelve numbered word boxes, the first at the top right.
    const tops=[.30,.55];
    for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
      const n=r*cols+c+1,right=rightEdge-c*(w+gap),left=right-w,top=tops[r];
      strokes.push(rect(left,top,right,top+h,COLOR.box,LINE.normal));
      strokes.push(words(String(n),right-.012-widthOf(String(n),SIZE.number)/2,top+.015,SIZE.number,COLOR.note,false));
    }
    // The translation.
    strokes.push(words('תרגום',.93,.845,SIZE.small,COLOR.note,true));
    strokes.push(rect(.04,.83,.96,.96,COLOR.guide,LINE.thin));
    return strokes;
  }

  // ---------- Amdat: Mishnah breakdown ----------
  // The five parts, right to left. Optional parts get a lighter, thinner outline and say so.
  const AMDAT=[
    {label:'כותרת',hint:'(אופציונלי)',optional:true},
    {label:'אומר',hint:'',optional:false},
    {label:'מקרה',hint:'',optional:false},
    {label:'דין',hint:'',optional:false},
    {label:'טעם',hint:'(אופציונלי)',optional:true}
  ];
  function amdat(){
    const strokes=[],gap=.012,n=AMDAT.length,w=(.92-(n-1)*gap)/n,top=.36,bottom=.96,rightEdge=.96;
    // Room for the Mishnah.
    strokes.push(words('משנה',.93,.045,SIZE.small,COLOR.note,true));
    strokes.push(rect(.04,.03,.96,.30,COLOR.guide,LINE.thin));
    AMDAT.forEach((part,i)=>{
      const right=rightEdge-i*(w+gap),left=right-w,cx=(left+right)/2;
      strokes.push(rect(left,top,right,bottom,part.optional?COLOR.optional:COLOR.box,part.optional?LINE.thin:LINE.normal));
      strokes.push(words(part.label,cx,top+.025,SIZE.label,part.optional?COLOR.note:COLOR.box,true));
      if(part.hint)strokes.push(words(part.hint,cx,top+.025+SIZE.label*1.25*ASPECT+.012,SIZE.small*.8,COLOR.note,false));
    });
    return strokes;
  }

  const TEMPLATES=[
    {id:'chumash-word-boxes',name:'Chumash word boxes',subject:'Starter templates',description:'Pasuk on top, twelve numbered word boxes, translation below.',strokes:chumash},
    {id:'amdat',name:'Amdat (Mishnah breakdown)',subject:'Starter templates',description:'Mishnah on top, then כותרת, אומר, מקרה, דין, טעם boxes.',strokes:amdat}
  ];
  const list=()=>TEMPLATES.map(({id,name,subject,description})=>({id,name,subject,description}));
  // A fresh saved whiteboard for the template id, or null.
  function build(id){
    const t=TEMPLATES.find(item=>item.id===id);
    if(!t)return null;
    return{version:1,kind:'lesson-whiteboard',size:{w:1280,h:720},pictures:[],strokes:t.strokes()};
  }
  return{list,build,AMDAT,SIZE,COLOR};
});
