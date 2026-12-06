// Minimal static server for the production build (dist/pwa), no dependencies.
// Plain http on localhost: browsers treat localhost as secure, so the service
// worker (offline mode) registers. Usage: npm run serve [-- --port 4173]
//
// On the local network (a phone or tablet): npm run serve:lan  (--host 0.0.0.0 --https).
// Other devices need https for Bluetooth, USB and offline mode: a self-signed certificate
// is made with openssl on first use (node_modules/.cache/zibrick-serve/); the browser warns
// once, then "Advanced → Proceed".
import { createServer as createHttp } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist/pwa/', import.meta.url));
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const port = Number(arg('--port')) || 4173;
const host = arg('--host') ?? '127.0.0.1';
const https = process.argv.includes('--https');
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon',
};

function certificate() {
  const dir = fileURLToPath(new URL('../node_modules/.cache/zibrick-serve/', import.meta.url));
  const key = join(dir, 'key.pem');
  const cert = join(dir, 'cert.pem');
  if (!existsSync(key) || !existsSync(cert)) {
    mkdirSync(dir, { recursive: true });
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '825', '-subj', '/CN=ZiBrick local',
      '-keyout', key, '-out', cert], { stdio: 'ignore' });
  }
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

const handler = async (req, res) => {
  let path;
  try {
    path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
  } catch {
    // a broken %-escape must not take the server down
    return res.writeHead(400).end();
  }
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
};

const server = https ? createHttps(certificate(), handler) : createHttp(handler);
server.listen(port, host, () => {
  const scheme = https ? 'https' : 'http';
  console.log(`ZiBrick (dist/pwa): ${scheme}://localhost:${port}/`);
  if (host === '0.0.0.0' || host === '::') {
    for (const list of Object.values(networkInterfaces()))
      for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) console.log(`  on the network: ${scheme}://${a.address}:${port}/`);
  }
});
