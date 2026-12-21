'use strict';
// Local stand-ins for applications-api (port 9001) and status-api (port 9002), in memory.
// Only for running web on a laptop. A new application starts as "submitted"; the second time its
// status is read it becomes approved or rejected (by the last character of the id), so every status
// page can be seen.
const http = require('node:http');
const { randomUUID } = require('node:crypto');

const store = new Map(); // applicationId -> status object

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    if (req.method === 'POST' && req.url === '/v1/applications') {
      let app;
      try { app = JSON.parse(raw); } catch { return json(res, 400, { error: 'invalid JSON' }); }
      if (!app.applicant || !app.amount || app.amount > 5000000) return json(res, 400, { error: 'amount must be at most 50000 dollars' });
      const applicationId = randomUUID();
      store.set(applicationId, { applicationId, status: 'submitted', decidedAt: null, reason: null });
      return json(res, 202, { applicationId });
    }
    json(res, 404, { error: 'not found' });
  });
}).listen(9001, () => console.log('stub applications-api on 9001'));

http.createServer((req, res) => {
  const m = /^\/v1\/applications\/([^/]+)\/status$/.exec(req.url);
  if (req.method !== 'GET' || !m) return json(res, 404, { error: 'not found' });
  const s = store.get(m[1]);
  if (!s) return json(res, 404, { error: 'unknown application' });
  if (s.seen && s.status === 'submitted') {
    const approve = parseInt(s.applicationId.slice(-1), 16) % 2 === 0;
    s.status = approve ? 'approved' : 'rejected';
    s.decidedAt = new Date().toISOString();
    s.reason = approve ? null : 'synthetic rule: demo rejection';
  }
  s.seen = true;
  const { seen, ...body } = s;
  json(res, 200, body);
}).listen(9002, () => console.log('stub status-api on 9002'));
