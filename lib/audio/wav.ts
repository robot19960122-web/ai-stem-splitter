/** Stereo 16-bit PCM. All stems use the same frame count, channel order and clock. */
export function wav(channels: readonly Float32Array[], rate: number) {
  const frames = channels[0].length, count = channels.length;
  if (!frames || channels.some(c => c.length !== frames)) throw new Error('Incomplete audio channels.');
  const bytes = frames * count * 2;
  const data = new ArrayBuffer(44 + bytes), v = new DataView(data);
  function tag(offset: number, word: string) { for (let i=0;i<word.length;i++) v.setUint8(offset+i,word.charCodeAt(i)); }
  tag(0,'RIFF'); v.setUint32(4,36+bytes,true); tag(8,'WAVE'); tag(12,'fmt ');
  v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,count,true); v.setUint32(24,rate,true);
  v.setUint32(28,rate*count*2,true); v.setUint16(32,count*2,true); v.setUint16(34,16,true); tag(36,'data'); v.setUint32(40,bytes,true);
  for(let i=0,p=44;i<frames;i++) for(const ch of channels){ const x=Math.max(-1,Math.min(1,ch[i]));v.setInt16(p,Math.round(x*(x<0?32768:32767)),true);p+=2; }
  return new Uint8Array(data);
}
