'use strict';
// Two Prometheus metrics, kept in memory: a request counter and a request duration sum/count.
// Labels use the route name (like "/status"), never the raw URL, so the label set stays small.

const requests = new Map(); // "method|route|status" -> count
const duration = new Map(); // "route" -> { sum, count } in seconds

function observe(method, route, status, seconds) {
  const key = `${method}|${route}|${status}`;
  requests.set(key, (requests.get(key) || 0) + 1);
  const d = duration.get(route) || { sum: 0, count: 0 };
  d.sum += seconds;
  d.count += 1;
  duration.set(route, d);
}

function render() {
  const out = [];
  out.push('# HELP web_http_requests_total HTTP requests handled.');
  out.push('# TYPE web_http_requests_total counter');
  for (const [key, n] of requests) {
    const [method, route, status] = key.split('|');
    out.push(`web_http_requests_total{method="${method}",route="${route}",status="${status}"} ${n}`);
  }
  out.push('# HELP web_http_request_duration_seconds Time spent handling requests.');
  out.push('# TYPE web_http_request_duration_seconds summary');
  for (const [route, d] of duration) {
    out.push(`web_http_request_duration_seconds_sum{route="${route}"} ${d.sum}`);
    out.push(`web_http_request_duration_seconds_count{route="${route}"} ${d.count}`);
  }
  return out.join('\n') + '\n';
}

module.exports = { observe, render };
