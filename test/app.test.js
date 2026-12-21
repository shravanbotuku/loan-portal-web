'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createHandler, parseApplication } = require('../src/app');
const { createClients } = require('../src/clients');
const { esc } = require('../src/pages');

const ID = '3f2b8a52-1c1e-4b7e-9d52-0a1b2c3d4e5f';

// Start the real handler on a random port, with fake clients (no network to other services).
async function withServer(clients, fn, isReady) {
  const server = http.createServer(createHandler({ clients, isReady }));
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { server.close(); }
}

const form = (o) => new URLSearchParams(o).toString();
const post = (base, body) => fetch(base + '/apply', {
  method: 'POST', body, redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
});
const good = { name: 'Test Person', email: 'test@example.com', amount: '1000', termMonths: '12', purpose: 'bike' };

test('healthz and readyz answer, readyz turns 503 when shutting down', async () => {
  await withServer({}, async (base) => {
    assert.strictEqual((await fetch(base + '/healthz')).status, 200);
    assert.strictEqual((await fetch(base + '/readyz')).status, 200);
  });
  await withServer({}, async (base) => {
    assert.strictEqual((await fetch(base + '/readyz')).status, 503);
  }, () => false);
});

test('metrics are in Prometheus text format', async () => {
  await withServer({}, async (base) => {
    await fetch(base + '/healthz');
    const text = await (await fetch(base + '/metrics')).text();
    assert.match(text, /web_http_requests_total\{method="GET",route="\/healthz",status="200"\} \d+/);
  });
});

test('request id is returned, and a bad one is replaced', async () => {
  await withServer({}, async (base) => {
    const ok = await fetch(base + '/healthz', { headers: { 'x-request-id': 'abc-123' } });
    assert.strictEqual(ok.headers.get('x-request-id'), 'abc-123');
    const bad = await fetch(base + '/healthz', { headers: { 'x-request-id': 'a b<script>' } });
    assert.match(bad.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);
  });
});

test('submitting converts dollars to cents and shows the application id', async () => {
  let sent;
  const clients = { submitApplication: async (a) => { sent = a; return { status: 202, data: { applicationId: ID } }; } };
  await withServer(clients, async (base) => {
    const res = await post(base, form(good));
    assert.strictEqual(res.status, 200);
    assert.ok((await res.text()).includes(ID));
    assert.deepStrictEqual(sent, { applicant: { name: 'Test Person', email: 'test@example.com' }, amount: 100000, termMonths: 12, purpose: 'bike' });
  });
});

test('invalid form input is rejected without calling applications-api', async () => {
  const clients = { submitApplication: async () => { throw new Error('must not be called'); } };
  await withServer(clients, async (base) => {
    assert.strictEqual((await post(base, form({ ...good, amount: '-5' }))).status, 400);
    assert.strictEqual((await post(base, form({ ...good, email: 'nope' }))).status, 400);
  });
  assert.ok(parseApplication(new URLSearchParams(good)).application);
});

test('applications-api being down gives a 502 page, not a crash', async () => {
  const clients = { submitApplication: async () => { throw new Error('timeout'); } };
  await withServer(clients, async (base) => {
    assert.strictEqual((await post(base, form(good))).status, 502);
  });
});

test('status page shows the answer, 404 for unknown, rejects ids that are not UUIDs', async () => {
  let called = 0;
  const clients = {
    getStatus: async (id) => {
      called++;
      return id === ID
        ? { status: 200, data: { applicationId: ID, status: 'approved', decidedAt: '2026-12-21T10:00:00Z', reason: null } }
        : { status: 404, data: { error: 'unknown' } };
    },
  };
  await withServer(clients, async (base) => {
    const ok = await fetch(`${base}/status?id=${ID}`);
    assert.strictEqual(ok.status, 200);
    assert.match(await ok.text(), /approved/);
    assert.strictEqual((await fetch(`${base}/status?id=4f2b8a52-1c1e-4b7e-9d52-0a1b2c3d4e5f`)).status, 404);
    assert.strictEqual((await fetch(`${base}/status?id=../admin`)).status, 400);
    assert.strictEqual(called, 2);
  });
});

test('html from other services is escaped', () => {
  assert.strictEqual(esc('<script>"x"</script>'), '&lt;script&gt;&quot;x&quot;&lt;/script&gt;');
});

test('GET is retried on failure, POST is not', async () => {
  let hits = 0;
  const upstream = http.createServer((req, res) => { hits++; res.writeHead(503); res.end(); });
  await new Promise((r) => upstream.listen(0, r));
  const url = `http://127.0.0.1:${upstream.address().port}`;
  const clients = createClients({ applicationsApiUrl: url, statusApiUrl: url, requestTimeoutMs: 500, retries: 2 });
  try {
    await assert.rejects(clients.getStatus(ID, 'r1'));
    assert.strictEqual(hits, 3);
    hits = 0;
    await assert.rejects(clients.submitApplication({}, 'r2'));
    assert.strictEqual(hits, 1);
  } finally { upstream.close(); }
});

test('a slow upstream hits the timeout', async () => {
  const upstream = http.createServer(() => {}); // never answers
  await new Promise((r) => upstream.listen(0, r));
  const url = `http://127.0.0.1:${upstream.address().port}`;
  const clients = createClients({ applicationsApiUrl: url, statusApiUrl: url, requestTimeoutMs: 100, retries: 0 });
  const started = Date.now();
  try {
    await assert.rejects(clients.getStatus(ID, 'r3'));
    assert.ok(Date.now() - started < 2000);
  } finally { upstream.closeAllConnections(); upstream.close(); }
});
