// Tiny dependency-free static server for local testing of public/.
// Usage: node tools/serve.mjs [port]   (default 8080)
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.argv[2]) || 8080;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Nicht gefunden');
}

http
  .createServer(async (req, res) => {
    let urlPath;
    try {
      urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    } catch {
      return notFound(res);
    }
    if (urlPath.endsWith('/')) urlPath += 'index.html';
    const file = path.resolve(PUBLIC_DIR, '.' + path.posix.sep + urlPath);
    const rel = path.relative(PUBLIC_DIR, file);
    if (urlPath.includes('\0') || rel.startsWith('..') || path.isAbsolute(rel)) return notFound(res);
    try {
      const data = await fs.readFile(file);
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      notFound(res);
    }
  })
  .listen(PORT, '0.0.0.0', () => {
    const lan = Object.entries(os.networkInterfaces())
      .filter(([name]) => !/vEthernet|WSL|VirtualBox|VMware|Hyper-V/i.test(name))
      .flatMap(([, a]) => a || [])
      .filter((a) => a.family === 'IPv4' && !a.internal)
      .map((a) => a.address)
      .sort((a, b) => b.startsWith('192.168.') - a.startsWith('192.168.'))[0];
    console.log(`\n  PartyQuiz (lokal): http://localhost:${PORT}/`);
    if (lan) console.log(`  Im WLAN (für Handys): http://${lan}:${PORT}/`);
    console.log('  Beenden mit Strg+C\n');
  });
