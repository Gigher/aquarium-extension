import { rmSync } from 'node:fs';
import esbuild from 'esbuild';

const watch = process.argv.includes('--watch');
const preview = process.argv.includes('--preview');
const production = process.env.NODE_ENV === 'production';

rmSync('dist', { recursive: true, force: true });
rmSync('media/webview.js', { force: true });
rmSync('media/webview.css', { force: true });
if (preview) {
  rmSync('preview/webview.js', { force: true });
  rmSync('preview/webview.css', { force: true });
  rmSync('preview/sprites.js', { force: true });
  rmSync('preview/sprites.css', { force: true });
}

/** @type {import('esbuild').BuildOptions} */
const shared = {
  bundle: true,
  sourcemap: production ? false : 'inline',
  minify: production,
  target: 'ES2022',
  logLevel: 'info',
  tsconfig: 'tsconfig.json',
};

/** @type {import('esbuild').BuildOptions} */
const extensionOptions = {
  ...shared,
  entryPoints: ['src/extension.ts'],
  outfile: 'dist/extension.js',
  platform: 'node',
  format: 'cjs',
  external: ['vscode'],
};

/** @type {import('esbuild').BuildOptions} */
const webviewOptions = {
  ...shared,
  entryPoints: ['webview/main.ts'],
  outfile: 'media/webview.js',
  platform: 'browser',
  format: 'iife',
};

/** @type {import('esbuild').BuildOptions} */
const previewOptions = {
  ...shared,
  entryPoints: ['preview/main.ts'],
  outfile: 'preview/webview.js',
  platform: 'browser',
  format: 'iife',
};

/** @type {import('esbuild').BuildOptions} */
const spritePreviewOptions = {
  ...shared,
  entryPoints: ['preview/sprites.ts'],
  outfile: 'preview/sprites.js',
  platform: 'browser',
  format: 'iife',
};

if (watch) {
  const contexts = [
    await esbuild.context(extensionOptions),
    await esbuild.context(webviewOptions),
  ];
  if (preview) {
    contexts.push(
      await esbuild.context(previewOptions),
      await esbuild.context(spritePreviewOptions),
    );
  }
  await Promise.all(contexts.map((context) => context.watch()));
  console.log(
    `[aqua-dev] watching extension and webview bundles${
      preview ? ' plus preview harness' : ''
    }`,
  );
} else {
  const builds = [
    esbuild.build(extensionOptions),
    esbuild.build(webviewOptions),
  ];
  if (preview) {
    builds.push(
      esbuild.build(previewOptions),
      esbuild.build(spritePreviewOptions),
    );
  }
  await Promise.all(builds);
  console.log(
    `[aqua-dev] build complete${preview ? ' with preview harness' : ''}`,
  );
}
