import type { Stereo } from './stem-audio';

/** Each job owns its worker so cancellation also stops synchronous WASM inference. */
export function separate(
  stereo: Stereo,
  signal: AbortSignal,
  onProgress: (processing: boolean, fraction: number) => void,
): Promise<Stereo[]> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const frames = stereo[0].length;
    if (!frames || stereo[1].length !== frames) {
      reject(new Error('The recording does not have aligned stereo samples.'));
      return;
    }
    const worker = new Worker('/runtime/stems/worker.mjs', { type: 'module' });
    function cleanup() {
      signal.removeEventListener('abort', abort);
      worker.terminate();
    }
    function fail(error: unknown) {
      cleanup();
      reject(error);
    }
    function abort() { fail(signal.reason); }
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = () => fail(new Error('Could not start the local separation engine. Try again.'));
    worker.onmessageerror = () => fail(new Error('Could not read the local separation result.'));
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') {
        onProgress(data.processing, data.fraction);
      } else if (data.type === 'error') {
        fail(new Error(data.message));
      } else if (data.type === 'result') {
        const stems = data.stems as Stereo[];
        if (!Array.isArray(stems) || stems.length !== 4 || !stems.every(lane =>
          Array.isArray(lane) && lane.length === 2 && lane.every(ch => ch instanceof Float32Array && ch.length === frames))) {
          fail(new Error('The engine returned incomplete or misaligned stems.'));
          return;
        }
        cleanup();
        resolve(stems);
      }
    };
    try { worker.postMessage(stereo, [stereo[0].buffer, stereo[1].buffer]); }
    catch (error) { fail(error); }
  });
}
