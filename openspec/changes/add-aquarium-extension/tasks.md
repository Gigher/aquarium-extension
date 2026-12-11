# Tasks

## 1. Project Scaffolding

- [x] 1.1 Create `package.json` (extension identity `aqua-dev`, VS Code `^1.90.0`, main entry, scripts `build`/`watch`/`check`/`test`/`package`, dev dependencies `typescript`, `esbuild`, `@vscode/vsce`, `@types/vscode`, `@types/node`), strict `tsconfig.json`, `esbuild.mjs` for the extension and webview bundles, `.gitignore`, and `.vscodeignore`; verify `npm install`, `npm run check`, and `npm run build` succeed.
- [x] 1.2 Add a minimal `src/extension.ts` activation stub, `media/aquarium.svg` Activity Bar icon, `.vscode/launch.json`, `.vscode/tasks.json`, `LICENSE` (MIT), and a README skeleton; verify F5 launches an Extension Development Host with no activation errors.
- [x] 1.3 Add test infrastructure for Node's built-in runner (include `tests/` in `tsconfig`, verify `npm test` runs an empty smoke test successfully) and confirm the build output paths are ignored by git but included in the VSIX.

## 2. Shared Fish Model

- [x] 2.1 Implement `src/species.ts` (three species with names, flavor text, palette variants, and a unique name pool) and the pure state types, `createStarterState(seed)`, and prominent constants in `src/model.ts`; verify tests cover a two-fish starter tank, unique names, valid species/palettes, and starting pearl balance.
- [x] 2.2 Implement hunger decay, pellet consumption, growth accumulation, stage derivation, size scaling, and hungry-state helpers in `src/model.ts`; verify tests cover clamping at 0/100, full fish ignoring food, growth never decreasing, and fry/juvenile/adult thresholds.
- [x] 2.3 Implement pearl eligibility/generation and the adoption cost/adoption operations; verify tests cover adults only, hungry adults pausing pearls, cost progression, successful adoption, insufficient pearls, and tank capacity.
- [x] 2.4 Implement `applyElapsedTime` for offline progression with injected clock values; verify tests cover hunger decay cap, capped pearl gain, unchanged growth, no deaths, and negative/clock-skew elapsed time.
- [x] 2.5 Implement state validation/sanitization and a lossless snapshot round-trip (including scene seed, onboarding flag, fish identities, and timers); verify tests reject malformed fish, unknown species, out-of-range values, and unsupported schema versions while accepting a valid saved tank.

## 3. Persistence And Extension Shell

- [x] 3.1 Implement `src/store.ts` with a testable `Memento`-like interface: load/validate state, apply offline progress, debounce/rate-limit saves, flush on demand, recover from corrupt data, and expose the current state; verify unit tests with a fake memento cover load, valid save, throttling, corrupt recovery, and reset.
- [x] 3.2 Implement `src/messages.ts` and `src/viewProvider.ts` with the webview HTML shell, strict CSP nonce, `localResourceRoots`, ready handshake, init state delivery, snapshot validation, and a command queue for actions posted before readiness; verify F5 opens the Aquarium view with no CSP console errors and a placeholder webview receives the initial state.
- [x] 3.3 Add the `aquarium` Activity Bar container, `aquarium.view` contribution, **Open Aquarium** and **Reset Tank** commands, and a status bar indicator whose text/tooltip updates from stored state; add pure status formatting tests and document the commands in the README; verify F5 shows the Activity Bar icon, status bar item, and reset confirmation flow.

## 4. Aquarium Rendering

- [x] 4.1 Implement the webview bootstrap (`webview/main.ts`), host message handling, CSS layout shell, resize handling, and a visibility-aware frame loop that pauses when hidden; add a mock-host preview harness for browser/headless screenshots; verify the built webview loads with mock state, resizes without resetting, and stops requesting frames when hidden.
- [x] 4.2 Implement procedural sprite generation in `webview/sprites.ts` for goldfish, guppy, and angelfish across palette variants, growth sizes, and tail frames; add a preview page rendering the whole sprite matrix and verify screenshots show distinct, readable silhouettes and no blurry scaling.
- [x] 4.3 Implement the layered scene renderer in `webview/renderer.ts`: water gradient, light rays, sand with pebbles/rocks, swaying algae clusters, ambient bubbles, vignette, and deterministic `sceneSeed` placement; verify screenshots at a narrow sidebar size and a larger view, and confirm reduced-motion mode substantially tones down ambient animation.
- [x] 4.4 Implement fish runtime behavior (wander targets, wall avoidance, depth sorting, hunger-dependent speed, tail animation) and food physics (placement, sinking, settling, fading, seeking, eating, sparkle feedback) in `webview/simulation.ts`; verify in the preview harness that fish swim smoothly, chase food when hungry, ignore food when full, and show eating feedback.
- [x] 4.5 Build the HUD overlay with pearl balance, fish count/capacity, **Feed** and **Adopt** controls, pearl-rise/+1 animation, first-run hint, and toasts; verify values update in the preview harness, the layout fits narrow widths without horizontal scrolling, and the hint hides after feeding.

## 5. Details, Adoption UI, Accessibility

- [x] 5.1 Implement canvas hit-testing so clicking a fish opens a live details card (name, species, stage, hunger, growth) while clicking water drops food; verify pointer selection, live stat updates, close button, outside click, and Escape dismissal in the preview harness.
- [x] 5.2 Implement the adoption modal with canvas previews, palette swatches, current cost/balance, disabled reasons, cancel/confirm, and successful fish introduction; verify each adoption success/blocked/cancel scenario and document the care loop and adoption rules in the README.
- [x] 5.3 Add keyboard focus styling and labels for feed, adopt, and modal controls, a polite live region for pearl gains and adoption errors, and `prefers-reduced-motion` handling; verify tab navigation can operate feed/adopt and that reduced-motion screenshots keep the care loop legible.

## 6. End-To-End Integration

- [ ] 6.1 Wire **Feed Fish** and **Adopt Fish** commands through the view provider so they focus a hidden view, wait for readiness, and trigger the correct action; verify from the Command Palette with the sidebar closed that feeding and the adoption picker both work.
- [ ] 6.2 Complete live snapshot persistence: periodic and event-driven syncs, hide/unload flush, offline progression on view resume, and status bar updates after eating/adoption/hunger changes; verify reloading VS Code restores fish, hunger, growth, pearls, and hint state, and that time spent hidden yields bounded offline progress.
- [ ] 6.3 Wire corrupt-state recovery and reset end-to-end: inject invalid `globalState`, confirm a fresh starter tank and logged warning, then verify confirmed reset and canceled reset from the Command Palette.
- [ ] 6.4 Run an integration pass through the Extension Development Host covering first run, click-to-feed, button feed, fish details, adoption success and both blocked states, hungry status bar warning, hide/show, reload, and reset; record any defects and fix them before packaging.

## 7. Delivery

- [ ] 7.1 Run `npm run check`, `npm test`, and `npm run build`, then capture final preview screenshots at sidebar and expanded sizes; verify no type errors, all model tests pass, bundles build, and the screenshots match the intended pixel-art look.
- [ ] 7.2 Add the final README sections (install from VSIX, F5 development, troubleshooting) and package with `npm run package`; verify the `.vsix` contains `dist/`, `media/`, `package.json`, README, LICENSE, and no source/tests/tooling, then install it into a clean VS Code profile and launch the aquarium.

## Workflow follow-up

- Review the artifacts and implementation, then archive the change with OpenSpec after the plan is verified.
- Sync/archive will create the main `fish-care` and `aquarium-view` specs; verify the archived change and spec contents afterward.
