import {
  createStarterState,
  validateAquariumState,
  type AquariumState,
  type FishState,
} from '../src/model.ts';
import { randomFishName } from '../src/species.ts';

interface MockVSCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

interface PreviewWindow extends Window {
  __AQUA_PREVIEW__?: boolean;
  acquireVsCodeApi?: () => MockVSCodeApi;
  __aquaPreview?: {
    feed(): void;
    adopt(): void;
    reset(): void;
    snapshot(): AquariumState;
    patchHost(patch: Partial<AquariumState>): void;
    fillTank(): void;
  };
}

function seededRandom(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function createPreviewState(): AquariumState {
  const now = Date.now();
  const random = seededRandom(20261211);
  const starter = createStarterState({
    now,
    random,
    sceneSeed: 424242,
  });

  const fish: FishState[] = starter.fish.map((current, index) => ({
    ...current,
    growth: index === 0 ? 24 : 47,
    hunger: index === 0 ? 74 : 86,
  }));

  const usedNames = new Set(fish.map((current) => current.name));
  fish.push({
    id: 'fish-3',
    name: randomFishName(usedNames, random),
    speciesId: 'angelfish',
    variant: 2,
    hunger: 73,
    growth: 82,
    pearlProgressMs: 4 * 60 * 1000,
    bornAt: now - 9 * 24 * 60 * 60 * 1000,
  });

  return {
    ...starter,
    pearls: 12,
    fish,
    nextFishId: fish.length + 1,
    createdAt: now - 18 * 24 * 60 * 60 * 1000,
    savedAt: now,
  };
}

const previewWindow = window as PreviewWindow;
previewWindow.__AQUA_PREVIEW__ = true;
const params = new URLSearchParams(window.location.search);
let hostState = createPreviewState();
let webviewState: unknown;

if (params.get('hint') === '0') {
  hostState = { ...hostState, onboardingHintDismissed: true };
}

function deliver(message: unknown): void {
  window.postMessage(message, '*');
}

function resetHost(): void {
  hostState = createPreviewState();
  if (params.get('hint') === '0') {
    hostState = { ...hostState, onboardingHintDismissed: true };
  }
  deliver({ type: 'reset', state: hostState });
}

function patchHost(patch: Partial<AquariumState>): void {
  hostState = { ...hostState, ...patch, savedAt: Date.now() };
  deliver({ type: 'state', state: hostState });
}

function fillTank(): void {
  const now = Date.now();
  const random = seededRandom(424242);
  const usedNames = new Set(hostState.fish.map((fish) => fish.name));
  const speciesCycle = ['goldfish', 'guppy', 'angelfish'] as const;
  let nextId = Math.max(
    0,
    ...hostState.fish.map(
      (fish) => Number(/^fish-(\d+)$/.exec(fish.id)?.[1] ?? 0),
    ),
  ) + 1;
  const fish = [...hostState.fish];
  while (fish.length < 8) {
    const index = fish.length;
    fish.push({
      id: `fish-${nextId}`,
      name: randomFishName(usedNames, random),
      speciesId: speciesCycle[index % speciesCycle.length],
      variant: index % 3,
      hunger: 80,
      growth: 55,
      pearlProgressMs: 0,
      bornAt: now - index * 3_600_000,
    });
    usedNames.add(fish[fish.length - 1].name);
    nextId += 1;
  }
  patchHost({ fish, nextFishId: nextId, pearls: 100 });
}

previewWindow.acquireVsCodeApi = (): MockVSCodeApi => ({
  postMessage(message: unknown): void {
    if (typeof message !== 'object' || message === null) {
      return;
    }
    const record = message as Record<string, unknown>;
    switch (record.type) {
      case 'ready':
        window.setTimeout(() => {
          deliver({ type: 'init', state: hostState });
        }, 20);
        break;
      case 'sync': {
        const validation = validateAquariumState(record.state);
        if (validation.ok) {
          hostState = validation.state;
        }
        break;
      }
      case 'requestReset':
        resetHost();
        break;
      default:
        break;
    }
  },
  getState(): unknown {
    return webviewState;
  },
  setState(state: unknown): void {
    webviewState = state;
  },
});

previewWindow.__aquaPreview = {
  feed(): void {
    deliver({ type: 'feed' });
  },
  adopt(): void {
    deliver({ type: 'openAdopt' });
  },
  reset(): void {
    resetHost();
  },
  snapshot(): AquariumState {
    return hostState;
  },
  patchHost(patch: Partial<AquariumState>): void {
    patchHost(patch);
  },
  fillTank(): void {
    fillTank();
  },
};

const auto = params.get('auto');
if (auto) {
  window.setTimeout(() => {
    if (auto === 'feed') {
      previewWindow.__aquaPreview?.feed();
    } else if (auto === 'adopt') {
      previewWindow.__aquaPreview?.adopt();
    } else if (auto === 'reset') {
      previewWindow.__aquaPreview?.reset();
    }
  }, 1500);
}
