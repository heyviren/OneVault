// Turn rendered frames into an animated WebP: node encode.mjs FRAMES CROP OFFSET SIZE FPS STEP QUALITY ALPHA_QUALITY OUT
import sharp from 'sharp';import fs from 'fs';
const [dir,crop,off,size,fps,step,q,aq,out]=process.argv.slice(2);const files=fs.readdirSync(dir).filter(f=>f.endsWith('.png')).sort().filter((_,i)=>i%step==0);
const bufs=[];for(const f of files)bufs.push(await sharp(dir+'/'+f).extract({left:+off,top:+off,width:+crop,height:+crop}).resize(+size).png().toBuffer());
const i=await sharp(bufs,{join:{animated:true}}).webp({quality:+q,alphaQuality:+aq,effort:4,smartSubsample:true,loop:0,delay:files.map(()=>Math.round(1000/fps))}).toFile(out);console.log(out.split('/').at(-1),files.length,'frames',Math.round(i.size/1024)+'KB');
