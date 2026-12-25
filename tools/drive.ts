// Starts the app for tests and drives its page over the DevTools protocol. The app always runs in
// development mode with its window off every screen, so it cannot lock or disturb this computer.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const ANSWER_MS = 15_000;

const root = join(import.meta.dirname, '..');
/** Where the Electron package says its program is. */
const electron = createRequire(import.meta.url)('electron') as string;

/** A wait that fails the test instead of hanging it. */
export function within<T>(work: Promise<T>, what: string, ms = 10_000): Promise<T> {
  return Promise.race([work, sleep(ms, undefined, { ref: false }).then(() => { throw new Error(`Still waiting after ${ms} ms: ${what}`); })]);
}

export interface StartOptions { data: string; args?: string[]; env?: Record<string, string> }

/** Starts the built app. The three settings that keep it harmless cannot be overridden. */
export function startApp(o: StartOptions): ChildProcess {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(LINGO_EXPRESS_|ELECTRON_RUN_AS_NODE$)/i.test(name)));
  return spawn(electron, [root, ...(o.args ?? [])], {
    stdio: 'ignore',
    env: { ...env, ...o.env, LINGO_EXPRESS_DEV: '1', LINGO_EXPRESS_OFFSCREEN: '1', LINGO_EXPRESS_DATA: o.data },
  });
}

export interface Driver {
  js<T>(code: string): Promise<T>;
  /** Once it stands still. More than one press comes as fast as a double click does. */
  click(sel: string, times?: number): Promise<void>;
  key(k: string): Promise<void>;
  type(s: string): Promise<void>;
  drag(points: [number, number][]): Promise<void>;
  shot(file: string): Promise<void>;
  /** A DevTools protocol call, for what has no method here. */
  protocol(method: string, params?: object): Promise<any>;
  /** The next DevTools protocol event of this name. Ask before causing it. */
  event(method: string): Promise<any>;
  wait(code: string, ms?: number): Promise<void>;
  /** Crashes the page's process. */
  crash(): void;
  errors: string[];
  /** Settles when the app has ended. */
  exited: Promise<unknown>;
  close(): Promise<void>;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer().on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

/** The address of the page's debugger, once the app has made its window. */
async function findPage(port: number, child: ChildProcess): Promise<string> {
  for (const end = Date.now() + 20_000; Date.now() < end && child.exitCode === null; await sleep(100)) {
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`)
      .then((response) => response.json() as Promise<{ type: string; url: string; webSocketDebuggerUrl: string }[]>)
      .catch(() => []);
    const page = targets.find((target) => target.type === 'page' && /^(file|data):/.test(target.url));
    if (page) return page.webSocketDebuggerUrl;
  }
  throw new Error('The app showed no page');
}

interface Message { id?: number; method?: string; params?: any; result?: any; error?: { message: string } }

export async function launch(o: StartOptions & { size?: [number, number]; reducedMotion?: boolean }): Promise<Driver> {
  const port = await freePort();
  const child = startApp({
    ...o,
    args: [...(o.args ?? []), `--remote-debugging-port=${port}`],
    env: { ...o.env, ...(o.size && { LINGO_EXPRESS_SIZE: o.size.join('x') }) },
  });
  const exited = once(child, 'exit');
  // Should the test process end without closing, the app does not stay behind.
  const orphan = () => void child.kill();
  process.on('exit', orphan);

  const close = async () => {
    process.removeListener('exit', orphan);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await within(exited, 'the app to end');
    }
  };

  try {
    const socket = new WebSocket(await findPage(port, child));
    const waiting = new Map<number, { resolve(result: any): void; reject(error: Error): void }>();
    const errors: string[] = [];
    const listeners = new Map<string, ((params: any) => void)[]>();
    let last = 0;
    const lost = () => {
      for (const call of waiting.values()) call.reject(new Error('The page is gone'));
      waiting.clear();
    };
    socket.addEventListener('close', lost);
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as Message;
      const call = message.id === undefined ? undefined : waiting.get(message.id);
      if (call) {
        waiting.delete(message.id!);
        if (message.error) call.reject(new Error(message.error.message));
        else call.resolve(message.result);
      }
      const { method, params } = message;
      if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
      if (method === 'Runtime.consoleAPICalled' && params.type === 'error') errors.push(params.args.map((arg: any) => arg.value ?? arg.description).join(' '));
      if (method === 'Log.entryAdded' && params.entry.level === 'error') errors.push(params.entry.text);
      if (method === 'Inspector.targetCrashed') lost();
      if (method) for (const settle of listeners.get(method)?.splice(0) ?? []) settle(params);
    });
    await once(socket, 'open');

    const send = (method: string, params: object = {}) =>
      new Promise<any>((resolve, reject) => {
        if (socket.readyState !== WebSocket.OPEN) return reject(new Error('The app is gone'));
        const id = ++last;
        // A call that is never answered must fail the test, not hang it.
        const late = setTimeout(() => {
          waiting.delete(id);
          reject(new Error(`No answer to ${method}`));
        }, ANSWER_MS);
        const done = <T>(settle: (value: T) => void) => (value: T) => {
          clearTimeout(late);
          settle(value);
        };
        waiting.set(id, { resolve: done(resolve), reject: done(reject) });
        socket.send(JSON.stringify({ id, method, params }));
      });

    const js = async <T>(code: string): Promise<T> => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value as T;
    };
    const wait = async (code: string, ms = 5000) => {
      for (const end = Date.now() + ms; ; await sleep(50)) {
        // While the page loads again there is nothing to ask.
        if (await js<unknown>(code).catch(() => false)) return;
        if (Date.now() > end) throw new Error(`Still not true after ${ms} ms: ${code}`);
      }
    };
    const mouse = (type: string, [x, y]: [number, number], held = true) =>
      send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: held ? 1 : 0, clickCount: 1 });

    await send('Runtime.enable');
    await send('Log.enable');
    await send('Inspector.enable');
    await send('Page.enable');
    // Nothing is said aloud on this computer: what would have been is kept for the test to read.
    const quiet = `window.spoken ??= []; SpeechSynthesis.prototype.speak = (words) => void window.spoken.push([words.text, words.voice?.lang]);`;
    await send('Page.addScriptToEvaluateOnNewDocument', { source: quiet });
    await send('Runtime.evaluate', { expression: quiet });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    if (o.reducedMotion) await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await wait(`document.readyState === 'complete' && location.href !== 'about:blank'`, 10_000);

    return {
      js,
      wait,
      errors,
      exited,
      async click(sel, times = 1) {
        // What is still springing into place could slip from under the pointer between press and release.
        const at = await js<[number, number]>(`(async () => {
          const el = document.querySelector(${JSON.stringify(sel)});
          const middle = () => {
            const box = el.getBoundingClientRect();
            return [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)];
          };
          let place = middle();
          for (let still = 0, tries = 0; still < 3 && tries < 50; tries++) {
            await new Promise((resolve) => setTimeout(resolve, 20));
            const next = middle();
            still = next[0] === place[0] && next[1] === place[1] ? still + 1 : 0;
            place = next;
          }
          return place;
        })()`);
        for (let press = 0; press < times; press++) {
          await mouse('mousePressed', at);
          await mouse('mouseReleased', at, false);
        }
      },
      async key(k) {
        const text = k === 'Enter' ? '\r' : k.length === 1 ? k : undefined;
        const codes: Record<string, number> = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
        const key = { key: k, windowsVirtualKeyCode: codes[k] ?? k.toUpperCase().charCodeAt(0) };
        await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...key, text });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
      },
      async type(s) {
        await send('Input.insertText', { text: s });
      },
      async drag(points) {
        await mouse('mousePressed', points[0]!);
        for (const point of points.slice(1)) await mouse('mouseMoved', point);
        await mouse('mouseReleased', points.at(-1)!, false);
      },
      async shot(file) {
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(file, Buffer.from(data, 'base64'));
      },
      protocol: send,
      event: (method) => within(new Promise((resolve) => void listeners.set(method, [...(listeners.get(method) ?? []), resolve])), method),
      crash() {
        // The page is gone before it can answer.
        void send('Page.crash').catch(() => {});
      },
      async close() {
        socket.close();
        await close();
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
