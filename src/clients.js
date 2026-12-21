'use strict';
// Calls to applications-api and status-api. These two paths are the contract with those services
// (proposed by this repo, to be confirmed in theirs).
const SUBMIT_PATH = '/v1/applications'; // POST, returns 202 {"applicationId": "..."}
const statusPath = (id) => `/v1/applications/${encodeURIComponent(id)}/status`; // GET

// Sends one request with a timeout per attempt. Only GET is retried (it is safe to repeat);
// a POST that timed out might already have been accepted, so it is never repeated.
// Network errors and 5xx answers count as failures; a 4xx answer is a real answer and is returned.
async function call(baseUrl, method, path, { body, requestId, timeoutMs, retries }) {
  const attempts = method === 'GET' ? retries + 1 : 1;
  let lastError;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(baseUrl + path, {
        method,
        headers: {
          'x-request-id': requestId,
          accept: 'application/json',
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status >= 500) throw new Error(`upstream status ${res.status}`);
      const data = await res.json().catch(() => null);
      return { status: res.status, data };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

function createClients(config) {
  const common = { timeoutMs: config.requestTimeoutMs, retries: config.retries };
  return {
    submitApplication: (application, requestId) =>
      call(config.applicationsApiUrl, 'POST', SUBMIT_PATH, { ...common, body: application, requestId }),
    getStatus: (id, requestId) => call(config.statusApiUrl, 'GET', statusPath(id), { ...common, requestId }),
  };
}

module.exports = { createClients };
