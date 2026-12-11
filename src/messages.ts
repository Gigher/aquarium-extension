import type { AquariumState } from './model.ts';

/**
 * Messages the extension host posts into the aquarium webview.
 * State is always a complete, validated snapshot.
 */
export type HostMessage =
  | { type: 'init'; state: AquariumState }
  | { type: 'feed' }
  | { type: 'openAdopt' }
  | { type: 'reset'; state: AquariumState }
  | { type: 'state'; state: AquariumState };

/**
 * Messages the webview posts back to the extension host.
 * `sync.state` is deliberately unknown: the host validates every snapshot.
 */
export type WebviewMessage =
  | { type: 'ready' }
  | { type: 'sync'; state: unknown }
  | { type: 'requestReset' };

export function parseWebviewMessage(value: unknown): WebviewMessage | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const type = (value as { type?: unknown }).type;
  switch (type) {
    case 'ready':
      return { type: 'ready' };
    case 'requestReset':
      return { type: 'requestReset' };
    case 'sync':
      return { type: 'sync', state: (value as { state?: unknown }).state };
    default:
      return undefined;
  }
}
