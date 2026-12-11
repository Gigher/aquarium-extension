import {
  clamp,
  fishScale,
  type AquariumState,
  type FishState,
} from '../src/model.ts';
import { mulberry32, randomRange } from './random.ts';
import type {
  AquariumSimulation,
  FishBody,
  FoodItem,
  SceneParticle,
} from './simulation.ts';
import {
  getFishSprite,
  stageForGrowth,
  type TailFrame,
} from './sprites.ts';

export interface RenderOptions {
  width: number;
  height: number;
  time: number;
  reducedMotion: boolean;
  selectedFishId?: string | null;
}

interface Rock {
  x: number;
  width: number;
  height: number;
  tone: number;
}

interface Pebble {
  x: number;
  y: number;
  size: number;
  tone: number;
}

interface AlgaeStem {
  offsetX: number;
  height: number;
  width: number;
  phase: number;
  tone: number;
  lean: number;
}

interface AlgaeCluster {
  x: number;
  stems: AlgaeStem[];
}

interface LightRay {
  x: number;
  width: number;
  phase: number;
  speed: number;
  alpha: number;
}

interface Speck {
  x: number;
  y: number;
  size: number;
  phase: number;
  speed: number;
  alpha: number;
}

interface Bubble {
  x: number;
  y: number;
  size: number;
  speed: number;
  phase: number;
  drift: number;
}

interface SceneLayout {
  sandTop: number;
  sandPhase: number;
  sandPhase2: number;
  rocks: Rock[];
  pebbles: Pebble[];
  algae: AlgaeCluster[];
  rays: LightRay[];
  specks: Speck[];
  bubbles: Bubble[];
}

const ALGAE_COLORS = ['#245c4c', '#2d7159', '#378465', '#45a077'];
const ROCK_COLORS = ['#55615f', '#465354', '#63706d'];
const PEBBLE_COLORS = ['#b79a62', '#8d774d', '#d0b378', '#6f6044'];

export function scenePixelScale(width: number, height: number): number {
  return clamp(Math.min(width, height) / 210, 1.6, 3);
}

export interface FishDrawMetrics {
  width: number;
  height: number;
  scale: number;
}

/**
 * Shared sizing for rendering and pointer hit-testing, so a click lands where
 * the fish actually appears.
 */
export function fishDrawMetrics(
  fish: FishState,
  body: FishBody,
  width: number,
  height: number,
): FishDrawMetrics {
  const sprite = getFishSprite(
    fish.speciesId,
    fish.variant,
    0,
    stageForGrowth(fish.growth),
  );
  const baseScale = scenePixelScale(width, height);
  const depthScale = 0.78 + body.y * 0.42;
  const eatPulse = 1 + body.eatFlash * 0.08;
  const scale =
    baseScale * fishScale(fish.growth) * depthScale * eatPulse;
  return {
    width: sprite.width * scale,
    height: sprite.height * scale,
    scale,
  };
}

export class SceneRenderer {
  private seed = -1;
  private layout: SceneLayout = createLayout(1);

  setSeed(seed: number): void {
    const safeSeed = Math.max(1, Math.floor(seed) || 1);
    if (this.seed === safeSeed) {
      return;
    }
    this.seed = safeSeed;
    this.layout = createLayout(safeSeed);
  }

  draw(
    ctx: CanvasRenderingContext2D,
    state: AquariumState,
    simulation: AquariumSimulation,
    options: RenderOptions,
  ): void {
    this.setSeed(state.sceneSeed);
    const { width, height, time, reducedMotion } = options;

    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;

    this.drawWater(ctx, width, height);
    this.drawRays(ctx, width, height, time, reducedMotion);
    this.drawSpecks(ctx, width, height, time, reducedMotion);
    this.drawSand(ctx, width, height, time);
    this.drawAlgae(ctx, width, height, time, reducedMotion);
    this.drawFood(ctx, simulation.food, width, height, time);
    this.drawFish(
      ctx,
      state,
      simulation.getFishBodies(),
      width,
      height,
      options,
    );
    this.drawParticles(ctx, simulation.particles, width, height);
    this.drawBubbles(ctx, width, height, time, reducedMotion);
    this.drawSurface(ctx, width, time, reducedMotion);
    this.drawVignette(ctx, width, height);
  }

  private drawWater(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
  ): void {
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, '#0e5a6e');
    gradient.addColorStop(0.42, '#0a4356');
    gradient.addColorStop(0.78, '#072f3e');
    gradient.addColorStop(1, '#041d28');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    const glow = ctx.createRadialGradient(
      width * 0.5,
      height * 0.08,
      height * 0.04,
      width * 0.5,
      height * 0.18,
      height * 0.8,
    );
    glow.addColorStop(0, 'rgba(126, 226, 209, 0.16)');
    glow.addColorStop(0.55, 'rgba(69, 166, 160, 0.05)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  }

  private drawRays(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    time: number,
    reducedMotion: boolean,
  ): void {
    const motion = reducedMotion ? 0.08 : 1;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const ray of this.layout.rays) {
      const sway =
        Math.sin(time * ray.speed * motion + ray.phase) * width * 0.018;
      const x = ray.x * width + sway;
      const rayWidth = ray.width * width;
      ctx.globalAlpha = ray.alpha * (reducedMotion ? 0.45 : 1);
      const gradient = ctx.createLinearGradient(0, 0, 0, height * 0.82);
      gradient.addColorStop(0, 'rgba(181, 245, 232, 0.26)');
      gradient.addColorStop(0.6, 'rgba(129, 218, 207, 0.1)');
      gradient.addColorStop(1, 'rgba(129, 218, 207, 0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + rayWidth, 0);
      ctx.lineTo(x + rayWidth * 1.9 + sway, height * 0.84);
      ctx.lineTo(x + rayWidth * 0.25 + sway, height * 0.84);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private drawSpecks(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    time: number,
    reducedMotion: boolean,
  ): void {
    ctx.save();
    for (const speck of this.layout.specks) {
      const drift = reducedMotion
        ? 0
        : Math.sin(time * speck.speed + speck.phase) * width * 0.006;
      ctx.globalAlpha = speck.alpha;
      ctx.fillStyle = '#bfe9df';
      ctx.fillRect(
        Math.round(speck.x * width + drift),
        Math.round(speck.y * height),
        speck.size,
        speck.size,
      );
    }
    ctx.restore();
  }

  private drawSand(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    time: number,
  ): void {
    const { sandTop, sandPhase, sandPhase2 } = this.layout;
    const baseY = sandTop * height;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let x = 0; x <= width + 10; x += 8) {
      const y =
        baseY +
        Math.sin(x * 0.018 + sandPhase) * 4 +
        Math.sin(x * 0.006 + sandPhase2) * 6;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width, height);
    ctx.closePath();

    const gradient = ctx.createLinearGradient(0, baseY - 8, 0, height);
    gradient.addColorStop(0, '#d6b978');
    gradient.addColorStop(0.24, '#c2a263');
    gradient.addColorStop(0.7, '#997c4b');
    gradient.addColorStop(1, '#665232');
    ctx.fillStyle = gradient;
    ctx.fill();

    ctx.strokeStyle = 'rgba(240, 214, 151, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = 0; x <= width + 10; x += 8) {
      const y =
        baseY +
        Math.sin(x * 0.018 + sandPhase) * 4 +
        Math.sin(x * 0.006 + sandPhase2) * 6;
      if (x === 0) {
        ctx.moveTo(x, y + 1);
      } else {
        ctx.lineTo(x, y + 1);
      }
    }
    ctx.stroke();
    ctx.restore();

    const px = Math.max(2, Math.round(scenePixelScale(width, height) * 0.8));

    for (const rock of this.layout.rocks) {
      const x = rock.x * width;
      const rockWidth = rock.width * width;
      const rockHeight = Math.max(10, rock.height * height);
      const y = baseY + 2 + (rock.x % 0.05) * height;
      drawRock(ctx, x, y, rockWidth, rockHeight, px, rock.tone, time);
    }

    for (const pebble of this.layout.pebbles) {
      const x = pebble.x * width;
      const y = baseY + pebble.y * height;
      const size = Math.max(2, pebble.size * px * 0.7);
      ctx.fillStyle = PEBBLE_COLORS[pebble.tone % PEBBLE_COLORS.length];
      ctx.fillRect(Math.round(x), Math.round(y), Math.round(size * 1.6), Math.round(size));
      ctx.fillStyle = 'rgba(255, 240, 198, 0.3)';
      ctx.fillRect(Math.round(x), Math.round(y), Math.round(size), 1);
    }

    ctx.fillStyle = 'rgba(56, 84, 64, 0.22)';
    for (let index = 0; index < 18; index += 1) {
      const x = ((index * 0.173 + sandPhase) % 1) * width;
      const y = baseY + 18 + ((index * 0.37) % 1) * (height - baseY - 24);
      const size = 1 + (index % 3);
      ctx.fillRect(Math.round(x), Math.round(y), size, size);
    }
  }

  private drawAlgae(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    time: number,
    reducedMotion: boolean,
  ): void {
    const baseY =
      this.layout.sandTop * height +
      Math.sin(this.layout.sandPhase) * 2;
    const motion = reducedMotion ? 0.18 : 1;

    for (const cluster of this.layout.algae) {
      for (const stem of cluster.stems) {
        const baseX = (cluster.x + stem.offsetX) * width;
        const stemHeight = stem.height * height;
        const segments = Math.max(4, Math.round(stemHeight / 6));
        const swayStrength = stemHeight * 0.13 * motion;
        const color =
          ALGAE_COLORS[
            (stem.tone + Math.round((stem.height * 10) % 2)) %
              ALGAE_COLORS.length
          ];
        const darkColor = ALGAE_COLORS[stem.tone % 2];

        for (let index = 0; index <= segments; index += 1) {
          const t = index / segments;
          const sway =
            Math.sin(
              time * 0.55 * motion +
                stem.phase +
                t * 2.2 +
                stem.lean,
            ) *
            swayStrength *
            t *
            t;
          const segmentY = baseY - t * stemHeight;
          const segmentX = baseX + sway;
          const segmentWidth = Math.max(2, stem.width * (1 - t * 0.45));

          if (index % 2 === 0) {
            ctx.fillStyle = darkColor;
            ctx.fillRect(
              Math.round(segmentX + 1),
              Math.round(segmentY - 4),
              Math.round(segmentWidth),
              5,
            );
          }

          ctx.fillStyle = color;
          ctx.fillRect(
            Math.round(segmentX - segmentWidth / 2),
            Math.round(segmentY - 6),
            Math.round(segmentWidth),
            7,
          );

          if (index > 1 && index % 4 === 0) {
            const side = index % 8 === 0 ? -1 : 1;
            ctx.fillStyle = color;
            ctx.fillRect(
              Math.round(segmentX + side * segmentWidth),
              Math.round(segmentY - 3),
              Math.round(segmentWidth * 1.4 * side),
              2,
            );
          }
        }
      }
    }
  }

  private drawFood(
    ctx: CanvasRenderingContext2D,
    food: readonly FoodItem[],
    width: number,
    height: number,
    time: number,
  ): void {
    const size = Math.max(
      2,
      Math.round(scenePixelScale(width, height) * 1.15),
    );

    for (const item of food) {
      const fade = clamp((item.ttl - item.age) / 3, 0, 1);
      const bob = item.settled ? Math.sin(time * 2.2 + item.id) * 0.8 : 0;
      const x = Math.round(item.x * width);
      const y = Math.round(item.y * height + bob);

      ctx.globalAlpha = 0.24 * fade;
      ctx.fillStyle = '#ffd47a';
      ctx.fillRect(x - size * 2, y - size * 2, size * 4, size * 4);

      ctx.globalAlpha = fade;
      ctx.fillStyle = '#f6bb5c';
      ctx.fillRect(x - size / 2, y - size / 2, size, size);
      ctx.fillStyle = '#fff1c7';
      ctx.fillRect(x - size / 2, y - size / 2, 1, 1);
    }

    ctx.globalAlpha = 1;
  }

  private drawFish(
    ctx: CanvasRenderingContext2D,
    state: AquariumState,
    bodies: FishBody[],
    width: number,
    height: number,
    options: RenderOptions,
  ): void {
    const fishById = new Map<string, FishState>(
      state.fish.map((fish) => [fish.id, fish]),
    );
    const sorted = [...bodies].sort((left, right) => left.y - right.y);

    for (const body of sorted) {
      const fish = fishById.get(body.fishId);
      if (!fish) {
        continue;
      }

      const stage = stageForGrowth(fish.growth);
      const frame = (Math.floor(Math.max(0, body.tailPhase)) % 3) as TailFrame;
      const sprite = getFishSprite(
        fish.speciesId,
        fish.variant,
        frame,
        stage,
      );
      const metrics = fishDrawMetrics(fish, body, width, height);
      const drawWidth = metrics.width;
      const drawHeight = metrics.height;
      const x = body.x * width;
      const y = body.y * height;

      if (options.selectedFishId === fish.id) {
        ctx.save();
        ctx.globalAlpha = 0.3 + Math.sin(options.time * 3) * 0.08;
        const glow = ctx.createRadialGradient(
          x,
          y,
          drawWidth * 0.1,
          x,
          y,
          drawWidth * 0.48,
        );
        glow.addColorStop(0, 'rgba(255, 231, 160, 0.45)');
        glow.addColorStop(1, 'rgba(255, 231, 160, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.ellipse(
          x,
          y,
          drawWidth * 0.5,
          drawHeight * 0.5,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = '#01161d';
      ctx.beginPath();
      ctx.ellipse(
        x + 2,
        y + drawHeight * 0.34,
        drawWidth * 0.32,
        Math.max(2, drawHeight * 0.1),
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(Math.round(x), Math.round(y));
      if (body.heading < 0) {
        ctx.scale(-1, 1);
      }
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        sprite.canvas,
        -drawWidth / 2,
        -drawHeight / 2,
        drawWidth,
        drawHeight,
      );
      ctx.restore();
    }
  }

  private drawParticles(
    ctx: CanvasRenderingContext2D,
    particles: readonly SceneParticle[],
    width: number,
    height: number,
  ): void {
    for (const particle of particles) {
      const progress = particle.age / particle.ttl;
      const alpha = clamp(1 - progress, 0, 1);
      const x = Math.round(particle.x * width);
      const y = Math.round(particle.y * height);

      if (particle.kind === 'pearl') {
        const pulse = 0.75 + Math.sin(particle.age * 11) * 0.25;
        const size = particle.size + 1;
        ctx.globalAlpha = alpha * 0.3 * pulse;
        ctx.fillStyle = '#ffe9a8';
        ctx.fillRect(x - size * 2, y - size * 2, size * 4, size * 4);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#ffe28c';
        ctx.fillRect(x - size / 2, y - size / 2, size, size);
        ctx.fillStyle = '#fffaf0';
        ctx.fillRect(x - size / 2, y - size / 2, 1, 1);
      } else {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = particle.size > 1 ? '#ffe6a0' : '#d9f7ea';
        const size = particle.size;
        ctx.fillRect(x - size, y, size * 2 + 1, 1);
        ctx.fillRect(x, y - size, 1, size * 2 + 1);
      }
    }

    ctx.globalAlpha = 1;
  }

  private drawBubbles(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    time: number,
    reducedMotion: boolean,
  ): void {
    const bubbles = reducedMotion
      ? this.layout.bubbles.slice(0, 8)
      : this.layout.bubbles;
    const motion = reducedMotion ? 0.25 : 1;

    ctx.save();
    for (const bubble of bubbles) {
      const wrapped =
        ((bubble.y - time * bubble.speed * motion) % 1 + 1) % 1;
      const x =
        bubble.x * width +
        Math.sin(time * 0.7 * motion + bubble.phase) * bubble.drift * width;
      const y = wrapped * height;
      if (y > this.layout.sandTop * height + 4) {
        continue;
      }

      ctx.globalAlpha = 0.2 + (bubble.phase % 0.25);
      ctx.fillStyle = '#bfeee5';
      const size = bubble.size;
      ctx.fillRect(Math.round(x), Math.round(y), size, size);
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#ecfffa';
      ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
    ctx.restore();
  }

  private drawSurface(
    ctx: CanvasRenderingContext2D,
    width: number,
    time: number,
    reducedMotion: boolean,
  ): void {
    const motion = reducedMotion ? 0.2 : 1;
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#bdf6e9';
    for (let index = 0; index < 4; index += 1) {
      const y =
        3 +
        index * 4 +
        Math.sin(time * 0.9 * motion + index * 1.7) * 1.6;
      const offset =
        Math.sin(time * 0.35 * motion + index) * width * 0.02;
      ctx.fillRect(offset, y, width * 0.7, 1);
    }
    ctx.restore();
  }

  private drawVignette(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
  ): void {
    const gradient = ctx.createRadialGradient(
      width * 0.5,
      height * 0.44,
      Math.min(width, height) * 0.25,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72,
    );
    gradient.addColorStop(0, 'rgba(0, 12, 16, 0)');
    gradient.addColorStop(0.7, 'rgba(0, 12, 16, 0.12)');
    gradient.addColorStop(1, 'rgba(0, 8, 12, 0.5)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }
}

function drawRock(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseY: number,
  width: number,
  height: number,
  px: number,
  tone: number,
  time: number,
): void {
  const color = ROCK_COLORS[tone % ROCK_COLORS.length];
  const steps = Math.max(2, Math.round(height / Math.max(2, px)));
  const stepHeight = height / steps;

  ctx.fillStyle = 'rgba(24, 36, 30, 0.25)';
  ctx.fillRect(x - width * 0.1, baseY - 2, width * 1.2, 3);

  for (let row = 0; row < steps; row += 1) {
    const t = row / (steps - 1);
    const inset = Math.round((1 - Math.sin(t * Math.PI)) * width * 0.16);
    ctx.fillStyle = color;
    ctx.fillRect(
      Math.round(x - width / 2 + inset),
      Math.round(baseY - height + row * stepHeight),
      Math.round(width - inset * 2),
      Math.ceil(stepHeight + 0.5),
    );
  }

  ctx.fillStyle = 'rgba(214, 232, 220, 0.16)';
  ctx.fillRect(
    Math.round(x - width * 0.3),
    Math.round(baseY - height + 1),
    Math.round(width * 0.4),
    1,
  );

  if (Math.sin(time * 0.2 + tone) > 0.6) {
    ctx.fillStyle = 'rgba(124, 214, 187, 0.2)';
    ctx.fillRect(
      Math.round(x + width * 0.2),
      Math.round(baseY - height * 0.4),
      2,
      1,
    );
  }
}

function createLayout(seed: number): SceneLayout {
  const random = mulberry32(seed);
  const sandTop = 0.83 + random() * 0.025;

  const rocks: Rock[] = [];
  const rockCount = 3 + Math.floor(random() * 3);
  for (let index = 0; index < rockCount; index += 1) {
    rocks.push({
      x: 0.08 + (index / rockCount) * 0.84 + randomRange(random, -0.04, 0.04),
      width: randomRange(random, 0.07, 0.15),
      height: randomRange(random, 0.028, 0.06),
      tone: Math.floor(random() * ROCK_COLORS.length),
    });
  }

  const pebbles: Pebble[] = [];
  for (let index = 0; index < 18; index += 1) {
    pebbles.push({
      x: random(),
      y: randomRange(random, 0.01, 0.12),
      size: randomRange(random, 1.4, 3.4),
      tone: Math.floor(random() * PEBBLE_COLORS.length),
    });
  }

  const algae: AlgaeCluster[] = [];
  const clusterCount = 4 + Math.floor(random() * 2);
  for (let clusterIndex = 0; clusterIndex < clusterCount; clusterIndex += 1) {
    const stemCount = 2 + Math.floor(random() * 3);
    const stems: AlgaeStem[] = [];
    for (let stemIndex = 0; stemIndex < stemCount; stemIndex += 1) {
      stems.push({
        offsetX: randomRange(random, -0.035, 0.035),
        height: randomRange(random, 0.09, 0.26),
        width: randomRange(random, 2.5, 4.5),
        phase: random() * Math.PI * 2,
        tone: Math.floor(random() * 2),
        lean: randomRange(random, -1.4, 1.4),
      });
    }
    algae.push({
      x: 0.1 + (clusterIndex / Math.max(1, clusterCount - 1)) * 0.8 +
        randomRange(random, -0.05, 0.05),
      stems,
    });
  }

  const rays: LightRay[] = [];
  for (let index = 0; index < 5; index += 1) {
    rays.push({
      x: randomRange(random, 0.02, 0.9),
      width: randomRange(random, 0.035, 0.1),
      phase: random() * Math.PI * 2,
      speed: randomRange(random, 0.05, 0.16),
      alpha: randomRange(random, 0.25, 0.6),
    });
  }

  const specks: Speck[] = [];
  for (let index = 0; index < 26; index += 1) {
    specks.push({
      x: randomRange(random, 0.03, 0.97),
      y: randomRange(random, 0.16, 0.8),
      size: random() < 0.2 ? 2 : 1,
      phase: random() * Math.PI * 2,
      speed: randomRange(random, 0.08, 0.3),
      alpha: randomRange(random, 0.08, 0.3),
    });
  }

  const bubbles: Bubble[] = [];
  for (let index = 0; index < 24; index += 1) {
    bubbles.push({
      x: randomRange(random, 0.04, 0.96),
      y: random(),
      size: 1 + Math.floor(random() * 3),
      speed: randomRange(random, 0.012, 0.04),
      phase: random() * Math.PI * 2,
      drift: randomRange(random, 0.002, 0.012),
    });
  }

  return {
    sandTop,
    sandPhase: random() * Math.PI * 2,
    sandPhase2: random() * Math.PI * 2,
    rocks,
    pebbles,
    algae,
    rays,
    specks,
    bubbles,
  };
}
