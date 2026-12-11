import {
  ADULT_AT,
  JUVENILE_AT,
  type GrowthStage,
} from '../src/model.ts';
import { SPECIES, type FishPalette, type SpeciesId } from '../src/species.ts';

export type TailFrame = 0 | 1 | 2;

export interface FishSprite {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

type Point = readonly [number, number];

const spriteCache = new Map<string, FishSprite>();

export function stageForGrowth(growth: number): GrowthStage {
  if (growth >= ADULT_AT) {
    return 'adult';
  }
  if (growth >= JUVENILE_AT) {
    return 'juvenile';
  }
  return 'fry';
}

export function getFishSprite(
  speciesId: SpeciesId,
  variant: number,
  frame: TailFrame,
  stage: GrowthStage,
): FishSprite {
  const key = `${speciesId}:${variant}:${frame}:${stage}`;
  const cached = spriteCache.get(key);
  if (cached) {
    return cached;
  }

  const species = SPECIES[speciesId];
  const palette = species.palettes[variant] ?? species.palettes[0];
  const sprite =
    speciesId === 'goldfish'
      ? drawGoldfish(palette, frame, stage)
      : speciesId === 'guppy'
        ? drawGuppy(palette, frame, stage)
        : drawAngelfish(palette, frame, stage);

  spriteCache.set(key, sprite);
  return sprite;
}

export function clearSpriteCache(): void {
  spriteCache.clear();
}

function createSprite(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  sprite: FishSprite;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D is unavailable.');
  }
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx, sprite: { canvas, width, height } };
}

function fillEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
): void {
  ctx.fillStyle = color;
  const top = Math.floor(cy - ry);
  const bottom = Math.ceil(cy + ry);
  for (let y = top; y <= bottom; y += 1) {
    const dy = (y + 0.5 - cy) / ry;
    if (Math.abs(dy) > 1) {
      continue;
    }
    const span = rx * Math.sqrt(1 - dy * dy);
    const x0 = Math.round(cx - span);
    const x1 = Math.round(cx + span);
    if (x1 > x0) {
      ctx.fillRect(x0, y, x1 - x0, 1);
    }
  }
}

function fillPolygon(
  ctx: CanvasRenderingContext2D,
  points: readonly Point[],
  color: string,
): void {
  if (points.length < 3) {
    return;
  }

  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const [, y] of points) {
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }

  ctx.fillStyle = color;
  const top = Math.floor(minY);
  const bottom = Math.ceil(maxY);

  for (let y = top; y <= bottom; y += 1) {
    const sampleY = y + 0.5;
    const crossings: number[] = [];
    for (let index = 0; index < points.length; index += 1) {
      const [x1, y1] = points[index];
      const [x2, y2] = points[(index + 1) % points.length];
      if (
        (y1 <= sampleY && y2 > sampleY) ||
        (y2 <= sampleY && y1 > sampleY)
      ) {
        const t = (sampleY - y1) / (y2 - y1);
        crossings.push(x1 + t * (x2 - x1));
      }
    }

    crossings.sort((left, right) => left - right);
    for (let index = 0; index + 1 < crossings.length; index += 2) {
      const x0 = Math.round(crossings[index]);
      const x1 = Math.round(crossings[index + 1]);
      if (x1 > x0) {
        ctx.fillRect(x0, y, x1 - x0, 1);
      }
    }
  }
}

function scalePoints(
  points: readonly Point[],
  cx: number,
  cy: number,
  factor: number,
): Point[] {
  return points.map(([x, y]) => [
    cx + (x - cx) * factor,
    cy + (y - cy) * factor,
  ]);
}

function drawLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  thickness = 1,
): void {
  let x = Math.round(x0);
  let y = Math.round(y0);
  const targetX = Math.round(x1);
  const targetY = Math.round(y1);
  const dx = Math.abs(targetX - x);
  const dy = Math.abs(targetY - y);
  const stepX = x < targetX ? 1 : -1;
  const stepY = y < targetY ? 1 : -1;
  let error = dx - dy;

  ctx.fillStyle = color;
  for (;;) {
    ctx.fillRect(x, y, thickness, thickness);
    if (x === targetX && y === targetY) {
      break;
    }
    const doubled = error * 2;
    if (doubled > -dy) {
      error -= dy;
      x += stepX;
    }
    if (doubled < dx) {
      error += dx;
      y += stepY;
    }
  }
}

function drawEye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius = 1,
): void {
  ctx.fillStyle = '#10181b';
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  ctx.fillStyle = '#f8fbf4';
  ctx.fillRect(x - radius, y - radius, 1, 1);
}

function highlight(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
  alpha: number,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  fillEllipse(ctx, cx, cy, rx, ry, color);
  ctx.restore();
}

function stageFinScale(stage: GrowthStage): number {
  if (stage === 'adult') {
    return 1.2;
  }
  if (stage === 'fry') {
    return 0.72;
  }
  return 1;
}

function drawGoldfish(
  palette: FishPalette,
  frame: TailFrame,
  stage: GrowthStage,
): FishSprite {
  const { canvas, ctx, sprite } = createSprite(34, 22);
  const cx = 19;
  const cy = 11;
  const fin = stageFinScale(stage);

  const tailRoot: Point = [11, cy];
  const spread = (frame === 1 ? 6.8 : frame === 2 ? 5.2 : 5.8) * fin;
  const tipX = frame === 1 ? 0 : frame === 2 ? 2 : 1;
  const tail: Point[] = [
    tailRoot,
    [tipX, cy - spread],
    [7, cy],
    [tipX, cy + spread],
  ];
  fillPolygon(ctx, scalePoints(tail, 7, cy, 1.08), palette.shade);
  fillPolygon(ctx, scalePoints(tail, 7, cy, 0.9), palette.fin);
  fillPolygon(
    ctx,
    scalePoints(
      [
        tailRoot,
        [tipX + 1, cy - spread * 0.5],
        [7, cy],
        [tipX + 1, cy + spread * 0.5],
      ],
      8,
      cy,
      0.75,
    ),
    palette.finLight,
  );

  const dorsal: Point[] = [
    [12, cy - 4],
    [18, cy - 9 * fin],
    [24, cy - 4],
  ];
  fillPolygon(ctx, scalePoints(dorsal, 18, cy, 1.1), palette.shade);
  fillPolygon(ctx, dorsal, palette.finLight);

  fillEllipse(ctx, cx, cy, 10.8, 7.4, palette.shade);
  fillEllipse(ctx, cx, cy, 9.6, 6.2, palette.body);
  fillEllipse(ctx, cx + 1, cy + 2, 7.6, 4.1, palette.belly);
  highlight(ctx, cx - 1, cy - 2.4, 5.8, 1.7, palette.finLight, 0.28);

  ctx.fillStyle = palette.accent;
  for (const [x, y] of [
    [15, 8],
    [19, 7],
    [22, 9],
    [17, 12],
    [20, 13],
  ] as const) {
    ctx.fillRect(x, y, 1, 1);
  }

  fillPolygon(
    ctx,
    [
      [20, cy + 3],
      [25, cy + 6],
      [19, cy + 5.5],
    ],
    palette.finLight,
  );
  drawLine(ctx, 24, cy + 6, 26, cy + 7, palette.shade, 1);

  drawEye(ctx, 26, cy - 2);
  ctx.fillStyle = palette.shade;
  ctx.fillRect(cx + 10, cy + 1, 2, 1);
  ctx.fillStyle = palette.accent;
  ctx.fillRect(cx + 11, cy + 1, 1, 1);

  return sprite;
}

function drawGuppy(
  palette: FishPalette,
  frame: TailFrame,
  stage: GrowthStage,
): FishSprite {
  const { canvas, ctx, sprite } = createSprite(30, 18);
  const cx = 19;
  const cy = 9;
  const fin = stageFinScale(stage);

  const tipY = (frame === 1 ? 8.2 : frame === 2 ? 6.3 : 6.8) * fin;
  const tipX = frame === 1 ? -1 : frame === 2 ? 1 : 0;
  const rootX = 12;
  const tail: Point[] = [
    [rootX, cy],
    [tipX, cy - tipY],
    [7, cy],
    [tipX, cy + tipY],
  ];
  fillPolygon(ctx, scalePoints(tail, 7, cy, 1.08), palette.shade);
  fillPolygon(ctx, scalePoints(tail, 7, cy, 0.9), palette.fin);
  for (const offset of [-0.55, 0, 0.55]) {
    drawLine(
      ctx,
      rootX - 1,
      cy,
      tipX + 4,
      cy + tipY * offset,
      palette.finLight,
    );
  }
  ctx.fillStyle = palette.accent;
  ctx.fillRect(tipX + 5, cy - 1, 1, 1);
  ctx.fillRect(tipX + 7, cy + 2, 1, 1);

  fillPolygon(
    ctx,
    [
      [15, cy - 3],
      [18, cy - 7 * fin],
      [21, cy - 2.5],
    ],
    palette.finLight,
  );

  fillEllipse(ctx, cx, cy, 7.4, 4.6, palette.shade);
  fillEllipse(ctx, cx, cy, 6.3, 3.6, palette.body);
  fillEllipse(ctx, cx + 1, cy + 1.2, 4.6, 2.2, palette.belly);
  highlight(ctx, cx - 1, cy - 1.2, 3.8, 1.1, palette.finLight, 0.3);

  ctx.fillStyle = palette.accent;
  ctx.fillRect(cx - 2, cy - 1, 1, 1);
  ctx.fillRect(cx + 1, cy + 1, 1, 1);

  fillPolygon(
    ctx,
    [
      [21, cy + 2],
      [25, cy + 4],
      [21, cy + 3.5],
    ],
    palette.finLight,
  );

  drawEye(ctx, 25, cy - 1, 1);
  ctx.fillStyle = palette.shade;
  ctx.fillRect(cx + 8, cy + 1, 1, 1);

  return sprite;
}

function drawAngelfish(
  palette: FishPalette,
  frame: TailFrame,
  stage: GrowthStage,
): FishSprite {
  const { canvas, ctx, sprite } = createSprite(36, 34);
  const cx = 19;
  const cy = 17;
  const fin = stageFinScale(stage);

  const tipY = (frame === 1 ? 7.2 : frame === 2 ? 5.6 : 6.4) * fin;
  const tipX = frame === 1 ? 1 : frame === 2 ? 4 : 2;
  const tail: Point[] = [
    [11, cy],
    [tipX, cy - tipY],
    [8, cy],
    [tipX, cy + tipY],
  ];
  fillPolygon(ctx, scalePoints(tail, 8, cy, 1.08), palette.shade);
  fillPolygon(ctx, scalePoints(tail, 8, cy, 0.88), palette.fin);

  const topFin: Point[] = [
    [14, cy - 5],
    [19, cy - 15 * fin],
    [24, cy - 5],
  ];
  fillPolygon(ctx, scalePoints(topFin, 19, cy - 5, 1.1), palette.shade);
  fillPolygon(ctx, topFin, palette.finLight);

  const bottomFin: Point[] = [
    [14, cy + 5],
    [18, cy + 15 * fin],
    [24, cy + 5],
  ];
  fillPolygon(ctx, scalePoints(bottomFin, 19, cy + 5, 1.1), palette.shade);
  fillPolygon(ctx, bottomFin, palette.fin);

  const outline: Point[] = [
    [19, cy - 12],
    [26, cy - 3],
    [23, cy + 8],
    [19, cy + 11],
    [14, cy + 8],
    [11, cy - 3],
  ];
  fillPolygon(ctx, scalePoints(outline, 19, cy, 1.08), palette.shade);
  const body = scalePoints(outline, 19, cy, 0.94);
  fillPolygon(ctx, body, palette.body);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(body[0][0], body[0][1]);
  for (let index = 1; index < body.length; index += 1) {
    ctx.lineTo(body[index][0], body[index][1]);
  }
  ctx.closePath();
  ctx.clip();

  ctx.globalAlpha = 0.5;
  ctx.fillStyle = palette.shade;
  ctx.fillRect(16, cy - 12, 2, 24);
  ctx.fillRect(22, cy - 9, 1, 18);
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = palette.accent;
  ctx.fillRect(18, cy - 10, 1, 19);
  ctx.globalAlpha = 1;
  fillEllipse(ctx, 18, cy + 5, 5.4, 4.2, palette.belly);
  ctx.restore();

  highlight(ctx, 19, cy - 3, 4.4, 2.4, palette.finLight, 0.18);

  fillPolygon(
    ctx,
    [
      [22, cy + 2],
      [27, cy + 6],
      [21, cy + 5],
    ],
    palette.fin,
  );

  drawEye(ctx, 25, cy - 4, 1);
  ctx.fillStyle = palette.accent;
  ctx.fillRect(25, cy + 3, 2, 1);

  return sprite;
}
