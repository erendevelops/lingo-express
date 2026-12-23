// The sources and licence text of each course pack, for the build to put in the page. A pack that came
// without one is given none.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface Credit { id?: string; name: string; license: string; sources: string | null; text: string | null }

const read = (file: string) => readFile(file, 'utf8').then((text) => text.replaceAll('\r\n', '\n').trim() || null, () => null);

export async function packCredits(packs: string): Promise<Credit[]> {
  const folders = (await readdir(packs, { withFileTypes: true })).filter((each) => each.isDirectory()).map((each) => each.name);
  return Promise.all(folders.sort().map(async (folder) => {
    const file = (name: string) => join(packs, folder, name);
    // A byte order mark is dropped, as readPack does.
    const manifest = JSON.parse((await readFile(file('pack.json'), 'utf8')).replace(/^\uFEFF/, '')) as { id?: string; lineName: string; license: string };
    return { ...(manifest.id && { id: manifest.id }), name: manifest.lineName, license: manifest.license, sources: await read(file('SOURCES.md')), text: await read(file('LICENSE')) };
  }));
}
