import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterEvent } from '../src/lib/afterEvent.ts';

test('DOM removal is not run inside the click', () => {
  const queued: Array<() => void> = [];
  let removed = false;
  afterEvent(() => {
    removed = true;
  }, (work) => {
    queued.push(work);
  });
  assert.equal(removed, false);
  assert.equal(queued.length, 1);
  queued[0]();
  assert.equal(removed, true);
});

test('the default scheduler waits until the handler has returned', async () => {
  let ran = false;
  afterEvent(() => {
    ran = true;
  });
  assert.equal(ran, false);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(ran, true);
});
