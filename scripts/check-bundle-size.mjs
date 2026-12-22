import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const ASSETS_DIR = join(process.cwd(), 'dist', 'assets');
const MAX_RENDERER_RAW_BYTES = 60 * 1024; // 60 kB raw regression limit

const files = readdirSync(ASSETS_DIR).sort();
const rendererFile = files.find((f) => /^skyRenderer-.*\.js$/.test(f));

if (!rendererFile) {
  console.error('Bundle check failed: no skyRenderer-*.js chunk found in dist/assets/.');
  process.exit(1);
}

const rawBytes = readFileSync(join(ASSETS_DIR, rendererFile));
const gzipBytes = gzipSync(rawBytes, { level: 9 });

if (rawBytes.length > MAX_RENDERER_RAW_BYTES) {
  console.error(
    `Bundle check failed: ${rendererFile} is ${rawBytes.length} B raw (limit: ${MAX_RENDERER_RAW_BYTES} B).`,
  );
  process.exit(1);
}

console.log(
  `Bundle check passed: ${rendererFile} is ${(rawBytes.length / 1024).toFixed(2)} kB raw (${(gzipBytes.length / 1024).toFixed(2)} kB gzip), limit ${(MAX_RENDERER_RAW_BYTES / 1024).toFixed(0)} kB.`,
);
