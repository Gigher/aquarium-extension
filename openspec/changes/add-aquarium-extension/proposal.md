# Proposal

## Why

Developers spend long stretches inside VS Code, and a tiny, low-stakes virtual pet gives them a calm break without leaving the editor. A pixel-art aquarium that lives in the sidebar turns idle moments into a cozy care loop: watch the fish, drop some food, and raise them over time.

## What Changes

- Scaffold a new VS Code extension (`aquarium`) written in TypeScript and bundled with esbuild.
- Add an Activity Bar item and a webview-based aquarium view: a pixel-art underwater scene with swimming fish, swaying algae, rising bubbles, light rays, sand, and drifting food.
- Implement the fish care loop:
  - Feed by clicking the water or using the **Feed** button/command; food sinks and fish swim over to eat it.
  - Hunger decreases with real time; fish never die, but hungry fish become sluggish and show a hungry indicator.
  - Eating restores hunger and grows fish through three stages: fry → juvenile → adult, with size increasing per stage.
  - Happy adult fish produce pearls over time; pearls are spent to adopt new fish (tank limited to 8 fish).
  - No hard fail state: fish cannot starve to death, and growth is never lost.
- Add three fish species (goldfish, guppy, angelfish) with palette variants, randomized names, and a small adoption picker showing cost and available pearls.
- Click a fish to see its name, species, hunger, and growth progress.
- Persist the tank in extension `globalState` and apply bounded offline progress (hunger decay, a capped pearl trickle) when the view reopens.
- Register commands **Open Aquarium**, **Feed Fish**, **Adopt Fish**, and **Reset Tank**, plus a status bar indicator that nudges when fish are hungry.
- Add model unit tests, a `.vsix` packaging pipeline, README, and F5 debug configuration.

Out of scope for this change: cloud sync, audio, fish death/breeding, decorations shop, social features, and localization beyond English UI copy.

## Capabilities

### New Capabilities

- `fish-care`: Rules of the aquarium inhabitants — fish identity, hunger, feeding outcomes, growth stages, pearl generation, adoption limits/costs, persistence, and offline progression.
- `aquarium-view`: The VS Code-facing experience — Activity Bar entry, webview aquarium rendering and animations, HUD controls, fish details/adoption UI, commands, status bar indicator, and accessibility/motion behavior.

### Modified Capabilities

<!-- No existing capabilities; this is a greenfield extension. -->

## Impact

- Adds a new TypeScript VS Code extension project: `package.json`, extension host source, webview source, build tooling, tests, and documentation.
- Uses VS Code APIs: `WebviewViewProvider`, commands, `globalState`, status bar, and message passing. No network access, telemetry, or runtime npm dependencies.
- Target: VS Code `^1.90.0`, desktop and remote-capable webviews (no Node APIs required inside the webview).
- New configuration surface is intentionally minimal; no user settings in the first release.
- Visual assets are generated at runtime from code (pixel sprites and canvas-drawn scenery), so no binary artwork is required.
