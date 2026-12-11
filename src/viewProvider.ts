import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';

import type { AquariumState } from './model.ts';
import { parseWebviewMessage, type HostMessage } from './messages.ts';
import type { AquariumStore } from './store.ts';
import { renderWebviewHtml } from './viewHtml.ts';

export interface AquariumViewProviderOptions {
  extensionUri: vscode.Uri;
  store: AquariumStore;
  log: (message: string) => void;
  onStateChanged?: (state: AquariumState) => void;
}

const VIEW_FOCUS_COMMAND = 'aquarium.view.focus';
const RESET_COMMAND = 'aquarium.reset';

export class AquariumViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'aquarium.view';

  private view: vscode.WebviewView | undefined;
  private ready = false;
  private pending: HostMessage[] = [];
  private viewDisposables: vscode.Disposable[] = [];

  constructor(private readonly options: AquariumViewProviderOptions) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.disposeView();
    this.view = webviewView;
    this.ready = false;

    const mediaUri = vscode.Uri.joinPath(this.options.extensionUri, 'media');
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [mediaUri],
    };
    webviewView.webview.html = this.renderHtml(webviewView.webview);
    this.options.log('Aquarium view resolved.');

    this.viewDisposables.push(
      webviewView.webview.onDidReceiveMessage((value: unknown) => {
        this.handleMessage(value);
      }),
      webviewView.onDidDispose(() => {
        this.disposeView(webviewView);
      }),
    );
  }

  async focus(): Promise<void> {
    await vscode.commands.executeCommand(VIEW_FOCUS_COMMAND);
  }

  async feed(): Promise<void> {
    await this.focus();
    this.post({ type: 'feed' });
  }

  async adopt(): Promise<void> {
    await this.focus();
    this.post({ type: 'openAdopt' });
  }

  showReset(state: AquariumState): void {
    this.post({ type: 'reset', state });
  }

  showState(state: AquariumState): void {
    this.post({ type: 'state', state });
  }

  private handleMessage(value: unknown): void {
    const message = parseWebviewMessage(value);
    if (!message) {
      this.options.log('Ignored an unknown webview message.');
      return;
    }

    switch (message.type) {
      case 'ready':
        this.handleReady();
        break;
      case 'sync':
        this.handleSnapshot(message.state);
        break;
      case 'requestReset':
        void vscode.commands.executeCommand(RESET_COMMAND);
        break;
    }
  }

  private handleReady(): void {
    this.ready = true;
    this.options.log('Aquarium webview is ready.');
    this.post({ type: 'init', state: this.options.store.getState() });

    const queued = this.pending;
    this.pending = [];
    for (const message of queued) {
      this.post(message);
    }
  }

  private handleSnapshot(state: unknown): void {
    if (!this.options.store.recordState(state)) {
      return;
    }
    this.options.onStateChanged?.(this.options.store.getState());
  }

  private post(message: HostMessage): void {
    if (!this.ready || !this.view) {
      this.pending.push(message);
      return;
    }

    void this.view.webview.postMessage(message).then(undefined, (error: unknown) => {
      const reason = error instanceof Error ? error.message : String(error);
      this.options.log(`Could not post "${message.type}" to the webview: ${reason}`);
    });
  }

  private disposeView(view?: vscode.WebviewView): void {
    if (view && this.view !== view) {
      return;
    }
    for (const disposable of this.viewDisposables) {
      disposable.dispose();
    }
    this.viewDisposables = [];
    this.view = undefined;
    this.ready = false;
    this.pending = [];
  }

  private renderHtml(webview: vscode.Webview): string {
    const nonce = randomBytes(16).toString('base64');
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.options.extensionUri, 'media', 'webview.js'),
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.options.extensionUri, 'media', 'webview.css'),
    );
    return renderWebviewHtml({
      cspSource: webview.cspSource,
      scriptUri: scriptUri.toString(),
      styleUri: styleUri.toString(),
      nonce,
    });
  }
}
