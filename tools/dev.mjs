// Dev server: rebuilds on every save and reloads the page.
//
//   node tools/dev.mjs        serve and open the game in Firefox
//   NO_OPEN=1 node tools/dev.mjs    serve only
//   BROWSER=chromium node tools/dev.mjs
//   PORT=5000 node tools/dev.mjs   (default 47816)

import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import * as esbuild from 'esbuild';

import { bundleOptions, readTemplate, root } from './build.mjs';

const devDir = path.join(root, '.dev');
await mkdir(devDir, { recursive: true });

const writePage = async () => {
  const html = (await readTemplate()).replace('<!--SCRIPT-->', () => '<script src="main.js"></script>');
  await writeFile(path.join(devDir, 'index.html'), html);
};
await writePage();

const ctx = await esbuild.context({
  ...bundleOptions,
  outfile: path.join(devDir, 'main.js'),
  sourcemap: true,
  // esbuild's server announces each finished build on /esbuild.
  banner: { js: `new EventSource('/esbuild').addEventListener('change', () => location.reload());` },
});
await ctx.watch();

// The page template is not part of the bundle, so watch it by hand.
watch(path.join(root, 'index.html'), async () => {
  await writePage();
  await ctx.rebuild().catch(() => {});
});

// An out-of-the-way port, so it does not collide with whatever else runs on 8000 or 5173.
const { port } = await ctx.serve({ servedir: devDir, host: '127.0.0.1', port: Number(process.env.PORT) || 47816 });
const url = `http://127.0.0.1:${port}/`;
console.log(`\n  Boomyard dev server: ${url}\n  Ctrl+C to stop.\n`);

if (!process.env.NO_OPEN) {
  const browser = process.env.BROWSER || 'firefox';
  const child = spawn(browser, [url], { detached: true, stdio: 'ignore' });
  child.on('error', (err) => console.error(`Could not start ${browser}: ${err.message}\nOpen ${url} yourself.`));
  child.unref();
}
