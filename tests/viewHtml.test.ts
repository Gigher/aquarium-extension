import assert from 'node:assert/strict';
import { test } from 'node:test';

import { renderWebviewHtml } from '../src/viewHtml.ts';

const NONCE = 'dGVzdC1ub25jZQ==';
const CSP_SOURCE = 'https://file+.vscode-resource.vscode-cdn.net';

function render(overrides: Partial<Parameters<typeof renderWebviewHtml>[0]> = {}): string {
  return renderWebviewHtml({
    cspSource: CSP_SOURCE,
    scriptUri: 'https://example.test/media/webview.js',
    styleUri: 'https://example.test/media/webview.css',
    nonce: NONCE,
    ...overrides,
  });
}

test('the shell carries a strict CSP with a per-load nonce', () => {
  const html = render();

  assert.match(html, /default-src 'none'/);
  assert.match(html, new RegExp(`script-src 'nonce-${NONCE}'`));
  assert.match(html, new RegExp(`style-src ${CSP_SOURCE.replace(/\+/g, '\\+')}`));
  assert.match(html, /img-src .* data:/);
  assert.doesNotMatch(html, /unsafe-inline/);
  assert.doesNotMatch(html, /unsafe-eval/);

  assert.equal(html.match(new RegExp(`nonce="${NONCE}"`, 'g'))?.length, 1);
  assert.equal(html.match(new RegExp(NONCE, 'g'))?.length, 2);
});

test('the shell links the built webview resources and mount point', () => {
  const html = render();

  assert.match(html, /<link rel="stylesheet" href="https:\/\/example\.test\/media\/webview\.css" \/>/);
  assert.match(html, /<script nonce="[^"]+" src="https:\/\/example\.test\/media\/webview\.js"><\/script>/);
  assert.match(html, /<div id="app" class="app">/);
});

test('resource URIs and the nonce are attribute-escaped', () => {
  const html = render({
    scriptUri: 'https://example.test/webview.js?a=1&b="2"',
    styleUri: 'https://example.test/webview.css?x=<y>',
    nonce: 'a"b&c',
  });

  assert.match(html, /src="https:\/\/example\.test\/webview\.js\?a=1&amp;b=&quot;2&quot;"/);
  assert.match(html, /href="https:\/\/example\.test\/webview\.css\?x=&lt;y&gt;"/);
  assert.match(html, /script-src 'nonce-a&quot;b&amp;c'/);
  assert.match(html, /nonce="a&quot;b&amp;c"/);
});
