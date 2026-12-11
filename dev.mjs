// Local dev server: serves site/ and runs site/handler.js against an in-memory SQLite "DB".
// node dev.mjs [port]   then open http://localhost:8790 (two tabs = two phones)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { extname, join, normalize } from 'node:path';
import { copyFileSync, readFileSync, watch } from 'node:fs';
// The server imports engine-server.js, an exact copy of lib/engine.js: Spacefast hides files the handler imports.
const SRC = new URL('./site/lib/engine.js', import.meta.url), COPY = new URL('./site/engine-server.js', import.meta.url);
const sync = () => { try { if (readFileSync(SRC, 'utf8') !== readFileSync(COPY, 'utf8')) { copyFileSync(SRC, COPY); console.log('synced engine-server.js'); } } catch { copyFileSync(SRC, COPY); } };
sync(); watch(SRC, sync);
const { default: handler } = await import('./site/handler.js');

const root = new URL('./site/', import.meta.url).pathname, port = +process.argv[2] || 8790;
const sql = new DatabaseSync(':memory:');
const DB = { prepare(q) { let args = []; const st = {
  bind(...a) { args = a; return st; },
  async run() { const r = sql.prepare(q.replace('MEDIUMTEXT', 'TEXT')).run(...args); return { meta: { changes: r.changes } }; },
  async first() { return sql.prepare(q).get(...args) ?? null; },
  async all() { return { results: sql.prepare(q).all(...args) }; } }; return st; } };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/')) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await handler.fetch(new Request('http://x' + req.url, { method: req.method, headers: req.headers, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined }), { DB });
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return;
  }
  const p = normalize(join(root, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!p.startsWith(root)) { res.writeHead(403); res.end(); return; }
  try { const b = await readFile(p); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(b); }
  catch { res.writeHead(404); res.end('not found'); }
}).listen(port, () => console.log('http://localhost:' + port));
