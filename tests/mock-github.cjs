// Minimal stand-in for the GitHub API, used by tests/e2e.cjs (local only).
const http = require('http');
const log = [];
let release = null, assetId = 1000;
http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const send = (code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(data ? JSON.stringify(data) : ''); };
    log.push({ method: req.method, url: req.url, auth: req.headers.authorization, bytes: body.length, json: req.headers['content-type'] === 'application/json' ? JSON.parse(body.toString() || '{}') : null });
    if (req.url === '/__log') return send(200, log);
    if (req.method === 'GET' && req.url.endsWith('/releases/tags/media-inbox')) return release ? send(200, release) : send(404, { message: 'Not Found' });
    if (req.method === 'POST' && req.url.endsWith('/releases')) { release = { id: 77 }; return send(201, release); }
    if (req.method === 'POST' && req.url.includes('/releases/77/assets')) return send(201, { id: ++assetId });
    if (req.method === 'POST' && req.url.endsWith('/actions/workflows/media.yml/dispatches')) { res.writeHead(204); return res.end(); }
    send(404, { message: 'mock: unknown route' });
  });
}).listen(8799, '127.0.0.1', () => console.log('mock github on 8799'));
