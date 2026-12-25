// What must be true of the program as a whole: it knows no language of its own, and its screen fetches
// nothing from the network.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
/** Language names and ids belong in packs/ only. */
const LANGUAGE = /japanese|spanish|hiragana|['"`](ja|es)['"`]/i;
const ADDRESS = /https?:\/\/[^\s"'`<>()\\]+/g;
/** Ways a page can ask the network for something. */
const REQUEST = /\bfetch\s*\(|XMLHttpRequest|\bWebSocket\b|EventSource|sendBeacon|\bimport\s*\(|importScripts/;

// `npm test` has built already, and a second build would pull the app from under the other files.
if (!process.env.LINGO_EXPRESS_BUILT) before(() => void execFileSync(process.execPath, [join(root, 'build.mjs')], { cwd: root, stdio: 'inherit' }));

async function files(...path: string[]): Promise<{ name: string; text: string }[]> {
  const entries = await readdir(join(root, ...path), { withFileTypes: true, recursive: true });
  return Promise.all(entries.filter((each) => each.isFile()).map(async (each) => {
    const name = join(each.parentPath, each.name);
    return { name, text: await readFile(name, 'utf8') };
  }));
}

test('no file in src/ names a language or a pack', async () => {
  const found = (await files('src')).flatMap(({ name, text }) =>
    text.split('\n').flatMap((line, at) => (LANGUAGE.test(line) ? [`${name}:${at + 1}: ${line.trim()}`] : [])));
  assert.deepEqual(found, []);
});

test('the built screen has no code that asks the network for anything', async () => {
  // The bundle carries each pack's sources and licence as text to read, and those give web addresses.
  // They are the only addresses allowed besides the XML namespaces.
  const credits = (await files('packs')).filter(({ name }) => /(SOURCES\.md|LICENSE)$/.test(name)).map(({ text }) => text).join('\n');
  const shown = new Set(credits.match(ADDRESS));
  const built = await files('dist', 'renderer');
  assert.ok(built.some(({ name }) => name.endsWith('app.js')), 'the screen was not built');
  for (const { name, text } of built) {
    assert.doesNotMatch(text, REQUEST, name);
    const addresses = (text.match(ADDRESS) ?? []).filter((address) =>
      !address.startsWith('http://www.w3.org/') && !(name.endsWith('app.js') && shown.has(address)));
    assert.deepEqual(addresses, [], name);
  }
});
