import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseWebviewMessage } from '../src/messages.ts';

test('webview messages are parsed into a discriminated union', () => {
  assert.deepEqual(parseWebviewMessage({ type: 'ready' }), { type: 'ready' });
  assert.deepEqual(parseWebviewMessage({ type: 'requestReset' }), {
    type: 'requestReset',
  });

  const snapshot = { schemaVersion: 1, pearls: 6 };
  assert.deepEqual(parseWebviewMessage({ type: 'sync', state: snapshot }), {
    type: 'sync',
    state: snapshot,
  });

  const missingState = parseWebviewMessage({ type: 'sync' });
  assert.deepEqual(missingState, { type: 'sync', state: undefined });
});

test('unknown or malformed webview messages are ignored', () => {
  const values: unknown[] = [
    null,
    undefined,
    'ready',
    42,
    [],
    {},
    { type: 'openAdopt' },
    { type: 'sync' },
    { type: 'unknown', state: {} },
  ];

  for (const value of values) {
    const message = parseWebviewMessage(value);
    if (value && typeof value === 'object' && (value as { type?: unknown }).type === 'sync') {
      assert.deepEqual(message, { type: 'sync', state: undefined });
      continue;
    }
    assert.equal(message, undefined, JSON.stringify(value));
  }
});
