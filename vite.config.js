import { defineConfig } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';

// While developing, the page can save a picture of itself into shots/.
const shots = {
  name: 'shots',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__shot', (req, res) => {
      const name = (new URL(req.url, 'http://x').searchParams.get('name') || 'shot').replace(/[^\w-]/g, '');
      const parts = [];
      req.on('data', (d) => parts.push(d));
      req.on('end', () => { mkdirSync('shots/game', { recursive: true }); writeFileSync(`shots/game/${name}.jpg`, Buffer.concat(parts)); res.end('ok'); });
    });
  },
};

export default defineConfig({
  base: './',
  plugins: [shots],
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 6000 },
  worker: { format: 'es' },
  server: { host: '127.0.0.1', watch: { ignored: ['**/blender/**', '**/shots/**', '**/tools/**', '**/docs/**'] } },
});
