'use strict';
const { randomUUID } = require('node:crypto');
const logger = require('./logger');
const metrics = require('./metrics');
const pages = require('./pages');

const MAX_BODY_BYTES = 10 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_ID = /^[A-Za-z0-9-]{1,64}$/;

// A small amount of sanity checking here so the customer gets a quick message.
// applications-api validates again: it is the one that decides.
function parseApplication(form) {
  const name = (form.get('name') || '').trim();
  const email = (form.get('email') || '').trim();
  const purpose = (form.get('purpose') || '').trim();
  const dollars = Number(form.get('amount'));
  const termMonths = Number(form.get('termMonths'));
  if (!name || !email.includes('@') || !purpose) return { error: 'Please fill in name, email and purpose.' };
  if (!Number.isInteger(dollars) || dollars < 1) return { error: 'Amount must be a whole number of dollars, at least 1.' };
  if (!Number.isInteger(termMonths) || termMonths < 1 || termMonths > 600) return { error: 'Term must be between 1 and 600 months.' };
  return { application: { applicant: { name, email }, amount: dollars * 100, termMonths, purpose } };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('body too large'), { code: 'TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res, status, contentType, body, extraHeaders = {}) {
  res.writeHead(status, {
    'content-type': contentType,
    // Pages load nothing else, so the browser may load nothing else.
    'content-security-policy': "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cache-control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}
const html = (res, status, body) => send(res, status, 'text/html; charset=utf-8', body);

// Each handler returns { route, run } so the metrics and logs use a fixed route name.
function createHandler({ clients, isReady = () => true }) {
  async function route(req, res, url, requestId) {
    const { pathname } = url;
    const method = req.method;

    if (pathname === '/healthz' && method === 'GET') {
      send(res, 200, 'text/plain; charset=utf-8', 'ok\n');
      return '/healthz';
    }
    // Ready means "this process can serve". It does not check the other services on purpose.
    if (pathname === '/readyz' && method === 'GET') {
      if (isReady()) send(res, 200, 'text/plain; charset=utf-8', 'ready\n');
      else send(res, 503, 'text/plain; charset=utf-8', 'shutting down\n');
      return '/readyz';
    }
    if (pathname === '/metrics' && method === 'GET') {
      send(res, 200, 'text/plain; version=0.0.4; charset=utf-8', metrics.render());
      return '/metrics';
    }
    if (pathname === '/' && method === 'GET') {
      send(res, 302, 'text/plain; charset=utf-8', '', { location: '/apply' });
      return '/';
    }

    if (pathname === '/apply' && method === 'GET') {
      html(res, 200, pages.applyForm());
      return '/apply';
    }
    if (pathname === '/apply' && method === 'POST') {
      let form;
      try {
        form = new URLSearchParams(await readBody(req));
      } catch {
        html(res, 413, pages.errorPage('Too large', 'The form is too large.'));
        return '/apply';
      }
      const parsed = parseApplication(form);
      if (parsed.error) {
        html(res, 400, pages.applyForm(parsed.error));
        return '/apply';
      }
      try {
        const result = await clients.submitApplication(parsed.application, requestId);
        if (result.status === 202 && result.data && typeof result.data.applicationId === 'string') {
          html(res, 200, pages.submitted(result.data.applicationId));
        } else if (result.status === 400) {
          const msg = (result.data && result.data.error) || 'The application was not accepted.';
          html(res, 400, pages.applyForm(msg));
        } else {
          logger.warn('unexpected answer from applications-api', { requestId, upstreamStatus: result.status });
          html(res, 502, pages.errorPage('Try again later', 'We could not process your application.'));
        }
      } catch (err) {
        logger.warn('applications-api call failed', { requestId, error: err.message });
        html(res, 502, pages.errorPage('Try again later', 'We could not reach the application service.'));
      }
      return '/apply';
    }

    if (pathname === '/status' && method === 'GET') {
      const id = (url.searchParams.get('id') || '').trim();
      if (!id) {
        html(res, 200, pages.statusForm());
        return '/status';
      }
      // Only a UUID may go into the path of the outbound call.
      if (!UUID.test(id)) {
        html(res, 400, pages.statusForm('That is not a valid application id.'));
        return '/status';
      }
      try {
        const result = await clients.getStatus(id, requestId);
        if (result.status === 200 && result.data) html(res, 200, pages.statusResult(result.data));
        else if (result.status === 404) html(res, 404, pages.statusForm('No application found with that id.'));
        else {
          logger.warn('unexpected answer from status-api', { requestId, upstreamStatus: result.status });
          html(res, 502, pages.errorPage('Try again later', 'We could not read the status.'));
        }
      } catch (err) {
        logger.warn('status-api call failed', { requestId, error: err.message });
        html(res, 502, pages.errorPage('Try again later', 'We could not reach the status service.'));
      }
      return '/status';
    }

    html(res, 404, pages.errorPage('Not found', 'There is nothing at this address.'));
    return 'not_found';
  }

  return async function handler(req, res) {
    const started = process.hrtime.bigint();
    const incoming = req.headers['x-request-id'];
    const requestId = typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader('x-request-id', requestId);
    const url = new URL(req.url, 'http://localhost');

    let routeName = 'error';
    try {
      routeName = await route(req, res, url, requestId);
    } catch (err) {
      logger.error('unhandled error', { requestId, error: err.message });
      if (!res.headersSent) html(res, 500, pages.errorPage('Error', 'Something went wrong.'));
    }

    const seconds = Number(process.hrtime.bigint() - started) / 1e9;
    metrics.observe(req.method, routeName, res.statusCode, seconds);
    // Probes would flood the log, so they are only counted in metrics.
    if (!['/healthz', '/readyz', '/metrics'].includes(routeName)) {
      logger.info('request', { requestId, method: req.method, route: routeName, status: res.statusCode, durationMs: Math.round(seconds * 1000) });
    }
  };
}

module.exports = { createHandler, parseApplication };
