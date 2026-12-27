// Keeps the Windows key from Windows while the PC is locked: Win+Tab would open another desktop, away
// from the lock. A program can only do this with a keyboard hook, which Windows drops when the program
// ends, however it ends. The hook looks at which key it is, for this one purpose, and keeps nothing.
import { createRequire } from 'node:module';

const WH_KEYBOARD_LL = 13;
const WM_KEYDOWN = 0x100;
const WM_SYSKEYDOWN = 0x104;
const WINDOWS_KEYS = [0x5b, 0x5c];

export interface Keys {
  /** Asked for again it starts afresh, because Windows can drop a hook that was once slow to answer. */
  hold(): void;
  free(): void;
}

/** Only the press is kept. A release always gets through, so that no key can be left stuck down. */
export const kept = (message: number, key: number, keys = WINDOWS_KEYS) => (message === WM_KEYDOWN || message === WM_SYSKEYDOWN) && keys.includes(key);

/** Nothing is loaded before the first `hold`. Where this cannot work, the lock goes on without it. */
export function windowsKey(keys = WINDOWS_KEYS): Keys {
  let system: ReturnType<typeof connect> | undefined;
  let broken = false;
  let hook: unknown;
  const free = () => {
    if (hook) system!.unhook(hook);
    hook = undefined;
  };
  return {
    hold() {
      if (broken) return;
      try {
        system ??= connect(keys);
        free();
        hook = system.hook();
        if (!hook) throw new Error('Windows refused the keyboard hook');
      } catch (error) {
        broken = true;
        console.error('The Windows key is not held back:', error);
      }
    },
    free,
  };
}

function connect(keys: number[]) {
  const koffi = createRequire(import.meta.url)('koffi') as typeof import('koffi');
  const user = koffi.load('user32.dll');
  const callback = koffi.proto('intptr_t __stdcall KeyboardProc(int code, uintptr_t message, void *key)');
  const set = user.func('void *SetWindowsHookExW(int id, KeyboardProc *callback, void *module, uint32_t thread)');
  const unhook = user.func('bool UnhookWindowsHookEx(void *hook)');
  const next = user.func('intptr_t CallNextHookEx(void *hook, int code, uintptr_t message, void *key)');
  const module = koffi.load('kernel32.dll').func('void *GetModuleHandleW(void *name)')(null);
  const onKey = koffi.register((code: number, message: number, key: unknown) => {
    // The first field of what `key` points to is the key's number.
    if (code >= 0 && kept(Number(message), koffi.decode(key, 'uint32_t'), keys)) return 1;
    return next(null, code, message, key);
  }, koffi.pointer(callback));
  return { hook: () => set(WH_KEYBOARD_LL, onKey, module, 0) as unknown, unhook: (hook: unknown) => void unhook(hook) };
}
