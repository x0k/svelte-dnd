/**
 * Frame clock with browser-safe elapsed time: establishes the clock on the
 * first callback and ignores repeated or backwards timestamps, clamping
 * long gaps so a backgrounded tab does not produce an oversized jump.
 */
export class FrameClock {
  #last: number | null = null;

  reset(): void {
    this.#last = null;
  }

  /** Elapsed seconds for a valid frame, or `undefined` to skip this frame. */
  delta(now: number): number | undefined {
    if (this.#last === null) {
      this.#last = now;
      return undefined;
    }
    const elapsed = now - this.#last;
    if (!(elapsed > 0)) {
      return undefined;
    }
    this.#last = now;
    return Math.min(elapsed / 1000, 0.05);
  }
}
