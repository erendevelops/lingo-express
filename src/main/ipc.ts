// What the page may ask of main: which calls exist, what each may be given, and who may make them.
import { fileURLToPath } from 'node:url';

const MAX_TEXT = 200;
const MAX_LIST = 40;

type Check = (value: unknown) => boolean;
const text: Check = (value) => typeof value === 'string' && value.length <= MAX_TEXT;
const flag: Check = (value) => typeof value === 'boolean';
const minutes: Check = (value) => Number.isFinite(value);
const answer: Check = (value) => text(value) || (Array.isArray(value) && value.length <= MAX_LIST && value.every(text));
const ui: Check = (value) => value === 'en' || value === 'tr';
const textOrNull: Check = (value) => value === null || text(value);

/** An object with no other fields than these. With `all`, every one of them must be there. */
function fields(checks: Record<string, Check>, all: boolean): Check {
  return (value) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const given = value as Record<string, unknown>;
    return (
      Object.keys(given).every((key) => Object.hasOwn(checks, key) && checks[key]!(given[key])) &&
      (!all || Object.keys(checks).every((key) => Object.hasOwn(given, key)))
    );
  };
}

/** The calls of `AppBridge`, except `on`, with a check for each argument. */
export const CALLS: Record<string, Check[]> = {
  snapshot: [],
  startRide: [],
  answer: [text, answer],
  traced: [text, flag],
  more: [],
  endRide: [],
  skip: [],
  openPc: [],
  close: [],
  setSettings: [fields({ minutes, startWithWindows: flag, sounds: flag, ui }, false)],
  setLine: [text],
  placementStart: [text],
  placementAnswer: [textOrNull],
  finishWelcome: [fields({ minutes, startWithWindows: flag, place: flag }, true)],
  activity: [],
  alive: [],
};

export function checkCall(name: string, args: unknown[]): unknown[] {
  const checks = Object.hasOwn(CALLS, name) ? CALLS[name] : undefined;
  if (!checks || args.length !== checks.length || !checks.every((check, at) => check(args[at]))) {
    throw new Error(`Refused call: ${name}`);
  }
  return args;
}

/** Whether a frame's address is the app's page on this disk. */
export function fromOwnPage(url: string, page: string): boolean {
  try {
    return url.startsWith('file:') && fileURLToPath(url).toLowerCase() === page.toLowerCase();
  } catch {
    return false;
  }
}
