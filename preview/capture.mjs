import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startPreviewServer } from './server.mjs';

const browserCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

const browser = browserCandidates.find((candidate) => existsSync(candidate));
if (!browser) {
  console.error(
    'Could not find Chrome or Edge. Set CHROME_PATH to a Chromium browser executable.',
  );
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port =
        typeof address === 'object' && address !== null
          ? address.port
          : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForDevtools(port) {
  const deadline = Date.now() + 20_000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(
        `http://127.0.0.1:${port}/json/version`,
      );
      if (response.ok) {
        return await response.json();
      }
    } catch (error) {
      lastError = error;
    }
    await sleep(200);
  }
  throw new Error(
    `DevTools endpoint did not appear: ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`,
  );
}

function connectDevtools(webSocketUrl) {
  const socket = new WebSocket(webSocketUrl);
  const pending = new Map();
  const listeners = new Map();
  let nextId = 1;

  const ready = new Promise((resolve, reject) => {
    socket.onopen = () => resolve(undefined);
    socket.onerror = () => {
      reject(new Error('DevTools socket error'));
    };
  });

  socket.onmessage = (event) => {
    const message = JSON.parse(String(event.data));
    if (typeof message.id === 'number') {
      const entry = pending.get(message.id);
      if (!entry) {
        return;
      }
      pending.delete(message.id);
      if (message.error) {
        entry.reject(
          new Error(`${entry.method}: ${message.error.message}`),
        );
      } else {
        entry.resolve(message.result);
      }
      return;
    }

    const handlers = listeners.get(message.method);
    if (!handlers) {
      return;
    }
    for (const handler of [...handlers]) {
      handler(message.params);
    }
  };

  return {
    ready,
    send(method, params = {}) {
      const id = nextId;
      nextId += 1;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject, method });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    once(method) {
      return new Promise((resolve) => {
        const handlers = listeners.get(method) ?? new Set();
        const handler = (params) => {
          handlers.delete(handler);
          resolve(params);
        };
        handlers.add(handler);
        listeners.set(method, handlers);
      });
    },
    close() {
      socket.close();
    },
  };
}

const outDir = join(import.meta.dirname, 'out');
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const server = await startPreviewServer();
const devtoolsPort = await findFreePort();
const profile = join(tmpdir(), `aqua-dev-cdp-${process.pid}`);
await rm(profile, { recursive: true, force: true });

const chrome = spawn(
  browser,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${devtoolsPort}`,
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] },
);

let chromeStderr = '';
chrome.stderr.on('data', (chunk) => {
  chromeStderr += chunk.toString();
});

let cdp;
try {
  await waitForDevtools(devtoolsPort);
  const targets = await (
    await fetch(`http://127.0.0.1:${devtoolsPort}/json/list`)
  ).json();
  const page = targets.find((target) => target.type === 'page');
  assert.ok(page?.webSocketDebuggerUrl, 'expected a page target');

  cdp = connectDevtools(page.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');

  async function setViewport(width, height) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
      screenWidth: width,
      screenHeight: height,
    });
  }

  async function setReducedMotion(reduced) {
    await cdp.send('Emulation.setEmulatedMedia', {
      features: reduced
        ? [{ name: 'prefers-reduced-motion', value: 'reduce' }]
        : [],
    });
  }

  async function navigate(path) {
    const loaded = cdp.once('Page.loadEventFired');
    const result = await cdp.send('Page.navigate', {
      url: `${server.url}/${path}`,
    });
    if (result.errorText) {
      throw new Error(`Navigation failed: ${result.errorText}`);
    }
    await loaded;
  }

  async function evaluate(expression) {
    const result = await cdp.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.exception?.description ??
          result.exceptionDetails.text ??
          'Runtime evaluation failed',
      );
    }
    return result.result.value;
  }

  async function capture(name) {
    const result = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    });
    const output = join(outDir, `${name}.png`);
    await writeFile(output, Buffer.from(result.data, 'base64'));
    console.log(`Captured ${output}`);
  }

  async function mouseClick(x, y) {
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      clickCount: 1,
    });
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      clickCount: 1,
    });
  }

  async function pressKey(key, code, virtualKeyCode, text) {
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
      windowsVirtualKeyCode: virtualKeyCode,
      ...(text === undefined ? {} : { text }),
    });
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      windowsVirtualKeyCode: virtualKeyCode,
    });
  }

  // --- runtime validation -------------------------------------------------

  await setViewport(360, 760);
  await navigate('preview/index.html?controls=0');
  await sleep(1400);

  const initial = await evaluate(`({
    frames: window.__aquaDiagnostics.frameCount,
    running: window.__aquaDiagnostics.running,
    width: window.__aquaDiagnostics.width,
    height: window.__aquaDiagnostics.height,
    generation: window.__aquaDiagnostics.simulationGeneration,
    fish: window.__aquaDiagnostics.snapshot().fish.length,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  })`);
  assert.equal(initial.running, true, 'frame loop should be running');
  assert.equal(initial.width, 360, 'canvas width should match viewport');
  assert.equal(initial.height, 760, 'canvas height should match viewport');
  assert.equal(initial.fish, 3, 'preview tank should have three fish');
  assert.ok(
    initial.scrollWidth <= initial.innerWidth + 1,
    `narrow layout overflows: ${initial.scrollWidth} > ${initial.innerWidth}`,
  );

  await sleep(700);
  const laterMetrics = await evaluate(`({
    frames: window.__aquaDiagnostics.frameCount
  })`);
  assert.ok(
    laterMetrics.frames > initial.frames,
    'frame loop should advance while visible',
  );

  await setViewport(320, 700);
  await sleep(400);
  const resized = await evaluate(`({
    frames: window.__aquaDiagnostics.frameCount,
    running: window.__aquaDiagnostics.running,
    width: window.__aquaDiagnostics.width,
    height: window.__aquaDiagnostics.height,
    generation: window.__aquaDiagnostics.simulationGeneration,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  })`);
  assert.equal(resized.width, 320, 'resize should update canvas width');
  assert.equal(resized.height, 700, 'resize should update canvas height');
  assert.equal(
    resized.generation,
    initial.generation,
    'resize must not rebuild the simulation',
  );
  assert.equal(resized.running, true, 'resize should keep the loop running');
  assert.ok(
    resized.scrollWidth <= resized.innerWidth + 1,
    `320px layout overflows: ${resized.scrollWidth} > ${resized.innerWidth}`,
  );

  await setViewport(360, 760);
  await sleep(250);

  await evaluate(`(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden'
    });
    document.dispatchEvent(new Event('visibilitychange'));
    return true;
  })()`);
  await sleep(300);
  const hiddenOne = await evaluate(`({
    frames: window.__aquaDiagnostics.frameCount,
    running: window.__aquaDiagnostics.running
  })`);
  assert.equal(hiddenOne.running, false, 'hiding should stop the frame loop');
  await sleep(600);
  const hiddenTwo = await evaluate(`({
    frames: window.__aquaDiagnostics.frameCount,
    running: window.__aquaDiagnostics.running
  })`);
  assert.equal(
    hiddenTwo.frames,
    hiddenOne.frames,
    'hidden webview must not request new frames',
  );

  await evaluate(`(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible'
    });
    document.dispatchEvent(new Event('visibilitychange'));
    return true;
  })()`);
  await sleep(500);
  const visibleAgain = await evaluate(`({
    frames: window.__aquaDiagnostics.frameCount,
    running: window.__aquaDiagnostics.running
  })`);
  assert.equal(
    visibleAgain.running,
    true,
    'becoming visible should restart the loop',
  );
  assert.ok(
    visibleAgain.frames > hiddenTwo.frames,
    'visible webview should request frames again',
  );

  const hungerBefore = await evaluate(
    `window.__aquaDiagnostics.snapshot().fish.map((fish) => fish.hunger)`,
  );
  await evaluate(`window.__aquaPreview.feed(); true`);
  await sleep(7000);
  const hungerAfter = await evaluate(
    `window.__aquaDiagnostics.snapshot().fish.map((fish) => fish.hunger)`,
  );
  const hintHidden = await evaluate(
    `document.querySelector('.hint').hidden`,
  );
  assert.equal(hintHidden, true, 'feeding should dismiss the hint');
  assert.ok(
    hungerAfter.some(
      (hunger, index) => hunger > (hungerBefore[index] ?? 0) + 4,
    ),
    `feeding should increase at least one fish hunger: ${hungerBefore.join(
      ', ',
    )} -> ${hungerAfter.join(', ')}`,
  );

  await evaluate(`window.__aquaPreview.adopt(); true`);
  await sleep(400);
  const modalOpen = await evaluate(
    `!document.querySelector('.modal-backdrop').hidden`,
  );
  assert.equal(modalOpen, true, 'adopt command should open the modal');

  await pressKey('Escape', 'Escape', 27);
  await sleep(200);
  assert.equal(
    await evaluate(`document.querySelector('.modal-backdrop').hidden`),
    true,
    'Escape should close the adoption modal',
  );

  // --- fish details, hit-testing, and click-to-feed ---

  const fishTarget = await evaluate(`(() => {
    const fish = window.__aquaDiagnostics
      .snapshot()
      .fish.find((candidate) => candidate.id === 'fish-3');
    const body = window.__aquaDiagnostics
      .fishPositions()
      .find((candidate) => candidate.id === 'fish-3');
    if (!fish || !body) {
      return null;
    }
    return {
      name: fish.name,
      x: body.x * window.__aquaDiagnostics.width,
      y: body.y * window.__aquaDiagnostics.height
    };
  })()`);
  assert.ok(fishTarget, 'expected the angelfish body for hit-testing');

  await mouseClick(fishTarget.x, fishTarget.y);
  await sleep(250);
  const detailsOpen = await evaluate(`({
    hidden: document.querySelector('.fish-card').hidden,
    name: document.querySelector('.fish-card-name').textContent,
    selected: window.__aquaDiagnostics.selectedFishId
  })`);
  assert.equal(
    detailsOpen.hidden,
    false,
    'clicking a fish should open its details card',
  );
  assert.equal(detailsOpen.selected, 'fish-3');
  assert.equal(detailsOpen.name, fishTarget.name);

  await evaluate(`window.__aquaPreview.patchHost({
    fish: window.__aquaPreview.snapshot().fish.map((fish) =>
      fish.id === 'fish-3' ? { ...fish, hunger: 55, growth: 90 } : fish
    )
  }); true`);
  await sleep(350);
  const liveDetails = await evaluate(`({
    hungerWidth: document.querySelector('.fish-card .meter-hunger').style.width,
    values: [...document.querySelectorAll('.fish-card .meter-value')].map(
      (node) => node.textContent
    ),
    stage: document.querySelector('.fish-card .badge').textContent,
    pearl: document.querySelector('.details-pearl').textContent
  })`);
  assert.equal(
    liveDetails.hungerWidth,
    '55%',
    'details card should reflect live host state',
  );
  assert.deepEqual(liveDetails.values, ['55%', '90%']);
  assert.equal(liveDetails.stage, 'Adult');
  assert.match(
    liveDetails.pearl,
    /Next pearl in about/,
    'adult details should show the pearl countdown',
  );

  await evaluate(
    `document.querySelector('.fish-card .icon-button').click(); true`,
  );
  await sleep(150);
  assert.equal(
    await evaluate(`document.querySelector('.fish-card').hidden`),
    true,
    'the close button should dismiss the details card',
  );
  assert.equal(
    await evaluate(`window.__aquaDiagnostics.selectedFishId`),
    null,
  );

  await evaluate(`window.__aquaDiagnostics.selectFish('fish-3'); true`);
  await sleep(150);
  await pressKey('Escape', 'Escape', 27);
  await sleep(150);
  assert.equal(
    await evaluate(`document.querySelector('.fish-card').hidden`),
    true,
    'Escape should dismiss the details card',
  );

  await evaluate(`window.__aquaDiagnostics.selectFish('fish-3'); true`);
  await sleep(150);
  const foodBeforeOutside = await evaluate(
    `window.__aquaDiagnostics.foodCount`,
  );
  await mouseClick(180, 80);
  await sleep(200);
  assert.equal(
    await evaluate(`document.querySelector('.fish-card').hidden`),
    true,
    'clicking water should dismiss the details card',
  );
  assert.equal(
    await evaluate(`window.__aquaDiagnostics.foodCount`),
    foodBeforeOutside,
    'dismissing details should not drop a pellet',
  );

  await mouseClick(180, 80);
  await sleep(200);
  assert.equal(
    await evaluate(`window.__aquaDiagnostics.foodCount`),
    foodBeforeOutside + 1,
    'clicking water should drop a pellet',
  );

  // --- keyboard focus ---

  await evaluate(`document.activeElement?.blur(); true`);
  await pressKey('Tab', 'Tab', 9);
  await sleep(150);
  const focusState = await evaluate(`(() => {
    const active = document.activeElement;
    const style = getComputedStyle(active);
    return {
      className: String(active.className),
      label: active.getAttribute('aria-label'),
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth
    };
  })()`);
  assert.ok(
    focusState.className.includes('action-feed'),
    `Tab should focus the Feed button, got ${focusState.className}`,
  );
  assert.equal(focusState.label, 'Feed the fish');
  assert.equal(
    focusState.outlineStyle,
    'solid',
    'keyboard focus should show a visible outline',
  );
  assert.equal(focusState.outlineWidth, '2px');

  const foodBeforeEnter = await evaluate(
    `window.__aquaDiagnostics.foodCount`,
  );
  await pressKey('Enter', 'Enter', 13, '\r');
  await sleep(250);
  assert.ok(
    (await evaluate(`window.__aquaDiagnostics.foodCount`)) > foodBeforeEnter,
    'Enter should operate the focused Feed button',
  );

  await pressKey('Tab', 'Tab', 9);
  await sleep(150);
  const adoptFocus = await evaluate(`({
    className: String(document.activeElement.className),
    label: document.activeElement.getAttribute('aria-label')
  })`);
  assert.ok(
    adoptFocus.className.includes('action-adopt'),
    `Tab should move focus to Adopt, got ${adoptFocus.className}`,
  );
  assert.equal(adoptFocus.label, 'Adopt a fish for 6 pearls');

  await pressKey('Enter', 'Enter', 13, '\r');
  await sleep(250);
  assert.equal(
    await evaluate(
      `!document.querySelector('.modal-backdrop').hidden && document.querySelector('.adopt-modal').contains(document.activeElement)`,
    ),
    true,
    'Enter should open the adoption modal and focus it',
  );

  // --- adoption cancel, blocked states, success ---

  await evaluate(
    `document.querySelector('.modal-actions .action-neutral').click(); true`,
  );
  await sleep(200);
  assert.equal(
    await evaluate(`document.querySelector('.modal-backdrop').hidden`),
    true,
    'Cancel should close the adoption modal',
  );
  assert.equal(
    await evaluate(
      `document.activeElement === document.querySelector('.action-adopt')`,
    ),
    true,
    'Cancel should restore focus to the Adopt button',
  );

  await evaluate(`window.__aquaPreview.patchHost({ pearls: 0 }); true`);
  await sleep(250);
  await evaluate(`document.querySelector('.action-adopt').click(); true`);
  await sleep(250);
  const insufficient = await evaluate(`({
    disabled: document.querySelector('.adopt-modal .modal-actions .action-adopt').disabled,
    reason: document.querySelector('.adopt-reason').textContent,
    cost: document.querySelector('.adopt-summary .summary-value').textContent
  })`);
  assert.equal(
    insufficient.disabled,
    true,
    'adoption should be blocked without enough pearls',
  );
  assert.match(insufficient.reason, /You need 6 more pearls/);
  assert.equal(insufficient.cost, '6');
  await pressKey('Escape', 'Escape', 27);
  await sleep(150);

  await evaluate(`window.__aquaPreview.fillTank(); true`);
  await sleep(350);
  await evaluate(`document.querySelector('.action-adopt').click(); true`);
  await sleep(300);
  const fullTank = await evaluate(`({
    count: window.__aquaDiagnostics.snapshot().fish.length,
    disabled: document.querySelector('.adopt-modal .modal-actions .action-adopt').disabled,
    reason: document.querySelector('.adopt-reason').textContent,
    cost: document.querySelector('.adopt-summary .summary-value').textContent
  })`);
  assert.equal(fullTank.count, 8, 'fillTank should reach the eight-fish cap');
  assert.equal(
    fullTank.disabled,
    true,
    'adoption should be blocked when the tank is full',
  );
  assert.match(fullTank.reason, /The tank is full \(8 fish\)/);
  assert.equal(fullTank.cost, '16');
  await pressKey('Escape', 'Escape', 27);
  await sleep(150);

  await evaluate(`window.__aquaPreview.reset(); true`);
  await sleep(500);
  await evaluate(`document.querySelector('.action-adopt').click(); true`);
  await sleep(250);
  await evaluate(`(() => {
    const rows = document.querySelectorAll('.species-row');
    const row = rows[2];
    row.querySelector('.species-main').click();
    row.querySelectorAll('.swatch')[2].click();
    return true;
  })()`);
  await sleep(200);
  const chosen = await evaluate(`({
    selected: document.querySelectorAll('.species-row')[2].classList.contains('is-selected'),
    pressed: document.querySelectorAll('.species-row')[2]
      .querySelectorAll('.swatch')[2]
      .getAttribute('aria-pressed')
  })`);
  assert.equal(chosen.selected, true, 'the angelfish row should be selected');
  assert.equal(chosen.pressed, 'true', 'the third palette swatch should be pressed');

  await evaluate(
    `document.querySelector('.adopt-modal .modal-actions .action-adopt').click(); true`,
  );
  await sleep(400);
  const adopted = await evaluate(`({
    modalHidden: document.querySelector('.modal-backdrop').hidden,
    fish: window.__aquaDiagnostics.snapshot().fish.length,
    pearls: window.__aquaDiagnostics.snapshot().pearls,
    species: window.__aquaDiagnostics.snapshot().fish.at(-1).speciesId,
    variant: window.__aquaDiagnostics.snapshot().fish.at(-1).variant,
    live: document.querySelector('.sr-only[role="status"]').textContent,
    toast: document.querySelector('.toast')?.textContent ?? ''
  })`);
  assert.equal(adopted.modalHidden, true, 'successful adoption should close the modal');
  assert.equal(adopted.fish, 4, 'adoption should add one fish');
  assert.equal(adopted.pearls, 6, 'adoption should deduct the cost');
  assert.equal(adopted.species, 'angelfish');
  assert.equal(adopted.variant, 2);
  assert.match(adopted.live, /joined the tank/);
  assert.match(adopted.toast, /joined the tank/);

  await evaluate(`(() => {
    const button = document.querySelector('.action-adopt');
    button.focus();
    button.click();
    return true;
  })()`);
  await sleep(200);
  let focusTrapped = true;
  for (let index = 0; index < 16; index += 1) {
    await pressKey('Tab', 'Tab', 9);
    focusTrapped =
      focusTrapped &&
      (await evaluate(
        `document.querySelector('.adopt-modal').contains(document.activeElement)`,
      ));
  }
  assert.equal(
    focusTrapped,
    true,
    'Tab should stay inside the open adoption modal',
  );
  await pressKey('Escape', 'Escape', 27);
  await sleep(150);
  assert.equal(
    await evaluate(`document.querySelector('.modal-backdrop').hidden`),
    true,
    'Escape should close the adoption modal after tabbing',
  );

  console.log(
    'Runtime validation passed (frames, resize, visibility, feeding, details, adoption, keyboard).',
  );

  // --- screenshots --------------------------------------------------------

  await setReducedMotion(false);
  await setViewport(360, 760);
  await navigate('preview/index.html?controls=0');
  await sleep(2200);
  await capture('sidebar');

  await evaluate(`window.__aquaDiagnostics.selectFish('fish-3')`);
  await sleep(500);
  await capture('sidebar-details');

  await navigate('preview/index.html?controls=0');
  await sleep(1400);
  await evaluate(`window.__aquaPreview.feed(); true`);
  await sleep(4200);
  await capture('sidebar-feed');

  await navigate('preview/index.html?controls=0');
  await sleep(1300);
  await evaluate(`window.__aquaPreview.adopt(); true`);
  await sleep(500);
  await capture('sidebar-adopt');

  await setViewport(1100, 720);
  await navigate('preview/index.html?controls=0');
  await sleep(2200);
  await capture('expanded');

  await setReducedMotion(true);
  await setViewport(360, 760);
  await navigate('preview/index.html?controls=0');
  await sleep(1500);
  const reduced = await evaluate(
    `document.querySelector('.app').classList.contains('reduced-motion')`,
  );
  assert.equal(reduced, true, 'reduced motion class should be applied');
  await capture('reduced-motion');
  await setReducedMotion(false);

  await setViewport(1400, 1800);
  await navigate('preview/sprites.html');
  await sleep(900);
  await capture('sprites');
} catch (error) {
  if (chromeStderr.trim()) {
    console.error(chromeStderr.trim());
  }
  throw error;
} finally {
  cdp?.close();
  chrome.kill();
  await new Promise((resolve) => {
    if (chrome.exitCode !== null) {
      resolve(undefined);
      return;
    }
    chrome.once('exit', resolve);
    setTimeout(resolve, 3000);
  });
  await rm(profile, { recursive: true, force: true });
  await server.close();
}
