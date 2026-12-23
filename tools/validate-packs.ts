// Checks every pack folder in packs/, or in the folder given as the first argument.
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { allStops, readCoursePack } from '../src/engine/pack.ts';

const root = process.argv[2] ?? join(import.meta.dirname, '..', 'packs');
const entries = await readdir(root, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT') return [];
  throw error;
});
const names = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();

if (names.length === 0) {
  console.error(`No packs found in ${root}`);
  process.exitCode = 1;
}

for (const name of names) {
  try {
    const problems: string[] = [];
    const { base: pack } = await readCoursePack(join(root, name), (problem) => void problems.push(problem));
    if (problems.length > 0) throw new Error(problems.join('\n'));
    console.log(`${name}: ok (${Object.keys(pack.items).length} items, ${allStops(pack).length} stops)`);
  } catch (error) {
    console.error(`${name}: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
