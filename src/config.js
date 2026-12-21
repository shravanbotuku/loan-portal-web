'use strict';
// All settings come from environment variables, with defaults that work for a local run.

function readInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a non-negative integer`);
  return n;
}

function load() {
  return {
    port: readInt('PORT', 8080),
    // In the cluster these are the Services of the other two loan-portal services (port 80).
    applicationsApiUrl: process.env.APPLICATIONS_API_URL || 'http://applications-api.loan-portal.svc.cluster.local',
    statusApiUrl: process.env.STATUS_API_URL || 'http://status-api.loan-portal.svc.cluster.local',
    // Short timeout per attempt; retries apply to GET requests only (see clients.js).
    requestTimeoutMs: readInt('REQUEST_TIMEOUT_MS', 2000),
    retries: readInt('REQUEST_RETRIES', 2),
  };
}

module.exports = { load };
