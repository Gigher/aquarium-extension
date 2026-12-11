import {
  isSpeciesId,
  randomFishName,
  SPECIES,
  type SpeciesId,
} from './species.ts';

export const SCHEMA_VERSION = 1;

export const MAX_FISH = 8;
export const STARTER_FISH_COUNT = 2;
export const STARTING_PEARLS = 6;

export const HUNGER_MAX = 100;
export const HUNGER_DECAY_PER_MINUTE = 0.5;
export const HUNGRY_THRESHOLD = 25;

export const PELLET_HUNGER = 8;
export const PELLET_GROWTH = 1.8;
export const GROWTH_MAX = 100;
export const JUVENILE_AT = 33;
export const ADULT_AT = 66;

export const PEARL_HUNGER_THRESHOLD = 40;
export const PEARL_INTERVAL_MS = 12 * 60 * 1000;
export const OFFLINE_HUNGER_CAP_MS = 8 * 60 * 60 * 1000;
export const OFFLINE_PEARL_CAP = 6;

export const ADOPTION_BASE_COST = 4;
export const ADOPTION_COST_STEP = 2;

export type GrowthStage = 'fry' | 'juvenile' | 'adult';

export interface FishState {
  id: string;
  name: string;
  speciesId: SpeciesId;
  variant: number;
  hunger: number;
  growth: number;
  pearlProgressMs: number;
  bornAt: number;
}

export interface AquariumState {
  schemaVersion: number;
  sceneSeed: number;
  pearls: number;
  fish: FishState[];
  onboardingHintDismissed: boolean;
  createdAt: number;
  savedAt: number;
  nextFishId: number;
}

export interface StarterOptions {
  now: number;
  random?: () => number;
  sceneSeed?: number;
}

export interface AdvanceOptions {
  offline?: boolean;
}

export interface PearlEarning {
  fishId: string;
  count: number;
}

export interface AdvanceEvents {
  pearlsEarned: number;
  pearlEarnings: PearlEarning[];
}

export interface AdvanceResult {
  state: AquariumState;
  events: AdvanceEvents;
}

export interface PelletResult {
  fish: FishState;
  accepted: boolean;
}

export interface AdoptOptions {
  speciesId: SpeciesId;
  variant: number;
  now: number;
  random?: () => number;
}

export interface AdoptionFailure {
  ok: false;
  reason: 'tank-full' | 'insufficient-pearls';
  cost: number;
  missingPearls: number;
}

export interface AdoptionSuccess {
  ok: true;
  state: AquariumState;
  fish: FishState;
  cost: number;
}

export type AdoptionResult = AdoptionSuccess | AdoptionFailure;

export interface ValidationFailure {
  ok: false;
  reason: string;
}

export interface ValidationSuccess {
  ok: true;
  state: AquariumState;
}

export type ValidationResult = ValidationSuccess | ValidationFailure;

export const STAGE_LABELS: Record<GrowthStage, string> = {
  fry: 'Fry',
  juvenile: 'Juvenile',
  adult: 'Adult',
};

const STARTER_SPECIES: Array<{
  speciesId: SpeciesId;
  growth: number;
  hunger: number;
  ageMs: number;
}> = [
  {
    speciesId: 'goldfish',
    growth: 18,
    hunger: 78,
    ageMs: 2 * 24 * 60 * 60 * 1000,
  },
  {
    speciesId: 'guppy',
    growth: 40,
    hunger: 88,
    ageMs: 5 * 24 * 60 * 60 * 1000,
  },
];

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function createStarterState(options: StarterOptions): AquariumState {
  const random = options.random ?? Math.random;
  const now = options.now;
  const sceneSeed =
    options.sceneSeed ??
    Math.max(1, Math.floor(random() * 0xffffffff) >>> 0);

  const usedNames = new Set<string>();
  const fish: FishState[] = STARTER_SPECIES.map((starter, index) => {
    const species = SPECIES[starter.speciesId];
    const variant = Math.floor(
      clamp(random(), 0, 0.999999) * species.palettes.length,
    );
    const name = randomFishName(usedNames, random);
    usedNames.add(name);
    return {
      id: `fish-${index + 1}`,
      name,
      speciesId: starter.speciesId,
      variant,
      hunger: starter.hunger,
      growth: starter.growth,
      pearlProgressMs: 0,
      bornAt: Math.max(0, now - starter.ageMs),
    };
  });

  return {
    schemaVersion: SCHEMA_VERSION,
    sceneSeed,
    pearls: STARTING_PEARLS,
    fish,
    onboardingHintDismissed: false,
    createdAt: now,
    savedAt: now,
    nextFishId: fish.length + 1,
  };
}

export function growthStage(growth: number): GrowthStage {
  if (growth >= ADULT_AT) {
    return 'adult';
  }
  if (growth >= JUVENILE_AT) {
    return 'juvenile';
  }
  return 'fry';
}

export function stageLabel(growth: number): string {
  return STAGE_LABELS[growthStage(growth)];
}

export function fishScale(growth: number): number {
  return 0.78 + (clamp(growth, 0, GROWTH_MAX) / GROWTH_MAX) * 0.5;
}

export function isHungry(fish: FishState): boolean {
  return fish.hunger < HUNGRY_THRESHOLD;
}

export function isFishFull(fish: FishState): boolean {
  return fish.hunger >= HUNGER_MAX;
}

export function countHungryFish(state: AquariumState): number {
  return state.fish.filter(isHungry).length;
}

export function getFishById(
  state: AquariumState,
  fishId: string,
): FishState | undefined {
  return state.fish.find((fish) => fish.id === fishId);
}

export function consumePellet(fish: FishState): PelletResult {
  if (fish.hunger >= HUNGER_MAX) {
    return { fish, accepted: false };
  }

  return {
    fish: {
      ...fish,
      hunger: clamp(fish.hunger + PELLET_HUNGER, 0, HUNGER_MAX),
      growth: clamp(fish.growth + PELLET_GROWTH, 0, GROWTH_MAX),
    },
    accepted: true,
  };
}

export function adoptionCost(state: AquariumState): number {
  const extraFish = Math.max(0, state.fish.length - STARTER_FISH_COUNT);
  return ADOPTION_BASE_COST + ADOPTION_COST_STEP * extraFish;
}

export function adoptFish(
  state: AquariumState,
  options: AdoptOptions,
): AdoptionResult {
  const cost = adoptionCost(state);

  if (state.fish.length >= MAX_FISH) {
    return {
      ok: false,
      reason: 'tank-full',
      cost,
      missingPearls: 0,
    };
  }

  if (state.pearls < cost) {
    return {
      ok: false,
      reason: 'insufficient-pearls',
      cost,
      missingPearls: cost - state.pearls,
    };
  }

  const species = SPECIES[options.speciesId];
  const variant = Math.trunc(
    Number.isFinite(options.variant) ? options.variant : 0,
  );
  const safeVariant = clamp(variant, 0, species.palettes.length - 1);
  const random = options.random ?? Math.random;
  const usedNames = new Set(state.fish.map((fish) => fish.name));
  const name = randomFishName(usedNames, random);

  const fish: FishState = {
    id: `fish-${state.nextFishId}`,
    name,
    speciesId: options.speciesId,
    variant: safeVariant,
    hunger: 82,
    growth: 0,
    pearlProgressMs: 0,
    bornAt: options.now,
  };

  return {
    ok: true,
    cost,
    fish,
    state: {
      ...state,
      pearls: state.pearls - cost,
      fish: [...state.fish, fish],
      onboardingHintDismissed: true,
      savedAt: Math.max(state.savedAt, options.now),
      nextFishId: state.nextFishId + 1,
    },
  };
}

function emptyEvents(): AdvanceEvents {
  return { pearlsEarned: 0, pearlEarnings: [] };
}

function eligiblePearlTimeMs(hungerAtStart: number, elapsedMs: number): number {
  if (hungerAtStart <= PEARL_HUNGER_THRESHOLD || elapsedMs <= 0) {
    return 0;
  }

  const decayPerMs = HUNGER_DECAY_PER_MINUTE / 60000;
  const timeUntilThreshold =
    (hungerAtStart - PEARL_HUNGER_THRESHOLD) / decayPerMs;

  return Math.min(elapsedMs, Math.max(0, timeUntilThreshold));
}

export function advanceState(
  state: AquariumState,
  elapsedMs: number,
  now: number,
  options: AdvanceOptions = {},
): AdvanceResult {
  const safeNow = Number.isFinite(now) ? Math.max(0, now) : state.savedAt;
  const safeElapsed = Number.isFinite(elapsedMs)
    ? Math.max(0, elapsedMs)
    : 0;

  if (safeElapsed === 0) {
    return {
      state: {
        ...state,
        savedAt: Math.max(state.savedAt, safeNow),
      },
      events: emptyEvents(),
    };
  }

  const hungerDecay = (safeElapsed / 60000) * HUNGER_DECAY_PER_MINUTE;
  const earnings: PearlEarning[] = [];

  const fish = state.fish.map((current) => {
    const hunger = clamp(current.hunger - hungerDecay, 0, HUNGER_MAX);
    let pearlProgressMs = current.pearlProgressMs;
    let pearls = 0;

    if (growthStage(current.growth) === 'adult') {
      pearlProgressMs += eligiblePearlTimeMs(current.hunger, safeElapsed);
      pearls = Math.floor(pearlProgressMs / PEARL_INTERVAL_MS);
      if (pearls > 0) {
        pearlProgressMs -= pearls * PEARL_INTERVAL_MS;
        earnings.push({ fishId: current.id, count: pearls });
      }
      if (hunger < PEARL_HUNGER_THRESHOLD) {
        pearlProgressMs = 0;
      }
    } else {
      pearlProgressMs = 0;
    }

    return {
      ...current,
      hunger,
      pearlProgressMs,
    };
  });

  let actualEarnings = earnings;
  if (options.offline) {
    let remaining = OFFLINE_PEARL_CAP;
    actualEarnings = [];
    for (const earning of earnings) {
      const count = Math.min(earning.count, remaining);
      if (count > 0) {
        actualEarnings.push({ fishId: earning.fishId, count });
        remaining -= count;
      }
      if (remaining === 0) {
        break;
      }
    }
  }

  const pearlsEarned = actualEarnings.reduce(
    (total, earning) => total + earning.count,
    0,
  );

  return {
    state: {
      ...state,
      fish,
      pearls: state.pearls + pearlsEarned,
      savedAt: Math.max(state.savedAt, safeNow),
    },
    events: {
      pearlsEarned,
      pearlEarnings: actualEarnings,
    },
  };
}

export function applyElapsedTime(
  state: AquariumState,
  now: number,
): AdvanceResult {
  if (!Number.isFinite(now) || now <= state.savedAt) {
    return { state, events: emptyEvents() };
  }

  const elapsed = Math.min(now - state.savedAt, OFFLINE_HUNGER_CAP_MS);
  return advanceState(state, elapsed, now, { offline: true });
}

export function dismissOnboardingHint(state: AquariumState): AquariumState {
  if (state.onboardingHintDismissed) {
    return state;
  }
  return { ...state, onboardingHintDismissed: true };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(
  value: unknown,
  path: string,
): number | ValidationFailure {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fail(`${path} must be a finite number`);
  }
  return value;
}

function fail(reason: string): ValidationFailure {
  return { ok: false, reason };
}

export function validateAquariumState(value: unknown): ValidationResult {
  if (!isRecord(value)) {
    return fail('state must be an object');
  }

  if (value.schemaVersion !== SCHEMA_VERSION) {
    return fail(`unsupported schemaVersion: ${String(value.schemaVersion)}`);
  }

  if (!Number.isInteger(value.sceneSeed) || (value.sceneSeed as number) < 0) {
    return fail('sceneSeed must be a non-negative integer');
  }

  if (!Number.isInteger(value.pearls) || (value.pearls as number) < 0) {
    return fail('pearls must be a non-negative integer');
  }

  if (typeof value.onboardingHintDismissed !== 'boolean') {
    return fail('onboardingHintDismissed must be a boolean');
  }

  if (!Number.isInteger(value.nextFishId) || (value.nextFishId as number) < 1) {
    return fail('nextFishId must be a positive integer');
  }

  const createdAt = finiteNumber(value.createdAt, 'createdAt');
  if (typeof createdAt !== 'number') {
    return createdAt;
  }
  if (createdAt < 0) {
    return fail('createdAt must be non-negative');
  }

  const savedAt = finiteNumber(value.savedAt, 'savedAt');
  if (typeof savedAt !== 'number') {
    return savedAt;
  }
  if (savedAt < 0) {
    return fail('savedAt must be non-negative');
  }

  if (!Array.isArray(value.fish) || value.fish.length === 0) {
    return fail('fish must be a non-empty array');
  }
  if (value.fish.length > MAX_FISH) {
    return fail(`fish cannot exceed ${MAX_FISH}`);
  }

  const nextFishId = value.nextFishId as number;
  const usedIds = new Set<string>();
  const usedNames = new Set<string>();
  const fish: FishState[] = [];

  for (const [index, candidate] of value.fish.entries()) {
    const path = `fish[${index}]`;
    if (!isRecord(candidate)) {
      return fail(`${path} must be an object`);
    }

    if (typeof candidate.id !== 'string') {
      return fail(`${path}.id must be a string`);
    }
    const idMatch = /^fish-(\d+)$/.exec(candidate.id);
    if (!idMatch) {
      return fail(`${path}.id must match fish-<number>`);
    }
    const numericId = Number(idMatch[1]);
    if (!Number.isSafeInteger(numericId) || numericId < 1) {
      return fail(`${path}.id must use a positive number`);
    }
    if (numericId >= nextFishId) {
      return fail(`${path}.id must be lower than nextFishId`);
    }
    if (usedIds.has(candidate.id)) {
      return fail(`${path}.id is duplicated`);
    }
    usedIds.add(candidate.id);

    if (typeof candidate.name !== 'string') {
      return fail(`${path}.name must be a string`);
    }
    const name = candidate.name.trim();
    if (name.length === 0 || name.length > 40) {
      return fail(`${path}.name must be 1-40 characters`);
    }
    const normalizedName = name.toLowerCase();
    if (usedNames.has(normalizedName)) {
      return fail(`${path}.name is duplicated`);
    }
    usedNames.add(normalizedName);

    if (!isSpeciesId(candidate.speciesId)) {
      return fail(`${path}.speciesId is unknown`);
    }
    const species = SPECIES[candidate.speciesId];

    if (
      !Number.isInteger(candidate.variant) ||
      (candidate.variant as number) < 0 ||
      (candidate.variant as number) >= species.palettes.length
    ) {
      return fail(`${path}.variant is out of range`);
    }

    const hunger = finiteNumber(candidate.hunger, `${path}.hunger`);
    if (typeof hunger !== 'number') {
      return hunger;
    }
    if (hunger < 0 || hunger > HUNGER_MAX) {
      return fail(`${path}.hunger must be between 0 and ${HUNGER_MAX}`);
    }

    const growth = finiteNumber(candidate.growth, `${path}.growth`);
    if (typeof growth !== 'number') {
      return growth;
    }
    if (growth < 0 || growth > GROWTH_MAX) {
      return fail(`${path}.growth must be between 0 and ${GROWTH_MAX}`);
    }

    const pearlProgressMs = finiteNumber(
      candidate.pearlProgressMs,
      `${path}.pearlProgressMs`,
    );
    if (typeof pearlProgressMs !== 'number') {
      return pearlProgressMs;
    }
    if (
      pearlProgressMs < 0 ||
      pearlProgressMs > PEARL_INTERVAL_MS
    ) {
      return fail(
        `${path}.pearlProgressMs must be between 0 and ${PEARL_INTERVAL_MS}`,
      );
    }

    const bornAt = finiteNumber(candidate.bornAt, `${path}.bornAt`);
    if (typeof bornAt !== 'number') {
      return bornAt;
    }
    if (bornAt < 0) {
      return fail(`${path}.bornAt must be non-negative`);
    }

    fish.push({
      id: candidate.id,
      name,
      speciesId: candidate.speciesId,
      variant: candidate.variant as number,
      hunger,
      growth,
      pearlProgressMs,
      bornAt,
    });
  }

  return {
    ok: true,
    state: {
      schemaVersion: SCHEMA_VERSION,
      sceneSeed: value.sceneSeed as number,
      pearls: value.pearls as number,
      fish,
      onboardingHintDismissed: value.onboardingHintDismissed,
      createdAt,
      savedAt,
      nextFishId,
    },
  };
}
