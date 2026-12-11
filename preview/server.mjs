import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const CONTENT_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.map', 'application/json; charset=utf-8'],
]);

/**
 * Tiny dependency-free static server for previewing the webview bundle and
 * capturing headless screenshots. Serves the repository root only.
 */
export async function startPreviewServer(options = {}) {
  const root = resolve(options.root ?? resolve(import.meta.dirname, '..'));
  const requestedPort = options.port ?? 0;
  const rootPrefix = root.endsWith(sep) ? root : `${root}${sep}`;

  const server = createServer(async (request, response) => {
    try {
      const rawPath = decodeURIComponent(
        (request.url ?? '/').split('?')[0],
      );
      let filePath = resolve(root, `.${rawPath}`);
      if (!filePath.startsWith(rootPrefix) && filePath !== root) {
        response.writeHead(403);
        response.end('Forbidden');
        return;
      }

      const info = await stat(filePath);
      if (info.isDirectory()) {
        filePath = resolve(filePath, 'index.html');
      }

      const data = await readFile(filePath);
      response.writeHead(200, {
        'Content-Type':
          CONTENT_TYPES.get(extname(filePath).toLowerCase()) ??
          'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      response.end(data);
    } catch {
      response.writeHead(404);
      response.end('Not found');
    }
  });

  await new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, '127.0.0.1', () => {
      resolvePromise(undefined);
    });
  });

  const address = server.address();
  const port =
    typeof address === 'object' && address !== null
      ? address.port
      : requestedPort;

  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolvePromise) => {
        server.close(() => resolvePromise(undefined));
      }),
  };
}
