'use strict';
// Makes small ZIP files for tests, including deliberately broken ones.
// entries: [{ name, data, store, flags, method, attrs, size, crc, local: {name, size}, at }]  (at = reuse the header of entry number `at`)
const zlib=require('node:zlib');
function makeZip(entries,{comment='',count,before='',after='',gap=''}={}){
  const parts=[Buffer.from(before)],list=[],starts=[];let pos=parts[0].length;
  for(const e of entries){
    const data=Buffer.from(e.data??''),name=Buffer.isBuffer(e.name)?e.name:Buffer.from(e.name,'utf8');
    const method=e.method??(e.store?0:8),packed=e.packed??(method===8?zlib.deflateRawSync(data):data);
    const crc=e.crc??zlib.crc32(data),size=e.size??data.length,flags=e.flags??0x800;
    const lname=Buffer.from(e.local?.name??name);
    let start=pos;
    if(e.at!==undefined)start=starts[e.at];
    else{
      const h=Buffer.alloc(30);
      h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);h.writeUInt16LE(flags,6);h.writeUInt16LE(method,8);
      h.writeUInt32LE(crc,14);h.writeUInt32LE(packed.length,18);h.writeUInt32LE(e.local?.size??size,22);h.writeUInt16LE(lname.length,26);
      parts.push(h,lname,packed);pos+=30+lname.length+packed.length;
    }
    starts.push(start);
    const c=Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(0x0314,4);c.writeUInt16LE(20,6);c.writeUInt16LE(flags,8);c.writeUInt16LE(method,10);
    c.writeUInt32LE(crc,16);c.writeUInt32LE(packed.length,20);c.writeUInt32LE(size,24);c.writeUInt16LE(name.length,28);
    c.writeUInt32LE((e.attrs??0)>>>0,38);c.writeUInt32LE(start,42);
    list.push(c,name);
  }
  const dir=Buffer.concat(list),g=Buffer.from(gap),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(count??entries.length,8);end.writeUInt16LE(count??entries.length,10);
  end.writeUInt32LE(dir.length,12);end.writeUInt32LE(pos,16);end.writeUInt16LE(Buffer.byteLength(comment),20);
  return Buffer.concat([...parts,dir,g,end,Buffer.from(comment),Buffer.from(after)]);
}
module.exports={makeZip};
