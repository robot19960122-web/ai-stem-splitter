// Immutable upstream weights. Separate static assets stay below the deploy file limit.
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const revision='8f58ac0491bbea657275bcd3e38af1ab3a27bfc9', sha='72b17c42d308982ddb5069bc3bf48b81a5aac4cb6516e4366c0fa7cef6df0064';
const valid=b=>createHash('sha256').update(b).digest('hex')===sha;
let bytes=await readFile('.cache/model.bin').catch(()=>null);
if(!bytes || !valid(bytes)) {
 const r=await fetch(`https://huggingface.co/datasets/Retrobear/demucs.cpp/resolve/${revision}/ggml-model-htdemucs-4s-f16.bin`);
 if(!r.ok) throw Error('Model download failed: '+r.status);
 bytes=Buffer.from(await r.arrayBuffer()); if(!valid(bytes))throw Error('Model integrity mismatch');
 await mkdir('.cache',{recursive:true}); await writeFile('.cache/model.bin',bytes);
}
const path='dist/audio-engine/4s-72b17c42'; await mkdir(path,{recursive:true});
for(let i=0;i<5;i++)await writeFile(`${path}/${i}.bin`,bytes.subarray(i*20000000,(i+1)*20000000));
