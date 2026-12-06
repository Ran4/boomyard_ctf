// Bundles the game into one self-contained file: out/index.html.
// Script and images are inlined, so the file can be opened or shared on its own.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as esbuild from 'esbuild';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Shared by the production build and the dev server. */
export const bundleOptions = {
  absWorkingDir: root,
  entryPoints: ['src/main.ts'],
  bundle: true,
  format: 'iife',
  target: 'es2022',
  loader: { '.png': 'dataurl', '.mp3': 'dataurl' },
  logLevel: 'info',
};

/** The page, with the browser-tab icon inlined like everything else. */
export async function readTemplate() {
  const html = await readFile(path.join(root, 'index.html'), 'utf8');
  const icon = await readFile(path.join(root, 'src', 'assets', 'favicon.png'));
  return html.replace('<link rel="icon" href="data:,">', () => `<link rel="icon" type="image/png" href="data:image/png;base64,${icon.toString('base64')}">`);
}

async function build() {
  const result = await esbuild.build({ ...bundleOptions, minify: true, write: false });
  // A literal "</script" inside the bundle would end the inline script early.
  const js = result.outputFiles[0].text.replaceAll('</script', '<\\/script');
  const html = (await readTemplate()).replace('<!--SCRIPT-->', () => `<script>${js}</script>`);
  const outFile = path.join(root, 'out', 'index.html');
  await mkdir(path.dirname(outFile), { recursive: true });
  await writeFile(outFile, html);
  console.log(`out/index.html  ${(Buffer.byteLength(html) / 1024).toFixed(0)} kB`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await build();
