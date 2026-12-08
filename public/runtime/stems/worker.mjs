import createDemucs from './demucs.mjs';

const RATE = 44100;
const BLOCK = 30 * RATE;
const FADE = 2 * RATE;
const STRIDE = BLOCK - FADE;
const PARTS = 4;
const PART_SIZE = 21_000_000;
const MODEL_SIZE = 83_994_361;
const send = self.postMessage.bind(self);
const progress = (processing, fraction) => send({ type: 'progress', processing, fraction });

// Demucs.cpp's Emscripten bridge publishes native progress and logs via postMessage.
let reportNative = () => {};
self.postMessage = ({ msg, data }) => {
  if (msg === 'PROGRESS_UPDATE' && Number.isFinite(data)) reportNative(data);
};

async function loadModelBytes() {
  const pieces = [];
  for (let i = 0; i < PARTS; i++) {
    const response = await fetch(new URL(`weights-${i}.bin`, import.meta.url));
    if (!response.ok) throw new Error('Could not download the local separation model. Try again.');
    const expected = Math.min(PART_SIZE, MODEL_SIZE - i * PART_SIZE);
    const reader = response.body.getReader();
    const piece = new Uint8Array(expected);
    let received = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (received + value.length > expected) throw new Error('The separation model download was invalid.');
      piece.set(value, received);
      received += value.length;
      progress(false, 0.95 * (PART_SIZE * i + received) / MODEL_SIZE);
    }
    if (received !== expected) throw new Error('The separation model download was incomplete. Try again.');
    pieces.push(piece);
  }
  return pieces;
}

async function run([left, right]) {
  progress(false, 0);
  const wasm = await createDemucs({ locateFile: name => new URL(name, import.meta.url).href });
  const pieces = await loadModelBytes();
  const modelBytes = MODEL_SIZE;
  const modelPointer = wasm._malloc(modelBytes);
  if (!modelPointer) throw new Error('This device does not have enough memory for the separation model.');
  try {
    let offset = modelPointer;
    for (const piece of pieces) {
      wasm.HEAPU8.set(piece, offset);
      offset += piece.length;
    }
    pieces.length = 0;
    wasm._modelInit(modelPointer, modelBytes);
  } finally {
    wasm._free(modelPointer);
  }

  const frames = left.length;
  const stems = Array.from({ length: 4 }, () => [new Float32Array(frames), new Float32Array(frames)]);
  const capacity = Math.min(BLOCK, frames);
  const base = wasm._malloc(capacity * 4 * 10);
  if (!base) throw new Error('This device does not have enough memory to separate this audio.');
  const pointers = Array.from({ length: 10 }, (_, i) => base + i * capacity * 4);
  let completed = 0;
  let fraction = 0;
  progress(true, fraction);
  try {
    for (let start = 0; start < frames; start += STRIDE) {
      const end = Math.min(start + BLOCK, frames);
      const length = end - start;
      const hasNext = end !== frames;
      reportNative = value => {
        const next = (completed + length * Math.max(0, Math.min(1, value))) / (frames + FADE * Math.max(0, Math.ceil((frames - BLOCK) / STRIDE)));
        if (next < 1 && next - fraction >= 0.002) progress(true, fraction = next);
      };
      const a = left.subarray(start, end);
      const b = right.subarray(start, end);
      // Native normalization needs a non-zero variance of the stereo mean.
      let sum = 0;
      let squares = 0;
      let peak = 0;
      for (let j = 0; j < length; j++) {
        const mean = (a[j] + b[j]) * 0.5;
        sum += mean;
        squares += mean * mean;
        peak = Math.max(peak, Math.abs(a[j]), Math.abs(b[j]));
      }
      const needsDither = squares / length - (sum / length) ** 2 < 1e-16;
      if (peak > 0) {
        wasm.HEAPF32.set(a, pointers[0] / 4);
        wasm.HEAPF32.set(b, pointers[1] / 4);
        if (needsDither) {
          for (let j = 0; j < length; j++) {
            const epsilon = j % 2 ? 1e-5 : -1e-5;
            wasm.HEAPF32[pointers[0] / 4 + j] += epsilon;
            wasm.HEAPF32[pointers[1] / 4 + j] += epsilon;
          }
        }
        // [(drums L,R), (bass L,R), (other L,R), (vocals L,R)] then three unused pairs.
        wasm._modelDemixSegment(pointers[0], pointers[1], length, ...pointers.slice(2), 0, 0, 0, 0, 0, 0, false);
      }
      for (let t = 0; t < 4; t++) {
        for (let c = 0; c < 2; c++) {
          const dest = stems[t][c];
          const source = pointers[2 + 2 * t + c] / 4;
          // Crossfade only across calls to the native engine. Its own internal overlap is unchanged.
          for (let j = 0; j < length; j++) {
            const weight = start > 0 && j < FADE ? j / FADE : hasNext && j >= length - FADE ? (length - j) / FADE : 1;
            const sample = peak === 0 ? 0 : wasm.HEAPF32[source + j];
            if (!Number.isFinite(sample)) throw new Error('The separation model returned invalid audio.');
            dest[start + j] += sample * weight;
          }
        }
      }
      completed += length;
      reportNative(0);
      if (!hasNext) break;
    }
  } finally {
    wasm._free(base);
  }
  progress(true, 1);
  send({ type: 'result', stems }, stems.flatMap(lane => lane.map(channel => channel.buffer)));
}

self.addEventListener('message', ({ data }) => {
  run(data).catch(error => send({ type: 'error', message: error instanceof Error && error.message ? error.message : 'Local separation could not finish. Try another browser or a shorter file.' }));
}, { once: true });
