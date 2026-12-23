// The page's way to main, and plain words for what goes wrong there.
import type { AppBridge } from '../shared/types.ts';
import { t, type Texts } from './text/index.ts';

export const app = (window as unknown as { app: AppBridge }).app;

const SENTENCES: [RegExp, keyof Texts['errors']][] = [
  [/Open the PC first/, 'openFirst'],
  [/No skips left/, 'noSkips'],
  [/already settled|no ride waiting/, 'noRide'],
  [/setup could not be saved/, 'setupNotSaved'],
];

/** Main's own error text is for the log, never for the screen. */
export function plain(error: unknown): string {
  console.warn(error);
  const message = String((error as Error)?.message ?? error);
  return t().errors[SENTENCES.find(([pattern]) => pattern.test(message))?.[1] ?? 'otherwise'];
}

/** Why a setting stayed as it was. */
export function notKept(error: unknown): string {
  console.warn(error);
  return t().errors[/waits until the ride/.test(String((error as Error)?.message ?? error)) ? 'lockedSoKept' : 'notSaved'];
}
