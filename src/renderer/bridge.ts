// The page's way to main, and plain words for what goes wrong there.
import type { AppBridge } from '../shared/types.ts';

export const app = (window as unknown as { app: AppBridge }).app;

const SENTENCES: [RegExp, string][] = [
  [/Open the PC first/, 'Open your PC first, then ride again.'],
  [/No skips left/, 'No skips left until Monday.'],
  [/already settled|no ride waiting/, 'There is no ride to skip any more.'],
  [/setup could not be saved/, 'That couldn’t be saved. Press Finish again in a moment.'],
];
const OTHERWISE = 'That didn’t work. Try once more, and if it still doesn’t, restart the app. Ctrl+Alt+Del always works.';

/** Main's own error text is for the log, never for the screen. */
export function plain(error: unknown): string {
  console.warn(error);
  const message = String((error as Error)?.message ?? error);
  return SENTENCES.find(([pattern]) => pattern.test(message))?.[1] ?? OTHERWISE;
}

/** Why a setting stayed as it was. */
export function notKept(error: unknown): string {
  console.warn(error);
  return /waits until the ride/.test(String((error as Error)?.message ?? error))
    ? 'Your PC has locked, so that stays as it was. Settings open again after your ride.'
    : 'That couldn’t be saved, so it is as it was before. Try again in a moment.';
}
