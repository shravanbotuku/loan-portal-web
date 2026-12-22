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

test('invalid form input is rejected without calling applications-api, with an error next to each field', async () => {
  const clients = { submitApplication: async () => { throw new Error('must not be called'); } };
  await withServer(clients, async (base) => {
    const res = await post(base, form({ ...good, amount: '-5', email: 'a@other.org', name: '<b>x' }));
    assert.strictEqual(res.status, 400);
    const page = await res.text();
    assert.match(page, /id="amount-error"/);
    assert.match(page, /id="email-error"/);
    assert.match(page, /aria-describedby="amount-hint amount-error"/);
    assert.match(page, /aria-invalid="true"/);
    assert.match(page, /value="&lt;b&gt;x"/); // what was typed comes back, escaped
    assert.ok(!page.includes('id="name-error"')); // 'name' was fine
    assert.strictEqual((await post(base, form({ ...good, email: 'nope' }))).status, 400);
  });
  assert.ok(parseApplication(new URLSearchParams(good)).application);
  assert.deepStrictEqual(Object.keys(parseApplication(new URLSearchParams({})).errors), ['name', 'email', 'amount', 'termMonths', 'purpose']);
  assert.ok(parseApplication(new URLSearchParams({ ...good, amount: '99999999' })).errors.amount);
  assert.ok(parseApplication(new URLSearchParams({ ...good, email: 'a@example.com.evil.org' })).errors.email);
});

test('applications-api rejecting the application shows its message on the form', async () => {
  const clients = { submitApplication: async () => ({ status: 400, data: { error: 'amount too high <i>' } }) };
  await withServer(clients, async (base) => {
    const res = await post(base, form(good));
    assert.strictEqual(res.status, 400);
    const page = await res.text();
    assert.ok(page.includes('amount too high &lt;i&gt;'));
    assert.ok(page.includes('value="Test Person"'));
  });
});

test('confirmation page has the id, a copy button and a link to the status page', async () => {
  const clients = { submitApplication: async () => ({ status: 202, data: { applicationId: ID } }) };
  await withServer(clients, async (base) => {
    const page = await (await post(base, form(good))).text();
    assert.match(page, new RegExp(`<code id="application-id">${ID}</code>`));
    assert.match(page, /data-copy="application-id"/);
    assert.ok(page.includes(`href="/status?id=${ID}"`));
  });
});

test('home page links to apply and status', async () => {
  await withServer({}, async (base) => {
    const res = await fetch(base + '/');
    assert.strictEqual(res.status, 200);
    const page = await res.text();
    assert.ok(page.includes('href="/apply"') && page.includes('href="/status"'));
  });
});

test('every page sends a strict CSP and no page uses inline script or style', async () => {
  const clients = {
    submitApplication: async () => ({ status: 202, data: { applicationId: ID } }),
    getStatus: async () => ({ status: 200, data: { applicationId: ID, status: 'approved', decidedAt: '2026-12-21T10:00:00Z', reason: null } }),
  };
  await withServer(clients, async (base) => {
    const responses = [
      await fetch(base + '/'), await fetch(base + '/apply'), await fetch(base + '/status'),
      await fetch(base + '/status?id=' + ID), await fetch(base + '/nothing-here'), await post(base, form(good)),
      await fetch(base + '/static/site.css'),
    ];
    for (const res of responses) {
      const csp = res.headers.get('content-security-policy');
      assert.match(csp, /default-src 'none'/);
      assert.match(csp, /script-src 'self'/);
      assert.ok(!csp.includes('unsafe-inline') && !csp.includes('http'));
      assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
      assert.strictEqual(res.headers.get('x-frame-options'), 'DENY');
      const type = res.headers.get('content-type');
      if (type.startsWith('text/html')) {
        const page = await res.text();
        assert.ok(!/<style|\sstyle=|\sonclick=|<script(?![^>]*\ssrc=)/i.test(page), 'inline style or script found');
        assert.ok(!/(src|href)="https?:/i.test(page), 'external resource found');
      }
    }
  });
});

test('static files are served with long cache headers and the right type; unknown ones are 404', async () => {
  await withServer({}, async (base) => {
    const css = await fetch(base + '/static/site.css');
    assert.strictEqual(css.status, 200);
    assert.match(css.headers.get('content-type'), /^text\/css/);
    assert.match(css.headers.get('cache-control'), /max-age=31536000/);
    assert.match(await css.text(), /prefers-color-scheme: dark/);
    assert.match((await fetch(base + '/static/site.js')).headers.get('content-type'), /javascript/);
    assert.strictEqual((await fetch(base + '/static/favicon.svg')).status, 200);
    assert.strictEqual((await fetch(base + '/static/../src/app.js')).status, 404);
    assert.strictEqual((await fetch(base + '/static/nope.css')).status, 404);
  });
});

test('unknown address gives a friendly 404 page that shows only the request id', async () => {
  await withServer({}, async (base) => {
    const res = await fetch(base + '/nothing-here', { headers: { 'x-request-id': 'req-404' } });
    assert.strictEqual(res.status, 404);
    const page = await res.text();
    assert.match(page, /Page not found/);
    assert.ok(page.includes('req-404'));
  });
});

test('applications-api being down gives a 502 page, not a crash', async () => {
  const clients = { submitApplication: async () => { throw new Error('timeout'); } };
  await withServer(clients, async (base) => {
    const res = await post(base, form(good));
    assert.strictEqual(res.status, 502);
    const page = await res.text();
    assert.ok(!/timeout|ECONN|applications-api|stack/i.test(page), 'internal detail leaked');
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
    const okPage = await ok.text();
    assert.match(okPage, /status-card approved/);
    assert.match(okPage, /Approved/);
    assert.match(okPage, /21 Dec 2026, 10:00 UTC/);
    assert.match(okPage, /No reason given/);
    const missing = await fetch(`${base}/status?id=4f2b8a52-1c1e-4b7e-9d52-0a1b2c3d4e5f`);
    assert.strictEqual(missing.status, 404);
    assert.match(await missing.text(), /id="id-error"/);
    assert.strictEqual((await fetch(`${base}/status?id=../admin`)).status, 400);
    assert.strictEqual(called, 2);
  });
});

test('html from other services is escaped', () => {
  assert.strictEqual(esc('<script>"x"</script>'), '&lt;script&gt;&quot;x&quot;&lt;/script&gt;');
});

test('status card: a clear state for each status, and unknown values stay inert text', async () => {
  const { statusResult } = require('../src/pages');
  const base = { applicationId: ID, decidedAt: null, reason: null };
  assert.match(statusResult({ ...base, status: 'submitted' }), /status-card submitted[\s\S]*In review[\s\S]*Not decided yet/);
  const rejected = statusResult({ ...base, status: 'rejected', decidedAt: '2026-12-21T10:00:00Z', reason: 'too <b>risky</b>' });
  assert.match(rejected, /status-card rejected/);
  assert.ok(rejected.includes('too &lt;b&gt;risky&lt;/b&gt;'));
  assert.ok(rejected.includes('datetime="2026-12-21T10:00:00Z"'));
  const odd = statusResult({ ...base, status: '"><script>x</script>' });
  assert.match(odd, /status-card unknown/);
  assert.ok(!odd.includes('<script>x'));
  assert.ok(statusResult({ ...base, status: 'approved', decidedAt: 'not a date' }).includes('not a date'));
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
