import { startPreviewServer } from './server.mjs';

const port = Number(process.env.PORT ?? 4318);
const server = await startPreviewServer({ port });
console.log(`Aqua Dev preview: ${server.url}/preview/index.html`);

const stop = async () => {
  await server.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
