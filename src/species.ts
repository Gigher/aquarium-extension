export const SPECIES_IDS = ['goldfish', 'guppy', 'angelfish'] as const;

export type SpeciesId = (typeof SPECIES_IDS)[number];

export interface FishPalette {
  name: string;
  body: string;
  shade: string;
  belly: string;
  fin: string;
  finLight: string;
  accent: string;
}

export interface SpeciesDefinition {
  id: SpeciesId;
  name: string;
  tagline: string;
  temperament: string;
  speed: number;
  baseScale: number;
  palettes: readonly FishPalette[];
}

export const SPECIES: Record<SpeciesId, SpeciesDefinition> = {
  goldfish: {
    id: 'goldfish',
    name: 'Goldfish',
    tagline: 'Round, mellow, and always first to the food.',
    temperament: 'Mellow',
    speed: 0.95,
    baseScale: 1.06,
    palettes: [
      {
        name: 'Ember',
        body: '#f28c28',
        shade: '#c96416',
        belly: '#ffd27a',
        fin: '#ff9f43',
        finLight: '#ffd28a',
        accent: '#fff3c4',
      },
      {
        name: 'Pearl',
        body: '#f3eee2',
        shade: '#cfc4ae',
        belly: '#fffaf0',
        fin: '#f2b7c2',
        finLight: '#ffe2e8',
        accent: '#e2a84b',
      },
      {
        name: 'Ink',
        body: '#454b4f',
        shade: '#23282b',
        belly: '#e0cb9f',
        fin: '#788189',
        finLight: '#d3dce1',
        accent: '#f4b942',
      },
    ],
  },
  guppy: {
    id: 'guppy',
    name: 'Guppy',
    tagline: 'A quick little spark with a flowing tail.',
    temperament: 'Zoomy',
    speed: 1.38,
    baseScale: 0.82,
    palettes: [
      {
        name: 'Lagoon',
        body: '#5ac8c8',
        shade: '#2f8f9e',
        belly: '#c2f3e8',
        fin: '#3f7bd9',
        finLight: '#9ad7ff',
        accent: '#ffe66d',
      },
      {
        name: 'Orchid',
        body: '#b48cf2',
        shade: '#7b5cc4',
        belly: '#f0ddff',
        fin: '#ff6fb5',
        finLight: '#ffc1dd',
        accent: '#ffe066',
      },
      {
        name: 'Lime',
        body: '#9bd94a',
        shade: '#5f9e2e',
        belly: '#e7ffb0',
        fin: '#2bbf9f',
        finLight: '#a8ffdf',
        accent: '#ff9f43',
      },
    ],
  },
  angelfish: {
    id: 'angelfish',
    name: 'Angelfish',
    tagline: 'Glides calmly with tall fins and zero rush.',
    temperament: 'Dreamer',
    speed: 0.78,
    baseScale: 1.1,
    palettes: [
      {
        name: 'Silver',
        body: '#cfd8dd',
        shade: '#8fa3ad',
        belly: '#f3f7f8',
        fin: '#b9c7ce',
        finLight: '#e9f1f4',
        accent: '#2f3b42',
      },
      {
        name: 'Sunset',
        body: '#ffaa64',
        shade: '#d9773f',
        belly: '#ffe0b3',
        fin: '#f78fb3',
        finLight: '#ffd0dd',
        accent: '#7a3e65',
      },
      {
        name: 'Midnight',
        body: '#4f6ca8',
        shade: '#2f416e',
        belly: '#a9c5ff',
        fin: '#7a5cc4',
        finLight: '#c9b8ff',
        accent: '#ffd166',
      },
    ],
  },
};

export const SPECIES_LIST: readonly SpeciesDefinition[] = SPECIES_IDS.map(
  (id) => SPECIES[id],
);

const FISH_NAMES = [
  'Mochi',
  'Pixel',
  'Nori',
  'Bubbles',
  'Sushi',
  'Wasabi',
  'Echo',
  'Mango',
  'Sprout',
  'Boba',
  'Soba',
  'Kelp',
  'Finn',
  'Coral',
  'Tango',
  'Ziggy',
  'Puddle',
  'Glimmer',
  'Tofu',
  'Peaches',
  'Misty',
  'Dory',
  'Barnaby',
  'Marlin',
  'Pearl',
  'Skipper',
  'Waffles',
  'Plum',
  'Squirt',
  'Nemo',
  'Olive',
  'Pico',
  'Bento',
  'Kiwi',
] as const;

export function isSpeciesId(value: unknown): value is SpeciesId {
  return (
    typeof value === 'string' &&
    (SPECIES_IDS as readonly string[]).includes(value)
  );
}

export function randomFishName(
  usedNames: ReadonlySet<string>,
  random: () => number,
): string {
  const normalizedUsed = new Set(
    [...usedNames].map((name) => name.trim().toLowerCase()),
  );
  const available = FISH_NAMES.filter(
    (name) => !normalizedUsed.has(name.toLowerCase()),
  );

  if (available.length > 0) {
    const index = Math.min(
      available.length - 1,
      Math.floor(random() * available.length),
    );
    return available[index] ?? available[0];
  }

  let suffix = 1;
  while (normalizedUsed.has(`fishling ${suffix}`)) {
    suffix += 1;
  }
  return `Fishling ${suffix}`;
}
