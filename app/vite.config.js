import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { igesDuzelt, okuyucuDuzelt } from './okuyucu-duzelt.js';

// CAD okuyucular siteye sikistirilmis tek dosya olarak konur; tarayici ilk dosyada indirir ve saklar.
const DUZELT = [['occt-wasm/dist/occt-wasm.js', okuyucuDuzelt], ['occt-import-js/dist/occt-import-js.js', igesDuzelt]], WASM = [['step-okuyucu-5.28.0', 'occt-wasm/dist/occt-wasm.wasm'], ['iges-okuyucu-0.0.23', 'occt-import-js/dist/occt-import-js.wasm']];
const okuyucu = () => ({ name: 'cad-okuyucu', apply: 'build', enforce: 'pre',
  transform(code, id) { const d = DUZELT.find(([y]) => id.replaceAll('\\', '/').split('?')[0].endsWith(y)); return d ? { code: d[1](code), map: null } : null; },
  buildStart() {
    if (this.meta.watchMode) return; for (const [ad, y] of WASM) this.emitFile({ type: 'asset', fileName: `assets/${ad}.wasm.gz`, source: gzipSync(readFileSync(`node_modules/${y}`), { level: 9 }) });
    for (const f of ['jbig2.wasm', 'openjpeg.wasm', 'qcms_bg.wasm']) this.emitFile({ type: 'asset', fileName: `assets/pdf/${f}`, source: readFileSync(`node_modules/pdfjs-dist/wasm/${f}`) });
  } });
// base './' : uygulama hem kendi alan adinda hem /preview/<slug>/ altinda calisir.
export default defineConfig({ base: './', plugins: [react(), tailwindcss(), okuyucu()], worker: { format: 'es', plugins: () => [{ ...okuyucu(), buildStart: undefined }] }, build: { outDir: 'dist', chunkSizeWarningLimit: 900 } });
