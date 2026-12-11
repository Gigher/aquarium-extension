import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  STARTING_PEARLS,
  createStarterState,
  type AquariumState,
} from '../src/model.ts';
import {
  STORAGE_KEY,
  AquariumStore,
  type MementoLike,
  type StoreScheduler,
} from '../src/store.ts';

const T0 = 1_800_000_000_000;
const MINUTE = 60_000;

class FakeClock implements StoreScheduler {
  current = T0;
  private nextId = 0;
  private timers: Array<{ id: number; at: number; callback: () => void }> = [];

  now(): number {
    return this.current;
  }

  setTimeout(callback: () => void, delayMs: number): unknown {
    const id = this.nextId;
    this.nextId += 1;
    this.timers.push({ id, at: this.current + Math.max(0, delayMs), callback });
    return id;
  }

  clearTimeout(handle: unknown): void {
    this.timers = this.timers.filter((timer) => timer.id !== handle);
  }

  advance(ms: number): void {
    const target = this.current + ms;
    for (;;) {
      const due = this.timers
        .filter((timer) => timer.at <= target)
        .sort((left, right) => left.at - right.at)[0];
      if (!due) {
        break;
      }
      this.timers = this.timers.filter((timer) => timer !== due);
      this.current = Math.max(this.current, due.at);
      due.callback();
    }
    this.current = target;
  }
}

class FakeMemento implements MementoLike {
  readonly data = new Map<string, unknown>();
  readonly updates: Array<{ key: string; value: unknown }> = [];
  failNext = false;

  get<T>(key: string, defaultValue?: T): T | undefined {
    if (this.data.has(key)) {
      return this.data.get(key) as T;
    }
    return defaultValue;
  }

  async update(key: string, value: unknown): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('disk full');
    }
    this.data.set(key, structuredClone(value));
    this.updates.push({ key, value: structuredClone(value) });
  }
}

function fixedRandom(values: number[] = [0.2, 0.4, 0.6, 0.8]): () => number {
  let index = 0;
  return () => {
    const value = values[index % values.length] ?? 0.5;
    index += 1;
    return value;
  };
}

function starter(now = T0): AquariumState {
  return createStarterState({ now, sceneSeed: 777, random: fixedRandom() });
}

function makeStore(
  memento: FakeMemento,
  clock: FakeClock,
  overrides: Partial<{
    debounceMs: number;
    minSaveIntervalMs: number;
    log: (message: string) => void;
    random: () => number;
    sceneSeed: number;
  }> = {},
): AquariumStore {
  return new AquariumStore({
    memento,
    scheduler: clock,
    debounceMs: overrides.debounceMs ?? 1500,
    minSaveIntervalMs: overrides.minSaveIntervalMs ?? 10_000,
    random: overrides.random ?? fixedRandom(),
    sceneSeed: overrides.sceneSeed ?? 777,
    log: overrides.log,
  });
}

test('a fresh memento produces a starter tank and schedules a save', async () => {
  const memento = new FakeMemento();
  const clock = new FakeClock();
  const store = makeStore(memento, clock);

  const state = store.getState();
  assert.equal(state.fish.length, 2);
  assert.equal(state.pearls, STARTING_PEARLS);
  assert.equal(memento.updates.length, 0);

  clock.advance(1500);
  await store.whenIdle();

  assert.equal(memento.updates.length, 1);
  assert.equal(memento.updates[0].key, STORAGE_KEY);
  const saved = memento.data.get(STORAGE_KEY) as AquariumState;
  assert.deepEqual(saved, state);

  store.dispose();
  await store.whenIdle();
});

test('loading a valid tank applies offline progress before first use', async () => {
  const memento = new FakeMemento();
  const saved = starter();
  memento.data.set(STORAGE_KEY, saved);
  const clock = new FakeClock();
  clock.current = T0 + 10 * MINUTE;

  const store = makeStore(memento, clock);
  const loaded = store.getState();

  assert.equal(loaded.fish[0].hunger, 73);
  assert.equal(loaded.fish[1].hunger, 83);
  assert.equal(loaded.savedAt, T0 + 10 * MINUTE);
  assert.equal(loaded.fish[0].growth, saved.fish[0].growth);

  store.dispose();
  await store.whenIdle();
});

test('corrupt or unsupported saved data recovers to a fresh starter tank', async () => {
  const memento = new FakeMemento();
  const messages: string[] = [];
  memento.data.set(STORAGE_KEY, { schemaVersion: 99, fish: 'nope' });
  const clock = new FakeClock();

  const store = makeStore(memento, clock, {
    log: (message) => messages.push(message),
  });

  const state = store.getState();
  assert.equal(state.fish.length, 2);
  assert.equal(state.pearls, STARTING_PEARLS);
  assert.ok(
    messages.some((message) => message.includes('schemaVersion')),
    'the reason should be logged',
  );

  clock.advance(1500);
  await store.whenIdle();
  assert.equal(memento.updates.length, 1);
  assert.equal((memento.data.get(STORAGE_KEY) as AquariumState).schemaVersion, 1);

  store.dispose();
  await store.whenIdle();
});

test('invalid or older snapshots are rejected without touching the tank', async () => {
  const memento = new FakeMemento();
  const clock = new FakeClock();
  const messages: string[] = [];
  const store = makeStore(memento, clock, {
    log: (message) => messages.push(message),
  });
  const before = store.getState();

  assert.equal(store.recordState({ schemaVersion: 1 }), false);
  assert.equal(store.recordState(null), false);
  assert.equal(store.getState(), before);

  const stale: AquariumState = {
    ...before,
    savedAt: before.savedAt - 1,
    pearls: 1,
  };
  assert.equal(store.recordState(stale), false);
  assert.equal(store.getState(), before);
  assert.ok(messages.some((message) => message.includes('invalid')));
  assert.ok(messages.some((message) => message.includes('older')));

  const fresh: AquariumState = {
    ...before,
    savedAt: before.savedAt + 1,
    pearls: 2,
  };
  assert.equal(store.recordState(fresh), true);
  assert.equal(store.getState().pearls, 2);

  store.dispose();
  await store.whenIdle();
});

test('saves are debounced and rate-limited but flush writes immediately', async () => {
  const memento = new FakeMemento();
  const clock = new FakeClock();
  const store = makeStore(memento, clock, {
    debounceMs: 100,
    minSaveIntervalMs: 1000,
  });

  clock.advance(100);
  await store.whenIdle();
  assert.equal(memento.updates.length, 1, 'initial save after debounce');

  const base = store.getState();
  const first: AquariumState = {
    ...base,
    savedAt: base.savedAt + 200,
    pearls: 7,
  };
  assert.equal(store.recordState(first), true);

  clock.advance(100);
  await store.whenIdle();
  assert.equal(memento.updates.length, 1, 'save is rate-limited');

  clock.advance(900);
  await store.whenIdle();
  assert.equal(memento.updates.length, 2, 'save happens once the interval elapses');
  assert.equal((memento.updates[1].value as AquariumState).pearls, 7);

  const second: AquariumState = { ...first, savedAt: first.savedAt + 500, pearls: 9 };
  assert.equal(store.recordState(second), true);
  await store.flush();
  assert.equal(memento.updates.length, 3, 'flush bypasses the debounce');
  assert.equal((memento.updates[2].value as AquariumState).pearls, 9);

  store.dispose();
  await store.whenIdle();
});

test('reset creates a fresh starter tank and persists it', async () => {
  const memento = new FakeMemento();
  const clock = new FakeClock();
  const store = makeStore(memento, clock);
  const custom: AquariumState = {
    ...store.getState(),
    pearls: 0,
    onboardingHintDismissed: true,
    savedAt: T0 + 5 * MINUTE,
  };
  assert.equal(store.recordState(custom), true);

  clock.current = T0 + 20 * MINUTE;
  const reset = store.reset();

  assert.equal(reset.pearls, STARTING_PEARLS);
  assert.equal(reset.fish.length, 2);
  assert.equal(reset.savedAt, T0 + 20 * MINUTE);
  assert.equal(reset.onboardingHintDismissed, false);

  await store.whenIdle();
  const saved = memento.data.get(STORAGE_KEY) as AquariumState;
  assert.equal(saved.pearls, STARTING_PEARLS);
  assert.equal(saved.savedAt, T0 + 20 * MINUTE);

  store.dispose();
  await store.whenIdle();
});

test('a failed save is logged and later saves still work', async () => {
  const memento = new FakeMemento();
  const clock = new FakeClock();
  const messages: string[] = [];
  const store = makeStore(memento, clock, {
    debounceMs: 10,
    minSaveIntervalMs: 10,
    log: (message) => messages.push(message),
  });

  memento.failNext = true;
  clock.advance(10);
  await store.whenIdle();
  assert.equal(memento.updates.length, 0);
  assert.ok(messages.some((message) => message.includes('disk full')));

  const state = store.getState();
  assert.equal(store.recordState({ ...state, savedAt: state.savedAt + 1 }), true);
  clock.advance(10);
  await store.whenIdle();
  assert.equal(memento.updates.length, 1);

  store.dispose();
  await store.whenIdle();
});
