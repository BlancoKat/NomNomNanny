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

/** Whether an amount log is already claimed. The dialog stays open until the save finishes. */
export type AmountLog = {
  dialog: LookupDialog;
  pending: boolean;
};

export function idleAmountLog(dialog: LookupDialog = closedLookupDialog()): AmountLog {
  return { dialog, pending: false };
}

/** Opening the search drops a log that was still claimed. */
export function openAmountLog(current: AmountLog): AmountLog {
  return { dialog: openLookupDialog(current.dialog), pending: false };
}

/**
 * Log button or Enter. A second call while one log is claimed does not save again.
 * The dialog is not closed here: the click must not remove the button.
 */
export function requestAmountLog(current: AmountLog): { state: AmountLog; accepted: boolean } {
  if (current.pending || current.dialog.phase !== 'open') {
    return { state: current, accepted: false };
  }
  return { state: { dialog: current.dialog, pending: true }, accepted: true };
}

/** Enter in the amount form logs. Any other key does not. */
export function requestAmountLogFromKey(
  current: AmountLog,
  key: string,
): { state: AmountLog; accepted: boolean } {
  if (key !== 'Enter') return { state: current, accepted: false };
  return requestAmountLog(current);
}

/**
 * The save finished. Hide the form the same way × does.
 * `hiding` is not an unmount; that stays on a later turn.
 */
export function completeAmountLog(current: AmountLog): AmountLog {
  if (!current.pending) return current;
  const close = requestLookupClose(current.dialog);
  if (!close.accepted) return { dialog: current.dialog, pending: false };
  return { dialog: close.dialog, pending: false };
}
