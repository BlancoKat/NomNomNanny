import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  completeAmountLog,
  idleAmountLog,
  openAmountLog,
  requestAmountLog,
  requestAmountLogFromKey,
  finishLookupClose,
  requestLookupClose,
} from '../src/lib/lookupDialog.ts';

test('log after open hides the form and does not unmount it', () => {
  const open = openAmountLog(idleAmountLog());
  const log = requestAmountLog(open);
  assert.equal(log.accepted, true);
  assert.equal(log.state.pending, true);
  assert.equal(log.state.dialog.phase, 'open');

  const done = completeAmountLog(log.state);
  assert.equal(done.pending, false);
  assert.equal(done.dialog.phase, 'hiding');
});

test('clicking log twice quickly saves once', () => {
  const open = openAmountLog(idleAmountLog());
  const first = requestAmountLog(open);
  const second = requestAmountLog(first.state);
  assert.equal(first.accepted, true);
  assert.equal(second.accepted, false);
  assert.equal(second.state, first.state);
});

test('open, close, open, log accepts the log on the second dialog', () => {
  let session = openAmountLog(idleAmountLog());
  const close = requestLookupClose(session.dialog);
  session = { dialog: finishLookupClose(close.dialog, close.dialog.generation), pending: false };
  assert.equal(session.dialog.phase, 'closed');

  session = openAmountLog(session);
  const log = requestAmountLog(session);
  assert.equal(log.accepted, true);
  assert.equal(completeAmountLog(log.state).dialog.phase, 'hiding');
});

test('Enter logs and a second Enter does not log again', () => {
  const open = openAmountLog(idleAmountLog());
  const typed = requestAmountLogFromKey(open, 'a');
  assert.equal(typed.accepted, false);

  const enter = requestAmountLogFromKey(open, 'Enter');
  assert.equal(enter.accepted, true);
  const again = requestAmountLogFromKey(enter.state, 'Enter');
  assert.equal(again.accepted, false);
  assert.equal(again.state.pending, true);
});
