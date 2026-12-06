import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLatestRequest } from '../src/lib/latestRequest.ts';

test('only the newest lookup may apply its response', () => {
  const requests = createLatestRequest();
  const first = requests.start();
  const second = requests.start();
  assert.equal(requests.isCurrent(first), false);
  assert.equal(requests.isCurrent(second), true);
});

test('closing the dialog invalidates a lookup that is still in flight', () => {
  const requests = createLatestRequest();
  const inFlight = requests.start();
  requests.invalidate();
  assert.equal(requests.isCurrent(inFlight), false);
  const next = requests.start();
  assert.equal(requests.isCurrent(next), true);
  assert.notEqual(next, inFlight);
});
