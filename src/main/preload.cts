// The page's only door to main: `window.app`, with the methods of `AppBridge` and nothing else.
// A sandboxed preload script is CommonJS and can only require Electron.
{
  const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron');
  const EVENTS = ['tick', 'time-up', 'changed', 'shown'];
  const calls = [
    'snapshot', 'startRide', 'answer', 'traced', 'more', 'endRide', 'skip', 'openPc', 'close',
    'setSettings', 'setLine', 'placementStart', 'placementAnswer', 'finishWelcome', 'activity', 'alive',
  ];
  const bridge: Record<string, (...args: any[]) => unknown> = Object.fromEntries(
    calls.map((name) => [name, (...args: unknown[]) => ipcRenderer.invoke(name, ...args)]),
  );
  bridge.on = (event: string, fn: (data: unknown) => void) => {
    if (EVENTS.includes(event)) ipcRenderer.on(`event:${event}`, (_event, data) => fn(data));
  };
  contextBridge.exposeInMainWorld('app', bridge);
}
