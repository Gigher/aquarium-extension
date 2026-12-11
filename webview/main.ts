import './style.css';

import {
  HUNGER_MAX,
  HUNGRY_THRESHOLD,
  MAX_FISH,
  PEARL_HUNGER_THRESHOLD,
  PEARL_INTERVAL_MS,
  adoptionCost,
  clamp,
  growthStage,
  stageLabel,
  validateAquariumState,
  type AquariumState,
  type FishState,
} from '../src/model.ts';
import {
  SPECIES,
  SPECIES_LIST,
  type SpeciesId,
} from '../src/species.ts';
import { FrameLoop } from './frameLoop.ts';
import { SceneRenderer, fishDrawMetrics } from './renderer.ts';
import { AquariumSimulation } from './simulation.ts';
import { getFishSprite } from './sprites.ts';

interface VSCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VSCodeApi;

interface PreviewWindow extends Window {
  __AQUA_PREVIEW__?: boolean;
  __aquaDiagnostics?: {
    readonly frameCount: number;
    readonly running: boolean;
    readonly width: number;
    readonly height: number;
    readonly simulationGeneration: number;
    readonly foodCount: number;
    readonly selectedFishId: string | null;
    snapshot(): AquariumState | null;
    selectFish(fishId: string): boolean;
    fishPositions(): Array<{ id: string; x: number; y: number }>;
  };
}

interface SpeciesRow {
  speciesId: SpeciesId;
  row: HTMLElement;
  main: HTMLButtonElement;
  preview: HTMLCanvasElement;
  swatches: HTMLButtonElement[];
}

interface MeterView {
  row: HTMLElement;
  meter: HTMLElement;
  fill: HTMLElement;
  value: HTMLElement;
}

interface Layout {
  canvas: HTMLCanvasElement;
  boot: HTMLElement;
  pearlPill: HTMLElement;
  pearlsValue: HTMLElement;
  fishPill: HTMLElement;
  fishValue: HTMLElement;
  feedButton: HTMLButtonElement;
  adoptButton: HTMLButtonElement;
  adoptCost: HTMLElement;
  hint: HTMLElement;
  toastLayer: HTMLElement;
  details: HTMLElement;
  detailsName: HTMLElement;
  detailsSubtitle: HTMLElement;
  detailsStage: HTMLElement;
  detailsPearl: HTMLElement;
  detailsClose: HTMLButtonElement;
  hunger: MeterView;
  growth: MeterView;
  modal: HTMLElement;
  modalClose: HTMLButtonElement;
  modalCost: HTMLElement;
  modalBalance: HTMLElement;
  modalReason: HTMLElement;
  modalConfirm: HTMLButtonElement;
  modalCancel: HTMLButtonElement;
  speciesRows: SpeciesRow[];
  liveRegion: HTMLElement;
}

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function buildMeter(kind: 'hunger' | 'growth', label: string): MeterView {
  const row = make('div', 'meter-row');
  const labelRow = make('div', 'meter-label');
  const title = make('span', 'meter-title', label);
  const value = make('span', 'meter-value', '0%');
  labelRow.append(title, value);

  const meter = make('div', 'meter');
  meter.setAttribute('role', 'progressbar');
  meter.setAttribute('aria-label', label);
  meter.setAttribute('aria-valuemin', '0');
  meter.setAttribute('aria-valuemax', '100');
  meter.setAttribute('aria-valuenow', '0');

  const fill = make('div', `meter-fill meter-${kind}`);
  meter.append(fill);
  row.append(labelRow, meter);
  return { row, meter, fill, value };
}

class AquariumApp {
  private readonly root: HTMLElement;
  private readonly vscode: VSCodeApi;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly layout: Layout;
  private readonly loop: FrameLoop;
  private readonly renderer = new SceneRenderer();
  private readonly motionQuery: MediaQueryList;
  private readonly variants: Record<SpeciesId, number> = {
    goldfish: 0,
    guppy: 0,
    angelfish: 0,
  };

  private simulation: AquariumSimulation | null = null;
  private state: AquariumState | null = null;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private reducedMotion = false;
  private selectedFishId: string | null = null;
  private modalOpen = false;
  private activeSpecies: SpeciesId = 'goldfish';
  private previousFocus: HTMLElement | null = null;
  private detailsPreviousFocus: HTMLElement | null = null;
  private lastSyncAt = 0;
  private syncRequested = false;
  private lastDetailsUpdate = 0;
  private frameCount = 0;
  private simulationGeneration = 0;
  private resizeObserver: ResizeObserver | null = null;
  private pearlPulseTimer: number | null = null;

  constructor() {
    const root = document.getElementById('app');
    if (!root) {
      throw new Error('Aqua Dev could not find the app root.');
    }

    this.root = root;
    this.vscode = acquireVsCodeApi();
    this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reducedMotion = this.motionQuery.matches;

    this.layout = this.buildLayout();
    const context = this.layout.canvas.getContext('2d');
    if (!context) {
      throw new Error('Aqua Dev could not create a 2D canvas context.');
    }
    this.canvas = this.layout.canvas;
    this.ctx = context;

    this.loop = new FrameLoop({
      onFrame: (delta, timestamp) => this.onFrame(delta, timestamp),
      requestFrame: (callback) => window.requestAnimationFrame(callback),
      cancelFrame: (handle) => window.cancelAnimationFrame(handle),
      maxDeltaSeconds: 0.1,
    });

    this.root.classList.add('is-booting');
    this.bindEvents();
    this.resize();
    this.observeResize();
    this.applyMotionPreference(this.reducedMotion);
    this.exposePreviewDiagnostics();
    this.vscode.postMessage({ type: 'ready' });
  }

  private buildLayout(): Layout {
    this.root.textContent = '';

    const canvas = make('canvas', 'tank-canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.tabIndex = -1;

    const boot = make('p', 'boot', 'Filling the tank…');
    boot.setAttribute('role', 'status');

    const pearlPill = make('div', 'pill pearl-pill');
    pearlPill.setAttribute('role', 'img');
    pearlPill.setAttribute('aria-label', '0 pearls');
    const pearlDot = make('span', 'pill-dot pearl-dot');
    pearlDot.setAttribute('aria-hidden', 'true');
    const pearlsValue = make('span', 'pill-value', '0');
    pearlPill.append(pearlDot, pearlsValue);

    const fishPill = make('div', 'pill fish-pill');
    fishPill.setAttribute('role', 'img');
    fishPill.setAttribute('aria-label', '0 of 8 fish');
    const fishDot = make('span', 'pill-dot fish-dot');
    fishDot.setAttribute('aria-hidden', 'true');
    const fishValue = make('span', 'pill-value', '0/8');
    fishPill.append(fishDot, fishValue);

    const stats = make('div', 'stats');
    stats.append(pearlPill, fishPill);

    const brand = make('div', 'brand', 'Aqua Dev');
    brand.setAttribute('aria-hidden', 'true');

    const topHud = make('header', 'hud hud-top');
    topHud.append(brand, stats);

    const feedButton = make('button', 'action action-feed');
    feedButton.type = 'button';
    feedButton.setAttribute('aria-label', 'Feed the fish');
    const feedLabel = make('span', 'action-label', 'Feed');
    feedButton.append(feedLabel);

    const adoptButton = make('button', 'action action-adopt');
    adoptButton.type = 'button';
    adoptButton.setAttribute('aria-label', 'Adopt a fish for 4 pearls');
    const adoptLabel = make('span', 'action-label', 'Adopt');
    const adoptCost = make('span', 'cost-value', '4');
    const costChip = make('span', 'cost-chip');
    const costDot = make('span', 'cost-dot');
    costDot.setAttribute('aria-hidden', 'true');
    costChip.append(costDot, adoptCost);
    adoptButton.append(adoptLabel, costChip);

    const bottomHud = make('footer', 'hud hud-bottom');
    bottomHud.append(feedButton, adoptButton);

    const hint = make('div', 'hint');
    hint.append(
      make('span', 'hint-title', 'Click the water to feed your fish'),
      make('span', 'hint-sub', 'Or use the Feed button'),
    );

    const toastLayer = make('div', 'toasts');
    toastLayer.setAttribute('aria-hidden', 'true');

    const details = make('section', 'fish-card');
    details.hidden = true;
    details.tabIndex = -1;
    details.setAttribute('role', 'dialog');
    details.setAttribute('aria-modal', 'false');
    details.setAttribute('aria-label', 'Fish details');

    const detailsHeader = make('div', 'fish-card-header');
    const detailsTitleWrap = make('div', 'fish-card-title');
    const detailsName = make('h2', 'fish-card-name', 'Fish');
    const detailsSubtitle = make('p', 'fish-card-subtitle', '');
    detailsTitleWrap.append(detailsName, detailsSubtitle);
    const detailsClose = make('button', 'icon-button', '×');
    detailsClose.type = 'button';
    detailsClose.setAttribute('aria-label', 'Close fish details');
    detailsHeader.append(detailsTitleWrap, detailsClose);

    const detailsBadges = make('div', 'fish-badges');
    const detailsStage = make('span', 'badge', 'Fry');
    detailsBadges.append(detailsStage);

    const hunger = buildMeter('hunger', 'Hunger');
    const growth = buildMeter('growth', 'Growth');
    const detailsPearl = make('p', 'details-pearl', '');

    details.append(
      detailsHeader,
      detailsBadges,
      hunger.row,
      growth.row,
      detailsPearl,
    );

    const modal = make('div', 'modal-backdrop');
    modal.hidden = true;

    const modalCard = make('section', 'adopt-modal');
    modalCard.setAttribute('role', 'dialog');
    modalCard.setAttribute('aria-modal', 'true');
    modalCard.setAttribute('aria-labelledby', 'adopt-title');

    const modalHeader = make('header', 'adopt-header');
    const modalTitleWrap = make('div', 'adopt-title-wrap');
    const modalTitle = make('h2', 'adopt-title', 'Adopt a fish');
    modalTitle.id = 'adopt-title';
    const modalSub = make(
      'p',
      'adopt-sub',
      'Pick a companion and a palette for your tank.',
    );
    modalTitleWrap.append(modalTitle, modalSub);
    const modalClose = make('button', 'icon-button', '×');
    modalClose.type = 'button';
    modalClose.setAttribute('aria-label', 'Close adoption dialog');
    modalHeader.append(modalTitleWrap, modalClose);

    const speciesRows: SpeciesRow[] = [];
    const speciesList = make('div', 'species-list');
    for (const species of SPECIES_LIST) {
      const row = make('article', 'species-row');
      const main = make('button', 'species-main');
      main.type = 'button';
      const preview = make('canvas', 'species-preview');
      preview.setAttribute('aria-hidden', 'true');
      const copy = make('div', 'species-copy');
      const name = make('h3', 'species-name', species.name);
      const tagline = make('p', 'species-tagline', species.tagline);
      const temper = make('span', 'species-temper', species.temperament);
      copy.append(name, tagline, temper);
      main.append(preview, copy);

      const swatchRow = make('div', 'swatches');
      swatchRow.setAttribute('role', 'group');
      swatchRow.setAttribute('aria-label', `${species.name} palettes`);
      const swatches = species.palettes.map((palette, index) => {
        const swatch = make('button', 'swatch');
        swatch.type = 'button';
        swatch.style.background = `linear-gradient(135deg, ${palette.body}, ${palette.fin})`;
        swatch.setAttribute('aria-label', palette.name);
        swatch.setAttribute('title', palette.name);
        swatch.setAttribute('aria-pressed', 'false');
        swatch.addEventListener('click', () => {
          this.chooseVariant(species.id, index);
        });
        return swatch;
      });
      swatchRow.append(...swatches);

      row.append(main, swatchRow);
      main.addEventListener('click', () => this.chooseSpecies(species.id));
      speciesList.append(row);
      speciesRows.push({
        speciesId: species.id,
        row,
        main,
        preview,
        swatches,
      });
    }

    const summary = make('div', 'adopt-summary');
    const costSummary = make('span', 'adopt-summary-item');
    costSummary.append(
      document.createTextNode('Cost '),
      (() => {
        const strong = make('strong', 'summary-value', '4');
        return strong;
      })(),
      document.createTextNode(' pearls'),
    );
    const modalCost = costSummary.querySelector('strong') as HTMLElement;
    const balanceSummary = make('span', 'adopt-summary-item');
    const modalBalance = make('strong', 'summary-value', '0');
    balanceSummary.append(
      document.createTextNode('Balance '),
      modalBalance,
      document.createTextNode(' pearls'),
    );
    summary.append(costSummary, balanceSummary);

    const modalReason = make('p', 'adopt-reason', '');
    modalReason.setAttribute('aria-live', 'polite');

    const modalActions = make('div', 'modal-actions');
    const modalCancel = make('button', 'action action-neutral', 'Cancel');
    modalCancel.type = 'button';
    const modalConfirm = make('button', 'action action-adopt', 'Adopt');
    modalConfirm.type = 'button';
    modalActions.append(modalCancel, modalConfirm);

    modalCard.append(
      modalHeader,
      speciesList,
      summary,
      modalReason,
      modalActions,
    );
    modal.append(modalCard);

    const liveRegion = make('div', 'sr-only');
    liveRegion.setAttribute('role', 'status');
    liveRegion.setAttribute('aria-live', 'polite');
    liveRegion.setAttribute('aria-atomic', 'true');

    this.root.append(
      canvas,
      topHud,
      hint,
      toastLayer,
      bottomHud,
      details,
      modal,
      liveRegion,
      boot,
    );

    return {
      canvas,
      boot,
      pearlPill,
      pearlsValue,
      fishPill,
      fishValue,
      feedButton,
      adoptButton,
      adoptCost,
      hint,
      toastLayer,
      details,
      detailsName,
      detailsSubtitle,
      detailsStage,
      detailsPearl,
      detailsClose,
      hunger,
      growth,
      modal,
      modalClose,
      modalCost,
      modalBalance,
      modalReason,
      modalConfirm,
      modalCancel,
      speciesRows,
      liveRegion,
    };
  }

  private bindEvents(): void {
    this.layout.feedButton.addEventListener('click', () => {
      this.feedPinch();
    });
    this.layout.adoptButton.addEventListener('click', () => {
      this.openAdopt();
    });
    this.layout.detailsClose.addEventListener('click', () => {
      this.closeDetails();
    });
    this.layout.modalClose.addEventListener('click', () => {
      this.closeAdopt();
    });
    this.layout.modalCancel.addEventListener('click', () => {
      this.closeAdopt();
    });
    this.layout.modalConfirm.addEventListener('click', () => {
      this.confirmAdopt();
    });
    this.layout.modal.addEventListener('click', (event: MouseEvent) => {
      if (event.target === this.layout.modal) {
        this.closeAdopt();
      }
    });

    this.canvas.addEventListener('click', (event: MouseEvent) => {
      this.handleCanvasClick(event);
    });
    this.canvas.addEventListener('pointermove', (event: PointerEvent) => {
      const point = this.canvasPoint(event);
      const fish = this.hitTestFish(point.x, point.y);
      this.canvas.classList.toggle('is-hovering-fish', fish !== null);
    });
    this.canvas.addEventListener('pointerleave', () => {
      this.canvas.classList.remove('is-hovering-fish');
    });

    window.addEventListener('message', (event: MessageEvent<unknown>) => {
      this.handleHostMessage(event.data);
    });
    document.addEventListener('keydown', (event: KeyboardEvent) => {
      this.handleKeydown(event);
    });
    document.addEventListener('visibilitychange', () => {
      this.handleVisibilityChange();
    });
    window.addEventListener('pagehide', () => {
      this.loop.stop();
      this.flushSync();
    });
    this.motionQuery.addEventListener('change', (event) => {
      this.applyMotionPreference(event.matches);
    });
  }

  private observeResize(): void {
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.resize();
      });
      this.resizeObserver.observe(this.root);
    }
    window.addEventListener('resize', () => {
      this.resize();
    });
  }

  private resize(): void {
    const rect = this.root.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));

    if (
      width === this.width &&
      height === this.height &&
      dpr === this.dpr
    ) {
      return;
    }

    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = false;

    if (!this.loop?.running) {
      this.drawScene(performance.now() / 1000);
    }
  }

  private applyMotionPreference(reduced: boolean): void {
    this.reducedMotion = reduced;
    this.root.classList.toggle('reduced-motion', reduced);
    if (this.simulation) {
      this.simulation.reducedMotion = reduced;
    }
    if (!this.loop?.running) {
      this.drawScene(performance.now() / 1000);
    }
  }

  private handleHostMessage(value: unknown): void {
    if (typeof value !== 'object' || value === null) {
      return;
    }

    const type = (value as { type?: unknown }).type;
    if (type === 'feed') {
      this.feedPinch();
      return;
    }
    if (type === 'openAdopt') {
      this.openAdopt();
      return;
    }
    if (type !== 'init' && type !== 'state' && type !== 'reset') {
      return;
    }

    const validation = validateAquariumState(
      (value as { state?: unknown }).state,
    );
    if (!validation.ok) {
      console.warn(`Aqua Dev ignored invalid host state: ${validation.reason}`);
      return;
    }

    if (type === 'init') {
      this.loadInitialState(validation.state);
      return;
    }
    if (type === 'reset') {
      this.resetToState(validation.state);
      return;
    }
    this.loadState(validation.state, true);
    if (!this.loop.running) {
      this.drawScene(performance.now() / 1000);
    }
  }

  private loadInitialState(state: AquariumState): void {
    this.simulationGeneration += 1;
    this.simulation = new AquariumSimulation(state, {
      reducedMotion: this.reducedMotion,
    });
    this.state = this.simulation.state;
    this.renderHud();
    this.root.classList.remove('is-booting');
    this.layout.boot.remove();
    this.lastSyncAt = performance.now();

    if (this.isVisible()) {
      this.loop.start();
    } else {
      this.drawScene(performance.now() / 1000);
    }
  }

  private loadState(
    state: AquariumState,
    kept: boolean,
  ): void {
    if (!this.simulation) {
      this.loadInitialState(state);
      return;
    }
    this.simulation.loadState(state, { kept });
    this.state = this.simulation.state;
    this.renderHud();
    if (
      this.selectedFishId &&
      !this.state.fish.some((fish) => fish.id === this.selectedFishId)
    ) {
      this.closeDetails();
    } else {
      this.updateDetails();
    }
  }

  private resetToState(state: AquariumState): void {
    this.closeAdopt();
    this.closeDetails();
    this.simulationGeneration += 1;
    this.simulation = new AquariumSimulation(state, {
      reducedMotion: this.reducedMotion,
    });
    this.state = this.simulation.state;
    this.renderHud();
    this.drawScene(performance.now() / 1000);
  }

  private feedPinch(): void {
    if (!this.simulation) {
      return;
    }
    const count = this.simulation.feedPinch();
    this.dismissHint();
    this.requestSync();
    this.announce(
      `A pinch of ${count} pellets drifts down into the tank.`,
    );
  }

  private dropFood(x: number, y: number): void {
    if (!this.simulation) {
      return;
    }
    this.simulation.feedAt(x, y);
    this.dismissHint();
    this.requestSync();
    this.announce('A pellet drifts down toward the fish.');
  }

  private dismissHint(): void {
    if (this.simulation && !this.simulation.state.onboardingHintDismissed) {
      this.simulation.dismissHint();
      this.state = this.simulation.state;
      this.requestSync();
    }
    this.layout.hint.hidden = true;
  }

  private handleCanvasClick(event: MouseEvent): void {
    if (!this.simulation) {
      return;
    }

    const point = this.canvasPoint(event);
    const fish = this.hitTestFish(point.x, point.y);
    if (fish) {
      this.showDetails(fish.id);
      return;
    }

    if (this.selectedFishId) {
      this.closeDetails();
      return;
    }

    this.dropFood(
      clamp(point.x, 0.04, 0.96),
      clamp(point.y, 0.04, 0.7),
    );
  }

  private canvasPoint(event: MouseEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) / Math.max(1, rect.width),
      y: (event.clientY - rect.top) / Math.max(1, rect.height),
    };
  }

  private hitTestFish(
    x: number,
    y: number,
  ): FishState | null {
    if (!this.simulation || this.width <= 1 || this.height <= 1) {
      return null;
    }

    const pointX = x * this.width;
    const pointY = y * this.height;
    const bodies = [...this.simulation.getFishBodies()].sort(
      (left, right) => left.y - right.y,
    );
    const fishById = new Map(
      this.simulation.state.fish.map((fish) => [fish.id, fish]),
    );

    for (let index = bodies.length - 1; index >= 0; index -= 1) {
      const body = bodies[index];
      const fish = fishById.get(body.fishId);
      if (!fish) {
        continue;
      }
      const metrics = fishDrawMetrics(fish, body, this.width, this.height);
      const dx =
        (pointX - body.x * this.width) / (metrics.width * 0.5);
      const dy =
        (pointY - body.y * this.height) / (metrics.height * 0.44);
      if (dx * dx + dy * dy <= 1) {
        return fish;
      }
    }

    return null;
  }

  private showDetails(fishId: string): void {
    if (!this.state?.fish.some((fish) => fish.id === fishId)) {
      return;
    }
    if (!this.layout.details.contains(document.activeElement)) {
      this.detailsPreviousFocus =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    }
    this.selectedFishId = fishId;
    this.layout.details.hidden = false;
    this.updateDetails();
    this.layout.details.focus({ preventScroll: true });
  }

  private closeDetails(): void {
    if (this.layout.details.hidden && this.selectedFishId === null) {
      return;
    }
    this.selectedFishId = null;
    this.layout.details.hidden = true;
    const previous = this.detailsPreviousFocus;
    this.detailsPreviousFocus = null;
    if (previous && previous.isConnected) {
      previous.focus({ preventScroll: true });
    }
  }

  private updateDetails(): void {
    if (!this.state || !this.selectedFishId || this.layout.details.hidden) {
      return;
    }

    const fish = this.state.fish.find(
      (candidate) => candidate.id === this.selectedFishId,
    );
    if (!fish) {
      this.closeDetails();
      return;
    }

    const species = SPECIES[fish.speciesId];
    const palette = species.palettes[fish.variant];
    this.layout.detailsName.textContent = fish.name;
    this.layout.detailsSubtitle.textContent = `${species.name} · ${palette?.name ?? 'Classic'}`;
    this.layout.detailsStage.textContent = stageLabel(fish.growth);

    this.updateMeter(this.layout.hunger, fish.hunger);
    this.layout.hunger.fill.classList.toggle(
      'is-low',
      fish.hunger < HUNGRY_THRESHOLD,
    );
    this.updateMeter(this.layout.growth, fish.growth);

    if (growthStage(fish.growth) !== 'adult') {
      this.layout.detailsPearl.textContent =
        'Reaches adulthood to start earning pearls.';
    } else if (fish.hunger < PEARL_HUNGER_THRESHOLD) {
      this.layout.detailsPearl.textContent =
        'Too hungry to earn pearls right now.';
    } else {
      const minutesLeft = Math.max(
        1,
        Math.ceil((PEARL_INTERVAL_MS - fish.pearlProgressMs) / 60_000),
      );
      this.layout.detailsPearl.textContent = `Next pearl in about ${minutesLeft} min.`;
    }
  }

  private updateMeter(meter: MeterView, value: number): void {
    const safe = clamp(value, 0, HUNGER_MAX);
    const rounded = Math.round(safe);
    meter.fill.style.width = `${safe}%`;
    meter.value.textContent = `${rounded}%`;
    meter.meter.setAttribute('aria-valuenow', String(rounded));
  }

  private openAdopt(): void {
    if (!this.state) {
      return;
    }
    if (this.modalOpen) {
      this.refreshAdoptionRows();
      this.updateAdoptAvailability();
      return;
    }
    this.modalOpen = true;
    this.previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    this.layout.modal.hidden = false;
    this.refreshAdoptionRows();
    this.updateAdoptAvailability();
    this.layout.modalClose.focus({ preventScroll: true });
  }

  private closeAdopt(): void {
    if (!this.modalOpen) {
      return;
    }
    this.modalOpen = false;
    this.layout.modal.hidden = true;
    const previous = this.previousFocus;
    this.previousFocus = null;
    if (previous && previous.isConnected) {
      previous.focus({ preventScroll: true });
    }
  }

  private chooseSpecies(speciesId: SpeciesId): void {
    this.activeSpecies = speciesId;
    this.refreshAdoptionRows();
    this.updateAdoptAvailability();
  }

  private chooseVariant(speciesId: SpeciesId, index: number): void {
    this.variants[speciesId] = index;
    this.activeSpecies = speciesId;
    this.refreshAdoptionRows();
    this.updateAdoptAvailability();
  }

  private refreshAdoptionRows(): void {
    for (const species of this.layout.speciesRows) {
      const variant = this.variants[species.speciesId];
      species.row.classList.toggle(
        'is-selected',
        species.speciesId === this.activeSpecies,
      );
      species.swatches.forEach((swatch, index) => {
        swatch.setAttribute('aria-pressed', String(index === variant));
      });
      this.drawSpeciesPreview(
        species.preview,
        species.speciesId,
        variant,
      );
    }
  }

  private drawSpeciesPreview(
    canvas: HTMLCanvasElement,
    speciesId: SpeciesId,
    variant: number,
  ): void {
    const targetWidth = 66;
    const targetHeight = 56;
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    canvas.width = Math.round(targetWidth * dpr);
    canvas.height = Math.round(targetHeight * dpr);
    canvas.style.width = `${targetWidth}px`;
    canvas.style.height = `${targetHeight}px`;

    const context = canvas.getContext('2d');
    if (!context) {
      return;
    }
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, canvas.width, canvas.height);

    const sprite = getFishSprite(speciesId, variant, 0, 'adult');
    const scale = Math.min(
      canvas.width / sprite.width,
      canvas.height / sprite.height,
    );
    const width = sprite.width * scale;
    const height = sprite.height * scale;
    context.drawImage(
      sprite.canvas,
      (canvas.width - width) / 2,
      (canvas.height - height) / 2,
      width,
      height,
    );
  }

  private updateAdoptAvailability(): void {
    if (!this.state) {
      return;
    }

    const cost = adoptionCost(this.state);
    const balance = this.state.pearls;
    const full = this.state.fish.length >= MAX_FISH;
    const missing = Math.max(0, cost - balance);
    const blocked = full || missing > 0;

    this.layout.modalCost.textContent = String(cost);
    this.layout.modalBalance.textContent = String(balance);
    this.layout.modalConfirm.disabled = blocked;

    if (full) {
      this.layout.modalReason.textContent = `The tank is full (${MAX_FISH} fish).`;
    } else if (missing > 0) {
      this.layout.modalReason.textContent = `You need ${missing} more ${
        missing === 1 ? 'pearl' : 'pearls'
      }.`;
    } else {
      this.layout.modalReason.textContent = '';
    }
  }

  private confirmAdopt(): void {
    if (!this.simulation || !this.state || !this.modalOpen) {
      return;
    }

    const result = this.simulation.adopt(
      this.activeSpecies,
      this.variants[this.activeSpecies],
      Date.now(),
    );

    if (!result.ok) {
      const message =
        result.reason === 'tank-full'
          ? `The tank is full (${MAX_FISH} fish).`
          : `You need ${result.missingPearls} more ${
              result.missingPearls === 1 ? 'pearl' : 'pearls'
            }.`;
      this.layout.modalReason.textContent = message;
      this.announce(message);
      this.updateAdoptAvailability();
      return;
    }

    this.state = this.simulation.state;
    this.closeAdopt();
    this.renderHud();
    this.toast(`${result.fish.name} joined the tank`);
    this.announce(
      `${result.fish.name} the ${SPECIES[result.fish.speciesId].name} joined the tank.`,
    );
    this.flushSync();
    if (!this.loop.running) {
      this.drawScene(performance.now() / 1000);
    }
  }

  private handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      if (this.modalOpen) {
        event.preventDefault();
        this.closeAdopt();
        return;
      }
      if (this.selectedFishId) {
        event.preventDefault();
        this.closeDetails();
      }
      return;
    }

    if (event.key === 'Tab' && this.modalOpen) {
      this.trapModalFocus(event);
    }
  }

  private trapModalFocus(event: KeyboardEvent): void {
    const focusable = [
      ...this.layout.modal.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ].filter((element) => element.offsetParent !== null);

    if (focusable.length === 0) {
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;

    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  private onFrame(delta: number, timestamp: number): void {
    if (!this.simulation) {
      return;
    }

    this.frameCount += 1;
    const events = this.simulation.step(
      delta,
      Date.now(),
      this.width / Math.max(1, this.height),
    );
    this.state = this.simulation.state;

    if (events.pearlsEarned > 0) {
      this.renderHud();
      this.pulsePearls();
      this.toast(
        `+${events.pearlsEarned} ${
          events.pearlsEarned === 1 ? 'pearl' : 'pearls'
        }`,
      );
      this.announce(
        `Your fish earned ${events.pearlsEarned} ${
          events.pearlsEarned === 1 ? 'pearl' : 'pearls'
        }.`,
      );
      this.requestSync();
    }

    if (events.eaten > 0) {
      this.requestSync();
    }
    if (events.hungryCountChanged) {
      this.requestSync();
    }

    this.renderer.draw(
      this.ctx,
      this.simulation.state,
      this.simulation,
      {
        width: this.width,
        height: this.height,
        time: timestamp / 1000,
        reducedMotion: this.reducedMotion,
        selectedFishId: this.selectedFishId,
      },
    );

    if (this.modalOpen) {
      this.updateAdoptAvailability();
    }
    if (
      this.selectedFishId &&
      timestamp - this.lastDetailsUpdate > 220
    ) {
      this.lastDetailsUpdate = timestamp;
      this.updateDetails();
    }

    this.maybeSync(timestamp);
  }

  private maybeSync(timestamp: number): void {
    if (!this.simulation) {
      return;
    }
    if (
      this.syncRequested &&
      timestamp - this.lastSyncAt > 700
    ) {
      this.flushSync(timestamp);
      return;
    }
    if (timestamp - this.lastSyncAt >= 5000) {
      this.flushSync(timestamp);
    }
  }

  private requestSync(): void {
    this.syncRequested = true;
  }

  private flushSync(timestamp = performance.now()): void {
    if (!this.simulation) {
      return;
    }
    const snapshot = this.simulation.createSnapshot(Date.now());
    this.state = snapshot;
    this.vscode.postMessage({ type: 'sync', state: snapshot });
    this.lastSyncAt = timestamp;
    this.syncRequested = false;
  }

  private handleVisibilityChange(): void {
    if (document.visibilityState === 'hidden') {
      this.loop.stop();
      this.flushSync();
      return;
    }

    if (this.simulation) {
      const events = this.simulation.advanceTo(Date.now());
      this.state = this.simulation.state;
      this.renderHud();
      this.updateDetails();
      if (events.pearlsEarned > 0) {
        this.pulsePearls();
        this.toast(
          `+${events.pearlsEarned} ${
            events.pearlsEarned === 1 ? 'pearl' : 'pearls'
          }`,
        );
        this.announce(
          `While you were away, your fish earned ${events.pearlsEarned} ${
            events.pearlsEarned === 1 ? 'pearl' : 'pearls'
          }.`,
        );
        this.requestSync();
      }
      this.loop.start();
      this.drawScene(performance.now() / 1000);
    }
  }

  private isVisible(): boolean {
    return document.visibilityState !== 'hidden';
  }

  private drawScene(time: number): void {
    if (!this.simulation || this.width <= 1 || this.height <= 1) {
      return;
    }
    this.renderer.draw(
      this.ctx,
      this.simulation.state,
      this.simulation,
      {
        width: this.width,
        height: this.height,
        time,
        reducedMotion: this.reducedMotion,
        selectedFishId: this.selectedFishId,
      },
    );
  }

  private renderHud(): void {
    if (!this.state) {
      return;
    }
    const state = this.state;
    this.layout.pearlsValue.textContent = String(state.pearls);
    this.layout.pearlPill.setAttribute(
      'aria-label',
      `${state.pearls} ${state.pearls === 1 ? 'pearl' : 'pearls'}`,
    );
    this.layout.fishValue.textContent = `${state.fish.length}/${MAX_FISH}`;
    this.layout.fishPill.setAttribute(
      'aria-label',
      `${state.fish.length} of ${MAX_FISH} fish`,
    );
    const cost = adoptionCost(state);
    this.layout.adoptCost.textContent = String(cost);
    this.layout.adoptButton.setAttribute(
      'aria-label',
      `Adopt a fish for ${cost} pearls`,
    );
    this.layout.hint.hidden = state.onboardingHintDismissed;
  }

  private pulsePearls(): void {
    this.layout.pearlPill.classList.remove('is-pulsing');
    void this.layout.pearlPill.offsetWidth;
    this.layout.pearlPill.classList.add('is-pulsing');
    if (this.pearlPulseTimer !== null) {
      window.clearTimeout(this.pearlPulseTimer);
    }
    this.pearlPulseTimer = window.setTimeout(() => {
      this.layout.pearlPill.classList.remove('is-pulsing');
      this.pearlPulseTimer = null;
    }, 900);
  }

  private toast(message: string): void {
    const node = make('div', 'toast', message);
    this.layout.toastLayer.append(node);
    window.setTimeout(() => {
      node.classList.add('is-leaving');
    }, 1800);
    window.setTimeout(() => {
      node.remove();
    }, 2250);
  }

  private announce(message: string): void {
    this.layout.liveRegion.textContent = '';
    window.setTimeout(() => {
      this.layout.liveRegion.textContent = message;
    }, 40);
  }

  private exposePreviewDiagnostics(): void {
    const previewWindow = window as PreviewWindow;
    if (!previewWindow.__AQUA_PREVIEW__) {
      return;
    }

    const app = this;
    previewWindow.__aquaDiagnostics = {
      get frameCount() {
        return app.frameCount;
      },
      get running() {
        return app.loop.running;
      },
      get width() {
        return app.width;
      },
      get height() {
        return app.height;
      },
      get simulationGeneration() {
        return app.simulationGeneration;
      },
      get foodCount() {
        return app.simulation?.food.length ?? 0;
      },
      get selectedFishId() {
        return app.selectedFishId;
      },
      snapshot() {
        return app.simulation?.state ?? null;
      },
      selectFish(fishId: string) {
        if (!app.state?.fish.some((fish) => fish.id === fishId)) {
          return false;
        }
        app.showDetails(fishId);
        return true;
      },
      fishPositions() {
        return (app.simulation?.getFishBodies() ?? []).map((body) => ({
          id: body.fishId,
          x: body.x,
          y: body.y,
        }));
      },
    };
  }
}

new AquariumApp();
