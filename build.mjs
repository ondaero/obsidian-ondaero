import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'vite';
import { zipSync } from 'fflate';

const output = await build({
  configFile: false, publicDir: false, logLevel: 'error',
  build: {
    write: false, minify: false, target: 'es2022',
    lib: { entry: 'obsidian/main.ts', formats: ['cjs'] },
    rolldownOptions: { external: ['obsidian'], output: { exports: 'default' } },
  },
});
const result = Array.isArray(output) ? output[0] : output;
const entry = result.output.find(item => item.type === 'chunk');
if (!entry) throw Error('Missing plugin entry');
const assets = {
  'main.js': new TextEncoder().encode(entry.code),
  'manifest.json': await readFile('manifest.json'),
  'styles.css': await readFile('styles.css'),
  'README.md': await readFile('obsidian/README.md'),
};
await mkdir('dist', { recursive: true });
const archive = {};
for (const [name, data] of Object.entries(assets)) {
  await writeFile('dist/' + name, data);
  archive['ondaero/' + name] = data;
}
await writeFile('dist/ondaero-obsidian.zip', zipSync(archive));
