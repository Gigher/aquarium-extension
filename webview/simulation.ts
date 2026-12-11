import {
  applyElapsedTime,
  advanceState,
  adoptFish,
  clamp,
  consumePellet,
  countHungryFish,
  dismissOnboardingHint,
  isFishFull,
  type AdoptionResult,
  type AquariumState,
  type FishState,
  type PearlEarning,
} from '../src/model.ts';
import { SPECIES, type SpeciesId } from '../src/species.ts';
import { randomRange } from './random.ts';

export const MAX_FOOD = 20;
export const MAX_PARTICLES = 80;
export const MODEL_TICK_MS = 500;

const FOOD_TTL_SECONDS = 26;
const FOOD_EAT_DISTANCE = 0.042;
const FOOD_SEEK_DISTANCE = 0.7;

export interface FishBody {
  fishId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  heading: -1 | 1;
  tailPhase: number;
  retargetAt: number;
  eatFlash: number;
  seeking: boolean;
}

export interface FoodItem {
  id: number;
  x: number;
  y: number;
  vy: number;
  settleY: number;
  wobble: number;
  age: number;
  ttl: number;
  settled: boolean;
}

export interface SceneParticle {
  kind: 'pearl' | 'sparkle';
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  ttl: number;
  size: number;
  tint: number;
}

export interface StepEvents {
  pearlsEarned: number;
  pearlEarnings: PearlEarning[];
  eaten: number;
  hungryCountChanged: boolean;
}

export interface SimulationOptions {
  random?: () => number;
  reducedMotion?: boolean;
}

function emptyEvents(): StepEvents {
  return {
    pearlsEarned: 0,
    pearlEarnings: [],
    eaten: 0,
    hungryCountChanged: false,
  };
}

export class AquariumSimulation {
  private readonly random: () => number;
  private stateValue: AquariumState;
  private readonly bodies = new Map<string, FishBody>();
  private foodItems: FoodItem[] = [];
  private sceneParticles: SceneParticle[] = [];
  private nextFoodId = 1;
  private clock = 0;
  private modelCarryMs = 0;
  private hungryCount = 0;

  reducedMotion: boolean;

  constructor(state: AquariumState, options: SimulationOptions = {}) {
    this.random = options.random ?? Math.random;
    this.reducedMotion = options.reducedMotion ?? false;
    this.stateValue = state;
    this.hungryCount = countHungryFish(state);
    this.syncBodies();
  }

  get state(): AquariumState {
    return this.stateValue;
  }

  get food(): readonly FoodItem[] {
    return this.foodItems;
  }

  get particles(): readonly SceneParticle[] {
    return this.sceneParticles;
  }

  getFishBody(fishId: string): FishBody | undefined {
    return this.bodies.get(fishId);
  }

  getFishBodies(): FishBody[] {
    return [...this.bodies.values()];
  }

  feedAt(x: number, y: number): void {
    const settleY = clamp(
      0.76 + this.random() * 0.08,
      0.2,
      0.84,
    );
    this.foodItems.push({
      id: this.nextFoodId,
      x: clamp(x, 0.05, 0.95),
      y: clamp(y, 0.04, 0.7),
      vy: 0.13 + this.random() * 0.05,
      settleY,
      wobble: this.random() * Math.PI * 2,
      age: 0,
      ttl: FOOD_TTL_SECONDS,
      settled: false,
    });
    this.nextFoodId += 1;
    this.trimFood();
  }

  feedPinch(): number {
    const count = 3 + Math.floor(this.random() * 3);
    for (let index = 0; index < count; index += 1) {
      const spread = count === 1 ? 0 : index / (count - 1) - 0.5;
      this.feedAt(
        0.5 + spread * 0.34 + randomRange(this.random, -0.03, 0.03),
        0.07 + this.random() * 0.05,
      );
    }
    return count;
  }

  dismissHint(): void {
    this.stateValue = dismissOnboardingHint(this.stateValue);
  }

  loadState(
    state: AquariumState,
    options: { kept?: boolean } = {},
  ): void {
    this.stateValue = state;
    this.hungryCount = countHungryFish(state);
    if (!options.kept) {
      this.foodItems = [];
      this.sceneParticles = [];
    }
    this.syncBodies();
  }

  reset(state: AquariumState): void {
    this.foodItems = [];
    this.sceneParticles = [];
    this.bodies.clear();
    this.modelCarryMs = 0;
    this.hungryCount = countHungryFish(state);
    this.stateValue = state;
    this.syncBodies();
  }

  adopt(speciesId: SpeciesId, variant: number, now: number): AdoptionResult {
    const result = adoptFish(this.stateValue, {
      speciesId,
      variant,
      now,
      random: this.random,
    });

    if (!result.ok) {
      return result;
    }

    this.stateValue = result.state;
    this.hungryCount = countHungryFish(result.state);
    this.syncBodies();
    const body = this.bodies.get(result.fish.id);
    if (body) {
      body.y = 0.24;
      body.x = 0.5;
      body.targetY = 0.4;
      this.spawnSparkles(body.x, body.y, 10);
    }

    return result;
  }

  step(dtSeconds: number, now: number, aspect = 1): StepEvents {
    const dt = clamp(dtSeconds, 0, 0.1);
    if (dt <= 0) {
      return emptyEvents();
    }

    const safeAspect = clamp(aspect, 0.45, 3.2);
    const hungryBefore = this.hungryCount;
    let eaten = 0;

    this.clock += dt;
    this.updateFood(dt);

    for (const body of [...this.bodies.values()]) {
      eaten += this.updateFish(body, dt, safeAspect);
    }

    this.updateParticles(dt);

    this.modelCarryMs += dt * 1000;
    let pearlsEarned = 0;
    let pearlEarnings: PearlEarning[] = [];
    if (this.modelCarryMs >= MODEL_TICK_MS) {
      const result = advanceState(
        this.stateValue,
        this.modelCarryMs,
        now,
      );
      this.stateValue = result.state;
      this.modelCarryMs = 0;
      pearlsEarned = result.events.pearlsEarned;
      pearlEarnings = result.events.pearlEarnings;

      for (const earning of pearlEarnings) {
        this.spawnPearls(earning.fishId, earning.count);
      }
    }

    this.hungryCount = countHungryFish(this.stateValue);

    return {
      pearlsEarned,
      pearlEarnings,
      eaten,
      hungryCountChanged: this.hungryCount !== hungryBefore,
    };
  }

  advanceTo(now: number): StepEvents {
    if (!Number.isFinite(now) || now <= this.stateValue.savedAt) {
      return emptyEvents();
    }

    const elapsed = now - this.stateValue.savedAt;
    if (elapsed < 1000) {
      return emptyEvents();
    }

    const result = applyElapsedTime(this.stateValue, now);
    this.stateValue = result.state;
    this.modelCarryMs = 0;
    this.hungryCount = countHungryFish(result.state);

    if (elapsed > 60_000) {
      this.foodItems = [];
      this.sceneParticles = [];
    }

    for (const earning of result.events.pearlEarnings) {
      this.spawnPearls(earning.fishId, earning.count);
    }

    return {
      pearlsEarned: result.events.pearlsEarned,
      pearlEarnings: result.events.pearlEarnings,
      eaten: 0,
      hungryCountChanged: false,
    };
  }

  createSnapshot(now: number): AquariumState {
    if (Number.isFinite(now) && now > this.stateValue.savedAt) {
      this.stateValue = { ...this.stateValue, savedAt: now };
    }
    return { ...this.stateValue };
  }

  private syncBodies(): void {
    const alive = new Set(this.stateValue.fish.map((fish) => fish.id));
    for (const id of [...this.bodies.keys()]) {
      if (!alive.has(id)) {
        this.bodies.delete(id);
      }
    }

    for (const fish of this.stateValue.fish) {
      if (!this.bodies.has(fish.id)) {
        this.bodies.set(fish.id, this.createBody(fish));
      }
    }
  }

  private createBody(fish: FishState): FishBody {
    const x = randomRange(this.random, 0.18, 0.82);
    const y = randomRange(this.random, 0.26, 0.7);
    return {
      fishId: fish.id,
      x,
      y,
      vx: 0,
      vy: 0,
      targetX: x,
      targetY: y,
      heading: this.random() < 0.5 ? -1 : 1,
      tailPhase: this.random() * 3,
      retargetAt: this.clock + this.random() * 2,
      eatFlash: 0,
      seeking: false,
    };
  }

  private updateFish(
    body: FishBody,
    dt: number,
    aspect: number,
  ): number {
    const fish = this.stateValue.fish.find(
      (candidate) => candidate.id === body.fishId,
    );
    if (!fish) {
      return 0;
    }

    const eaten = this.tryEat(body, fish, aspect);
    const currentFish =
      this.stateValue.fish.find(
        (candidate) => candidate.id === body.fishId,
      ) ?? fish;

    const species = SPECIES[currentFish.speciesId];
    const growthFactor = 0.86 + (currentFish.growth / 100) * 0.24;
    const hungerFactor = 0.55 + (currentFish.hunger / 100) * 0.6;
    let speed = 0.05 * species.speed * growthFactor * hungerFactor;

    let targetX = body.targetX;
    let targetY = body.targetY;
    let seeking = false;

    if (!isFishFull(currentFish)) {
      const nearest = this.findFood(body, aspect);
      if (nearest) {
        seeking = true;
        targetX = nearest.x;
        targetY = nearest.y;
        speed *= 1.75;
      }
    }

    if (!seeking) {
      const dx = (body.targetX - body.x) * aspect;
      const dy = body.targetY - body.y;
      if (
        this.clock >= body.retargetAt ||
        Math.hypot(dx, dy) < 0.025
      ) {
        this.pickWanderTarget(body);
        targetX = body.targetX;
        targetY = body.targetY;
      }
    }

    const dx = Math.max(0.0001, (targetX - body.x) * aspect);
    const dy = targetY - body.y;
    const distance = Math.hypot(dx, dy);
    if (distance > 0.0001) {
      const desiredVx = (dx / distance) * (speed / aspect);
      const desiredVy = (dy / distance) * speed;
      const blend = Math.min(1, dt * (seeking ? 5.5 : 2.6));
      body.vx += (desiredVx - body.vx) * blend;
      body.vy += (desiredVy - body.vy) * blend;
    }

    body.x = clamp(body.x + body.vx * dt, 0.05, 0.95);
    body.y = clamp(body.y + body.vy * dt, 0.2, 0.82);

    if (body.x <= 0.051 || body.x >= 0.949) {
      body.vx *= -0.4;
      body.targetX = randomRange(this.random, 0.22, 0.78);
      body.retargetAt = this.clock + 2;
    }
    if (body.y <= 0.201 || body.y >= 0.819) {
      body.vy *= -0.4;
      body.targetY = randomRange(this.random, 0.28, 0.72);
    }

    if (Math.abs(body.vx) > 0.0015) {
      body.heading = body.vx < 0 ? -1 : 1;
    }

    body.seeking = seeking;
    body.eatFlash = Math.max(0, body.eatFlash - dt * 1.8);
    body.tailPhase += dt * (4 + speed * 55 + (seeking ? 4 : 0));

    return eaten;
  }

  private pickWanderTarget(body: FishBody): void {
    body.targetX = randomRange(this.random, 0.14, 0.86);
    body.targetY = randomRange(this.random, 0.27, 0.74);
    body.retargetAt = this.clock + 2.4 + this.random() * 4.8;
  }

  private findFood(body: FishBody, aspect: number): FoodItem | undefined {
    let nearest: FoodItem | undefined;
    let nearestDistance = FOOD_SEEK_DISTANCE;

    for (const item of this.foodItems) {
      const dx = (item.x - body.x) * aspect;
      const dy = item.y - body.y;
      const distance = Math.hypot(dx, dy);
      if (distance < nearestDistance) {
        nearest = item;
        nearestDistance = distance;
      }
    }

    return nearest;
  }

  private tryEat(
    body: FishBody,
    fish: FishState,
    aspect: number,
  ): number {
    if (isFishFull(fish)) {
      return 0;
    }

    let closestIndex = -1;
    let closestDistance = FOOD_EAT_DISTANCE;

    for (let index = 0; index < this.foodItems.length; index += 1) {
      const item = this.foodItems[index];
      const dx = (item.x - body.x) * aspect;
      const dy = item.y - body.y;
      const distance = Math.hypot(dx, dy);
      if (distance < closestDistance) {
        closestIndex = index;
        closestDistance = distance;
      }
    }

    if (closestIndex < 0) {
      return 0;
    }

    const eatenItem = this.foodItems[closestIndex];
    const result = consumePellet(fish);
    if (!result.accepted) {
      return 0;
    }

    this.foodItems.splice(closestIndex, 1);
    this.stateValue = {
      ...this.stateValue,
      fish: this.stateValue.fish.map((candidate) =>
        candidate.id === fish.id ? result.fish : candidate,
      ),
    };
    body.eatFlash = 0.8;
    this.spawnSparkles(eatenItem.x, eatenItem.y, 6);
    return 1;
  }

  private updateFood(dt: number): void {
    for (const item of this.foodItems) {
      item.age += dt;
      if (item.settled) {
        continue;
      }

      item.y += item.vy * dt;
      item.x += Math.sin(item.age * 3.4 + item.wobble) * 0.012 * dt;
      if (item.y >= item.settleY) {
        item.y = item.settleY;
        item.settled = true;
      }
    }

    this.foodItems = this.foodItems.filter(
      (item) => item.age < item.ttl,
    );
  }

  private updateParticles(dt: number): void {
    for (const particle of this.sceneParticles) {
      particle.age += dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      if (particle.kind === 'sparkle') {
        particle.vy += 0.06 * dt;
      } else {
        particle.x += Math.sin(particle.age * 5 + particle.tint) * 0.01 * dt;
      }
    }

    this.sceneParticles = this.sceneParticles.filter(
      (particle) => particle.age < particle.ttl,
    );
  }

  private spawnPearls(fishId: string, count: number): void {
    const body = this.bodies.get(fishId);
    const fish = this.stateValue.fish.find(
      (candidate) => candidate.id === fishId,
    );
    if (!body || !fish) {
      return;
    }

    for (let index = 0; index < count; index += 1) {
      this.trimParticles(1);
      this.sceneParticles.push({
        kind: 'pearl',
        x: body.x + randomRange(this.random, -0.03, 0.03),
        y: body.y - 0.04,
        vx: randomRange(this.random, -0.008, 0.008),
        vy: -0.055 - this.random() * 0.025,
        age: 0,
        ttl: 2.1 + this.random() * 0.5,
        size: 2 + Math.floor(this.random() * 2),
        tint: this.random() * Math.PI * 2,
      });
    }
  }

  private spawnSparkles(x: number, y: number, count: number): void {
    for (let index = 0; index < count; index += 1) {
      this.trimParticles(1);
      this.sceneParticles.push({
        kind: 'sparkle',
        x,
        y,
        vx: randomRange(this.random, -0.045, 0.045),
        vy: randomRange(this.random, -0.07, -0.015),
        age: 0,
        ttl: 0.55 + this.random() * 0.45,
        size: 1 + Math.floor(this.random() * 2),
        tint: this.random() * Math.PI * 2,
      });
    }
  }

  private trimFood(): void {
    if (this.foodItems.length > MAX_FOOD) {
      this.foodItems.splice(0, this.foodItems.length - MAX_FOOD);
    }
  }

  private trimParticles(incoming: number): void {
    const overflow =
      this.sceneParticles.length + incoming - MAX_PARTICLES;
    if (overflow > 0) {
      this.sceneParticles.splice(0, overflow);
    }
  }
}
