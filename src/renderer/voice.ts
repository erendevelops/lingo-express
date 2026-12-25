// Words of the course said aloud, by a voice that is installed in Windows. Nothing goes over the network,
// and a course that Windows has no voice for is only silent.
import { h, svg } from './dom.ts';
import { isMuted } from './sound.ts';
import { t } from './text/index.ts';

/** A little slower than people talk. */
const RATE = 0.85;
const WAVES = ['M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z', 'M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11'];

/** The voices on this computer. The first time they are asked for, there may be none yet. */
function voices(): SpeechSynthesisVoice[] {
  try {
    return speechSynthesis.getVoices().filter((voice) => voice.localService);
  } catch {
    return [];
  }
}
// Asked for early, so that they are there for the first word.
voices();

const voiceFor = (lang: string) => voices().find((voice) => voice.lang.toLowerCase().split(/[-_]/)[0] === lang.toLowerCase().split('-')[0]);

/** Whether Windows is known to have no voice for this language. */
export const voiceMissing = (lang: string) => voices().length > 0 && !voiceFor(lang);

export function hush(): void {
  try {
    speechSynthesis.cancel();
  } catch {
    // It was silent anyway.
  }
}

/** Says this, in place of anything still being said. Sounds that are off keep it quiet. */
export function speak(text: string, lang: string): void {
  const voice = voiceFor(lang);
  if (!voice || isMuted() || !navigator.userActivation?.hasBeenActive) return;
  hush();
  try {
    const words = new SpeechSynthesisUtterance(text);
    Object.assign(words, { voice, lang: voice.lang, rate: RATE });
    speechSynthesis.speak(words);
  } catch (error) {
    console.warn(error);
  }
}

/** Whether words of this language are heard now. */
export const audible = (lang: string) => !isMuted() && !!voiceFor(lang);

/** Says it again. There is none where it could say nothing. */
export function hearButton(text: string, lang: string): HTMLElement | null {
  if (!audible(lang)) return null;
  const button = h('button', { type: 'button', class: 'icon hear', 'data-press': true, 'aria-label': t().lesson.hear, onclick: () => speak(text, lang) });
  button.append(svg(WAVES, { width: 2.4 }));
  return button;
}
