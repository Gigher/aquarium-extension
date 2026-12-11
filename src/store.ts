import {
  applyElapsedTime,
  createStarterState,
  validateAquariumState,
  type AquariumState,
} from './model.ts';

export interface MementoLike {
  get<T>(key: string, defaultValue?: T): T | undefined;
  update(key: string, value: unknown): PromiseLike<void>;
}

export interface StoreScheduler {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface AquariumStoreOptions {
  memento: MementoLike;
  key?: string;
  random?: () => number;
  sceneSeed?: number;
  log?: (message: string) => void;
  debounceMs?: number;
  minSaveIntervalMs?: number;
  scheduler?: StoreScheduler;
}

export const STORAGE_KEY = 'aquarium.state.v1';

const defaultScheduler: StoreScheduler = {
  now: () => Date.now(),
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class AquariumStore {
  private readonly memento: MementoLike;
  private readonly key: string;
  private readonly random: () => number;
  private readonly sceneSeed: number | undefined;
  private readonly log: (message: string) => void;
  private readonly debounceMs: number;
  private readonly minSaveIntervalMs: number;
  private readonly scheduler: StoreScheduler;

  private state: AquariumState;
  private timer: unknown | null = null;
  private lastSaveAt = Number.NEGATIVE_INFINITY;
  private saveChain: Promise<void> = Promise.resolve();
  private disposed = false;

  constructor(options: AquariumStoreOptions) {
    this.memento = options.memento;
    this.key = options.key ?? STORAGE_KEY;
    this.random = options.random ?? Math.random;
    this.sceneSeed = options.sceneSeed;
    this.log = options.log ?? (() => {});
    this.debounceMs = options.debounceMs ?? 1500;
    this.minSaveIntervalMs = options.minSaveIntervalMs ?? 10_000;
    this.scheduler = options.scheduler ?? defaultScheduler;

    this.state = this.loadInitialState();
    this.scheduleSave();
  }

  getState(): AquariumState {
    return this.state;
  }

  recordState(value: unknown): boolean {
    const result = validateAquariumState(value);
    if (!result.ok) {
      this.log(`Ignored invalid aquarium snapshot: ${result.reason}`);
      return false;
    }

    if (result.state.savedAt < this.state.savedAt) {
      this.log('Ignored an older aquarium snapshot.');
      return false;
    }

    this.state = result.state;
    this.scheduleSave();
    return true;
  }

  reset(now = this.scheduler.now()): AquariumState {
    this.state = createStarterState({
      now,
      random: this.random,
      sceneSeed: this.sceneSeed,
    });
    void this.flush();
    return this.state;
  }

  flush(): Promise<void> {
    if (this.timer !== null) {
      this.scheduler.clearTimeout(this.timer);
      this.timer = null;
    }
    return this.enqueueSave();
  }

  whenIdle(): Promise<void> {
    return this.saveChain;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    if (this.timer !== null) {
      this.scheduler.clearTimeout(this.timer);
      this.timer = null;
    }
    void this.enqueueSave();
    this.disposed = true;
  }

  private now(): number {
    return this.scheduler.now();
  }

  private loadInitialState(): AquariumState {
    let raw: unknown;
    try {
      raw = this.memento.get<unknown>(this.key);
    } catch (error) {
      this.log(`Could not read the saved aquarium: ${errorMessage(error)}`);
      return this.createFreshState();
    }

    if (raw === undefined) {
      return this.createFreshState();
    }

    const validation = validateAquariumState(raw);
    if (!validation.ok) {
      this.log(`Saved aquarium ignored: ${validation.reason}`);
      return this.createFreshState();
    }

    return applyElapsedTime(validation.state, this.now()).state;
  }

  private createFreshState(): AquariumState {
    return createStarterState({
      now: this.now(),
      random: this.random,
      sceneSeed: this.sceneSeed,
    });
  }

  private scheduleSave(delayMs = this.debounceMs): void {
    if (this.disposed || this.timer !== null) {
      return;
    }

    this.timer = this.scheduler.setTimeout(() => {
      this.timer = null;
      const elapsed = this.now() - this.lastSaveAt;
      const remaining = this.minSaveIntervalMs - elapsed;
      if (remaining > 0) {
        this.scheduleSave(remaining);
        return;
      }
      void this.enqueueSave();
    }, Math.max(0, delayMs));
  }

  private enqueueSave(): Promise<void> {
    if (this.disposed) {
      return this.saveChain;
    }

    const snapshot = this.state;
    this.lastSaveAt = this.now();
    this.saveChain = this.saveChain
      .catch(() => {
        // A failed write should not poison all future writes.
      })
      .then(async () => {
        try {
          await this.memento.update(this.key, snapshot);
        } catch (error) {
          this.log(
            `Could not save the aquarium: ${errorMessage(error)}`,
          );
        }
      });

    return this.saveChain;
  }
}
