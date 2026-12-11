import * as vscode from 'vscode';

import { formatStatusBar } from './statusBar.ts';
import { AquariumStore } from './store.ts';
import { AquariumViewProvider } from './viewProvider.ts';

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('Aqua Dev');
  output.appendLine('Aqua Dev activated.');

  const store = new AquariumStore({
    memento: context.globalState,
    log: (message) => output.appendLine(`[storage] ${message}`),
  });

  const statusBar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    100,
  );
  statusBar.name = 'Aqua Dev';
  statusBar.command = 'aquarium.open';

  const updateStatusBar = (): void => {
    const summary = formatStatusBar(store.getState());
    statusBar.text = summary.text;
    statusBar.tooltip = summary.tooltip;
    statusBar.accessibilityInformation = { label: summary.ariaLabel };
    statusBar.show();
  };

  const provider = new AquariumViewProvider({
    extensionUri: context.extensionUri,
    store,
    log: (message) => output.appendLine(message),
    onStateChanged: updateStatusBar,
  });

  const openAquarium = async (): Promise<void> => {
    await provider.focus();
  };

  const resetTank = async (): Promise<void> => {
    output.appendLine('Reset confirmation requested.');
    const confirmation = await vscode.window.showWarningMessage(
      'Reset the tank? Every fish, pearl, and bit of progress will be replaced with a fresh starter aquarium.',
      { modal: true },
      'Reset Tank',
    );
    output.appendLine(
      `Reset confirmation result: ${confirmation ?? 'dismissed'}.`,
    );

    if (confirmation !== 'Reset Tank') {
      return;
    }

    const state = store.reset();
    provider.showReset(state);
    updateStatusBar();
    output.appendLine('Tank reset to a fresh starter aquarium.');
  };

  updateStatusBar();

  if (process.env.AQUA_E2E_PROBE_RESET === '1') {
    setTimeout(() => {
      output.appendLine('Probe reset timer fired.');
      void resetTank();
    }, 3_000);
  }

  context.subscriptions.push(
    output,
    statusBar,
    { dispose: () => store.dispose() },
    vscode.window.registerWebviewViewProvider(
      AquariumViewProvider.viewType,
      provider,
      {
        webviewOptions: {
          retainContextWhenHidden: true,
        },
      },
    ),
    vscode.commands.registerCommand('aquarium.open', openAquarium),
    vscode.commands.registerCommand('aquarium.feed', () => provider.feed()),
    vscode.commands.registerCommand('aquarium.adopt', () => provider.adopt()),
    vscode.commands.registerCommand('aquarium.reset', resetTank),
  );
}

export function deactivate(): void {}
