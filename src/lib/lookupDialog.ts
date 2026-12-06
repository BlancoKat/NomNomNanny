export type LookupPhase = 'closed' | 'open' | 'hiding';

/**
 * `hiding` keeps the amount form in the document. The × click only reaches
 * this phase. `closed` is the later unmount, and it is never entered from
 * the click itself.
 */
export type LookupDialog = {
  phase: LookupPhase;
  generation: number;
};

export function closedLookupDialog(): LookupDialog {
  return { phase: 'closed', generation: 0 };
}

/** A new open drops any close that was still in flight. */
export function openLookupDialog(current: LookupDialog): LookupDialog {
  return { phase: 'open', generation: current.generation + 1 };
}

/**
 * Header ×, backdrop, or Escape. Idempotent: a second call while the dialog
 * is already hiding does not schedule another unmount.
 */
export function requestLookupClose(current: LookupDialog): {
  dialog: LookupDialog;
  accepted: boolean;
} {
  if (current.phase !== 'open') return { dialog: current, accepted: false };
  return {
    dialog: { phase: 'hiding', generation: current.generation + 1 },
    accepted: true,
  };
}

/** Unmount only the close that is still the active one. */
export function finishLookupClose(current: LookupDialog, generation: number): LookupDialog {
  if (current.phase !== 'hiding' || current.generation !== generation) return current;
  return { phase: 'closed', generation: current.generation };
}
