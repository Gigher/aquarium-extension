export interface FrameLoopOptions {
  onFrame: (deltaSeconds: number, timestamp: number) => void;
  requestFrame: (callback: (timestamp: number) => void) => number;
  cancelFrame: (handle: number) => void;
  /** Upper bound for a single delta, so tab throttling never teleports the tank. */
  maxDeltaSeconds?: number;
}

/**
 * Small visibility-aware requestAnimationFrame driver. The loop owns at most
 * one pending frame and fully stops when the tank is hidden.
 */
export class FrameLoop {
  private readonly onFrame: (deltaSeconds: number, timestamp: number) => void;
  private readonly requestFrame: (
    callback: (timestamp: number) => void,
  ) => number;
  private readonly cancelFrame: (handle: number) => void;
  private readonly maxDeltaSeconds: number;

  private handle: number | null = null;
  private active = false;
  private lastTimestamp: number | null = null;

  constructor(options: FrameLoopOptions) {
    this.onFrame = options.onFrame;
    this.requestFrame = options.requestFrame;
    this.cancelFrame = options.cancelFrame;
    this.maxDeltaSeconds = options.maxDeltaSeconds ?? 0.1;
  }

  get running(): boolean {
    return this.active;
  }

  start(): void {
    if (this.active) {
      return;
    }
    this.active = true;
    this.lastTimestamp = null;
    this.schedule();
  }

  stop(): void {
    this.active = false;
    this.lastTimestamp = null;
    if (this.handle !== null) {
      this.cancelFrame(this.handle);
      this.handle = null;
    }
  }

  private schedule(): void {
    if (!this.active || this.handle !== null) {
      return;
    }
    this.handle = this.requestFrame(this.tick);
  }

  private readonly tick = (timestamp: number): void => {
    this.handle = null;
    if (!this.active) {
      return;
    }

    const previous = this.lastTimestamp;
    this.lastTimestamp = timestamp;
    const delta =
      previous === null
        ? 0
        : Math.min(
            this.maxDeltaSeconds,
            Math.max(0, (timestamp - previous) / 1000),
          );

    this.onFrame(delta, timestamp);
    this.schedule();
  };
}
