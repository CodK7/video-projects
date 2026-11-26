// Static file server for films. Films load beats.json with fetch() and seek <video>/<audio>,
// which needs http:// (not file://) and HTTP Range support. Binds to localhost only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

export const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.flac': 'audio/flac',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
};

function listing(rel, dir) {
  const items = fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => !d.name.startsWith('.') && d.name !== 'node_modules')
    .map((d) => `<li><a href="${encodeURIComponent(d.name)}${d.isDirectory() ? '/' : ''}">${d.name}${d.isDirectory() ? '/' : ''}</a></li>`);
  return `<!doctype html><meta charset="utf-8"><title>${rel}</title><body style="font:14px system-ui;padding:24px"><h3>${rel}</h3><ul>${items.join('')}</ul>`;
}

export function startServer(root, { port = 0, host = '127.0.0.1', log = false } = {}) {
  root = path.resolve(root);
  const server = http.createServer((req, res) => {
    let rel;
    try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
    let file = path.join(root, rel);
    if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
    let stat;
    try { stat = fs.statSync(file); } catch { res.writeHead(404).end('not found'); if (log) console.log(404, rel); return; }
    if (stat.isDirectory()) {
      if (!rel.endsWith('/')) { res.writeHead(301, { Location: req.url.replace(/(\?|$)/, '/$1') }).end(); return; }
      const idx = path.join(file, 'index.html');
      if (fs.existsSync(idx)) { file = idx; stat = fs.statSync(idx); }
      else { res.writeHead(200, { 'Content-Type': MIME['.html'] }).end(listing(rel, file)); return; }
    }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (range) {
      let start = range[1] ? Number(range[1]) : stat.size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : stat.size - 1;
      start = Math.max(0, start); end = Math.min(stat.size - 1, end);
      if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }).end(); return; }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { ...headers, 'Content-Length': stat.size });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    }
    if (log) console.log(range ? 206 : 200, rel);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const { port: p } = server.address();
      resolve({
        port: p,
        origin: `http://${host}:${p}`,
        // http URL for a file inside root
        urlFor(file, query = '') {
          const rel = path.relative(root, path.resolve(file));
          if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`${file} is outside the studio root ${root}`);
          return `http://${host}:${p}/${rel.split(path.sep).map(encodeURIComponent).join('/')}${query}`;
        },
        // local path for an http URL served by this server
        fileFor(url) {
          const u = new URL(url);
          return path.join(root, decodeURIComponent(u.pathname));
        },
        close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }),
      });
    });
  });
}
