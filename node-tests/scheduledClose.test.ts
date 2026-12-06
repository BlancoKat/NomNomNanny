import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLatestRequest } from '../src/lib/latestRequest.ts';
import { createLookupDismiss, createScheduledClose } from '../src/lib/scheduledClose.ts';

test('the amount dialog stays mounted through the click that closes it', () => {
  const queued: Array<() => void> = [];
  let closed = false;
  const dismiss = createLookupDismiss(
    () => {
      closed = true;
    },
    () => {},
    (work) => {
      queued.push(work);
    },
  );

  dismiss();

  assert.equal(closed, false);
  assert.equal(queued.length, 1);
  queued[0]();
  assert.equal(closed, true);
});

test('a second close in the same turn unmounts the dialog once', () => {
  const queued: Array<() => void> = [];
  let closes = 0;
  const dismiss = createLookupDismiss(
    () => {
      closes += 1;
    },
    () => {},
    (work) => {
      queued.push(work);
    },
  );

  dismiss();
  dismiss();
  assert.equal(queued.length, 1);
  queued[0]();
  assert.equal(closes, 1);
});

test('in-flight preview and search results are dropped before the dialog unmounts', () => {
  const preview = createLatestRequest();
  const search = createLatestRequest();
  const previewToken = preview.start();
  const searchToken = search.start();
  let previewEpoch = 1;
  const epochAtStart = previewEpoch;
  const queued: Array<() => void> = [];
  let closed = false;
  const dismiss = createLookupDismiss(
    () => {
      closed = true;
    },
    () => {
      preview.invalidate();
      search.invalidate();
      previewEpoch += 1;
    },
    (work) => {
      queued.push(work);
    },
  );

  dismiss();

  assert.equal(closed, false);
  assert.equal(preview.isCurrent(previewToken), false);
  assert.equal(search.isCurrent(searchToken), false);
  assert.notEqual(epochAtStart, previewEpoch);
  queued[0]();
  assert.equal(closed, true);
});

test('the default scheduler waits until the click handler has returned', async () => {
  const scheduleClose = createScheduledClose();
  let closed = false;
  scheduleClose(() => {
    closed = true;
  });
  assert.equal(closed, false);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(closed, true);
});
