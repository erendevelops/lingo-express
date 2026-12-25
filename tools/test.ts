// Builds the app once and then runs the tests, a few files at a time. Each file alone still builds for
// itself: `node --test test/ui-today.test.ts`. Names given as arguments pick the files to run.
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const wanted = process.argv.slice(2);
const files = readdirSync(join(root, 'test'))
  .filter((name) => name.endsWith('.test.ts') && (wanted.length === 0 || wanted.some((each) => name.includes(each))))
  .map((name) => join('test', name));
execFileSync(process.execPath, [join(root, 'build.mjs')], { cwd: root, stdio: 'inherit' });
const { status } = spawnSync(process.execPath, ['--test', '--test-concurrency=4', '--test-reporter=dot', ...files], {
  cwd: root, stdio: 'inherit', env: { ...process.env, LINGO_EXPRESS_BUILT: '1' },
});
process.exit(status ?? 1);
