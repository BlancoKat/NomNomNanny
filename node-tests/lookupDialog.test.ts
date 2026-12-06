import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  closedLookupDialog,
  finishLookupClose,
  openLookupDialog,
  requestLookupClose,
} from '../src/lib/lookupDialog.ts';

test('double-clicking × hides the amount dialog once and does not unmount it', () => {
  const open = openLookupDialog(closedLookupDialog());
  const first = requestLookupClose(open);
  const second = requestLookupClose(first.dialog);

  assert.equal(first.accepted, true);
  assert.equal(first.dialog.phase, 'hiding');
  assert.equal(second.accepted, false);
  assert.equal(second.dialog, first.dialog);
  assert.equal(second.dialog.phase, 'hiding');
  assert.equal(second.dialog.generation, first.dialog.generation);
});

test('open, close, open, close accepts the × on the second amount dialog', () => {
  let dialog = openLookupDialog(closedLookupDialog());
  let close = requestLookupClose(dialog);
  assert.equal(close.accepted, true);
  dialog = finishLookupClose(close.dialog, close.dialog.generation);
  assert.equal(dialog.phase, 'closed');

  dialog = openLookupDialog(dialog);
  assert.equal(dialog.phase, 'open');
  close = requestLookupClose(dialog);
  assert.equal(close.accepted, true);
  assert.equal(close.dialog.phase, 'hiding');
  dialog = finishLookupClose(close.dialog, close.dialog.generation);
  assert.equal(dialog.phase, 'closed');
});

test('a close still in flight from the first dialog does not close the next one', () => {
  let dialog = openLookupDialog(closedLookupDialog());
  const firstClose = requestLookupClose(dialog);
  dialog = openLookupDialog(firstClose.dialog);
  assert.equal(dialog.phase, 'open');

  const stale = finishLookupClose(dialog, firstClose.dialog.generation);
  assert.equal(stale, dialog);
  assert.equal(stale.phase, 'open');

  const secondClose = requestLookupClose(dialog);
  assert.equal(secondClose.accepted, true);
  assert.equal(secondClose.dialog.phase, 'hiding');
});
