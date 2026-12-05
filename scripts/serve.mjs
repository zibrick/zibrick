// Minimal static server for the production build (dist/pwa), no dependencies.
// Plain http on localhost: browsers treat localhost as secure, so the service
// worker (offline mode) registers. Usage: npm run serve [-- --port 4173]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist/pwa/', import.meta.url));
const port = Number(process.argv[process.argv.indexOf('--port') + 1]) || 4173;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon',
};

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
  const file = join(root, path || 'index.html');
  if (!file.startsWith(root)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    // the service worker must always be revalidated, everything else is content-hashed
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Cache-Control': path === 'sw.js' ? 'no-cache' : 'max-age=3600' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found (run "npm run build" first)');
  }
}).listen(port, '127.0.0.1', () => console.log(`Zibrick (dist/pwa): http://localhost:${port}/`));
