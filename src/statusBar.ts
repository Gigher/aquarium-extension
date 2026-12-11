import { countHungryFish, type AquariumState } from './model.ts';

export interface StatusBarSummary {
  text: string;
  tooltip: string;
  ariaLabel: string;
  hungryFish: number;
}

/**
 * Pure formatting for the status bar, kept free of the VS Code API so it can
 * be covered by the Node test runner.
 */
export function formatStatusBar(state: AquariumState): StatusBarSummary {
  const fishCount = state.fish.length;
  const hungryFish = countHungryFish(state);

  const text =
    hungryFish > 0
      ? `$(warning) ${hungryFish} hungry · ${fishCount} fish`
      : `$(droplet) ${fishCount} fish`;

  const tooltipLines = [
    `Aqua Dev · ${fishCount} fish · ${state.pearls} pearls`,
  ];
  if (hungryFish > 0) {
    tooltipLines.push(
      `${hungryFish} ${hungryFish === 1 ? 'fish is' : 'fish are'} hungry.`,
    );
  }

  const ariaLabel =
    hungryFish > 0
      ? `${hungryFish} hungry fish. ${fishCount} fish, ${state.pearls} pearls.`
      : `${fishCount} fish, ${state.pearls} pearls.`;

  return {
    text,
    tooltip: tooltipLines.join('\n'),
    ariaLabel,
    hungryFish,
  };
}
