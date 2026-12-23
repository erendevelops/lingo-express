// The practice clock: it runs down only while someone is there to practise. The time is always passed in.

const IDLE_MS = 45_000;
/** A longer pause between ticks means the PC was asleep. */
const GAP_MS = 5000;

export class RideClock {
  #leftMs: number;
  #activeAt: number | undefined;
  #tickedAt: number | undefined;

  constructor(seconds: number) {
    this.#leftMs = seconds * 1000;
  }

  activity(nowMs: number): void {
    this.#activeAt = nowMs;
  }

  tick(nowMs: number): { secondsLeft: number; held: boolean; ended: boolean } {
    const passed = nowMs - (this.#tickedAt ?? nowMs);
    this.#tickedAt = nowMs;
    // After the clock was set back, input must not count as recent until the old time comes round again.
    if (this.#activeAt !== undefined) this.#activeAt = Math.min(this.#activeAt, nowMs);
    const held = this.#activeAt === undefined || nowMs - this.#activeAt > IDLE_MS;
    if (!held && passed > 0 && passed <= GAP_MS) this.#leftMs = Math.max(0, this.#leftMs - passed);
    return { secondsLeft: Math.ceil(this.#leftMs / 1000), held, ended: this.#leftMs === 0 };
  }
}
