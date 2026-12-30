'use strict';
// Makes the fonts for "Trop color" on the whiteboards from the untouched Noto Serif Hebrew (SIL Open Font License 1.1).
//   node scripts/hebrew-trop/make-color-fonts.cjs [--check]
// Each copy is the same font with two small tables added (COLR and CPAL) that give ONLY the trop its own color. Every letter,
// nekuda, width and position stays what it was, so the words are shaped as always and are drawn once, never in two layers.
// Trop here = U+0591 to U+05AF, the line under the last word (U+05BD) and the line between words (U+05C0).
const fs=require('node:fs'),path=require('node:path');
const DIR=path.join(__dirname,'..','..','class-pointer-prototype','fonts'),SOURCE='NotoSerifHebrew-Regular.ttf';
const COLORS={Black:'1f2937',Blue:'1d4ed8',Purple:'7b1fa2',Brown:'795548'};
const isTrop=u=>(u>=0x591&&u<=0x5af)||u===0x5bd||u===0x5c0;

function read(b){
  const tables=[];
  for(let i=0,n=b.readUInt16BE(4);i<n;i++){const o=12+i*16,off=b.readUInt32BE(o+8),len=b.readUInt32BE(o+12);tables.push({tag:b.toString('latin1',o,o+4),data:Buffer.from(b.subarray(off,off+len))})}
  return tables;
}
// Unicode number -> glyph number, from the plain (format 4) table every font has.
function glyphs(cmap){
  const map=new Map();
  for(let i=0;i<cmap.readUInt16BE(2);i++){
    const s=cmap.readUInt32BE(4+i*8+4);if(cmap.readUInt16BE(s)!==4)continue;
    const n=cmap.readUInt16BE(s+6)/2;
    for(let k=0;k<n;k++){
      const end=cmap.readUInt16BE(s+14+k*2),start=cmap.readUInt16BE(s+16+n*2+k*2),delta=cmap.readUInt16BE(s+16+n*4+k*2),at=s+16+n*6+k*2,range=cmap.readUInt16BE(at);
      for(let u=start;u<=end&&u<0xffff;u++){let g=range?cmap.readUInt16BE(at+range+(u-start)*2):u;if(g||!range)g=(g+delta)&0xffff;if(g)map.set(u,g)}
    }
  }
  return map;
}
const sum=b=>{let s=0;for(let i=0;i<b.length;i+=4){let v=0;for(let j=0;j<4;j++)v=v*256+(i+j<b.length?b[i+j]:0);s=(s+v)>>>0}return s};
function write(tables){
  const list=tables.slice().sort((a,b)=>a.tag<b.tag?-1:1),n=list.length,power=2**Math.floor(Math.log2(n)),head=Buffer.alloc(12+n*16);
  head.writeUInt32BE(0x00010000,0);head.writeUInt16BE(n,4);head.writeUInt16BE(power*16,6);head.writeUInt16BE(Math.log2(power),8);head.writeUInt16BE((n-power)*16,10);
  const parts=[head];let at=head.length,headAt=0;
  list.forEach((t,i)=>{
    const o=12+i*16;if(t.tag==='head'){t.data.writeUInt32BE(0,8);headAt=at}
    head.write(t.tag,o,'latin1');head.writeUInt32BE(sum(t.data),o+4);head.writeUInt32BE(at,o+8);head.writeUInt32BE(t.data.length,o+12);
    const pad=Buffer.alloc((4-t.data.length%4)%4);parts.push(t.data,pad);at+=t.data.length+pad.length;
  });
  const out=Buffer.concat(parts);out.writeUInt32BE((0xB1B0AFBA-sum(out))>>>0,headAt+8);return out;
}
function colored(source,hex){
  const tables=read(source),map=glyphs(tables.find(t=>t.tag==='cmap').data);
  const ids=[...new Set([...map].filter(([u])=>isTrop(u)).map(([,g])=>g))].sort((a,b)=>a-b);
  // COLR version 0: each trop glyph is one layer, its own shape, in color 0.
  const colr=Buffer.alloc(14+ids.length*10);
  colr.writeUInt16BE(ids.length,2);colr.writeUInt32BE(14,4);colr.writeUInt32BE(14+ids.length*6,8);colr.writeUInt16BE(ids.length,12);
  ids.forEach((g,i)=>{colr.writeUInt16BE(g,14+i*6);colr.writeUInt16BE(i,16+i*6);colr.writeUInt16BE(1,18+i*6);colr.writeUInt16BE(g,14+ids.length*6+i*4)});
  // CPAL version 0: one palette with one color (blue, green, red, alpha).
  const cpal=Buffer.alloc(18);
  cpal.writeUInt16BE(1,2);cpal.writeUInt16BE(1,4);cpal.writeUInt16BE(1,6);cpal.writeUInt32BE(14,8);
  const [r,g,b]=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16));cpal.set([b,g,r,255],14);
  return write(tables.concat({tag:'COLR',data:colr},{tag:'CPAL',data:cpal}));
}
const build=()=>{const source=fs.readFileSync(path.join(DIR,SOURCE));return Object.entries(COLORS).map(([name,hex])=>({file:'NotoSerifHebrew-Trop'+name+'.ttf',hex,data:colored(source,hex)}))};
module.exports={COLORS,DIR,SOURCE,isTrop,read,glyphs,build};
if(require.main===module){
  let stale=0;
  for(const {file,data} of build()){
    const at=path.join(DIR,file);
    if(process.argv.includes('--check')){if(!fs.existsSync(at)||!fs.readFileSync(at).equals(data)){stale++;console.log(file+' is OUT OF DATE')}}
    else{fs.writeFileSync(at,data);console.log(file,data.length)}
  }
  process.exit(stale?1:0);
}
