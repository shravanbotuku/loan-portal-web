'use strict';
const { randomUUID } = require('node:crypto');
const logger = require('./logger');
const metrics = require('./metrics');
const pages = require('./pages');
const assets = require('./assets');

const MAX_BODY_BYTES = 10 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_ID = /^[A-Za-z0-9-]{1,64}$/;

// A small amount of sanity checking here so the customer gets a quick, specific message per field.
// applications-api validates again: it is the one that decides.
// Returns { application } when fine, or { values, errors } where errors maps a field name to a message.
const MAX_DOLLARS = 10000000; // keeps dollars * 100 far below the largest safe integer
function parseApplication(form) {
  const values = {};
  for (const k of ['name', 'email', 'amount', 'termMonths', 'purpose']) values[k] = (form.get(k) || '').trim();
  const errors = {};
  if (!values.name) errors.name = 'Enter your full name.';
  if (!values.email) errors.email = 'Enter your email address.';
  else if (!/^[^@\s]+@example\.com$/i.test(values.email)) errors.email = 'Use an email address ending in @example.com (this is a demo).';
  const dollars = Number(values.amount);
  if (!values.amount) errors.amount = 'Enter the amount you would like to borrow.';
  else if (!Number.isInteger(dollars) || dollars < 1) errors.amount = 'Enter a whole number of dollars, at least 1.';
  else if (dollars > MAX_DOLLARS) errors.amount = 'That amount is too large for this form.';
  const termMonths = Number(values.termMonths);
  if (!values.termMonths) errors.termMonths = 'Choose a term.';
  else if (!Number.isInteger(termMonths) || termMonths < 1 || termMonths > 600) errors.termMonths = 'Choose a term between 1 and 600 months.';
  if (!values.purpose) errors.purpose = 'Tell us what the loan is for.';
  if (Object.keys(errors).length > 0) return { values, errors };
  return { application: { applicant: { name: values.name, email: values.email }, amount: dollars * 100, termMonths, purpose: values.purpose } };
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

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

function send(res, status, contentType, body, extraHeaders = {}) {
  res.writeHead(status, {
    'content-type': contentType,
    // Everything the pages use comes from this same origin (CSS, JS, icon), and nothing is inline.
    'content-security-policy': CSP,
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY', // older browsers; frame-ancestors in the CSP does the same
    'referrer-policy': 'no-referrer',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=()',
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
      html(res, 200, pages.home());
      return '/';
    }

    // CSS, JS and the icon. The page links carry ?v=<version>, so they can be cached for a year.
    if (pathname.startsWith('/static/') && method === 'GET') {
      const asset = assets.get(pathname);
      if (!asset) {
        html(res, 404, pages.errorPage('404', 'Page not found', 'There is nothing at this address.', requestId));
        return 'not_found';
      }
      send(res, 200, asset.type, asset.body, { 'cache-control': 'public, max-age=31536000, immutable' });
      return '/static/*';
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
        html(res, 413, pages.errorPage('413', 'Form too large', 'The form you sent is too large.', requestId));
        return '/apply';
      }
      const parsed = parseApplication(form);
      if (parsed.errors) {
        html(res, 400, pages.applyForm(parsed.values, parsed.errors));
        return '/apply';
      }
      const trouble = () => html(res, 502, pages.errorPage('502', 'We could not confirm your application',
        'Something went wrong on our side and we cannot tell whether your application was received. Please wait a few minutes and try again.', requestId));
      try {
        const result = await clients.submitApplication(parsed.application, requestId);
        if (result.status === 202 && result.data && typeof result.data.applicationId === 'string') {
          html(res, 200, pages.submitted(result.data.applicationId));
        } else if (result.status === 400) {
          const msg = (result.data && result.data.error) || 'The application was not accepted.';
          html(res, 400, pages.applyForm(Object.fromEntries(form), { form: msg }));
        } else {
          logger.warn('unexpected answer from applications-api', { requestId, upstreamStatus: result.status });
          trouble();
        }
      } catch (err) {
        logger.warn('applications-api call failed', { requestId, error: err.message });
        trouble();
      }
      return '/apply';
    }

    if (pathname === '/status' && method === 'GET') {
      const id = (url.searchParams.get('id') || '').trim();
      if (!id) {
        html(res, 200, pages.statusPage('', ''));
        return '/status';
      }
      // Only a UUID may go into the path of the outbound call.
      if (!UUID.test(id)) {
        html(res, 400, pages.statusPage(id, 'That does not look like an application id. It has 36 characters, for example 3f2b8a52-1c1e-4b7e-9d52-0a1b2c3d4e5f.'));
        return '/status';
      }
      const trouble = () => html(res, 502, pages.errorPage('502', 'We could not read the status',
        'Something went wrong on our side. Please wait a few minutes and try again.', requestId));
      try {
        const result = await clients.getStatus(id, requestId);
        if (result.status === 200 && result.data) html(res, 200, pages.statusResult(result.data));
        else if (result.status === 404) html(res, 404, pages.statusPage(id, 'We could not find an application with that id. Check it and try again.'));
        else {
          logger.warn('unexpected answer from status-api', { requestId, upstreamStatus: result.status });
          trouble();
        }
      } catch (err) {
        logger.warn('status-api call failed', { requestId, error: err.message });
        trouble();
      }
      return '/status';
    }

    html(res, 404, pages.errorPage('404', 'Page not found', 'There is nothing at this address.', requestId));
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
      if (!res.headersSent) html(res, 500, pages.errorPage('500', 'Something went wrong', 'Please try again in a few minutes.', requestId));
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
