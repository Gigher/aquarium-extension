import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createStarterState,
  type AquariumState,
  type FishState,
} from '../src/model.ts';
import { formatStatusBar } from '../src/statusBar.ts';

const T0 = 1_800_000_000_000;

function makeState(hungers: number[]): AquariumState {
  const base = createStarterState({
    now: T0,
    sceneSeed: 4242,
    random: () => 0.2,
  });
  const fish: FishState[] = hungers.map((hunger, index) => ({
    ...base.fish[index % base.fish.length],
    id: `fish-${index + 1}`,
    name: `Fish ${index + 1}`,
    hunger,
  }));
  return { ...base, pearls: 6, fish, nextFishId: fish.length + 1 };
}

test('a content tank shows the droplet indicator', () => {
  const summary = formatStatusBar(makeState([80, 60]));

  assert.equal(summary.text, '$(droplet) 2 fish');
  assert.equal(summary.hungryFish, 0);
  assert.match(summary.tooltip, /2 fish/);
  assert.match(summary.tooltip, /6 pearls/);
  assert.equal(summary.ariaLabel, '2 fish, 6 pearls.');
});

test('the hungry threshold is exact and counts every hungry fish', () => {
  const boundary = formatStatusBar(makeState([25, 100]));
  assert.equal(boundary.hungryFish, 0);
  assert.equal(boundary.text, '$(droplet) 2 fish');

  const one = formatStatusBar(makeState([24.9, 80, 70]));
  assert.equal(one.hungryFish, 1);
  assert.equal(one.text, '$(warning) 1 hungry · 3 fish');
  assert.match(one.tooltip, /1 fish is hungry\./);
  assert.equal(one.ariaLabel, '1 hungry fish. 3 fish, 6 pearls.');

  const several = formatStatusBar(makeState([10, 5, 90, 30]));
  assert.equal(several.hungryFish, 2);
  assert.equal(several.text, '$(warning) 2 hungry · 4 fish');
  assert.match(several.tooltip, /2 fish are hungry\./);
  assert.equal(several.ariaLabel, '2 hungry fish. 4 fish, 6 pearls.');
});

test('feeding the last hungry fish returns the indicator to normal', () => {
  const hungry = formatStatusBar(makeState([10, 60]));
  assert.equal(hungry.text, '$(warning) 1 hungry · 2 fish');

  const fed = formatStatusBar(makeState([60, 60]));
  assert.equal(fed.text, '$(droplet) 2 fish');
  assert.equal(fed.hungryFish, 0);
});
