import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
  createStarterState,
  validateAquariumState,
  type AquariumState,
  type FishState,
} from '../src/model.ts';
import { randomFishName } from '../src/species.ts';

/**
 * End-to-end check for the real VS Code integration: launches an Extension
 * Development Host with a throwaway profile, drives the workbench through the
 * DevTools protocol, inspects the webview DOM, and reads the same globalState
 * database that the extension persists to.
 *
 * Run with: npm run e2e
 * Set KEEP_E2E_PROFILE=1 to keep the profile directory for debugging.
 */

const ROOT = resolve(import.meta.dirname, '..');
const MEMENTO_KEY = 'aqua-dev.aqua-dev';
const STORAGE_KEY = 'aquarium.state.v1';
const KEEP_PROFILE = process.env.KEEP_E2E_PROFILE === '1';

const sleep = (ms: number) =>
  new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

function findCodeExecutable(): string {
  const candidates = [
    process.env.CODE_PATH,
    'C:\\Users\\Gigher\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
    'C:\\Program Files\\Microsoft VS Code\\Code.exe',
    '/usr/share/code/code',
    '/Applications/Visual Studio Code.app/Contents/MacOS/Electron',
  ].filter((candidate): candidate is string => Boolean(candidate));

  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(
      'Could not find VS Code. Set CODE_PATH to the Code executable.',
    );
  }
  return found;
}

function findFreePort(): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const server = createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port =
        typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => resolvePromise(port));
    });
  });
}

async function waitFor<T>(
  description: string,
  check: () => Promise<T | null | false | undefined>,
  timeoutMs = 20_000,
  intervalMs = 200,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) {
        return value;
      }
    } catch (error) {
      lastError = error;
    }
    await sleep(intervalMs);
  }
  const detail =
    lastError instanceof Error ? ` Last error: ${lastError.message}` : '';
  throw new Error(`Timed out waiting for ${description}.${detail}`);
}

class CdpConnection {
  private readonly socket: WebSocket;
  private readonly pending = new Map<
    number,
    { resolve: (value: any) => void; reject: (error: Error) => void }
  >();
  private nextId = 1;
  private closed = false;

  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data));
      if (typeof message.id !== 'number') {
        return;
      }
      const entry = this.pending.get(message.id);
      if (!entry) {
        return;
      }
      this.pending.delete(message.id);
      if (message.error) {
        entry.reject(new Error(message.error.message));
      } else {
        entry.resolve(message.result);
      }
    };
    socket.onclose = () => {
      this.closed = true;
      for (const entry of this.pending.values()) {
        entry.reject(new Error('DevTools connection closed.'));
      }
      this.pending.clear();
    };
  }

  static async connect(url: string): Promise<CdpConnection> {
    const socket = new WebSocket(url);
    const connection = new CdpConnection(socket);
    await new Promise<void>((resolvePromise, reject) => {
      socket.onopen = () => resolvePromise();
      socket.onerror = () => reject(new Error('DevTools socket error.'));
    });
    await connection.send('Runtime.enable');
    return connection;
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    if (this.closed) {
      return Promise.reject(new Error('DevTools connection is closed.'));
    }
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolvePromise, reject) => {
      this.pending.set(id, { resolve: resolvePromise, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression: string): Promise<any> {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.exception?.description ??
          result.exceptionDetails.text ??
          'Runtime evaluation failed.',
      );
    }
    return result.result.value;
  }

  async key(
    key: string,
    code: string,
    virtualKeyCode: number,
    text?: string,
  ): Promise<void> {
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
      windowsVirtualKeyCode: virtualKeyCode,
      ...(text === undefined ? {} : { text }),
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      windowsVirtualKeyCode: virtualKeyCode,
    });
  }

  async click(x: number, y: number): Promise<void> {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      clickCount: 1,
    });
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      clickCount: 1,
    });
  }

  close(): void {
    if (!this.closed) {
      this.socket.close();
    }
  }
}

interface DevTarget {
  type: string;
  title: string;
  url: string;
  webSocketDebuggerUrl?: string;
}

interface RunningApp {
  child: ReturnType<typeof spawn>;
  workbench: CdpConnection;
  stderr: () => string;
}

interface HudSnapshot {
  pearls: string | null;
  fish: string | null;
  hintHidden: boolean | null;
  modalOpen: boolean;
  modalCost: string | null;
  modalBalance: string | null;
  modalReason: string | null;
  modalConfirmDisabled: boolean | null;
  detailsOpen: boolean;
  detailsName: string | null;
  detailsSubtitle: string | null;
  visibility: string;
}

const HELPERS = `(() => {
  window.__aquaE2E = {
    all() {
      const out = [];
      const walk = (root) => {
        for (const element of root.querySelectorAll('*')) {
          out.push(element);
          if (element.shadowRoot) {
            walk(element.shadowRoot);
          }
        }
      };
      walk(document);
      return out;
    },
    findButton(text) {
      return (
        this.all().find((element) => {
          const className =
            typeof element.className === 'string' ? element.className : '';
          const clickable =
            element.tagName === 'BUTTON' ||
            element.getAttribute('role') === 'button' ||
            className.includes('monaco-button');
          return clickable && (element.textContent || '').trim() === text;
        }) || null
      );
    },
    statusBar() {
      const item = this.all().find((element) => {
        const className =
          typeof element.className === 'string' ? element.className : '';
        return (
          className.includes('statusbar-item') &&
          !className.includes('statusbar-item-label') &&
          (element.getAttribute('aria-label') || '').includes('pearls')
        );
      });
      return item
        ? {
            text: (item.textContent || '').trim(),
            aria: item.getAttribute('aria-label'),
            title: item.getAttribute('title')
          }
        : null;
    },
    quickInputLabel() {
      const widget = document.querySelector('.quick-input-widget');
      if (!widget) {
        return null;
      }
      const row =
        widget.querySelector('.monaco-list-row.focused') ||
        widget.querySelector('.monaco-list-row[aria-selected="true"]') ||
        widget.querySelector('.monaco-list-row');
      return row ? (row.textContent || '').trim() : null;
    }
  };
  return true;
})()`;

async function listTargets(port: number): Promise<DevTarget[]> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    if (!response.ok) {
      return [];
    }
    return (await response.json()) as DevTarget[];
  } catch {
    return [];
  }
}

async function connectWorkbench(port: number): Promise<CdpConnection> {
  const target = await waitFor(
    'the VS Code workbench target',
    async () => {
      const targets = await listTargets(port);
      return (
        targets.find(
          (candidate) =>
            candidate.type === 'page' &&
            candidate.url.includes('workbench.html') &&
            candidate.webSocketDebuggerUrl,
        ) ?? null
      );
    },
    40_000,
  );

  const connection = await CdpConnection.connect(target.webSocketDebuggerUrl!);
  await waitFor(
    'the workbench DOM',
    async () => {
      try {
        return await connection.evaluate(
          `Boolean(document.querySelector('.monaco-workbench'))`,
        );
      } catch {
        return false;
      }
    },
    30_000,
  );
  await connection.send('Page.enable');
  await connection.evaluate(HELPERS);
  return connection;
}

async function dismissOnboarding(workbench: CdpConnection): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const clicked = await workbench.evaluate(`(() => {
      const continueButton = window.__aquaE2E
        .all()
        .find(
          (element) =>
            element.tagName === 'BUTTON' &&
            (element.textContent || '').trim() === 'Continue without Signing In'
        );
      if (continueButton) {
        continueButton.click();
        return 'continue';
      }
      const closeButton = document.querySelector('.onboarding-a-close-btn');
      if (closeButton) {
        closeButton.click();
        return 'close';
      }
      return null;
    })()`);
    if (!clicked) {
      break;
    }
    await sleep(700);
  }
  await sleep(300);
}

async function launchApp(
  code: string,
  userData: string,
  extensionsDir: string,
  port: number,
): Promise<RunningApp> {
  await waitFor(
    'the previous VS Code instance to release its DevTools port',
    async () => (await listTargets(port)).length === 0,
    15_000,
  );

  const child = spawn(
    code,
    [
      `--extensionDevelopmentPath=${ROOT}`,
      `--user-data-dir=${userData}`,
      `--extensions-dir=${extensionsDir}`,
      '--disable-workspace-trust',
      '--disable-gpu',
      '--new-window',
      `--remote-debugging-port=${port}`,
      ROOT,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: false },
  );

  let stderr = '';
  child.stderr?.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  const workbench = await connectWorkbench(port);
  await dismissOnboarding(workbench);

  return {
    child,
    workbench,
    stderr: () => stderr,
  };
}

async function stopApp(app: RunningApp | null, profile: string, port: number): Promise<void> {
  if (!app) {
    return;
  }
  try {
    app.workbench.close();
  } catch {
    // Already closed.
  }

  const pid = app.child.pid;
  if (pid) {
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
      });
    } catch {
      // The launcher may already have exited.
    }
  }

  const marker = profile.replace(/'/g, "''");
  if (process.platform === 'win32') {
    try {
      execFileSync(
        'pwsh',
        [
          '-NoProfile',
          '-Command',
          `Get-CimInstance Win32_Process -Filter "Name='Code.exe'" | Where-Object { $_.CommandLine -like '*${marker}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
        ],
        { stdio: 'ignore' },
      );
    } catch {
      // Best-effort cleanup.
    }
  }

  await waitFor(
    'VS Code to exit',
    async () => (await listTargets(port)).length === 0,
    20_000,
  );
  await sleep(800);
}

async function waitForWebview(port: number): Promise<CdpConnection> {
  const target = await waitFor(
    'the Aqua Dev webview target',
    async () => {
      const targets = await listTargets(port);
      return (
        targets.find(
          (candidate) =>
            candidate.type === 'iframe' &&
            candidate.url.includes('extensionId=aqua-dev.aqua-dev') &&
            candidate.webSocketDebuggerUrl,
        ) ?? null
      );
    },
    30_000,
  );

  const connection = await CdpConnection.connect(target.webSocketDebuggerUrl!);
  await waitFor(
    'the Aqua Dev runtime',
    async () => {
      try {
        return await webviewEval(
          connection,
          `return Boolean(doc.querySelector('.tank-canvas'));`,
        );
      } catch {
        return false;
      }
    },
    20_000,
  );
  return connection;
}

async function ensureWebview(
  current: CdpConnection | null,
  port: number,
): Promise<CdpConnection> {
  if (current) {
    try {
      const alive = await webviewEval(
        current,
        `return Boolean(doc.querySelector('.tank-canvas'));`,
      );
      if (alive) {
        return current;
      }
    } catch {
      // Recreated by VS Code; fall through to a fresh connection.
    }
    current.close();
  }
  return waitForWebview(port);
}

async function webviewEval(
  webview: CdpConnection,
  body: string,
): Promise<any> {
  return webview.evaluate(`(() => {
    const frame = document.querySelector('iframe');
    const doc = frame && frame.contentDocument;
    if (!doc) {
      return null;
    }
    const win = doc.defaultView;
    ${body}
  })()`);
}

async function readHud(webview: CdpConnection): Promise<HudSnapshot | null> {
  return webviewEval(
    webview,
    `
    const canvas = doc.querySelector('.tank-canvas');
    if (!canvas) {
      return null;
    }
    const modal = doc.querySelector('.modal-backdrop');
    const details = doc.querySelector('.fish-card');
    return {
      pearls: doc.querySelector('.pearl-pill .pill-value')?.textContent ?? null,
      fish: doc.querySelector('.fish-pill .pill-value')?.textContent ?? null,
      hintHidden: doc.querySelector('.hint')?.hidden ?? null,
      modalOpen: modal ? !modal.hidden : false,
      modalCost: doc.querySelector('.adopt-summary .summary-value')?.textContent ?? null,
      modalBalance: doc.querySelectorAll('.adopt-summary .summary-value')[1]?.textContent ?? null,
      modalReason: doc.querySelector('.adopt-reason')?.textContent ?? null,
      modalConfirmDisabled:
        doc.querySelector('.adopt-modal .modal-actions .action-adopt')?.disabled ?? null,
      detailsOpen: details ? !details.hidden : false,
      detailsName: doc.querySelector('.fish-card-name')?.textContent ?? null,
      detailsSubtitle: doc.querySelector('.fish-card-subtitle')?.textContent ?? null,
      visibility: doc.visibilityState
    };
    `,
  );
}

async function waitForHud(
  webview: CdpConnection,
  description: string,
  predicate: (hud: HudSnapshot) => boolean,
  timeoutMs = 15_000,
): Promise<HudSnapshot> {
  return waitFor(
    description,
    async () => {
      const hud = await readHud(webview);
      return hud && predicate(hud) ? hud : null;
    },
    timeoutMs,
  );
}

async function statusBar(workbench: CdpConnection) {
  return workbench.evaluate(`window.__aquaE2E.statusBar()`);
}

async function waitForStatus(
  workbench: CdpConnection,
  description: string,
  predicate: (status: { text: string; aria: string | null }) => boolean,
  timeoutMs = 15_000,
) {
  return waitFor(
    description,
    async () => {
      const status = await statusBar(workbench);
      return status && predicate(status) ? status : null;
    },
    timeoutMs,
  );
}

async function focusWorkbench(workbench: CdpConnection): Promise<void> {
  const point = await workbench.evaluate(`(() => {
    const tabs = document.querySelector('.tabs-container');
    const rect = tabs && tabs.getBoundingClientRect();
    if (rect && rect.width > 80) {
      return {
        x: rect.left + rect.width - 40,
        y: rect.top + rect.height / 2
      };
    }
    return { x: 480, y: 30 };
  })()`);
  await workbench.click(point.x, point.y);
  await sleep(200);
}

async function readQuickInputLabel(
  workbench: CdpConnection,
): Promise<string | null> {
  return workbench.evaluate(`window.__aquaE2E.quickInputLabel()`);
}

async function typeIntoPalette(
  workbench: CdpConnection,
  query: string,
  expected: string,
): Promise<void> {
  await workbench.send('Input.insertText', { text: query });
  await sleep(700);
  let label = await readQuickInputLabel(workbench);

  if (typeof label !== 'string' || !label.includes(expected)) {
    // Retry from a clean palette; focus can land in the webview after a click.
    await workbench.key('Escape', 'Escape', 27);
    await sleep(250);
    await focusWorkbench(workbench);
    await workbench.key('F1', 'F1', 112);
    await sleep(700);
    await workbench.send('Input.insertText', { text: query });
    await sleep(700);
    label = await readQuickInputLabel(workbench);
  }

  assert.ok(
    typeof label === 'string' && label.includes(expected),
    `Expected command palette to show "${expected}", found "${label}".`,
  );
}

async function runCommand(
  workbench: CdpConnection,
  query: string,
  expected: string,
  delayMs = 1_200,
): Promise<void> {
  await workbench.send('Page.bringToFront');
  await workbench.key('Escape', 'Escape', 27);
  await sleep(200);
  await focusWorkbench(workbench);
  await workbench.key('F1', 'F1', 112);
  await sleep(700);
  await typeIntoPalette(workbench, query, expected);
  await workbench.key('Enter', 'Enter', 13, '\r');
  await sleep(delayMs);
}

async function respondToDialog(
  workbench: CdpConnection,
  label: string,
): Promise<void> {
  await waitFor(`the "${label}" dialog button`, async () => {
    return workbench.evaluate(
      `Boolean(window.__aquaE2E.findButton(${JSON.stringify(label)}))`,
    );
  }, 10_000);
  await workbench.evaluate(
    `window.__aquaE2E.findButton(${JSON.stringify(label)}).click(); true`,
  );
  await sleep(600);
}

async function resetTank(
  workbench: CdpConnection,
  confirmation: 'Reset Tank' | 'Cancel',
): Promise<void> {
  await runCommand(workbench, 'Reset Tank', 'Reset Tank', 800);
  await respondToDialog(workbench, confirmation);
}

async function clickCanvas(
  webview: CdpConnection,
  x: number,
  y: number,
): Promise<void> {
  await webviewEval(
    webview,
    `
    const canvas = doc.querySelector('.tank-canvas');
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(
      new win.MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        view: win,
        clientX: rect.left + ${JSON.stringify(x)},
        clientY: rect.top + ${JSON.stringify(y)}
      })
    );
    return true;
    `,
  );
}

async function openAdopt(webview: CdpConnection): Promise<HudSnapshot> {
  await webviewEval(
    webview,
    `doc.querySelector('.action-adopt').click(); return true;`,
  );
  return waitForHud(
    webview,
    'the adoption modal to open',
    (hud) => hud.modalOpen,
  );
}

async function closeAdopt(webview: CdpConnection): Promise<void> {
  await webviewEval(
    webview,
    `doc.querySelector('.modal-actions .action-neutral').click(); return true;`,
  );
  await waitForHud(
    webview,
    'the adoption modal to close',
    (hud) => !hud.modalOpen,
  );
}

function mementoPath(userData: string): string {
  return join(userData, 'User', 'globalStorage', 'state.vscdb');
}

function readSavedState(userData: string): AquariumState | null {
  const path = mementoPath(userData);
  if (!existsSync(path)) {
    return null;
  }
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const row = db
      .prepare('select value from ItemTable where key = ?')
      .get(MEMENTO_KEY) as { value?: unknown } | undefined;
    if (!row?.value) {
      return null;
    }
    const wrapper = JSON.parse(String(row.value)) as Record<string, unknown>;
    const state = wrapper[STORAGE_KEY];
    return state ? (state as AquariumState) : null;
  } finally {
    db.close();
  }
}

function writeSavedState(userData: string, state: unknown): void {
  const path = mementoPath(userData);
  assert.ok(existsSync(path), 'Expected the globalState database to exist.');
  const db = new DatabaseSync(path);
  try {
    const row = db
      .prepare('select value from ItemTable where key = ?')
      .get(MEMENTO_KEY) as { value?: unknown } | undefined;
    let wrapper: Record<string, unknown> = {};
    if (row?.value) {
      try {
        wrapper = JSON.parse(String(row.value)) as Record<string, unknown>;
      } catch {
        wrapper = {};
      }
    }
    wrapper[STORAGE_KEY] = state;
    const value = JSON.stringify(wrapper);
    if (row) {
      db.prepare('update ItemTable set value = ? where key = ?').run(
        value,
        MEMENTO_KEY,
      );
    } else {
      db.prepare('insert into ItemTable (key, value) values (?, ?)').run(
        MEMENTO_KEY,
        value,
      );
    }
  } finally {
    db.close();
  }
}

async function readAquaLog(userData: string): Promise<string> {
  const root = join(userData, 'logs');
  if (!existsSync(root)) {
    return '';
  }
  const entries = await readdir(root, { recursive: true });
  const files = entries
    .map((entry) => String(entry))
    .filter((entry) => entry.endsWith('Aqua Dev.log'));
  let text = '';
  for (const file of files) {
    text += await readFile(join(root, file), 'utf8');
  }
  return text;
}

function createSeededState(
  fishCount: number,
  hungry: boolean,
): AquariumState {
  const now = Date.now();
  let seed = 0x5eed1234;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const starter = createStarterState({ now, random, sceneSeed: 987654 });
  const speciesCycle = ['goldfish', 'guppy', 'angelfish'] as const;
  const usedNames = new Set<string>();
  const fish: FishState[] = [];
  for (let index = 0; index < fishCount; index += 1) {
    const name = randomFishName(usedNames, random);
    usedNames.add(name);
    fish.push({
      id: `fish-${index + 1}`,
      name,
      speciesId: speciesCycle[index % speciesCycle.length],
      variant: 0,
      hunger: hungry && index === 0 ? 39 : 100,
      growth: 70,
      pearlProgressMs: 0,
      bornAt: now - (index + 1) * 3_600_000,
    });
  }

  const state: AquariumState = {
    ...starter,
    pearls: 100,
    fish,
    nextFishId: fish.length + 1,
    onboardingHintDismissed: true,
    savedAt: now,
  };
  const validation = validateAquariumState(state);
  if (!validation.ok) {
    throw new Error(`Seeded state must validate: ${validation.reason}`);
  }
  return validation.state;
}

async function main(): Promise<void> {
  const code = findCodeExecutable();
  const port = await findFreePort();
  const profile = join(tmpdir(), `aqua-dev-e2e-${Date.now()}`);
  const userData = join(profile, 'user');
  const extensionsDir = join(profile, 'extensions');

  await mkdir(join(userData, 'User'), { recursive: true });
  await mkdir(extensionsDir, { recursive: true });
  await writeFile(
    join(userData, 'User', 'settings.json'),
    JSON.stringify(
      {
        'workbench.startupEditor': 'none',
        'workbench.welcomePage.walkthroughs.openOnInstall': false,
        'workbench.tips.enabled': false,
        'telemetry.telemetryLevel': 'off',
        'update.mode': 'none',
        'extensions.autoUpdate': false,
        'chat.disableAIFeatures': true,
      },
      null,
      2,
    ),
  );

  console.log(`Aqua Dev E2E profile: ${profile}`);
  console.log(`DevTools port: ${port}`);

  let app: RunningApp | null = null;
  let webview: CdpConnection | null = null;
  const completed: string[] = [];
  const record = (label: string) => {
    completed.push(label);
    console.log(`  ok  ${label}`);
  };

  try {
    // ---------------------------------------------------------------------
    // Fresh profile: first run, commands, details, adoption, persistence.
    // ---------------------------------------------------------------------

    app = await launchApp(code, userData, extensionsDir, port);
    let workbench = app.workbench;

    await runCommand(workbench, 'Open Aquarium', 'Open Aquarium');
    webview = await waitForWebview(port);

    let hud: HudSnapshot | null = await waitForHud(
      webview,
      'the first-run tank',
      (value) =>
        value.pearls === '6' &&
        value.fish === '2/8' &&
        value.hintHidden === false,
    );
    assert.equal(hud.modalOpen, false);
    await waitForStatus(
      workbench,
      'the initial status bar',
      (status) => status.aria === '2 fish, 6 pearls.',
    );
    record('first run shows the starter tank, hint, and status bar');

    await clickCanvas(webview, 90, 110);
    hud = await waitForHud(
      webview,
      'click-to-feed to dismiss the hint',
      (value) => value.hintHidden === true,
    );
    record('clicking the water feeds and dismisses the first-run hint');

    await resetTank(workbench, 'Reset Tank');
    hud = await waitForHud(
      webview,
      'the confirmed reset to restore a fresh tank',
      (value) =>
        value.pearls === '6' &&
        value.fish === '2/8' &&
        value.hintHidden === false,
    );
    record('confirmed Reset Tank restores a fresh starter tank');

    await runCommand(workbench, 'Close Side Bar', 'Close Side Bar', 700);
    await runCommand(workbench, 'Feed Fish', 'Feed Fish', 1_500);
    webview = await ensureWebview(webview, port);
    await waitForHud(
      webview,
      'Feed Fish to run while the sidebar is closed',
      (value) => value.hintHidden === true,
    );
    record('Feed Fish focuses a hidden view and feeds');

    await runCommand(workbench, 'Close Side Bar', 'Close Side Bar', 700);
    await runCommand(workbench, 'Adopt Fish', 'Adopt Fish', 1_000);
    webview = await ensureWebview(webview, port);
    hud = await waitForHud(
      webview,
      'Adopt Fish to open the picker from a hidden view',
      (value) => value.modalOpen,
    );
    assert.equal(hud.modalConfirmDisabled, false);
    await closeAdopt(webview);
    record('Adopt Fish focuses a hidden view and opens the adoption picker');

    let detailsFound = false;
    for (let y = 130; y <= 570 && !detailsFound; y += 30) {
      for (let x = 24; x <= 270 && !detailsFound; x += 30) {
        await clickCanvas(webview, x, y);
        await sleep(55);
        hud = await readHud(webview);
        detailsFound = Boolean(hud?.detailsOpen);
      }
    }
    assert.equal(detailsFound, true, 'expected to click a fish');
    hud = await readHud(webview);
    assert.ok(hud?.detailsName);
    assert.ok(hud?.detailsSubtitle?.includes('·'));
    await webviewEval(
      webview,
      `doc.querySelector('.fish-card .icon-button').click(); return true;`,
    );
    await waitForHud(
      webview,
      'the details card to close',
      (value) => !value.detailsOpen,
    );
    record('canvas hit-testing opens a live fish details card');

    hud = await openAdopt(webview);
    assert.equal(hud.modalCost, '4');
    assert.equal(hud.modalBalance, '6');
    await webviewEval(
      webview,
      `(() => {
        const rows = doc.querySelectorAll('.species-row');
        rows[0].querySelector('.species-main').click();
        rows[0].querySelectorAll('.swatch')[1].click();
        doc.querySelector('.adopt-modal .modal-actions .action-adopt').click();
        return true;
      })()`,
    );
    hud = await waitForHud(
      webview,
      'the adopted fish to join the tank',
      (value) => value.fish === '3/8' && value.pearls === '2',
    );
    assert.equal(hud.modalOpen, false);
    await waitForStatus(
      workbench,
      'the status bar to reflect the adoption',
      (status) => status.aria === '3 fish, 2 pearls.',
    );
    record('adoption succeeds and updates the status bar');

    hud = await openAdopt(webview);
    assert.equal(hud.modalConfirmDisabled, true);
    assert.match(hud.modalReason ?? '', /You need 4 more pearls/);
    await closeAdopt(webview);
    record('adoption is blocked when pearls are insufficient');

    await runCommand(workbench, 'Close Side Bar', 'Close Side Bar', 700);
    await sleep(6_000);
    await runCommand(workbench, 'Open Aquarium', 'Open Aquarium', 1_200);
    webview = await ensureWebview(webview, port);
    hud = await waitForHud(
      webview,
      'the tank to survive a hide/show cycle',
      (value) => value.fish === '3/8' && value.pearls === '2',
    );
    const savedBeforeReload = readSavedState(userData);
    assert.equal(savedBeforeReload?.fish.length, 3);
    record('hide/show keeps the tank and bounded progress');

    await runCommand(workbench, 'Reload Window', 'Reload Window', 4_000);
    workbench.close();
    workbench = await connectWorkbench(port);
    await dismissOnboarding(workbench);
    webview?.close();
    webview = await waitForWebview(port);
    hud = await waitForHud(
      webview,
      'the reloaded tank',
      (value) =>
        value.fish === '3/8' &&
        value.pearls === '2' &&
        value.hintHidden === true,
    );
    const savedAfterReload = readSavedState(userData);
    assert.equal(savedAfterReload?.fish.length, 3);
    assert.equal(savedAfterReload?.pearls, 2);
    assert.equal(savedAfterReload?.onboardingHintDismissed, true);
    record('reload restores fish, pearls, and hint state');

    await resetTank(workbench, 'Cancel');
    hud = await readHud(webview);
    assert.equal(hud?.fish, '3/8');
    record('cancelled Reset Tank leaves the tank untouched');

    await resetTank(workbench, 'Reset Tank');
    hud = await waitForHud(
      webview,
      'the reset tank',
      (value) =>
        value.fish === '2/8' &&
        value.pearls === '6' &&
        value.hintHidden === false,
    );
    record('confirmed Reset Tank clears adoption progress');

    await stopApp(app, profile, port);
    app = null;
    webview = null;

    // ---------------------------------------------------------------------
    // Corrupt saved state recovers to a starter tank with a log warning.
    // ---------------------------------------------------------------------

    writeSavedState(userData, {
      schemaVersion: 99,
      fish: 'definitely-not-a-tank',
    });
    app = await launchApp(code, userData, extensionsDir, port);
    workbench = app.workbench;
    await runCommand(workbench, 'Open Aquarium', 'Open Aquarium');
    webview = await waitForWebview(port);
    hud = await waitForHud(
      webview,
      'corrupt-state recovery',
      (value) =>
        value.fish === '2/8' &&
        value.pearls === '6' &&
        value.hintHidden === false,
    );
    const log = await readAquaLog(userData);
    assert.match(log, /Saved aquarium ignored/);
    assert.match(log, /Aquarium webview is ready/);
    record('invalid globalState recovers to a starter tank and logs a warning');

    await stopApp(app, profile, port);
    app = null;
    webview = null;

    // ---------------------------------------------------------------------
    // Full tank with one hungry fish: warning, feeding update, blocked adopt.
    // ---------------------------------------------------------------------

    writeSavedState(userData, createSeededState(8, true));
    app = await launchApp(code, userData, extensionsDir, port);
    workbench = app.workbench;
    await runCommand(workbench, 'Open Aquarium', 'Open Aquarium');
    webview = await waitForWebview(port);

    await waitForStatus(
      workbench,
      'the hungry status bar warning',
      (status) =>
        status.aria === '1 hungry fish. 8 fish, 100 pearls.',
      20_000,
    );
    hud = await waitForHud(
      webview,
      'the seeded full tank',
      (value) => value.fish === '8/8' && value.pearls === '100',
    );
    record('hungry status bar warning reflects the saved tank');

    hud = await openAdopt(webview);
    assert.equal(hud.modalConfirmDisabled, true);
    assert.match(hud.modalReason ?? '', /The tank is full \(8 fish\)/);
    await closeAdopt(webview);
    record('adoption is blocked when the tank is full');

    await runCommand(workbench, 'Feed Fish', 'Feed Fish', 1_000);
    await waitForStatus(
      workbench,
      'the hungry warning to clear after feeding',
      (status) => status.aria === '8 fish, 100 pearls.',
      30_000,
    );
    record('feeding clears the hungry warning and refreshes the status bar');

    await stopApp(app, profile, port);
    app = null;
    webview = null;

    console.log(`\nAqua Dev E2E passed: ${completed.length} checks.`);
    for (const entry of completed) {
      console.log(`  - ${entry}`);
    }
  } finally {
    webview?.close();
    await stopApp(app, profile, port);
    if (KEEP_PROFILE) {
      console.log(`Keeping E2E profile: ${profile}`);
    } else {
      try {
        await rm(profile, {
          recursive: true,
          force: true,
          maxRetries: 10,
          retryDelay: 300,
        });
      } catch (error) {
        console.warn(
          `Could not remove the E2E profile: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }
}

await main();
