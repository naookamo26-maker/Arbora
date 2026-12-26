// TGA の読み込み（101 の readTga）：並びの向き、A、RLE、白黒、パレット、壊れたファイル
const fs=require('node:fs'), assert=require('node:assert/strict');
const src=fs.readFileSync(__dirname+'/../src/js/101-map-swap.js','utf8');
const readTga=new Function(src.slice(src.indexOf('function readTga'),src.indexOf('const PICTURE_TYPES'))+'return readTga')();
const W=5, H=3, color=(x,y)=>[40*x+10,70*y+5,200-30*x,x===4 ? 0 : 60*y+100];
const head=({type,bits,look=0,map=[0,0,0,0],kind=0})=>[3,kind,type,0,0,map[0],map[1],map[2],0,0,0,0,W,0,H,0,bits,look,1,2,3];   // 後ろの3つは、読み飛ばす覚え書き
const read=bytes=>readTga(Uint8Array.from(bytes).buffer);
const pixels=(write,look=0)=>{ const out=[]; for(let r=0;r<H;r++) for(let c=0;c<W;c++) out.push(write(look&16 ? W-1-c : c,look&32 ? r : H-1-r)); return out; };
const bgra=(x,y)=>{ const [r,g,b,a]=color(x,y); return [b,g,r,a]; };
const check=(image,want,name)=>{ assert.deepEqual([image.width,image.height],[W,H]); for(let y=0;y<H;y++) for(let x=0;x<W;x++) assert.deepEqual([...image.data.slice(4*(y*W+x),4*(y*W+x)+4)],want(x,y),name+' '+x+','+y); };
for(const look of [0,16,32,48]){
  check(read([...head({type:2,bits:32,look:look|8}),...pixels(bgra,look).flat()]),color,'32bit '+look);
  check(read([...head({type:2,bits:24,look}),...pixels((x,y)=>bgra(x,y).slice(0,3),look).flat()]),(x,y)=>[...color(x,y).slice(0,3),255],'24bit '+look);
}
// RLE：同じ色の続きと、そのままの続きを混ぜる。続きは行をまたぐ
const flat=(x,y)=>y===1 ? [9,8,7,255] : color(x,y), row=pixels((x,y)=>{ const [r,g,b,a]=flat(x,y); return [b,g,r,a]; });
check(read([...head({type:10,bits:32,look:8}),W-1,...row.slice(0,W).flat(),128+W-1,...row[W],W-1,...row.slice(2*W).flat()]),flat,'RLE');
check(read([...head({type:10,bits:24}),128+W*H-1,1,2,3]),()=>[3,2,1,255],'RLE の行またぎ');
check(read([...head({type:3,bits:8}),...pixels((x,y)=>20*x+y)]),(x,y)=>[20*x+y,20*x+y,20*x+y,255],'白黒');
check(read([...head({type:1,bits:8,kind:1,map:[2,0,24]}),1,2,3,4,5,6,...pixels(x=>x%2)]),x=>x%2 ? [6,5,4,255] : [3,2,1,255],'パレット');
check(read([...head({type:2,bits:16}),...pixels(()=>[0x1f,0x7c]).flat()]),()=>[255,0,255,255],'16bit');
check(read([...head({type:2,bits:32}),...pixels(()=>[1,2,3,0]).flat()]),()=>[3,2,1,255],'A を使っていない32bit');
for(const bad of [[],[1,2,3],head({type:2,bits:24}),head({type:9,bits:24}),[...head({type:10,bits:24}),130,1,2,3,120,1],[...head({type:1,bits:8,kind:1,map:[2,0,24]}),1,2,3,4,5,6,...pixels(()=>9)]]) assert.throws(()=>read(bad));
console.log('TGA：向き・A・RLE・白黒・パレット・壊れたファイル OK');
