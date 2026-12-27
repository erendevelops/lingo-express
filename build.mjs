// Bundles the app into dist/. With --dev it then starts Electron in development mode.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';
import { packCredits } from './tools/credits.ts';

const root = import.meta.dirname;
const source = (...parts) => join(root, ...parts);
const output = (...parts) => join(root, 'dist', ...parts);

const node = { platform: 'node', format: 'esm', target: 'node22', external: ['electron', 'koffi'] };
const bundles = [
  { ...node, entry: 'src/main/main.ts', out: 'main/main.js' },
  { ...node, entry: 'src/main/watchdog.ts', out: 'main/watchdog.js' },
  // A sandboxed preload script has to be CommonJS.
  { ...node, format: 'cjs', entry: 'src/main/preload.cts', out: 'main/preload.cjs' },
  {
    entry: 'src/renderer/app.ts', out: 'renderer/app.js', platform: 'browser', format: 'iife', target: 'chrome140',
    // The page reads no files, so what Settings shows of each pack's sources and licence goes in here.
    define: { PACK_CREDITS: JSON.stringify(await packCredits(source('packs'))) },
  },
];
const copies = [
  ['src/renderer/index.html', 'renderer/index.html'],
  ['src/renderer/styles.css', 'renderer/styles.css'],
  ['packs', 'packs'],
];

// OneDrive can hold a file for a moment.
rmSync(output(), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
mkdirSync(output(), { recursive: true });

// Files that do not exist yet are left out.
// Copying uses the promise API: in Node 22 on Windows, cpSync crashes on a folder path with non-ASCII letters.
for (const { entry, out, ...options } of bundles) {
  if (!existsSync(source(entry))) continue;
  await build({ ...options, entryPoints: [source(entry)], outfile: output(out), bundle: true, logLevel: 'warning' });
}
for (const [from, to] of copies) {
  if (existsSync(source(from))) await cp(source(from), output(to), { recursive: true });
}

if (process.argv.includes('--dev')) {
  const { default: electron } = await import('electron');
  const app = spawn(electron, ['.'], { cwd: root, stdio: 'inherit', env: { ...process.env, LINGO_EXPRESS_DEV: '1' } });
  app.on('exit', (code) => process.exit(code ?? 1));
}
