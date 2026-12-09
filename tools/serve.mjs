// Mimics GitHub Pages for a project site: serves dist/ under /<base>/ and falls back to 404.html.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const base = process.env.BASE || '/hybrd/';
const port = +(process.env.PORT || 4173);
const root = process.env.DIST ? process.env.DIST.replace(/\/?$/, '/') : new URL('../dist/', import.meta.url).pathname;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4', '.webm': 'video/webm', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith(base)) { res.writeHead(404); return res.end('not found'); }
  let p = normalize(join(root, decodeURIComponent(url.pathname.slice(base.length))));
  try { const s = await stat(p); if (s.isDirectory()) p = join(p, 'index.html'); const b = await readFile(p); const ct = types[extname(p)] || 'application/octet-stream';
    // Byte ranges, like GitHub Pages: video needs them to seek and loop in Safari.
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m) { const a = m[1] === '' ? Math.max(0, b.length - +m[2]) : +m[1]; const z = m[1] === '' || m[2] === '' ? b.length - 1 : Math.min(+m[2], b.length - 1); res.writeHead(206, { 'content-type': ct, 'accept-ranges': 'bytes', 'content-range': 'bytes ' + a + '-' + z + '/' + b.length, 'content-length': z - a + 1 }); return res.end(b.subarray(a, z + 1)); }
    res.writeHead(200, { 'content-type': ct, 'accept-ranges': 'bytes' }); return res.end(b); }
  catch { const b = await readFile(join(root, '404.html')); res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }); res.end(b); }
}).listen(port, () => console.log(`serving http://localhost:${port}${base}`));
