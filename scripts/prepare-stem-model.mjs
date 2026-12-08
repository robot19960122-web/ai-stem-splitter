// Demucs.cpp's published four-source f16 weights, pinned by the dataset's Git LFS pointer.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const curl = promisify(execFile);

const base = 'datasets/Retrobear/demucs.cpp/resolve/8f58ac0491bbea657275bcd3e38af1ab3a27bfc9/ggml-model-htdemucs-4s-f16.bin';
const digest = '72b17c42d308982ddb5069bc3bf48b81a5aac4cb6516e4366c0fa7cef6df0064';
const length = 83_994_361;
const partSize = 21_000_000;
const dir = process.argv[2] ?? 'dist/runtime/stems';
const cache = `.cache/stem-model/${digest}.bin`;
const valid = bytes => bytes.length === length && createHash('sha256').update(bytes).digest('hex') === digest;

let bytes = existsSync(cache) ? readFileSync(cache) : undefined;
if (!bytes || !valid(bytes)) {
  bytes = undefined;
  const errors = [];
  for (const host of ['huggingface.co', 'hf-mirror.com']) {
    try {
      const partSize = 4 * 1024 * 1024;
      const parts = new Array(Math.ceil(length / partSize));
      // Request bounded ranges concurrently; a single large transfer can stall on a mirror.
      const workers = Array.from({ length: 8 }, async (_, worker) => {
        for (let i = worker; i < parts.length; i += 8) {
          const start = i * partSize;
          const end = Math.min(length, start + partSize) - 1;
          const size = end - start + 1;
          const { stdout } = await curl('curl', [
            '--fail', '--silent', '--show-error', '--location', '--proto', '=https',
            '--connect-timeout', '15', '--max-time', '90', '--retry', '1',
            '--range', `${start}-${end}`, '--max-filesize', String(size),
            `https://${host}/${base}?download=true&part=${i}`,
          ], { encoding: 'buffer', maxBuffer: size + 1024, timeout: 185_000 });
          if (stdout.length !== size) throw new Error(`Incomplete weight range ${i}`);
          parts[i] = stdout;
        }
      });
      const results = await Promise.allSettled(workers);
      const failed = results.find(result => result.status === 'rejected');
      if (failed) throw failed.reason;
      const data = Buffer.concat(parts, length);
      if (!valid(data)) throw new Error('model size or SHA-256 mismatch');
      bytes = data;
      break;
    } catch (error) {
      errors.push(`${host}: ${error.message}${error.cause?.code ? ` (${error.cause.code})` : ''}`);
    }
  }
  if (!bytes) throw new Error(`Could not obtain pinned HT Demucs weights: ${errors.join('; ')}`);
  mkdirSync('.cache/stem-model', { recursive: true });
  writeFileSync(cache, bytes);
}
mkdirSync(dir, { recursive: true });
for (let start = 0, part = 0; start < length; start += partSize, part++) {
  writeFileSync(join(dir, `weights-${part}.bin`), bytes.subarray(start, start + partSize));
}
console.log(`Prepared verified Demucs weights in ${dir} (${length} bytes in four parts)`);
