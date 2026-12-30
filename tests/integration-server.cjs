#!/usr/bin/env node
/* Test-only loopback server. Start with: node tests/integration-server.cjs [port]
 * EXAMIA_TEST_ADMIN selects the initial mock mailbox. All data is ephemeral.
 * The UI stays unchanged: intercept config.js and the Apps Script request in
 * the test runner. Never substitute a real mail provider or bind externally.
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createGoogleFixture } = require('./google-fixture.cjs');

const port = Number(process.argv[2] ?? process.env.PORT ?? 4173);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Puerto no válido.');
const { context, outbox } = createGoogleFixture({ logger: { log() {}, warn() {}, error() {} } });
const root = path.resolve(__dirname, '..');
const assets = new Set([
  'index.html', 'conexion.html', 'demo.html', 'styles.css', 'editor.css', 'mark.svg', 'desk.svg',
  'boot.js', 'config.js', 'cloud-client.js', 'demo-client.js', 'cloud-app.js',
  'editor.js', 'roster.js'
]);
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml'
};

async function handle(req, res) {
  const reply = (status, data, type = 'application/json') => {
    res.writeHead(status, { 'Content-Type': type + '; charset=utf-8' });
    res.end(type === 'application/json' ? JSON.stringify(data) : data);
  };
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  const { port: boundPort } = server.address();
  const host = req.headers.host;
  const origin = req.headers.origin;
  const local = ['127.0.0.1:' + boundPort, 'localhost:' + boundPort];
  if (!local.includes(host) || (origin && !local.some(h => origin === 'http://' + h))) {
    return reply(403, { error: 'Acceso local exclusivamente.' });
  }
  // Reject cross-site browser requests even when no Origin header is sent.
  // Playwright intercepts the synthetic Google URL and forwards the local
  // page's exact Origin. Direct requests from Node need no browser headers.
  if (!origin && ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) {
    return reply(403, { error: 'Origen no válido.' });
  }
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  if (!/^\/(?!\/)/.test(req.url) || req.url.includes('\\')) return reply(400, { error: 'Ruta no válida.' });
  const url = new URL(req.url, 'http://' + host);
  if (url.pathname === '/test-rpc') {
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.writeHead(204).end();
      return;
    }
    if (req.method !== 'POST') return reply(405, { error: 'Usa POST.' });
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 1440000) return reply(413, { error: 'Solicitud demasiado grande.' });
      chunks.push(chunk);
    }
    const contents = Buffer.concat(chunks).toString('utf8');
    const result = context.doPost({ postData: { contents } });
    return reply(200, JSON.parse(result.text));
  }
  if (req.method !== 'GET') return reply(405, { error: 'Usa GET.' });
  if (url.pathname === '/test-mail') {
    const email = (url.searchParams.get('email') || '').trim().toLowerCase();
    if (!email) return reply(400, { error: 'Indica el buzón de prueba.' });
    return reply(200, outbox.filter(message => message.to === email));
  }
  const name = url.pathname.replace(/^\/(?:ExamIA\/)?/, '') || 'index.html';
  if (!assets.has(name)) return reply(404, { error: 'Recurso no disponible.' });
  const file = path.join(root, name);
  if (!(await fs.lstat(file)).isFile()) return reply(404, { error: 'Recurso no disponible.' });
  return reply(200, await fs.readFile(file), types[path.extname(file)]);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(() => {
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end('{"ok":false,"error":"Error de prueba local."}');
  });
});
server.listen(port, '127.0.0.1', () => {
  console.log('ExamIA · servidor de pruebas en http://127.0.0.1:' + server.address().port + '/');
});
