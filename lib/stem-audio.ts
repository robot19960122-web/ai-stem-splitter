export type Stereo = [Float32Array, Float32Array];
export const rate = 44100;
export const parts = ['drums', 'bass', 'other', 'vocals'] as const;

// Decode at the model rate regardless of the device output rate. A mono song
// is presented to the stereo model on both channels.
export async function readSong(file: File): Promise<Stereo> {
  const ctx = new OfflineAudioContext(2, 1, rate);
  const audio = await ctx.decodeAudioData(await file.arrayBuffer());
  if (!audio.length) throw new Error('This recording has no audio frames. Choose another file.');
  return [audio.getChannelData(0).slice(), audio.getChannelData(Math.min(1, audio.numberOfChannels - 1)).slice()];
}

export function wav(channels: Stereo): Uint8Array<ArrayBuffer> {
  const frames = channels[0].length;
  const bytes = new Uint8Array(44 + frames * 4);
  const view = new DataView(bytes.buffer);
  function tag(offset: number, str: string) { bytes.set(new TextEncoder().encode(str), offset); }
  tag(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 4, true); view.setUint16(32, 4, true);
  view.setUint16(34, 16, true); tag(36,'data'); view.setUint32(40, frames * 4, true);
  for (let i = 0; i < frames; i++) for (let ch = 0; ch < 2; ch++) {
    const x = Math.max(-1, Math.min(1, channels[ch][i]));
    view.setInt16(44 + 4 * i + 2 * ch, Math.round(x * (x < 0 ? 32768 : 32767)), true);
  }
  return bytes;
}
