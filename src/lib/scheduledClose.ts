export type Schedule = (work: () => void, delayMs: number) => void;

/**
 * Run `close` on a later turn of the event loop.
 *
 * A microtask is too early. WebKit drains those before the DOM event that
 * scheduled them has finished dispatching, so the node the event is still
 * walking can already be gone. A timer task runs after that dispatch.
 */
export function createScheduledClose(schedule: Schedule = (work, delayMs) => {
  setTimeout(work, delayMs);
}) {
  let pending = false;
  return (close: () => void) => {
    if (pending) return;
    pending = true;
    schedule(() => {
      pending = false;
      close();
    }, 0);
  };
}

/**
 * Dismiss the USDA amount dialog from its header ×, backdrop, or Escape.
 *
 * That dialog is the search modal after a hit is chosen. It is not a second
 * window. Those controls call back into the page from inside the DOM event,
 * and Svelte then removes the amount form (range, number fields, and the
 * unit select) before WebKit has finished the event. The WebKitGTK bundled
 * in the Linux AppImage abort()s the web process there, with no message on
 * stderr. Logging an amount closes the same dialog only after its awaits
 * return, which is why that path stays up.
 *
 * `cancelInFlight` runs immediately and must not touch the DOM. The unmount
 * itself waits for the next turn.
 */
export function createLookupDismiss(
  close: () => void,
  cancelInFlight: () => void,
  schedule?: Schedule,
) {
  const scheduleClose = createScheduledClose(schedule);
  return () => {
    cancelInFlight();
    scheduleClose(close);
  };
}
