// Run the app on this computer: serves site/ and refreshes the schedules every six hours.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildData } from './build-data.mjs';

const ROOT = fileURLToPath(new URL('../site/', import.meta.url));
const PORT = Number(process.env.PORT || 8080), HOST = process.env.HOST || '127.0.0.1';
const SIX_HOURS = 6 * 3600_000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(ROOT, path));
    if (!file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) throw new Error('outside site');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
}).listen(PORT, HOST, () => console.log(`Great South Bay: http://localhost:${PORT}`));

const refresh = () => buildData().catch((err) => console.error('Schedule refresh failed:', err.message));
const age = await stat(join(ROOT, 'data/schedules.json')).then((s) => Date.now() - s.mtimeMs, () => Infinity);
if (age > SIX_HOURS) refresh();
setInterval(refresh, SIX_HOURS);
