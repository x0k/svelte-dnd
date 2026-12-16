import { readFile, stat } from 'node:fs/promises';
// Minimal static server for the prerendered `build/` output, used by
// the Playwright webServer. `vite preview` serves SvelteKit's server
// output and cannot see post-build assets dropped into `build/`
// (the Pagefind index), so e2e serves the deployed artifact itself.
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../build', import.meta.url));
const port = Number(process.env.PORT ?? 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.pf_meta': 'application/octet-stream',
  '.pf_fragment': 'application/octet-stream',
  '.pf_index': 'application/octet-stream',
};

async function resolveFile(pathname) {
  const decoded = decodeURIComponent(pathname);
  const relative = normalize(decoded).replace(/^(\.\.[\\/])+/, '');
  const candidates = [
    join(root, relative),
    join(root, `${relative}.html`),
    join(root, relative, 'index.html'),
  ];
  for (const candidate of candidates) {
    if (!candidate.startsWith(root)) continue;
    try {
      const info = await stat(candidate);
      if (info.isFile()) return candidate;
    } catch {
      // try next candidate
    }
  }
  return null;
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let file = await resolveFile(
      url.pathname === '/' ? '/index.html' : url.pathname
    );
    let status = 200;
    if (!file) {
      file = join(root, '404.html');
      status = 404;
    }
    const body = await readFile(file);
    res.writeHead(status, {
      'content-type': MIME[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
  }
}).listen(port, () => {
  console.log(`Serving build/ at http://localhost:${port}/`);
});
