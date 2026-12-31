import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { handle } from './api.js';

const databasePath = process.env.INVOICE_DB ?? '.local/invoiceguard.sqlite';
mkdirSync(resolve(databasePath, '..'), { recursive: true });
const sqlite = new DatabaseSync(databasePath);
sqlite.exec(readFileSync(new URL('./migrations/0000_invoice_review.sql', import.meta.url), 'utf8'));
const db = {
  prepare(sql) {
    const statement = sqlite.prepare(sql);
    const bind = (...args) => ({
      first: () => statement.get(...args),
      all: () => ({ results: statement.all(...args) }),
      run: () => ({ meta: statement.run(...args) })
    });
    return { ...bind(), bind };
  }
};

const port = Number(process.env.INVOICE_PORT ?? '8787');
const root = resolve('dist');
const mediaTypes = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.gz': 'application/gzip', '.mp4': 'video/mp4'
};
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost:' + port);
  if (url.pathname.startsWith('/api/')) {
    const body = ['POST', 'PATCH'].includes(req.method) ? Readable.toWeb(req) : undefined;
    const response = await handle(new Request(url, {
      method: req.method, headers: req.headers, body, ...(body && { duplex: 'half' })
    }), db);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(res);
    else res.end();
    return;
  }
  const path = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
  if (!path.startsWith(root + sep) || !existsSync(path) || !statSync(path).isFile()) {
    res.writeHead(404).end('File not found. Run npm run build first.');
    return;
  }
  res.writeHead(200, { 'Content-Type': mediaTypes[extname(path)] ?? 'application/octet-stream' });
  createReadStream(path).pipe(res);
}).listen(port, '127.0.0.1', () => console.log('InvoiceGuard AI at http://127.0.0.1:' + port));
