export type Schedule = (work: () => void, delayMs: number) => void;

/**
 * Run `work` after the DOM event that scheduled it has finished.
 *
 * WebKit drains microtasks before it returns from the click or key handler.
 * A timer task does not. Anything that removes the node under the pointer
 * has to wait for that later turn, or the AppImage's WebKitGTK abort()s.
 */
export function afterEvent(
  work: () => void,
  schedule: Schedule = (fn, delayMs) => {
    setTimeout(fn, delayMs);
  },
) {
  schedule(work, 0);
}
