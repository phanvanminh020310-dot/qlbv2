import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Nén sẵn lúc dựng để máy chủ chỉ việc gửi đi. */
const nenSan = (): Plugin => ({
  name: 'nen-san', apply: 'build',
  writeBundle(o) {
    for (const f of readdirSync(o.dir!, { recursive: true, encoding: 'utf8' })) {
      const p = join(o.dir!, f); if (!/\.(js|css|svg|html|json|webmanifest)$/.test(p) || statSync(p).size < 1_400) continue;
      const raw = readFileSync(p); writeFileSync(`${p}.br`, brotliCompressSync(raw)); writeFileSync(`${p}.gz`, gzipSync(raw, { level: 9 }));
    }
  },
});
export default defineConfig({
  plugins: [react(), tailwindcss(), nenSan()],
  server: { port: 5180, strictPort: true, proxy: { '/api': 'http://127.0.0.1:4100' } },
});
