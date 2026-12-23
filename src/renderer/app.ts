// A placeholder screen that shows the phase. It tells main every second that it is alive.
import type { AppBridge } from '../shared/types.ts';

const app = (window as unknown as { app: AppBridge }).app;

async function show() {
  const { phase } = await app.snapshot();
  document.getElementById('phase')!.textContent = phase;
}

setInterval(() => app.alive(), 1000);
app.alive();
app.on('changed', () => void show());
void show();
