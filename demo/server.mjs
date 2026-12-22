import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml' };
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

function cors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Headers', 'content-type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
}

async function serveFile(res, name) {
  try {
    const ext = name.slice(name.lastIndexOf('.'));
    const body = await readFile(join(here, 'public', name));
    res.writeHead(200, { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => resolve(server));
  });
}

export async function startDemo({ bankPort = 4173, trackerPort = 4174, quiet = false } = {}) {
  const hits = { tracker: [], firstParty: [] };
  const log = (...a) => quiet || console.log(...a);
  let trackerOrigin = '';

  const bank = createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    cors(req, res);
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    if (url.pathname === '/api/autosave' || url.pathname === '/v1/draft' || url.pathname === '/api/submit') {
      const body = await readBody(req);
      hits.firstParty.push({ host: url.host, path: url.pathname, body, at: Date.now() });
      log(`  first-party  ${url.host}${url.pathname}`);
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end('{"saved":true}');
    }
    if (url.pathname === '/' || url.pathname === '/apply') {
      const html = (await readFile(join(here, 'public', 'index.html'), 'utf8')).replaceAll('__TRACKER__', trackerOrigin);
      res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' });
      return res.end(html);
    }
    return serveFile(res, url.pathname.slice(1));
  });

  const tracker = createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    cors(req, res);
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    if (url.pathname === '/__hits') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(hits));
    }
    if (url.pathname === '/__reset') {
      hits.tracker.length = 0;
      hits.firstParty.length = 0;
      return res.writeHead(204).end();
    }
    if (url.pathname === '/pixel.js') {
      res.writeHead(200, { 'content-type': TYPES['.js'], 'cache-control': 'no-store' });
      return res.end((await readFile(join(here, 'public', 'pixel.js'), 'utf8')).replaceAll('__TRACKER__', trackerOrigin));
    }
    const body = await readBody(req);
    hits.tracker.push({ method: req.method, path: url.pathname, query: url.search, body, at: Date.now() });
    log(`  \x1b[31mtracker\x1b[0m      ${req.method} ${url.pathname}${url.search.slice(0, 60)}${body ? ` (${body.length}b body)` : ''}`);
    if (url.pathname === '/px.gif') {
      res.writeHead(200, { 'content-type': 'image/gif' });
      return res.end(GIF);
    }
    res.writeHead(204).end();
  });

  await listen(bank, bankPort);
  await listen(tracker, trackerPort);
  trackerOrigin = `http://ads.tracker.localhost:${tracker.address().port}`;
  return {
    bankUrl: `http://bank.localhost:${bank.address().port}/`,
    trackerOrigin,
    hits,
    close: () => Promise.all([bank, tracker].map((s) => new Promise((r) => { s.closeAllConnections?.(); s.close(r); }))),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const demo = await startDemo({
    bankPort: Number(process.env.BANK_PORT ?? 4173),
    trackerPort: Number(process.env.TRACKER_PORT ?? 4174),
  });
  console.log(`\n  beforesubmit demo\n`);
  console.log(`  Bank app   ${demo.bankUrl}`);
  console.log(`  Tracker    ${demo.trackerOrigin}  (third-party, separate site)`);
  console.log(`\n  Load the extension, open the bank app, type into the form and tab out.`);
  console.log(`  Or audit it:  npx beforesubmit-cli audit ${demo.bankUrl}\n`);
}
