# Design

## Context

This is a greenfield VS Code extension; the repository currently contains only OpenSpec configuration and this change. There is no existing code, API, or data store to integrate with. The only hard constraints are VS Code's extension/webview sandbox, the desire for a small always-available window, and the visual direction from the request: 2D sprites, a few plants, bubbles, calm developer-friendly vibes.

The aquarium should feel alive immediately, but it must also be inexpensive to run in the background and safe to leave open all day. That pushes the design toward a canvas-rendered scene in a sidebar webview, a lightweight simulation owned by the webview, and host-side persistence of a compact serializable state.

## Goals / Non-Goals

**Goals:**

- A polished, full-bleed pixel-art aquarium in an Activity Bar view that works at typical sidebar widths.
- A care loop that is legible within seconds: click water → fish eat → hunger and growth change → pearls fund new fish.
- Smooth fish and particle animation at 60 fps on an ordinary laptop, with rendering paused when the view is hidden.
- Deterministic, testable life rules separated from rendering and VS Code APIs.
- Safe persistence across reloads with bounded offline progression and corrupt-state recovery.
- Commands and a status bar that make the tank reachable even when the sidebar is closed.
- No runtime dependencies, no network, no telemetry, and no required binary art assets.

**Non-Goals:**

- Marketplace publishing assets, localization, audio, and settings UI.
- Editor-area panel or multiple simultaneous tank views.
- Multi-window synchronization guarantees.
- A decoration shop, breeding, fish death, or social features.
- Realistic fluid or full physics simulation.

## Decisions

### 1. Presentation: Activity Bar webview view, full-bleed canvas

Use a custom Activity Bar container (`aquarium`) with a single `WebviewView` (`aquarium.view`). The webview owns a canvas that fills the available view; HUD elements are HTML overlays above the canvas. This gives an always-available "small window" that fits the request better than a large editor tab. Register the provider with `webviewOptions.retainContextWhenHidden: true` so hiding/revealing the sidebar does not reset the DOM or animation state.

Alternatives considered:

- **Editor-area `WebviewPanel`:** roomier but competes with the user's editor tabs and feels less like a cozy companion.
- **TreeView/status bar-only UI:** cannot deliver the visual scene or direct feeding interaction.

The webview uses a restrictive CSP, a per-load nonce for the script, and `localResourceRoots` limited to the extension's `media` directory. The HTML shell is generated in the extension host.

### 2. Simulation ownership: webview runs the world, extension host persists and orchestrates

The webview owns the live simulation (fish positions, food, particles, frame loop) because input and animation must respond immediately. The extension host owns persistence, commands, validation, and the status bar. A pure shared model module (`src/model.ts`) holds all life rules, so both sides compute hunger, growth, pearls, adoption, and offline progression identically. The webview imports the same module as the host.

The webview sends full state snapshots to the host:

- periodically (about every 5 seconds while visible),
- after meaningful changes (eat, adoption, hint dismissal),
- immediately before hiding/unloading.

The host validates, clamps, and stores the snapshot. This avoids a chatty per-frame message bridge and keeps the visual simulation out of the extension host.

Alternatives considered:

- **Host-authoritative ticking:** simpler validation but adds message latency to feeding/interaction and requires duplicating movement logic or sending particles over the wire.
- **No shared model:** quick at first, but offline progression and command-triggered actions would drift from live behavior.

### 3. Rendering: canvas 2D with procedural pixel sprites

Render the entire tank in one `<canvas>` at device pixel ratio (capped at 2). Both the low-resolution sprite cache and the scenery use a snapped pixel grid (`pixelScale` roughly 2–4 CSS px) with `imageSmoothingEnabled = false`, producing crisp pixel art without external image files.

- Fish sprites are generated procedurally into offscreen canvases: per species × palette variant × tail frame. The renderer only blits cached sprites, scales them by stage and depth, and flips them for direction.
- Three species get distinct silhouettes: round goldfish with a fan tail, slim fast guppy with a large colorful tail, and tall angelfish with long fins and stripes.
- Variants recolor palette slots, so each species has several looks without new art.
- Scenery is layered: water gradient → light rays → background particles → algae/rocks/sand → food → fish (sorted by vertical position) → bubbles/sparkles → foreground vignette. Static geometry is deterministic from a saved `sceneSeed` so the tank looks consistent between sessions.
- Ambient particles are capped (bubbles ≤ 40, food ≤ 20, sparkles ≤ 30) and delta time is clamped to keep the simulation stable after tab throttling.

Alternatives considered:

- **PNG/SVG sprite sheets:** potentially prettier hand art, but requires binary assets, licensing/bookkeeping, and extra recolor work. Procedural sprites keep the extension self-contained and make palette variants trivial.
- **DOM/SVG animation:** easier text/accessibility, but hundreds of nodes and filters make bubble/food effects and 60 fps less predictable.
- **Canvas at full resolution without pixel snapping:** loses the requested sprite aesthetic and can look blurry.

### 4. Visual and interaction design

The tank is a full-bleed portrait-friendly scene rather than a framed card:

- Palette: deep teal water (`#062a36` → `#0b4f63`), sandy gold floor, muted green algae, warm coral accents, and pearl white/gold highlights.
- Top HUD: pearl balance pill, fish count pill, and a subtle tank name. Bottom HUD: primary **Feed** button (coral) and **Adopt** button (pearl gold) showing the current cost. Buttons use chunky borders, letter-spaced labels, and VS Code theme variables for focus rings so they remain legible in light and dark themes.
- Clicking water drops food at the pointer; clicking a fish opens its details card. Fish hit-testing uses padded sprite bounds and takes priority over feeding at that point.
- The fish details card is a bottom sheet inside the webview with name, species badge, stage, animated hunger/growth bars, and a close button. It updates live and closes on outside click or `Escape`.
- The adoption picker is a modal overlay with three species cards, each showing a canvas preview and selectable palette swatches, plus the current cost and balance. Confirmation is disabled with an explicit reason when the tank is full or pearls are short.
- First-run hint is a small speech bubble near the bottom (“Click the water to feed your fish”). It disappears permanently after the first feed or adoption via `onboardingHintDismissed`.
- Pearls earned by adult fish rise as a glowing particle and are auto-collected; the HUD pulses and shows a `+1` toast. This keeps the idle loop satisfying without requiring extra clicks.
- Ambient animation respects `prefers-reduced-motion`: light rays and bubble frequency are reduced, tails animate more gently, but fish movement, feeding, and controls stay functional.
- HUD and details use the VS Code UI font; numeric counters use the editor monospace font. UI copy is English for this release.

### 5. State model and tuning

All state is plain JSON, versioned, and small:

```ts
interface AquariumState {
  schemaVersion: 1;
  sceneSeed: number;
  pearls: number;
  fish: FishState[];
  onboardingHintDismissed: boolean;
  createdAt: number;
  savedAt: number;
  nextFishId: number;
}

interface FishState {
  id: string;
  name: string;
  speciesId: 'goldfish' | 'guppy' | 'angelfish';
  variant: number;
  hunger: number; // 0..100
  growth: number; // 0..100
  pearlProgressMs: number; // only advances while adult and content
  bornAt: number;
}
```

Derived values (stage, size, adoption cost, hungry flag) are computed, not stored, to avoid drift. Initial tuning:

| Constant | Value | Effect |
| --- | --- | --- |
| Starting fish | 2 | One fry and one juvenile for visual variety |
| Starting pearls | 6 | Enough for one adoption |
| Max fish | 8 | Keeps the tank readable and the scene performant |
| Adoption cost | `4 + 2 × (fishCount − 2)` | 4, 6, 8… pearls as the tank fills |
| Hunger decay | 0.5 / minute | Full → empty in ~3 h 20 min |
| Hungry threshold | 25 | Hungry marker, slower swimming, status warning |
| Pellet nutrition | +8 hunger, +1.8 growth | A pinch of 3–5 pellets meaningfully feeds a fish |
| Growth thresholds | 33 / 66 | Fry → juvenile → adult; rendering scale grows with progress |
| Pearl threshold | hunger ≥ 40 | Only content adults generate pearls |
| Pearl interval | 12 min per adult | Passive income without trivializing adoption |
| Offline hunger cap | 8 h | Fish are hungry after a break, but not punished forever |
| Offline pearl cap | 6 | Prevents long absences from breaking the economy |

A fish ignores food at maximum hunger. Growth never decreases. Reaching zero hunger never kills a fish; it only makes it slow and visibly hungry until fed. Movement energy is derived from hunger, not stored.

### 6. Offline progression and persistence

The tank is stored in `context.globalState` under `aquarium.state.v1` so it follows the user across workspaces. Saves are debounced by the host (about 1.5 s) and rate-limited (no more than once per 10 s), with immediate flushes on hide/unload. This keeps `Memento` writes modest while limiting loss to a few seconds of simulation.

When state is loaded, `applyElapsedTime(state, now)` computes elapsed time from `state.savedAt`:

1. Clamp elapsed to 8 hours and reject negative/clock-skew values.
2. Decay hunger, clamped at zero. Growth is untouched.
3. For each adult that was above the pearl threshold, advance its stored pearl progress by the eligible time (until hunger would cross the threshold), convert completed 12-minute intervals into pearls, and cap the total offline gain at 6. Progress is reset when hunger ends below the pearl threshold.
4. Clear ephemeral food/particles (they are not persisted) and set `savedAt` to now.

The same function runs when the webview becomes visible after being hidden; active frames use a separate short-delta tick. The webview stores `savedAt` in every snapshot so the host always knows the reference point.

State validation is manual and strict enough to recover safely: check schema version, species IDs, finite numbers, array length, palette range, unique IDs/names, and hunger/growth ranges. Invalid or older/unsupported data falls back to a fresh starter tank, logs the issue to the extension output channel, and never blocks the view. There is no data migration yet; `schemaVersion` exists for future versions.

Known trade-off: `globalState` is shared between VS Code windows, so two windows with the aquarium open can overwrite each other last-write-wins. This is acceptable for a casual pet; the host can compare `savedAt` and ignore an older snapshot if two messages race.

### 7. Extension integration

- **Activation:** `onStartupFinished` shows the status bar indicator; opening the view or running a command activates the provider as needed.
- **Commands:** `aquarium.open`, `aquarium.feed`, `aquarium.adopt`, `aquarium.reset`. Feed/Adopt focus the view, wait for the webview’s `ready` handshake (queued messages), then post the action. Reset uses a modal `showWarningMessage` confirmation and posts the new state.
- **Status bar:** `$(droplet) 2 fish` normally; `$(warning) 1 hungry · 2 fish` when any fish is hungry. Tooltip includes pearls and the fish count. Clicking runs `aquarium.open`. The item updates on every validated snapshot and on load.
- **Message protocol:** typed messages over `postMessage` with a discriminated union. Host → webview: `init`, `feed`, `openAdopt`, `reset`, `state` (after host reset/offline sync). Webview → host: `ready`, `sync`, `requestReset` (unused by v1 UI), `openExtensionLog` (not needed). Unknown messages are ignored. The host validates all incoming state before persisting.
- **View title menu:** none needed; the in-view HUD is the primary control surface.
- **Configuration:** no user settings in v1. The status bar is always present; this can become configurable later.
- **Security/privacy:** no network calls, no telemetry. CSP: `default-src 'none'`, scripts only from a nonce, styles/images from the webview source; external links are not used.

### 8. Build, tests, and project layout

- TypeScript strict mode, no runtime npm dependencies. `esbuild` builds two bundles:
  - `src/extension.ts` → `dist/extension.js` (CommonJS, Node platform, `vscode` external).
  - `webview/main.ts` → `media/webview.js` (IIFE, browser platform), with imported CSS emitted to `media/webview.css`.
- `media/aquarium.svg` is the hand-authored monochrome Activity Bar icon.
- Tests use Node's built-in test runner on `tests/model.test.ts` (Node 24 strips TypeScript), covering hunger decay, pellet outcomes, stages, pearl eligibility/caps, adoption rules, offline progression, validation, and snapshot round-trips. `tsc --noEmit` handles type checking.
- Packaging uses `@vscode/vsce` (`npm run package` → `.vsix`), with `.vscodeignore` excluding source, tests, and tooling. `npm run build` is the `vscode:prepublish` hook.
- `.vscode/launch.json` + `tasks.json` provide F5 debugging of the Extension Development Host.
- Ad-hoc visual QA can run the built webview against a mock `acquireVsCodeApi`, served locally or opened through a headless browser, to inspect screenshots without launching VS Code.

Proposed layout:

```text
src/
  extension.ts        # activation, commands, status bar wiring
  model.ts            # pure state, rules, offline progression, validation
  species.ts          # species metadata, palettes, name pool
  store.ts            # globalState load/save, throttling
  viewProvider.ts     # WebviewViewProvider, HTML shell, messaging
  messages.ts         # shared discriminated unions
  statusBar.ts        # status bar item formatting
webview/
  main.ts             # bootstrap, input, host messaging, UI bindings
  simulation.ts       # fish/food/particle runtime, frame loop
  renderer.ts         # scene composition and camera-free drawing
  sprites.ts          # procedural fish sprite cache
  style.css           # overlay/HUD/card/modal styling
media/
  aquarium.svg        # Activity Bar icon
tests/
  model.test.ts
```

## Risks / Trade-offs

- **Visual quality risk of procedural sprites** → Build a sprite preview harness early, iterate on silhouettes/palettes with screenshots, and keep the rendering layer isolated so hand-made sprites can replace it later.
- **Webview CPU usage in an always-open sidebar** → Pause the frame loop when hidden, cap DPR and particles, cache fish sprites, and avoid per-frame DOM/message traffic.
- **Lost progress between throttled saves** → Snapshot on meaningful events and on `visibilitychange`/`pagehide`; accept at most a few seconds of loss on a hard crash.
- **Sidebar width/height variability** → Design the HUD as overlays with wrap/stack behavior; clamp fish spawn margins; verify at narrow widths and short heights.
- **Multi-window last-write-wins** → Compete by `savedAt`; document the limitation; a future version could use a file-backed store with file watching.
- **Economy pacing feels too slow/fast** → All tuning is centralized in `model.ts` constants, covered by tests; the values above are a first pass and can be adjusted without UI changes.
- **Automated tests cannot validate visuals** → Combine pure model tests with headless screenshot checks and a manual F5 checklist for animation, clicking, hover/focus, and reduced motion.
- **`retainContextWhenHidden` memory** → Only one small webview is retained; the scene uses a single canvas and no large assets, so the footprint stays low. The provider disposes listeners with the view.
- **Accessibility of a canvas scene** → Controls are real focusable HTML elements with labels; details/modal support Escape; a live region announces pearl gains and adoption errors. Fish selection itself remains pointer-based in v1, with keyboard access to all care actions.

## Migration Plan

Greenfield release, no data migration. Ship version `0.1.0`; persist with `schemaVersion: 1`. Invalid or unsupported saved state falls back to a starter tank (with an output-channel warning). Rollback is uninstalling the extension; its `globalState` entry is harmless and can be cleared by reinstalling and running Reset Tank.

## Open Questions

None blocking. Marketplace metadata/icon and a future Russian localization can be decided after the first playable build.
