'use strict';
// Builds a small fictional PowerPoint (.pptx) deck for tests: Hebrew titles and text, colors, a picture, shapes, a group and a table.
// No real people or classes are in it. Usage: require(...).makeSamplePptx() -> Buffer
const zlib=require('node:zlib');

const crcTable=(()=>{const t=[];for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
const crc32=buf=>{let c=0xffffffff;for(const b of buf)c=crcTable[(c^b)&255]^(c>>>8);return(c^0xffffffff)>>>0};

function zip(files){
  const parts=[],central=[];let offset=0;
  for(const[name,data]of files){
    const raw=Buffer.from(data),packed=zlib.deflateRawSync(raw),nameBuf=Buffer.from(name),crc=crc32(raw);
    const local=Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0x0800,6);local.writeUInt16LE(8,8);
    local.writeUInt32LE(crc,14);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(nameBuf.length,26);
    parts.push(local,nameBuf,packed);
    const dir=Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50,0);dir.writeUInt16LE(20,4);dir.writeUInt16LE(20,6);dir.writeUInt16LE(0x0800,8);dir.writeUInt16LE(8,10);
    dir.writeUInt32LE(crc,16);dir.writeUInt32LE(packed.length,20);dir.writeUInt32LE(raw.length,24);dir.writeUInt16LE(nameBuf.length,28);dir.writeUInt32LE(offset,42);
    central.push(dir,nameBuf);
    offset+=30+nameBuf.length+packed.length;
  }
  const dirBuf=Buffer.concat(central),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(dirBuf.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...parts,dirBuf,end]);
}
function png(width,height,pixel){
  const rows=[];
  for(let y=0;y<height;y++){const row=Buffer.alloc(1+width*3);for(let x=0;x<width;x++){const[r,g,b]=pixel(x,y);row[1+x*3]=r;row[2+x*3]=g;row[3+x*3]=b}rows.push(row)}
  const chunk=(type,data)=>{const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const body=Buffer.concat([Buffer.from(type),data]);const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(body));return Buffer.concat([len,body,crc])};
  const head=Buffer.alloc(13);head.writeUInt32BE(width,0);head.writeUInt32BE(height,4);head[8]=8;head[9]=2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',zlib.deflateSync(Buffer.concat(rows))),chunk('IEND',Buffer.alloc(0))]);
}

const NS='xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const rels=list=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+list.map(([id,type,target])=>`<Relationship Id="${id}" Type="${REL}${type}" Target="${target}"/>`).join('')+'</Relationships>';
const EMU=12700;
const xfrm=(x,y,w,h)=>`<a:xfrm><a:off x="${Math.round(x*EMU)}" y="${Math.round(y*EMU)}"/><a:ext cx="${Math.round(w*EMU)}" cy="${Math.round(h*EMU)}"/></a:xfrm>`;
const run=(text,{sz,b,color,scheme}={})=>`<a:r><a:rPr lang="he-IL"${sz?` sz="${sz*100}"`:''}${b?' b="1"':''}>${color?`<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>`:scheme?`<a:solidFill><a:schemeClr val="${scheme}"/></a:solidFill>`:''}</a:rPr><a:t>${text}</a:t></a:r>`;
const para=(runs,{algn,rtl}={})=>`<a:p><a:pPr${algn?` algn="${algn}"`:''}${rtl?' rtl="1"':''}/>${runs}</a:p>`;
const cell=text=>`<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${para(run(text,{sz:20}),{rtl:true})}</a:txBody></a:tc>`;

// Slide size: 960 x 540 points (16:9).
function makeSamplePptx(){
  const pic=png(96,54,(x,y)=>[40+x,120+y*2,200-x]);
  const slide1=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFF8E1"/></a:solidFill></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${para(run('פרשת בראשית'),{rtl:true})}</p:txBody></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="3" name="Words"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(500,150,400,150)}</p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${para(run('בראשית ברא אלקים ',{sz:28})+run('את השמים',{sz:28,b:true,color:'C00000'})+run(' ואת הארץ',{sz:28}),{algn:'r',rtl:true})}${para(run('Second line in English',{sz:20}),{algn:'l'})}</p:txBody></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="4" name="Box"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(60,150,200,120)}<a:prstGeom prst="rect"/><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></p:spPr><p:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/>${para(run('תיבה כחולה',{sz:24,scheme:'bg1'}),{algn:'ctr',rtl:true})}</p:txBody></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="5" name="Circle"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(300,330,110,110)}<a:prstGeom prst="ellipse"/><a:solidFill><a:srgbClr val="2E7D32"/></a:solidFill></p:spPr></p:sp>
<p:pic><p:nvPicPr><p:cNvPr id="6" name="Picture"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/></p:blipFill><p:spPr>${xfrm(60,300,192,108)}</p:spPr></p:pic>
<p:grpSp><p:nvGrpSpPr><p:cNvPr id="7" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${500*EMU}" y="${330*EMU}"/><a:ext cx="${200*EMU}" cy="${100*EMU}"/><a:chOff x="0" y="0"/><a:chExt cx="${100*EMU}" cy="${50*EMU}"/></a:xfrm></p:grpSpPr>
<p:sp><p:nvSpPr><p:cNvPr id="8" name="InGroup"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(0,0,100,50)}<a:prstGeom prst="triangle"/><a:solidFill><a:srgbClr val="FFC107"/></a:solidFill></p:spPr></p:sp></p:grpSp>
</p:spTree></p:cSld></p:sld>`;
  const slide2=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${para(run('שאלות לחזרה'),{rtl:true})}</p:txBody></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="3" name="Content"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr><a:normAutofit fontScale="90000"/></a:bodyPr><a:lstStyle/>${para(run('מה נברא ביום הראשון?'),{rtl:true})}${para(run('מה נברא ביום השני?'),{rtl:true})}</p:txBody></p:sp>
<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${100*EMU}" y="${380*EMU}"/><a:ext cx="${400*EMU}" cy="${80*EMU}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblGrid><a:gridCol w="${200*EMU}"/><a:gridCol w="${200*EMU}"/></a:tblGrid><a:tr h="${40*EMU}">${cell('א')}${cell('ב')}</a:tr><a:tr h="${40*EMU}">${cell('ג')}${cell('ד')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>
</p:spTree></p:cSld></p:sld>`;
  const ph=(type,idx,x,y,w,h)=>`<p:sp><p:nvSpPr><p:cNvPr id="${idx+10}" name="${type||'content'}"/><p:cNvSpPr/><p:nvPr><p:ph${type?` type="${type}"`:''}${idx?` idx="${idx}"`:''}/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(x,y,w,h)}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr/></a:p></p:txBody></p:sp>`;
  const layout=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${ph('title',0,60,30,840,90)}${ph('',1,60,150,840,200)}</p:spTree></p:cSld></p:sldLayout>`;
  const master=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:txStyles><p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4400" b="1"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:buChar char="•"/><a:defRPr sz="3200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:defRPr></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
  const theme=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme ${NS} name="Sample"><a:themeElements><a:clrScheme name="Sample"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F2937"/></a:dk2><a:lt2><a:srgbClr val="EEECE1"/></a:lt2><a:accent1><a:srgbClr val="1D4ED8"/></a:accent1><a:accent2><a:srgbClr val="C62828"/></a:accent2><a:accent3><a:srgbClr val="2E7D32"/></a:accent3><a:accent4><a:srgbClr val="7B1FA2"/></a:accent4><a:accent5><a:srgbClr val="EF6C00"/></a:accent5><a:accent6><a:srgbClr val="009688"/></a:accent6><a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme><a:fontScheme name="S"><a:majorFont><a:latin typeface="Arial"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`;
  const presentation=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst><p:sldSz cx="${960*EMU}" cy="${540*EMU}"/></p:presentation>`;
  return zip([
    ['[Content_Types].xml','<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/></Types>'],
    ['ppt/presentation.xml',presentation],
    ['ppt/_rels/presentation.xml.rels',rels([['rId1','slideMaster','slideMasters/slideMaster1.xml'],['rId2','slide','slides/slide1.xml'],['rId3','slide','slides/slide2.xml']])],
    ['ppt/slides/slide1.xml',slide1],
    ['ppt/slides/_rels/slide1.xml.rels',rels([['rId1','slideLayout','../slideLayouts/slideLayout1.xml'],['rId2','image','../media/image1.png']])],
    ['ppt/slides/slide2.xml',slide2],
    ['ppt/slides/_rels/slide2.xml.rels',rels([['rId1','slideLayout','../slideLayouts/slideLayout1.xml']])],
    ['ppt/slideLayouts/slideLayout1.xml',layout],
    ['ppt/slideLayouts/_rels/slideLayout1.xml.rels',rels([['rId1','slideMaster','../slideMasters/slideMaster1.xml']])],
    ['ppt/slideMasters/slideMaster1.xml',master],
    ['ppt/slideMasters/_rels/slideMaster1.xml.rels',rels([['rId1','theme','../theme/theme1.xml']])],
    ['ppt/theme/theme1.xml',theme],
    ['ppt/media/image1.png',pic]
  ]);
}
module.exports={makeSamplePptx,zip};
