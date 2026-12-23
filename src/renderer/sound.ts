// Every sound is synthesised here, so there are no audio files.
let audio: AudioContext | undefined;
let hiss: AudioBuffer | undefined;
let muted = false;

export function setMuted(m: boolean): void {
  muted = m;
}

export const isMuted = () => muted;

/** The audio output, once the user has touched the page and unless sounds are off. */
function output(): AudioContext | undefined {
  if (muted || !navigator.userActivation?.hasBeenActive) return undefined;
  try {
    audio ??= new AudioContext();
    // Without a sound device this fails, and silence is all that follows from it.
    if (audio.state === 'suspended') audio.resume().catch(() => {});
    return audio;
  } catch {
    return undefined;
  }
}

function tone(f: number, at = 0, length = 0.12, volume = 0.06, type: OscillatorType = 'sine', to = f) {
  const a = output();
  if (!a) return;
  const t = a.currentTime + at;
  const oscillator = a.createOscillator();
  const gain = a.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(f, t);
  oscillator.frequency.exponentialRampToValueAtTime(to, t + length);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  oscillator.connect(gain).connect(a.destination);
  oscillator.start(t);
  oscillator.stop(t + length + 0.02);
}

function noise(f: number, at = 0, length = 0.06, volume = 0.1, q = 1) {
  const a = output();
  if (!a) return;
  if (!hiss) {
    hiss = a.createBuffer(1, a.sampleRate, a.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const t = a.currentTime + at;
  const source = a.createBufferSource();
  const filter = a.createBiquadFilter();
  const gain = a.createGain();
  source.buffer = hiss;
  source.loop = true;
  filter.type = 'bandpass';
  filter.frequency.value = f;
  filter.Q.value = q;
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  source.connect(filter).connect(gain).connect(a.destination);
  source.start(t, Math.random() * 0.5);
  source.stop(t + length + 0.02);
}

const DEPARTURE = [784, 988, 1175, 988, 1319, 1175, 1568];
const RUB = [[880, 990], [988, 1110], [1175, 1320]] as const;

export const snd = {
  tap: () => noise(1800, 0, 0.035, 0.09),
  punch: () => {
    noise(2600, 0, 0.03, 0.3);
    noise(900, 0.07, 0.05, 0.3);
    tone(170, 0.07, 0.07, 0.1, 'sine', 80);
  },
  good: () => {
    tone(1319, 0.12, 0.3, 0.05, 'triangle');
    tone(1760, 0.22, 0.5, 0.05, 'triangle');
  },
  bad: () => {
    noise(420, 0, 0.5, 0.16, 0.8);
    tone(330, 0, 0.42, 0.03, 'sawtooth', 150);
    tone(110, 0.04, 0.3, 0.12, 'sine', 60);
  },
  flap: () => noise(2100, 0, 0.03, 0.13, 2),
  /** A finger on the glass, a little higher for each stroke. */
  rub: (n: number) => {
    const [from, to] = RUB[n % RUB.length]!;
    tone(from, 0, 0.22, 0.035, 'sine', to);
  },
  clack: (volume = 1) => {
    noise(170, 0, 0.07, 0.1 * volume, 1.4);
    noise(150, 0.11, 0.07, 0.08 * volume, 1.4);
  },
  depart: () =>
    DEPARTURE.forEach((f, i) => {
      tone(f, i * 0.13, 0.5, 0.032);
      tone(f * 2, i * 0.13, 0.25, 0.01);
    }),
  /** The doors, as the PC opens. */
  open: () => {
    tone(1319, 0, 0.5, 0.05);
    tone(1047, 0.28, 0.7, 0.05);
    noise(700, 0.3, 0.7, 0.07, 0.6);
  },
};
