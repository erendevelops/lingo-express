// The colours of each country's view, from first light to full day.
import type { PackManifest } from '../../shared/types.ts';

export type Scenery = PackManifest['theme']['scenery'];
export type Rgb = [number, number, number];
type Name = 'top' | 'mid' | 'hor' | 'far' | 'hill' | 'tree' | 'field' | 'water' | 'near';
export type Colours = Record<Name, Rgb>;

export const clamp = (x: number, low = 0, high = 1) => Math.max(low, Math.min(high, x));
export const mix = (a: number, b: number, f: number) => a + (b - a) * f;
export const ease = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};
/** The same number for the same seed, so that the view does not flicker. */
export const rnd = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
export const css = (c: Rgb, alpha = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${alpha})`;
export const mixRgb = (a: Rgb, b: Rgb, f: number): Rgb => [mix(a[0], b[0], f), mix(a[1], b[1], f), mix(a[2], b[2], f)];

const mixIn = (sum: Rgb, c: Rgb, share: number): Rgb => [sum[0] + c[0] * share, sum[1] + c[1] * share, sum[2] + c[2] * share];

/** The times of day that the four colours of each entry stand for. */
const KEYS = [0, 0.35, 0.68, 1];

const hex = (s: string): Rgb => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as Rgb;
const palette = (entries: Record<Name, string>) =>
  Object.fromEntries(Object.entries(entries).map(([name, list]) => [name, list.split(' ').map(hex)])) as Record<Name, Rgb[]>;

const PALETTES: Record<Scenery, Record<Name, Rgb[]>> = {
  paddies: palette({
    top: '#0e1839 #2a3d76 #5b8cc0 #3796d4', mid: '#26376b #8f80ab #f0b99c #8bcbea', hor: '#6c6a9c #f5b39c #ffd98c #e6f4ea',
    far: '#1c2a55 #5b5e92 #8a83aa #7ea9c6', hill: '#14203f #39426f #4f6480 #43836b', tree: '#0f1933 #2a3159 #3b4f64 #2f6a55',
    field: '#111c36 #2e3860 #587a68 #86bd5f', water: '#33457c #c799a8 #ffd29a #bfe4ea', near: '#0a1122 #1a213e #29402f #2a5f3e',
  }),
  olives: palette({
    top: '#101a3c #35437a #6f97c4 #3f9fe0', mid: '#2c3768 #a3809f #f6b98a #a4d8f0', hor: '#71689a #f7ae8e #ffd27a #fbf0d2',
    far: '#262b52 #6e5c84 #a97f86 #c4a183', hill: '#1e2341 #57466a #96705a #b98f4c', tree: '#121831 #343354 #4c5341 #4b6a3a',
    field: '#181e38 #4c4366 #b38a4d #e0bb58', water: '#343c66 #9a7382 #c99a4e #c79a3c', near: '#0c1122 #22213c #4a3f2a #6b5527',
  }),
  meadows: palette({
    top: '#121c3a #3a4b78 #7093b8 #69a9d6', mid: '#2b3a68 #8d88a8 #e3b9a4 #b5d8ea', hor: '#6b7199 #e8b0a2 #fadcae #f3f3e6',
    far: '#1f2c50 #575f8a #86909f #8fb3b0', hill: '#17263f #3f4e6b #5f7d62 #6fa35a', tree: '#101c30 #2b3a50 #3d5a42 #3c7340',
    field: '#14223a #35466a #6a8d58 #97c462', water: '#26385c #6d7288 #c2b66c #d9d275', near: '#0a1322 #1c2638 #2c4030 #2c5a34',
  }),
};

/** How much of each view is out there. They add up to 1, and only a change of line mixes them. */
export type Land = Record<Scenery, number>;
export const landOf = (scenery: Scenery): Land => ({ paddies: 0, olives: 0, meadows: 0, [scenery]: 1 });
/** The view that things are drawn as while two are mixed. */
export const mostOf = (land: Land) => (Object.keys(land) as Scenery[]).reduce((a, b) => (land[b] > land[a] ? b : a));

/** The colours at this time of day. */
export function coloursAt(time: number, land: Land): Colours {
  let i = 0;
  while (i < 2 && time > KEYS[i + 1]!) i++;
  const f = clamp((time - KEYS[i]!) / (KEYS[i + 1]! - KEYS[i]!));
  const at = (scenery: Scenery, name: Name) => mixRgb(PALETTES[scenery][name][i]!, PALETTES[scenery][name][i + 1]!, f);
  const names = Object.keys(PALETTES.paddies) as Name[];
  const share = (name: Name) =>
    (Object.keys(land) as Scenery[]).reduce<Rgb>((sum, scenery) => mixIn(sum, at(scenery, name), land[scenery]), [0, 0, 0]);
  return Object.fromEntries(names.map((name) => [name, share(name)])) as Colours;
}
