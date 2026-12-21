'use strict';
// Server-rendered HTML. Every value that came from a user or another service goes through esc().

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function layout(title, body) {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title></head>
<body>
<nav><a href="/apply">Apply for a loan</a> | <a href="/status">Check status</a></nav>
<main>
<h1>${esc(title)}</h1>
${body}
</main>
<footer><p>Synthetic example. No real loans, no real data.</p></footer>
</body>
</html>
`;
}

function applyForm(errorMessage) {
  const error = errorMessage ? `<p role="alert"><strong>${esc(errorMessage)}</strong></p>` : '';
  return layout('Apply for a loan', `${error}
<form method="post" action="/apply">
  <p><label>Name <input name="name" required maxlength="100"></label></p>
  <p><label>Email (example.com addresses only) <input name="email" type="email" required maxlength="200"></label></p>
  <p><label>Amount in whole dollars <input name="amount" type="number" min="1" step="1" required></label></p>
  <p><label>Term in months <input name="termMonths" type="number" min="1" step="1" required></label></p>
  <p><label>Purpose <input name="purpose" required maxlength="200"></label></p>
  <p><button type="submit">Submit application</button></p>
</form>`);
}

function submitted(applicationId) {
  return layout('Application received', `<p>Your application id is <code>${esc(applicationId)}</code>.</p>
<p>Keep it. <a href="/status?id=${encodeURIComponent(applicationId)}">Check its status</a>.</p>`);
}

function statusForm(errorMessage) {
  const error = errorMessage ? `<p role="alert"><strong>${esc(errorMessage)}</strong></p>` : '';
  return layout('Check application status', `${error}
<form method="get" action="/status">
  <p><label>Application id <input name="id" required maxlength="36"></label></p>
  <p><button type="submit">Check</button></p>
</form>`);
}

function statusResult(s) {
  const rows = [
    ['Application id', s.applicationId],
    ['Status', s.status],
    ['Decided at', s.decidedAt || 'not decided yet'],
    ['Reason', s.reason || '-'],
  ];
  const cells = rows.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('\n');
  return layout('Application status', `<table>\n${cells}\n</table>`);
}

function errorPage(title, message) {
  return layout(title, `<p>${esc(message)}</p>`);
}

module.exports = { esc, applyForm, submitted, statusForm, statusResult, errorPage };
