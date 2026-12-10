import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWords, transcriptService } from '../server/transcripts.mjs';
import { retainedSpans } from '../server/cut-timeline.mjs';

test('pending work is shared, a failed job retries, and silent transcripts are cached', async () => {
  const cache = new Map();
  let calls = 0;
  const svc = transcriptService(
    { transcript: (id) => cache.get(id), saveTranscript: (id, w) => cache.set(id, w) },
    async () => {
      if (++calls === 1) throw new Error('Test retry');
      return [];
    },
  );
  const asset = { id: 'one' };
  assert.equal(svc.start(asset).status, 'working');
  assert.equal(svc.start(asset).status, 'working');
  await new Promise(setImmediate);
  assert.equal(svc.status(asset.id).status, 'failed');
  svc.start(asset);
  await new Promise(setImmediate);
  assert.deepEqual(svc.start(asset), { status: 'ready', words: [] });
  assert.equal(calls, 2);
});
test('overlapping and adjacent marks on the same frame clock remove each interval once', () => {
  const cut = (time, endTime, resolved = false) => ({
    time,
    endTime,
    resolved,
    passage: { cut: true },
  });
  assert.deepEqual(
    retainedSpans(300, 30, [
      cut(4, 6),
      cut(3, 4.5),
      cut(6, 7),
      cut(1, 2, true),
      { time: 0, endTime: 3 },
    ]),
    [
      [0, 90],
      [210, 300],
    ],
  );
  assert.throws(() => retainedSpans(300, 30, [cut(0, 10)]), /entire video/);
  assert.deepEqual(normalizeWords([{ text: ' hi', start: 9.999, end: 12 }], 10), [
    { text: 'hi', start: 9.999, end: 10 },
  ]);
});
