// Writes strokes.json for every pack that uses tracing, from a folder of KanjiVG SVG files:
//   node tools/make-strokes.ts <folder>      (reads <folder>/kanji/<5-digit hex>.svg)
// The SVG files are untrusted input: nothing is taken from them but path data made of the expected characters.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PackManifest, Unit } from '../src/shared/types.ts';

const STROKE_PATH = /^[MmCcSsLlHhVvZz0-9 ,.\-]+$/;

const source = process.argv[2];
if (!source) throw new Error('Usage: node tools/make-strokes.ts <folder with a kanji folder>');

const readJson = async (...path: string[]) => JSON.parse(await readFile(join(...path), 'utf8'));

async function strokesOf(text: string): Promise<string[]> {
  if ([...text].length !== 1) throw new Error(`"${text}" is traced, but only single characters have strokes`);
  const file = `${text.codePointAt(0)!.toString(16).padStart(5, '0')}.svg`;
  const svg = await readFile(join(source!, 'kanji', file), 'utf8');
  const paths = [...svg.matchAll(/<path\b[^>]*?\sd="([^"]*)"/g)].map((match) => match[1]!);
  if (paths.length === 0) throw new Error(`${file}: no paths`);
  if (!paths.every((path) => STROKE_PATH.test(path))) throw new Error(`${file}: a path has unexpected characters`);
  return paths;
}

const root = join(import.meta.dirname, '..', 'packs');
for (const entry of await readdir(root, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const dir = join(root, entry.name);
  const manifest: PackManifest = await readJson(dir, 'pack.json');
  if (!manifest.features.tracing) continue;

  const traced = new Set<string>();
  for (const name of manifest.units) {
    const unit: Unit = await readJson(dir, 'units', `${name}.json`);
    for (const step of unit.stops.flatMap((stop) => stop.steps)) {
      if (step.type === 'trace') traced.add(step.item);
    }
  }
  // Item ids need not equal their text, so the text is looked up.
  const items: { id: string; text: string }[] = await readJson(dir, 'items.json');
  const lines: string[] = [];
  for (const item of items.filter((item) => traced.has(item.id))) {
    lines.push(`  ${JSON.stringify(item.text)}: ${JSON.stringify(await strokesOf(item.text))}`);
  }
  await writeFile(join(dir, 'strokes.json'), `{\n${lines.join(',\n')}\n}\n`);
  console.log(`${entry.name}: strokes for ${lines.length} characters`);
}
