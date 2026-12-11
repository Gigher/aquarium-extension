import './sprite-matrix.css';

import {
  STAGE_LABELS,
  type GrowthStage,
} from '../src/model.ts';
import { SPECIES_LIST, type SpeciesDefinition } from '../src/species.ts';
import {
  getFishSprite,
  type TailFrame,
} from '../webview/sprites.ts';

const STAGES: GrowthStage[] = ['fry', 'juvenile', 'adult'];
const FRAMES: TailFrame[] = [0, 1, 2];
const SCALE = 3;

function element<K extends keyof HTMLElementTagNameMap>(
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

function renderSprite(
  species: SpeciesDefinition,
  variant: number,
  stage: GrowthStage,
  frame: TailFrame,
): HTMLElement {
  const sprite = getFishSprite(species.id, variant, frame, stage);
  const canvas = element('canvas', 'sprite-canvas');
  canvas.width = sprite.width * SCALE;
  canvas.height = sprite.height * SCALE;
  const context = canvas.getContext('2d');
  if (context) {
    context.imageSmoothingEnabled = false;
    context.drawImage(
      sprite.canvas,
      0,
      0,
      canvas.width,
      canvas.height,
    );
  }

  const cell = element('figure', 'sprite-cell');
  const caption = element('figcaption', 'sprite-caption');
  caption.append(
    element('span', 'sprite-stage', STAGE_LABELS[stage]),
    element('span', 'sprite-frame', `f${frame}`),
    element(
      'span',
      'sprite-size',
      `${sprite.width}×${sprite.height}`,
    ),
  );
  cell.append(canvas, caption);
  return cell;
}

const root = document.getElementById('sprite-preview');
if (root) {
  const heading = element('header', 'sprite-header');
  heading.append(
    element('h1', 'sprite-title', 'Aqua Dev sprite matrix'),
    element(
      'p',
      'sprite-lede',
      'Every species, palette, growth stage, and tail frame at 3× pixel scale.',
    ),
  );
  root.append(heading);

  for (const species of SPECIES_LIST) {
    const section = element('section', 'species-block');
    const sectionHeader = element('header', 'species-block-header');
    sectionHeader.append(
      element('h2', 'species-block-title', species.name),
      element('p', 'species-block-tagline', species.tagline),
    );
    section.append(sectionHeader);

    const variantGrid = element('div', 'variant-grid');
    species.palettes.forEach((palette, variant) => {
      const variantBlock = element('article', 'variant-block');
      const variantHeader = element('header', 'variant-block-header');
      const swatch = element('span', 'palette-chip');
      swatch.style.background = `linear-gradient(135deg, ${palette.body}, ${palette.fin})`;
      variantHeader.append(
        swatch,
        element('h3', 'variant-name', palette.name),
      );
      variantBlock.append(variantHeader);

      const grid = element('div', 'frame-grid');
      for (const stage of STAGES) {
        for (const frame of FRAMES) {
          grid.append(
            renderSprite(species, variant, stage, frame),
          );
        }
      }
      variantBlock.append(grid);
      variantGrid.append(variantBlock);
    });

    section.append(variantGrid);
    root.append(section);
  }
}
