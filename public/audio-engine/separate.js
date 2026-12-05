/* Runs only on explicit start. No song data leaves this worker. */
importScripts('demucs_free.js');
self.onmessage=async ({data:{left,right}})=>{
 let cause='The separation model could not be downloaded. Check your connection and retry.';
 try {
  const bytes=new Uint8Array(83994361); let received=0;
  for(let i=0;i<5;i++){
   const r=await fetch(`4s-72b17c42/${i}.bin`); if(!r.ok||!r.body) throw Error();
   const reader=r.body.getReader(); for(;;){const {value,done}=await reader.read(); if(done)break;bytes.set(value,received);received+=value.length;postMessage({stage:'download',fraction:received/bytes.length});}
  }
  if(received!==bytes.length)throw Error();
  cause='The local model could not start. Close memory-heavy tabs, then retry.';
  postMessage({stage:'initializing'});const m=await libdemucs();const model=m._malloc(bytes.length);m.HEAPU8.set(bytes,model);m._modelInit(model,bytes.length);m._free(model);
  cause='Separation stopped on this device. Free some memory and retry.';
  // Context on each side reduces discontinuities where inference windows meet.
  const step=44100*12, context=44100; const outputs=Array.from({length:8},()=>new Float32Array(left.length));
  for(let at=0;at<left.length;at+=step){
   postMessage({stage:'processing',fraction:at/left.length});
   const start=Math.max(0,at-context), end=Math.min(left.length,at+step+context), n=end-start;
   const p=Array.from({length:10},()=>m._malloc(n*4));if(p.some(x=>!x))throw Error();
   m.HEAPF32.set(left.subarray(start,end),p[0]/4);m.HEAPF32.set(right.subarray(start,end),p[1]/4);
   m._modelDemixSegment(p[0],p[1],n,...p.slice(2),0,0,0,0,0,0,0);
   const count=Math.min(step,left.length-at);
   outputs.forEach((out,i)=>{const a=p[i+2]/4+at-start;out.set(m.HEAPF32.subarray(a,a+count),at)});p.forEach(x=>m._free(x));
  }
  postMessage({stage:'done',outputs},outputs.map(x=>x.buffer));
 }catch{postMessage({stage:'error',message:cause})}
};
