# Aqua Dev

A calm pixel-art aquarium for VS Code. Feed your fish, watch them grow, and
collect pearls to adopt new friends while you code.

## The care loop

- Click anywhere in the water to drop a pellet, or use **Feed Fish** to scatter
  a small pinch. Hungry fish swim over and eat; full fish ignore food.
- Hunger slowly drains while the tank is open. Fish never die — a very hungry
  fish simply moves a little slower and stops earning pearls.
- Each pellet adds a small amount of growth. Fish grow from fry to juvenile at
  33 growth and to adult at 66 growth. Growth never decreases.
- Adult fish with hunger at 40 or above earn one pearl every 12 minutes. Pearls
  keep accruing while VS Code is closed, up to a 6-pearl offline cap; hunger
  decay pauses after 8 hours away.

## Adoption

- Open **Adopt** to pick a species and palette. Adoption costs
  `4 + 2 × (fish count − 2)` pearls, so the first extra fish costs 6 and the
  price rises as the tank fills.
- The tank holds up to 8 fish. The dialog shows the current cost and balance,
  and explains whether adoption is blocked by pearls or capacity.
- New fish arrive as fry with the rest of the tank.

## Development

```bash
npm install
npm run build
npm test
npm run preview
```

`npm run preview` builds a mock-host harness and captures headless screenshots
to `preview/out/`, while validating resizing, visibility pausing, feeding,
details, adoption states, and keyboard navigation.

Press `F5` in VS Code to launch the Extension Development Host.

## Commands

- **Aqua Dev: Open Aquarium** — focus the tank in the Activity Bar.
- **Aqua Dev: Feed Fish** — open the tank and release a pinch of food.
- **Aqua Dev: Adopt Fish** — open the tank and pick a new friend.
- **Aqua Dev: Reset Tank** — confirm and start over with a fresh tank.

The status bar shows the fish count, warns when fish are hungry, and opens the
tank when clicked.

## License

MIT
