import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const localAI = args.includes('--local-ai');
const port = Number(process.env.PORT || args.find((arg) => !arg.startsWith('--')) || 4173);
const types = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.ico': 'image/x-icon',
};
const allowed = new Set(['index.html', 'assets', 'css', 'js', 'examples', 'sw.js']);
http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const rel = decodeURIComponent(url.pathname).slice(1) || 'index.html';
      if (localAI && rel === 'js/config.js') {
        res.writeHead(200, { 'Content-Type': types['.js'], 'Cache-Control': 'no-store' });
        res.end("export const WORKER_URL = 'http://127.0.0.1:8787';\n");
        return;
      }
      const file = path.resolve(root, rel);
      if (
        !allowed.has(rel.split('/')[0]) ||
        !file.startsWith(path.resolve(root) + path.sep) ||
        !(await stat(file)).isFile()
      )
        throw Error();
      res.writeHead(200, {
        'Content-Type': types[path.extname(file)] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-cache',
      });
      res.end(await readFile(file));
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  })
  .listen(port, '127.0.0.1', () => console.log('MEME LAB AI  http://127.0.0.1:' + port + '/'));
