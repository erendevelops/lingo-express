// Turns the raw JSON of a course pack into a checked Pack. Packs may come from strangers,
// so nothing here trusts the shape of its input.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Item, Pack, PackManifest, Stop, Ui, Unit } from '../shared/types.ts';

export interface RawPack { manifest: unknown; units: unknown[]; items: unknown; strokes?: unknown }

const LICENSES = ['CC BY-SA 4.0', 'CC BY-NC-SA 4.0', 'CC BY 4.0', 'CC0-1.0'];
const SCENERIES = ['paddies', 'olives', 'meadows'];
const ITEM_KINDS = ['character', 'word', 'phrase'];
const STEP_TYPES = ['recognise', 'meaning', 'recall', 'listen', 'trace', 'build', 'read', 'order'];
const UIS: Ui[] = ['en', 'tr'];
const UNIT_NAME = /^[a-z0-9-]+$/;
const STROKE_PATH = /^[MmCcSsLlHhVvZz0-9 ,.\-]+$/;
const HEX = /^#[0-9a-fA-F]{6}$/;
const NUMBER = String.raw` *(\d+(\.\d+)?|\.\d+) *`;
const RGBA = new RegExp(`^rgba\\(${NUMBER},${NUMBER},${NUMBER},${NUMBER}\\)$`);

type Fields = Record<string, unknown>;
/** Records a problem unless `ok` holds. */
type Check = (ok: boolean, problem: string) => boolean;

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
const isHex = (value: unknown) => typeof value === 'string' && HEX.test(value);
const own = (object: Fields, key: string) => (Object.hasOwn(object, key) ? object[key] : undefined);

function object(check: Check, value: unknown, where: string): Fields {
  return check(isObject(value), `${where}: must be an object`) ? (value as Fields) : {};
}

function list(check: Check, value: unknown, where: string): unknown[] {
  return check(Array.isArray(value), `${where}: must be a list`) ? (value as unknown[]) : [];
}

function texts(check: Check, fields: Fields, names: string[], where: string) {
  for (const name of names) check(isText(fields[name]), `${where}: ${name} must be a non-empty string`);
}

function optionalText(check: Check, fields: Fields, name: string, where: string) {
  check(fields[name] === undefined || typeof fields[name] === 'string', `${where}: ${name} must be a string`);
}

/** How a problem refers to something: by its id when it has a usable one. */
function label(kind: string, value: Fields, index: number): string {
  return isText(value.id) ? `${kind} "${value.id}"` : `${kind} ${index + 1}`;
}

/** Notes the id of a unit, stop or item, which must be new among its kind. */
function claim(check: Check, seen: Set<string>, value: Fields, kind: string, where: string) {
  const { id } = value;
  if (!check(isText(id), `${where}: id must be a non-empty string`)) return;
  // As a key of saved progress this id would replace the object's prototype.
  check(id !== '__proto__', `${where}: the id __proto__ is reserved`);
  check(!seen.has(id as string), `${where}: duplicate ${kind} id "${id}"`);
  seen.add(id as string);
}

/** Whether the tiles hold every answer entry, as many times as the answer uses it. */
function covers(tiles: string[], answer: string[]): boolean {
  const left = [...tiles];
  return answer.every((entry) => {
    const at = left.indexOf(entry);
    if (at >= 0) left.splice(at, 1);
    return at >= 0;
  });
}

function checkManifest(check: Check, m: Fields) {
  texts(check, m, ['id', 'lineName', 'language', 'lang', 'glyph', 'version'], 'pack.json');
  check(LICENSES.includes(m.license as string), `pack.json: license must be one of ${LICENSES.join(', ')}`);
  check(Number.isInteger(m.plannedRides) && (m.plannedRides as number) > 0, 'pack.json: plannedRides must be a whole number above 0');

  if (m.speakers !== undefined) {
    const known = isTexts(m.speakers) && m.speakers.length > 0 && m.speakers.every((ui) => UIS.includes(ui as Ui));
    check(known, `pack.json: speakers must list some of ${UIS.join(', ')}`);
  }

  const names = list(check, m.units, 'pack.json: units');
  names.forEach((name, index) => {
    const shown = typeof name === 'string' ? `"${name}"` : `${index + 1}`;
    check(typeof name === 'string' && UNIT_NAME.test(name), `pack.json: unit name ${shown} may only use a-z, 0-9 and -`);
    check(names.indexOf(name) === index, `pack.json: duplicate unit name ${shown}`);
  });

  list(check, m.comingLater, 'pack.json: comingLater').forEach((value, index) => {
    const where = `pack.json: comingLater ${index + 1}`;
    const later = object(check, value, where);
    texts(check, later, ['unit'], where);
    check(isTexts(later.stops), `${where}: stops must be a list of strings`);
  });

  const features = object(check, m.features, 'pack.json: features');
  check(typeof features.tracing === 'boolean', 'pack.json: features.tracing must be true or false');

  const theme = object(check, m.theme, 'pack.json: theme');
  for (const name of ['colour', 'press', 'paper', 'paper2']) {
    check(isHex(theme[name]), `pack.json: theme.${name} must be a colour like #1a2b3c`);
  }
  check(isHex(theme.hatch) || (typeof theme.hatch === 'string' && RGBA.test(theme.hatch)), 'pack.json: theme.hatch must be #rrggbb or rgba(r,g,b,a)');
  check(Number.isFinite(theme.radius) && (theme.radius as number) >= 0, 'pack.json: theme.radius must be a number, 0 or more');
  check(SCENERIES.includes(theme.scenery as string), `pack.json: theme.scenery must be one of ${SCENERIES.join(', ')}`);
}

/** Returns the items by id. */
function checkItems(check: Check, raw: unknown): Map<string, Fields> {
  const items = new Map<string, Fields>();
  const ids = new Set<string>();
  list(check, raw, 'items.json').forEach((value, index) => {
    const item = object(check, value, `item ${index + 1}`);
    const where = label('item', item, index);
    claim(check, ids, item, 'item', where);
    texts(check, item, ['text', 'reading', 'meaning', 'source'], where);
    check(ITEM_KINDS.includes(item.kind as string), `${where}: kind must be one of ${ITEM_KINDS.join(', ')}`);
    check(typeof item.reviewed === 'boolean', `${where}: reviewed must be true or false`);
    check(item.accept === undefined || isTexts(item.accept), `${where}: accept must be a list of strings`);
    check(item.say === undefined || typeof item.say === 'string', `${where}: say must be a string`);
    optionalText(check, item, 'note', where);
    check(item.confuse === undefined || (isObject(item.confuse) && Object.values(item.confuse).every(isText)), `${where}: confuse must map readings to sentences`);
    if (isText(item.id)) items.set(item.id, item);
  });
  return items;
}

/** Returns the stroke paths by the text they draw. */
function checkStrokes(check: Check, raw: unknown): Map<string, unknown[]> {
  const strokes = new Map<string, unknown[]>();
  if (raw === undefined) return strokes;
  for (const [text, value] of Object.entries(object(check, raw, 'strokes.json'))) {
    const where = `strokes.json: "${text}"`;
    check(text !== '__proto__', `${where} is a reserved key`);
    const paths = list(check, value, where);
    check(paths.every((path) => typeof path === 'string' && STROKE_PATH.test(path)), `${where} has a path with unexpected characters`);
    strokes.set(text, paths);
  }
  return strokes;
}

interface Course { items: Map<string, Fields>; strokes: Map<string, unknown[]>; tracing: boolean; introduced: Set<string> }

function checkStep(check: Check, step: Fields, where: string, course: Course) {
  check(STEP_TYPES.includes(step.type as string), `${where}: type must be one of ${STEP_TYPES.join(', ')}`);
  check(step.ask === undefined || step.ask === 'reading' || step.ask === 'text', `${where}: ask must be reading or text`);
  optionalText(check, step, 'hint', where);
  optionalText(check, step, 'otherwise', where);

  const { type, tiles, answer } = step;
  const item = course.items.get(step.item as string);
  if (check(item !== undefined, `${where}: ${isText(step.item) ? `unknown item "${step.item}"` : 'item must be a string'}`)) {
    check(course.introduced.has(step.item as string), `${where}: uses item "${step.item}" before a stop introduces it`);
  }

  if (type === 'listen') check(item?.say !== '', `${where}: nothing is said for "${step.item}", so it cannot be listened to`);
  if (type === 'trace') {
    check(course.tracing, `${where}: traced, but features.tracing is off`);
    if (item && isText(item.text)) {
      check((course.strokes.get(item.text)?.length ?? 0) > 0, `${where}: no strokes for "${item.text}"`);
    }
  }

  const needed = type === 'build' || type === 'order';
  check((!needed && tiles === undefined) || isTexts(tiles), `${where}: tiles must be a list of strings`);
  check((!needed && answer === undefined) || isTexts(answer), `${where}: answer must be a list of strings`);
  // With an answer that has entries, covering it also means there are tiles.
  check(!needed || !Array.isArray(answer) || answer.length > 0, `${where}: the answer is empty`);
  if (needed && isTexts(tiles) && isTexts(answer)) {
    check(covers(tiles, answer), `${where}: the tiles do not contain the whole answer`);
    if (type === 'build' && item) {
      check(answer.join('') === item.text, `${where}: the answer does not spell the item text`);
    }
  }

  if (step.why === undefined) return;
  list(check, step.why, `${where}: why`).forEach((value) => {
    const why = object(check, value, `${where}: why`);
    texts(check, why, ['tile', 'text'], `${where}: why`);
    if (isText(why.tile)) {
      check(isTexts(tiles) && tiles.includes(why.tile), `${where}: why names "${why.tile}", which is not a tile`);
    }
    const slots = Array.isArray(answer) ? answer.length : 0;
    check(Number.isInteger(why.slot) && (why.slot as number) >= 0 && (why.slot as number) < slots, `${where}: why has a slot outside the answer`);
  });
}

function checkUnits(check: Check, names: unknown[], units: unknown[], course: Course) {
  const unitIds = new Set<string>();
  const stopIds = new Set<string>();
  // A name that is listed without a unit to go with it shows up here as a unit that was not loaded.
  for (let index = 0; index < Math.max(names.length, units.length); index++) {
    const name = typeof names[index] === 'string' ? `"${names[index]}"` : `${index + 1}`;
    if (!check(units[index] !== undefined, `unit ${name}: not loaded`)) continue;
    const unit = object(check, units[index], `unit ${name}`);
    const where = isText(unit.id) ? `unit "${unit.id}"` : `unit ${name}`;
    check(index < names.length, `${where}: not listed in pack.json`);
    claim(check, unitIds, unit, 'unit', where);
    texts(check, unit, ['name'], where);

    const stops = list(check, unit.stops, `${where}: stops`);
    check(!Array.isArray(unit.stops) || stops.length > 0, `${where}: needs at least one stop`);
    stops.forEach((value, stopIndex) => {
      const stop = object(check, value, `${where}: stop ${stopIndex + 1}`);
      const at = label('stop', stop, stopIndex);
      claim(check, stopIds, stop, 'stop', at);
      texts(check, stop, ['name', 'title', 'summary'], at);

      check(isTexts(stop.items), `${at}: items must be a list of item ids`);
      check(!Array.isArray(stop.items) || stop.items.length > 0, `${at}: needs at least one item`);
      for (const id of isTexts(stop.items) ? stop.items : []) {
        check(course.items.has(id), `${at}: unknown item "${id}"`);
        course.introduced.add(id);
      }

      const steps = list(check, stop.steps, `${at}: steps`);
      check(!Array.isArray(stop.steps) || steps.length > 0, `${at}: needs at least one step`);
      steps.forEach((entry, stepIndex) => {
        const step = object(check, entry, `${at} step ${stepIndex + 1}`);
        const about = isText(step.item) ? ` (item "${step.item}")` : '';
        checkStep(check, step, `${at} step ${stepIndex + 1}${about}`, course);
      });
    });
  }
}

/** Human-readable problems with a pack, or an empty list when it is good. */
export function checkPack(raw: RawPack): string[] {
  const problems: string[] = [];
  const check: Check = (ok, problem) => {
    if (!ok) problems.push(problem);
    return ok;
  };

  const pack = object(check, raw, 'pack');
  const manifest = object(check, pack.manifest, 'pack.json');
  checkManifest(check, manifest);
  const course: Course = {
    items: checkItems(check, pack.items),
    strokes: checkStrokes(check, pack.strokes),
    tracing: isObject(manifest.features) && manifest.features.tracing === true,
    introduced: new Set(),
  };
  const names = Array.isArray(manifest.units) ? manifest.units : [];
  const units = list(check, pack.units, 'units');
  const title = isText(manifest.id) ? `pack "${manifest.id}"` : 'pack';
  check(Math.max(names.length, units.length) > 0, `${title}: needs at least one unit`);
  checkUnits(check, names, units, course);
  return problems;
}

/** Throws an Error that lists the problems when the pack is not good. */
export function toPack(raw: RawPack): Pack {
  const problems = checkPack(raw);
  if (problems.length > 0) throw new Error(`Invalid pack:\n${problems.join('\n')}`);
  return {
    manifest: raw.manifest as PackManifest,
    units: raw.units as Unit[],
    items: Object.fromEntries((raw.items as Item[]).map((item) => [item.id, item])),
    strokes: (raw.strokes ?? {}) as Pack['strokes'],
  };
}

async function readJson(dir: string, ...path: string[]): Promise<unknown> {
  try {
    const text = await readFile(join(dir, ...path), 'utf8');
    // Windows editors may start a file with a byte order mark, which JSON.parse rejects.
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(`${path.join('/')}: ${(error as Error).message}`, { cause: error });
  }
}

/** Reads pack.json, the units it lists in order, items.json and strokes.json if there is one. */
export async function readPack(dir: string): Promise<Pack> {
  const manifest = await readJson(dir, 'pack.json');
  const names = own(isObject(manifest) ? manifest : {}, 'units');

  const units: unknown[] = [];
  for (const name of Array.isArray(names) ? names : []) {
    // A name that could leave the pack folder is never read; checkPack reports it.
    const safe = typeof name === 'string' && UNIT_NAME.test(name);
    units.push(safe ? await readJson(dir, 'units', `${name}.json`) : undefined);
  }

  const strokes = await readJson(dir, 'strokes.json').catch((error: Error) => {
    if ((error.cause as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  });
  return toPack({ manifest, units, items: await readJson(dir, 'items.json'), strokes });
}

export function allStops(p: Pack): Stop[] {
  return p.units.flatMap((unit) => unit.stops);
}

// Translations. A pack's own texts are English; `text/<ui>.json` lays another language over them.

export interface Translation {
  lineName: string;
  language: string;
  comingLater: { unit: string; stops: string[] }[];
  /** How readings may also be typed, as pieces of the romaji and what may stand in their place. */
  typing?: Record<string, string>;
  units: Record<string, string>;
  stops: Record<string, { name: string; title: string; summary: string }>;
  items: Record<string, { meaning: string; reading?: string; note?: string; confuse?: Record<string, string> }>;
  /** By `stopId:stepIndex`. */
  steps: Record<string, { hint?: string; why?: string[]; otherwise?: string }>;
}

/** A course in English and in the other languages it has texts for. */
export interface CoursePack { base: Pack; texts: Partial<Record<Ui, Pack>> }

const stepKey = (stop: Stop, index: number) => `${stop.id}:${index}`;
const worded = (step: Stop['steps'][number]) => step.hint !== undefined || step.why !== undefined || step.otherwise !== undefined;

/** Reports words for something that the pack does not say at all, and so would never be shown. */
function unasked(check: Check, fields: Fields, from: object, names: string[], where: string) {
  for (const name of names) {
    check(fields[name] === undefined || Boolean((from as Fields)[name]), `${where}: ${name} is translated, but the pack has none`);
  }
}

/** Human-readable problems with a translation of a good pack, or an empty list when it is complete. */
export function checkTranslation(pack: Pack, raw: unknown): string[] {
  const problems: string[] = [];
  const check: Check = (ok, problem) => {
    if (!ok) problems.push(problem);
    return ok;
  };
  const all = object(check, raw, 'translation');
  if (problems.length > 0) return problems;
  texts(check, all, ['lineName', 'language'], 'translation');

  const later = list(check, all.comingLater, 'comingLater');
  const planned = pack.manifest.comingLater;
  check(later.length === planned.length, `comingLater: must have ${planned.length} units`);
  planned.forEach(({ stops }, index) => {
    const where = `comingLater ${index + 1}`;
    const unit = object(check, later[index], where);
    texts(check, unit, ['unit'], where);
    check(isTexts(unit.stops) && unit.stops.length === stops.length, `${where}: stops must be a list of ${stops.length} strings`);
  });

  const { typing } = all;
  check(typing === undefined || (isObject(typing) && Object.entries(typing).every(([from, to]) => from !== '' && isText(to))), 'typing must map pieces of a reading to other spellings');

  /** The entries of one kind: each of `ids` is asked for, and no other is allowed. */
  const each = (value: unknown, name: string, kind: string, ids: string[], entry: (given: unknown, id: string, where: string) => void) => {
    const entries = object(check, value, name);
    for (const id of ids) {
      const where = `${kind} "${id}"`;
      if (check(Object.hasOwn(entries, id), `${where}: has no translation`)) entry(entries[id], id, where);
    }
    for (const id of Object.keys(entries)) check(ids.includes(id), `unknown ${kind} "${id}"`);
  };

  each(all.units, 'units', 'unit', pack.units.map((unit) => unit.id), (given, _, where) => {
    check(isText(given), `${where}: must be a non-empty string`);
  });
  const stops = allStops(pack);
  each(all.stops, 'stops', 'stop', stops.map((stop) => stop.id), (given, _, where) => {
    texts(check, object(check, given, where), ['name', 'title', 'summary'], where);
  });
  each(all.items, 'items', 'item', Object.keys(pack.items), (given, id, where) => {
    const item = pack.items[id]!;
    const fields = object(check, given, where);
    texts(check, fields, ['meaning', ...(item.note ? ['note'] : [])], where);
    check(fields.reading === undefined || isText(fields.reading), `${where}: reading must be a non-empty string`);
    unasked(check, fields, item, ['note', 'confuse'], where);
    if (!item.confuse) return;
    const confuse = object(check, fields.confuse, `${where}: confuse`);
    for (const key of Object.keys(item.confuse)) check(isText(own(confuse, key)), `${where}: confuse "${key}" has no translation`);
    for (const key of Object.keys(confuse)) check(Object.hasOwn(item.confuse, key), `${where}: unknown confuse "${key}"`);
  });

  const asked = new Map(stops.flatMap((stop) => stop.steps.flatMap((step, index) => (worded(step) ? [[stepKey(stop, index), step] as const] : []))));
  each(all.steps, 'steps', 'step', [...asked.keys()], (given, id, where) => {
    const step = asked.get(id)!;
    const fields = object(check, given, where);
    texts(check, fields, (['hint', 'otherwise'] as const).filter((name) => step[name]), where);
    unasked(check, fields, step, ['hint', 'why', 'otherwise'], where);
    if (step.why) check(isTexts(fields.why) && fields.why.length === step.why.length, `${where}: why must be a list of ${step.why.length} strings`);
  });
  return problems;
}

/** The spellings and, for each, the same with every piece that `typing` names replaced. */
function respelled(spellings: string[], typing: Record<string, string>): string[] {
  // The longest first: `ssh` must not be taken as `s` and `sh`.
  const pieces = Object.keys(typing).sort((a, b) => b.length - a.length);
  if (pieces.length === 0) return [];
  const pattern = new RegExp(pieces.map((piece) => piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  const made = spellings.map((spelling) => spelling.replace(pattern, (piece) => typing[piece]!));
  return [...new Set(made)].filter((spelling) => !spellings.includes(spelling));
}

/** The pack with every text of the translation, which must have passed `checkTranslation`. */
export function translate(pack: Pack, t: Translation): Pack {
  /** A reading that is written differently, so that what names it can follow. */
  const readings = new Map(Object.values(pack.items).map((item) => [item.reading, t.items[item.id]!.reading ?? item.reading]));
  const items = Object.values(pack.items).map((item): [string, Item] => {
    const given = t.items[item.id]!;
    const reading = given.reading ?? item.reading;
    const added = respelled([reading, ...(item.accept ?? [])], t.typing ?? {});
    return [item.id, {
      ...item,
      meaning: given.meaning,
      reading,
      ...(added.length > 0 && { accept: [...(item.accept ?? []), ...added] }),
      ...(item.note && { note: given.note! }),
      ...(item.confuse && { confuse: Object.fromEntries(Object.keys(item.confuse).map((key) => [readings.get(key) ?? key, given.confuse![key]!])) }),
    }];
  });
  return {
    manifest: { ...pack.manifest, lineName: t.lineName, language: t.language, comingLater: t.comingLater.map(({ unit, stops }) => ({ unit, stops })) },
    units: pack.units.map((unit) => ({
      id: unit.id,
      name: t.units[unit.id]!,
      stops: unit.stops.map((stop) => ({
        ...stop,
        // Field by field: whatever else a translation carries must not reach the pack.
        name: t.stops[stop.id]!.name,
        title: t.stops[stop.id]!.title,
        summary: t.stops[stop.id]!.summary,
        steps: stop.steps.map((step, index) => {
          if (!worded(step)) return step;
          const given = t.steps[stepKey(stop, index)]!;
          return {
            ...step,
            ...(step.hint && { hint: given.hint! }),
            ...(step.why && { why: step.why.map((why, at) => ({ ...why, text: given.why![at]! })) }),
            ...(step.otherwise && { otherwise: given.otherwise! }),
          };
        }),
      })),
    })),
    items: Object.fromEntries(items),
    strokes: pack.strokes,
  };
}

/** The raw text of a pack in that language, or nothing when the pack has none. */
export async function readTranslation(dir: string, ui: Ui): Promise<unknown | undefined> {
  return readJson(dir, 'text', `${ui}.json`).catch((error: Error) => {
    if ((error.cause as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  });
}

/** A pack and its translations. One that cannot be used whole is reported and left out: it never stops the pack. */
export async function readCoursePack(dir: string, report: (problem: string) => void): Promise<CoursePack> {
  const base = await readPack(dir);
  const texts: CoursePack['texts'] = {};
  for (const ui of UIS) {
    try {
      const raw = await readTranslation(dir, ui);
      if (raw === undefined) continue;
      const problems = checkTranslation(base, raw);
      if (problems.length > 0) report(`text/${ui}.json:\n${problems.join('\n')}`);
      else texts[ui] = translate(base, raw as Translation);
    } catch (error) {
      report((error as Error).message);
    }
  }
  return { base, texts };
}
