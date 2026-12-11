import assert from 'node:assert/strict';
import test from 'node:test';

import { FrameLoop } from '../webview/frameLoop.ts';

interface FrameHarness {
  loop: FrameLoop;
  frames: Array<{ delta: number; timestamp: number }>;
  requested: number[];
  cancelled: number[];
  pendingCount(): number;
  pendingCallback(): ((timestamp: number) => void) | undefined;
  fire(timestamp: number): void;
}

function createHarness(): FrameHarness {
  let nextHandle = 1;
  const callbacks = new Map<number, (timestamp: number) => void>();
  const requested: number[] = [];
  const cancelled: number[] = [];
  const frames: Array<{ delta: number; timestamp: number }> = [];

  const loop = new FrameLoop({
    onFrame: (delta, timestamp) => {
      frames.push({ delta, timestamp });
    },
    requestFrame: (callback) => {
      const handle = nextHandle;
      nextHandle += 1;
      callbacks.set(handle, callback);
      requested.push(handle);
      return handle;
    },
    cancelFrame: (handle) => {
      cancelled.push(handle);
      callbacks.delete(handle);
    },
    maxDeltaSeconds: 0.1,
  });

  return {
    loop,
    frames,
    requested,
    cancelled,
    pendingCount: () => callbacks.size,
    pendingCallback: () => [...callbacks.values()].at(-1),
    fire: (timestamp) => {
      const entry = [...callbacks.entries()].at(-1);
      assert.ok(entry, 'expected a pending frame');
      callbacks.delete(entry[0]);
      entry[1](timestamp);
    },
  };
}

test('frame loop requests one frame at a time and clamps deltas', () => {
  const harness = createHarness();
  harness.loop.start();
  assert.equal(harness.loop.running, true);
  assert.equal(harness.requested.length, 1);
  assert.equal(harness.pendingCount(), 1);

  harness.fire(100);
  assert.deepEqual(harness.frames, [{ delta: 0, timestamp: 100 }]);
  assert.equal(harness.requested.length, 2);

  harness.fire(116);
  assert.equal(harness.frames.length, 2);
  assert.ok(Math.abs(harness.frames[1].delta - 0.016) < 1e-9);

  harness.fire(516);
  assert.equal(harness.frames.length, 3);
  assert.equal(harness.frames[2].delta, 0.1);

  harness.loop.stop();
  assert.equal(harness.loop.running, false);
  assert.equal(harness.pendingCount(), 0);
  assert.deepEqual(harness.cancelled, [harness.requested.at(-1)]);
});

test('stopping cancels the frame and ignores a late callback', () => {
  const harness = createHarness();
  harness.loop.start();
  const pending = harness.requested[0];
  const lateCallback = harness.pendingCallback();
  assert.ok(lateCallback);
  harness.loop.stop();

  const framesBefore = harness.frames.length;
  lateCallback(400);
  assert.equal(harness.frames.length, framesBefore);
  assert.equal(harness.requested.length, 1);
  assert.deepEqual(harness.cancelled, [pending]);
});

test('starting twice does not schedule duplicate frames', () => {
  const harness = createHarness();
  harness.loop.start();
  harness.loop.start();
  assert.equal(harness.requested.length, 1);
});

test('restarting resets the delta clock', () => {
  const harness = createHarness();
  harness.loop.start();
  harness.fire(100);
  harness.loop.stop();

  harness.loop.start();
  assert.equal(harness.requested.length, 3);
  harness.fire(9000);
  assert.equal(harness.frames.at(-1)?.delta, 0);
});
