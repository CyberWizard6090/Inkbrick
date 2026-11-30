// Отдаёт собранную песочницу (apps/sandbox/dist) под строгой CSP — той, что описана в SECURITY.md. Нужен только тесту CSP:
// `vite preview` не умеет менять заголовки по запросу, а в режиме разработки CSP невозможна (HMR использует inline-скрипты).
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

export const POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
].join('; ');

const root = fileURLToPath(new URL('../../apps/sandbox/dist/', import.meta.url));
const port = Number(process.env.PORT ?? 4180);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

createServer((request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname));
  let file = join(root, path);

  if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) {
    file = join(root, 'index.html');
  }

  response.writeHead(200, {
    'content-type': types[extname(file)] ?? 'application/octet-stream',
    'content-security-policy': POLICY,
  });
  createReadStream(file).pipe(response);
}).listen(port, '127.0.0.1', () => {
  // eslint-disable-next-line no-console -- сообщение о порте для человека, который запустил сервер вручную
  console.log(`CSP server on http://127.0.0.1:${port}`);
});
