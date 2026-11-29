// Membuat dist/CrimsonCase.exe
//   1. esbuild menggabungkan seluruh kode server + express + ws jadi 1 file (build/server.cjs)
//   2. pkg membungkus file itu + Node.js + folder public/ & src/shared/ jadi 1 file .exe
//
// Jalankan: npm run build:exe
// Target lain (opsional): node scripts/build-exe.mjs node22-macos-arm64

import { build } from 'esbuild';
import { exec as pkgExec } from '@yao-pkg/pkg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || 'node22-win-x64';
const isWindows = target.includes('win');
const outFile = path.join(ROOT, 'dist', isWindows ? 'CrimsonCase.exe' : 'CrimsonCase');

console.log('[1/2] Menggabungkan kode server...');
fs.mkdirSync(path.join(ROOT, 'build'), { recursive: true });
await build({
  entryPoints: [path.join(ROOT, 'src/server/index.js')],
  outfile: path.join(ROOT, 'build/server.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  // import.meta.url tidak ada di CommonJS: ganti dengan alamat file bundle
  define: { 'import.meta.url': '__crimson_import_meta_url' },
  banner: { js: "const __crimson_import_meta_url = require('url').pathToFileURL(__filename).href;" },
  // modul opsional milik ws; ws tetap jalan tanpanya
  external: ['bufferutil', 'utf-8-validate'],
  logLevel: 'warning',
});

console.log(`[2/2] Membungkus menjadi ${path.relative(ROOT, outFile)} (${target})...`);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
await pkgExec([
  path.join(ROOT, 'build/server.cjs'),
  '--config', path.join(ROOT, 'package.json'),
  '--targets', target,
  '--output', outFile,
  '--compress', 'GZip',
]);

console.log('');
console.log(`Selesai: ${outFile}`);
