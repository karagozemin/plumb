import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { createApi } from './http.ts';

const port = Number(process.env.PORT || 5173);
if (!Number.isInteger(port) || port < 1024 || port > 65_535) throw new Error('PORT must be between 1024 and 65535.');
const production = !process.argv.includes('--dev');
const dist = resolve('dist');
if (production && !(await stat(join(dist, 'index.html')).catch(() => null))) {
  throw new Error('Build the app first with npm run build.');
}
const api = createApi({ port, dataDir: resolve('.plumb'), env: process.env });
const vite = production ? null : await (await import('vite')).createServer({
  server: {
    middlewareMode: true,
    hmr: false,
    watch: { ignored: ['**/.plumb/**', '**/docs/**', '**/dist-even/**', '**/PLUMB.ehpk'] },
    fs: { strict: true, deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.plumb/**', '**/*.sqlite*', '**/server/**'] },
  },
  appType: 'spa',
});
const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.woff2': 'font/woff2',
};
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  if (!api.acceptedHost(req)) {
    res.writeHead(403).end('Invalid local host');
    return;
  }
  const path = req.url?.split('?')[0] ?? '/';
  if (path.startsWith('/api/')) {
    await api.handle(req, res, path);
    return;
  }
  if (vite) {
    vite.middlewares(req, res);
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  const file = path === '/' || path === '/index.html' ? join(dist, 'index.html')
    : /^\/assets\/[a-zA-Z0-9._-]+$/.test(path) ? join(dist, path) : null;
  const info = file ? await stat(file).catch(() => null) : null;
  if (!file || !info?.isFile()) {
    res.writeHead(404).end('Not found');
    return;
  }
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  res.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream', 'Content-Length': info.size });
  if (req.method === 'HEAD') res.end();
  else createReadStream(file).on('error', () => res.destroy()).pipe(res);
});
server.listen(port, '127.0.0.1', () => console.log(`PLUMB · http://127.0.0.1:${port}`));
server.on('error', error => {
  console.error('PLUMB could not bind its local port.', (error as NodeJS.ErrnoException).code);
  api.close();
  void vite?.close();
  process.exitCode = 1;
});
