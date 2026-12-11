import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ADULT_AT,
  JUVENILE_AT,
  MAX_FISH,
  OFFLINE_PEARL_CAP,
  PELLET_GROWTH,
  PELLET_HUNGER,
  PEARL_INTERVAL_MS,
  STARTING_PEARLS,
  advanceState,
  adoptFish,
  applyElapsedTime,
  adoptionCost,
  clamp,
  consumePellet,
  countHungryFish,
  createStarterState,
  dismissOnboardingHint,
  fishScale,
  growthStage,
  isHungry,
  stageLabel,
  validateAquariumState,
  type AquariumState,
  type FishState,
} from '../src/model.ts';
import { SPECIES } from '../src/species.ts';

const T0 = 1_800_000_000_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function fixedRandom(values: number[]): () => number {
  let index = 0;
  return () => {
    const value = values[index % values.length] ?? 0.5;
    index += 1;
    return value;
  };
}

function starter(): AquariumState {
  return createStarterState({
    now: T0,
    sceneSeed: 12345,
    random: fixedRandom([0.13, 0.42, 0.71, 0.28, 0.91]),
  });
}

function makeFish(overrides: Partial<FishState> = {}): FishState {
  return {
    id: 'fish-1',
    name: 'Mochi',
    speciesId: 'goldfish',
    variant: 0,
    hunger: 80,
    growth: 80,
    pearlProgressMs: 0,
    bornAt: T0 - HOUR,
    ...overrides,
  };
}

function makeState(
  fish: FishState[],
  overrides: Partial<AquariumState> = {},
): AquariumState {
  return {
    schemaVersion: 1,
    sceneSeed: 4242,
    pearls: 0,
    fish,
    onboardingHintDismissed: true,
    createdAt: T0,
    savedAt: T0,
    nextFishId: fish.length + 1,
    ...overrides,
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

test('starter tank has two valid fish and shared starting resources', () => {
  const state = starter();

  assert.equal(state.schemaVersion, 1);
  assert.equal(state.fish.length, 2);
  assert.equal(state.pearls, STARTING_PEARLS);
  assert.equal(state.sceneSeed, 12345);
  assert.equal(state.onboardingHintDismissed, false);
  assert.equal(state.nextFishId, 3);

  const names = new Set(state.fish.map((fish) => fish.name));
  assert.equal(names.size, state.fish.length);

  const ids = new Set(state.fish.map((fish) => fish.id));
  assert.equal(ids.size, state.fish.length);

  for (const fish of state.fish) {
    const species = SPECIES[fish.speciesId];
    assert.ok(species);
    assert.ok(Number.isInteger(fish.variant));
    assert.ok(fish.variant >= 0 && fish.variant < species.palettes.length);
    assert.ok(fish.hunger >= 0 && fish.hunger <= 100);
    assert.ok(fish.growth >= 0 && fish.growth <= 100);
  }

  assert.equal(growthStage(state.fish[0].growth), 'fry');
  assert.equal(growthStage(state.fish[1].growth), 'juvenile');
});

test('growth stages respect exact thresholds and scale stays monotonic', () => {
  assert.equal(growthStage(0), 'fry');
  assert.equal(growthStage(JUVENILE_AT - 0.01), 'fry');
  assert.equal(growthStage(JUVENILE_AT), 'juvenile');
  assert.equal(growthStage(ADULT_AT - 0.01), 'juvenile');
  assert.equal(growthStage(ADULT_AT), 'adult');
  assert.equal(stageLabel(ADULT_AT), 'Adult');

  assert.ok(fishScale(0) < fishScale(50));
  assert.ok(fishScale(50) < fishScale(100));
  assert.ok(fishScale(ADULT_AT) > fishScale(JUVENILE_AT));
});

test('hunger decays with time, clamps at zero and never changes growth', () => {
  const state = starter();
  const result = advanceState(state, 10 * MINUTE, T0 + 10 * MINUTE);

  assert.equal(result.state.fish[0].hunger, 73);
  assert.equal(result.state.fish[1].hunger, 83);
  assert.deepEqual(
    result.state.fish.map((fish) => fish.growth),
    state.fish.map((fish) => fish.growth),
  );
  assert.equal(result.state.savedAt, T0 + 10 * MINUTE);
  assert.equal(result.events.pearlsEarned, 0);

  const starving = makeState([makeFish({ hunger: 1, growth: 20 })]);
  const starved = advanceState(starving, 60 * MINUTE, T0 + HOUR);
  assert.equal(starved.state.fish[0].hunger, 0);
  assert.equal(starved.state.fish.length, 1);
  assert.equal(starved.state.fish[0].growth, 20);
});

test('eating restores hunger and growth, while a full fish ignores food', () => {
  const hungry = makeFish({ hunger: 50, growth: 10 });
  const eaten = consumePellet(hungry);

  assert.equal(eaten.accepted, true);
  assert.equal(eaten.fish.hunger, 50 + PELLET_HUNGER);
  assert.equal(eaten.fish.growth, 10 + PELLET_GROWTH);
  assert.equal(hungry.hunger, 50, 'input fish stays immutable');

  const nearlyFull = consumePellet(makeFish({ hunger: 99, growth: 99 }));
  assert.equal(nearlyFull.accepted, true);
  assert.equal(nearlyFull.fish.hunger, 100);
  assert.equal(nearlyFull.fish.growth, 100);

  const full = makeFish({ hunger: 100, growth: 50 });
  const ignored = consumePellet(full);
  assert.equal(ignored.accepted, false);
  assert.equal(ignored.fish, full);

  const maxGrowth = makeFish({ hunger: 30, growth: 99.5 });
  const gained = consumePellet(maxGrowth);
  assert.equal(gained.fish.growth, 100);
});

test('adult, well-fed fish produce pearls on the interval', () => {
  const adult = makeFish({ hunger: 80, growth: 80 });
  const state = makeState([adult], { pearls: 0 });

  const result = advanceState(
    state,
    PEARL_INTERVAL_MS,
    T0 + PEARL_INTERVAL_MS,
  );

  assert.equal(result.events.pearlsEarned, 1);
  assert.deepEqual(result.events.pearlEarnings, [
    { fishId: adult.id, count: 1 },
  ]);
  assert.equal(result.state.pearls, 1);
  assert.equal(result.state.fish[0].hunger, 74);
  assert.ok(result.state.fish[0].pearlProgressMs < 0.001);

  const multi = advanceState(state, 36 * MINUTE, T0 + 36 * MINUTE);
  assert.equal(multi.events.pearlsEarned, 3);
  assert.equal(multi.state.pearls, 3);
});

test('juveniles and hungry adults do not earn pearls', () => {
  const juvenile = makeFish({ hunger: 95, growth: 40 });
  const young = advanceState(
    makeState([juvenile]),
    PEARL_INTERVAL_MS,
    T0 + PEARL_INTERVAL_MS,
  );
  assert.equal(young.events.pearlsEarned, 0);
  assert.equal(young.state.fish[0].pearlProgressMs, 0);

  const hungryAdult = makeFish({ hunger: 30, growth: 80 });
  const hungry = advanceState(
    makeState([hungryAdult]),
    PEARL_INTERVAL_MS,
    T0 + PEARL_INTERVAL_MS,
  );
  assert.equal(hungry.events.pearlsEarned, 0);
  assert.equal(hungry.state.fish[0].pearlProgressMs, 0);
});

test('pearl progress pauses when hunger crosses the threshold', () => {
  const adult = makeFish({ hunger: 45, growth: 80 });
  const result = advanceState(makeState([adult]), 20 * MINUTE, T0 + 20 * MINUTE);

  assert.equal(result.state.fish[0].hunger, 35);
  assert.equal(result.events.pearlsEarned, 0);
  assert.equal(result.state.fish[0].pearlProgressMs, 0);
});

test('hungry state is derived from the threshold', () => {
  assert.equal(isHungry(makeFish({ hunger: 24.9 })), true);
  assert.equal(isHungry(makeFish({ hunger: 25 })), false);
  assert.equal(
    countHungryFish(
      makeState([
        makeFish({ id: 'fish-1', name: 'A', hunger: 10 }),
        makeFish({ id: 'fish-2', name: 'B', hunger: 40 }),
      ]),
    ),
    1,
  );
});

test('adoption costs ratchet up and a successful adoption spends pearls', () => {
  const state = starter();
  assert.equal(state.fish.length, 2);
  assert.equal(adoptionCost(state), 4);

  const result = adoptFish(state, {
    speciesId: 'angelfish',
    variant: 99,
    now: T0 + 10_000,
    random: fixedRandom([0.4]),
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;

  assert.equal(result.cost, 4);
  assert.equal(result.state.fish.length, 3);
  assert.equal(result.state.pearls, STARTING_PEARLS - 4);
  assert.equal(result.state.nextFishId, 4);
  assert.equal(result.state.onboardingHintDismissed, true);
  assert.equal(result.fish.speciesId, 'angelfish');
  assert.equal(result.fish.variant, SPECIES.angelfish.palettes.length - 1);
  assert.equal(new Set(result.state.fish.map((fish) => fish.name)).size, 3);
  assert.equal(adoptionCost(result.state), 6);
});

test('adoption is rejected when pearls are short or the tank is full', () => {
  const poor = makeState([makeFish({ hunger: 10 })], { pearls: 3 });
  const poorResult = adoptFish(poor, {
    speciesId: 'guppy',
    variant: 0,
    now: T0,
  });
  assert.equal(poorResult.ok, false);
  if (!poorResult.ok) {
    assert.equal(poorResult.reason, 'insufficient-pearls');
    assert.equal(poorResult.missingPearls, 1);
  }

  const fish = Array.from({ length: MAX_FISH }, (_, index) =>
    makeFish({
      id: `fish-${index + 1}`,
      name: `Fish ${index + 1}`,
      growth: 40,
    }),
  );
  const full = makeState(fish, {
    pearls: 999,
    nextFishId: MAX_FISH + 1,
  });
  const fullResult = adoptFish(full, {
    speciesId: 'goldfish',
    variant: 0,
    now: T0,
  });
  assert.equal(fullResult.ok, false);
  if (!fullResult.ok) {
    assert.equal(fullResult.reason, 'tank-full');
  }
  assert.equal(full.pearls, 999);
});

test('offline progression caps hunger decay and pearl income', () => {
  const adult = makeFish({ hunger: 100, growth: 80 });
  const state = makeState([adult], { pearls: 0, savedAt: T0 });

  const result = applyElapsedTime(state, T0 + 24 * HOUR);

  assert.equal(result.state.fish[0].hunger, 0);
  assert.equal(result.state.fish[0].growth, 80);
  assert.equal(result.state.fish.length, 1);
  assert.equal(result.state.pearls, OFFLINE_PEARL_CAP);
  assert.equal(result.events.pearlsEarned, OFFLINE_PEARL_CAP);
  assert.equal(result.state.savedAt, T0 + 24 * HOUR);
});

test('offline progression ignores clock skew and keeps short gaps gentle', () => {
  const state = makeState([makeFish({ hunger: 80, growth: 20 })], {
    savedAt: T0,
  });
  const backwards = applyElapsedTime(state, T0 - HOUR);
  assert.equal(backwards.state, state);
  assert.equal(backwards.events.pearlsEarned, 0);

  const short = applyElapsedTime(state, T0 + 10 * MINUTE);
  assert.equal(short.state.fish[0].hunger, 75);
  assert.equal(short.state.fish[0].growth, 20);
});

test('hint dismissal is idempotent', () => {
  const state = starter();
  const dismissed = dismissOnboardingHint(state);
  assert.equal(dismissed.onboardingHintDismissed, true);
  assert.equal(dismissOnboardingHint(dismissed), dismissed);
});

test('state validation accepts a lossless snapshot round-trip', () => {
  const state = starter();
  const roundTripped = JSON.parse(JSON.stringify(state)) as unknown;

  const result = validateAquariumState(roundTripped);
  assert.equal(result.ok, true);
  if (!result.ok) return;

  assert.deepEqual(result.state, state);
});

test('state validation rejects corrupted or unsupported data', () => {
  const base = starter();
  const cases: Array<[string, unknown]> = [
    ['not an object', null],
    ['wrong schema version', { ...base, schemaVersion: 2 }],
    ['negative pearls', { ...base, pearls: -1 }],
    ['missing onboarding flag', { ...base, onboardingHintDismissed: 'yes' }],
    [
      'unknown species',
      {
        ...base,
        fish: [{ ...base.fish[0], speciesId: 'shark' }, base.fish[1]],
      },
    ],
    [
      'out-of-range hunger',
      {
        ...base,
        fish: [{ ...base.fish[0], hunger: 101 }, base.fish[1]],
      },
    ],
    [
      'out-of-range growth',
      {
        ...base,
        fish: [{ ...base.fish[0], growth: -0.1 }, base.fish[1]],
      },
    ],
    [
      'out-of-range variant',
      {
        ...base,
        fish: [{ ...base.fish[0], variant: 99 }, base.fish[1]],
      },
    ],
    [
      'duplicate names',
      {
        ...base,
        fish: [{ ...base.fish[0] }, { ...base.fish[1], name: base.fish[0].name }],
      },
    ],
    [
      'duplicate ids',
      {
        ...base,
        fish: [{ ...base.fish[0] }, { ...base.fish[1], id: base.fish[0].id }],
      },
    ],
    [
      'id beyond nextFishId',
      {
        ...base,
        fish: [{ ...base.fish[0], id: 'fish-99' }, base.fish[1]],
      },
    ],
    [
      'invalid pearl progress',
      {
        ...base,
        fish: [
          { ...base.fish[0], pearlProgressMs: PEARL_INTERVAL_MS + 1 },
          base.fish[1],
        ],
      },
    ],
  ];

  for (const [label, value] of cases) {
    const result = validateAquariumState(value);
    assert.equal(result.ok, false, label);
  }

  const tooMany = Array.from({ length: MAX_FISH + 1 }, (_, index) =>
    makeFish({
      id: `fish-${index + 1}`,
      name: `Fish ${index + 1}`,
    }),
  );
  const tooManyResult = validateAquariumState(
    makeState(tooMany, { nextFishId: MAX_FISH + 2 }),
  );
  assert.equal(tooManyResult.ok, false);
});

test('basic numeric helpers behave predictably', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-5, 0, 10), 0);
  assert.equal(clamp(50, 0, 10), 10);
});
