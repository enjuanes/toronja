import { DestroyRef, inject } from '@angular/core';

export type Tween = (milliseconds: number, onFrame: (progress: number) => void) => Promise<void>;

/**
 * Returns a function that calls `onFrame` on every frame with the progress (0 to 1) and
 * resolves at the end. It is driven by the clock, so it lasts the same at any refresh rate,
 * and it stops for good when the component is destroyed.
 */
export function injectTween(): Tween {
  let destroyed = false;
  inject(DestroyRef).onDestroy(() => (destroyed = true));

  return (milliseconds, onFrame) =>
    new Promise((resolve) => {
      let start: number | undefined;
      const frame = (now: number) => {
        if (destroyed) return;
        start ??= now;
        const progress = Math.min(1, (now - start) / milliseconds);
        onFrame(progress);
        if (progress < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
}

export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
export const easeInOut = (t: number) => t * t * (3 - 2 * t);
