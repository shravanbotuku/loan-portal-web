'use strict';
// Server-rendered HTML. Every value that came from a user or another service goes through esc().
// The styling is in public/site.css; there are no inline styles or scripts (the CSP forbids them).
const assets = require('./assets');

const BRAND = 'Fernbrook Lending'; // made-up lender name for this synthetic demo

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// `current` marks the active link in the navigation ("home", "apply" or "status").
function layout(title, body, current = '') {
  const link = (key, href, text) =>
    `<li><a href="${href}"${current === key ? ' aria-current="page"' : ''}>${text}</a></li>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | ${BRAND}</title>
<link rel="icon" href="/static/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/static/site.css?v=${assets.version}">
<script src="/static/site.js?v=${assets.version}" defer></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
  <div class="wrap">
    <a class="brand" href="/">
      <svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="currentColor" opacity=".15"/><path d="M9 23V9h4v10h10v4z" fill="currentColor"/></svg>
      ${BRAND}
    </a>
    <nav class="site-nav" aria-label="Main">
      <ul>
        ${link('apply', '/apply', 'Apply')}
        ${link('status', '/status', 'Check status')}
      </ul>
    </nav>
  </div>
</header>
<main id="main" class="wrap">
${body}
</main>
<footer class="site-footer">
  <div class="wrap"><p>${BRAND} is a made-up lender for a technical demo. No real loans, no real people, no real data.</p></div>
</footer>
</body>
</html>
`;
}

// The main content with a help card. On a laptop or desktop they sit side by side; on a phone
// the help card comes underneath (see .columns in site.css).
function withAside(content, aside) {
  return `
<div class="columns">
  <div>${content}
  </div>
  <aside class="card">${aside}
  </aside>
</div>`;
}

function home() {
  return layout('Home', `
<section class="hero">
  <div>
  <h1>A loan application you can follow from start to finish</h1>
  <p class="lead">Tell us what you need, get an application id straight away, and check the status of your application whenever you like.</p>
  <div class="button-row">
    <a class="button" href="/apply">Apply for a loan</a>
    <a class="button secondary" href="/status">Check your application status</a>
  </div>
  </div>
  <div class="card status-card approved">
    <p class="muted">Example of a decision</p>
    <p class="badge approved"><span aria-hidden="true">\u2714</span> Approved</p>
    <dl class="details">
      <dt>Loan for</dt><dd>Home repairs</dd>
      <dt>Amount</dt><dd>$5,000</dd>
      <dt>Term</dt><dd>24 months</dd>
    </dl>
  </div>
</section>
<section aria-labelledby="how">
  <h2 id="how">How it works</h2>
  <ol class="steps">
    <li class="card"><h3>Apply</h3><p>Fill in a short form: who you are, how much you would like to borrow, for how long and what for.</p></li>
    <li class="card"><h3>Keep your id</h3><p>You get an application id. Copy it and keep it: it is the only thing you need to look your application up.</p></li>
    <li class="card"><h3>Check the status</h3><p>Our lending team reviews your application. Enter your id to see the decision and the reason.</p></li>
  </ol>
</section>
<p class="notice muted spaced">This is a demo site with synthetic data. Use a made-up name and an email address ending in @example.com.</p>
`, 'home');
}

// Field errors are shown twice: in a summary at the top (for people using a screen reader or
// keyboard) and under the field. Each field's input points at its error with aria-describedby.
function errorSummary(errors) {
  const keys = Object.keys(errors);
  if (keys.length === 0) return '';
  const items = keys.map((k) => (k === 'form'
    ? `<li>${esc(errors[k])}</li>`
    : `<li><a href="#${k}">${esc(errors[k])}</a></li>`)).join('');
  return `<div class="error-summary" role="alert" tabindex="-1" data-focus>
  <h2>Please fix the following</h2>
  <ul>${items}</ul>
</div>`;
}

function field({ id, label, hint, error, control }) {
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ');
  return `<div class="field">
  <label for="${id}">${label}</label>
  ${hint ? `<p class="hint" id="${id}-hint">${hint}</p>` : ''}
  ${control(describedBy ? ` aria-describedby="${describedBy}"` : '', error ? ' aria-invalid="true"' : '')}
  ${error ? `<p class="field-error" id="${id}-error">${esc(error)}</p>` : ''}
</div>`;
}

const TERMS = [6, 12, 18, 24, 36, 48, 60];

// values = what the customer typed (shown again after an error), errors = { fieldName: message }.
function applyForm(values = {}, errors = {}) {
  const v = (k) => esc(values[k] || '');
  const termOptions = TERMS.map((t) =>
    `<option value="${t}"${String(values.termMonths) === String(t) ? ' selected' : ''}>${t} months</option>`).join('');
  // If a value outside the list came back (a hand-made request), keep it visible instead of dropping it.
  const extra = values.termMonths && !TERMS.includes(Number(values.termMonths))
    ? `<option value="${v('termMonths')}" selected>${v('termMonths')} months</option>` : '';
  return layout('Apply for a loan', withAside(`
  <h1>Apply for a loan</h1>
  <p class="muted">It takes a minute. All fields are required. This is a demo: please use made-up details.</p>
  ${errorSummary(errors)}
  <form method="post" action="/apply" class="card" novalidate>
    ${field({ id: 'name', label: 'Full name', error: errors.name,
      control: (d, i) => `<input id="name" name="name" autocomplete="name" maxlength="100" required value="${v('name')}"${d}${i}>` })}
    ${field({ id: 'email', label: 'Email address', hint: 'Demo only: use an address ending in @example.com.', error: errors.email,
      control: (d, i) => `<input id="email" name="email" type="email" autocomplete="email" maxlength="200" required value="${v('email')}"${d}${i}>` })}
    <div class="field-row">
    ${field({ id: 'amount', label: 'Amount you would like to borrow', hint: 'Whole dollars, for example 5000.', error: errors.amount,
      control: (d, i) => `<div class="input-prefix"><span aria-hidden="true">$</span><input id="amount" name="amount" type="number" inputmode="numeric" min="1" step="1" required value="${v('amount')}"${d}${i}></div>` })}
    ${field({ id: 'termMonths', label: 'Term', hint: 'How long you need to pay it back.', error: errors.termMonths,
      control: (d, i) => `<select id="termMonths" name="termMonths" required${d}${i}><option value="">Choose a term</option>${termOptions}${extra}</select>` })}
    </div>
    ${field({ id: 'purpose', label: 'What is the loan for?', hint: 'For example: home repairs, a used car, studies.', error: errors.purpose,
      control: (d, i) => `<input id="purpose" name="purpose" maxlength="200" required value="${v('purpose')}"${d}${i}>` })}
    <button class="button" type="submit">Submit application</button>
  </form>`, `
    <h2>What happens next</h2>
    <ol>
      <li>You get an application id as soon as you submit.</li>
      <li>Our lending team reviews your application.</li>
      <li>You look up the decision with your id.</li>
    </ol>
    <p>Already applied? <a href="/status">Check your status</a>.</p>`), 'apply');
}

function submitted(applicationId) {
  const id = esc(applicationId);
  return layout('Application received', withAside(`
  <h1>Application received</h1>
  <div class="card">
    <p>Thank you. Your application is with our lending team. Keep this application id: you need it to check the status.</p>
    <div class="id-box">
      <code id="application-id">${id}</code>
      <button class="button secondary small" type="button" data-copy="application-id" hidden>Copy id</button>
    </div>
    <p id="copy-note" class="muted" role="status"></p>
    <div class="button-row">
      <a class="button" href="/status?id=${encodeURIComponent(applicationId)}">Check the status</a>
    </div>
  </div>`, `
    <h2>What happens next</h2>
    <p>Our lending team reviews your application. We do not send emails: come back with your id to see the decision.</p>`), 'apply');
}

function statusForm(value = '', errorMessage = '') {
  return `<form method="get" action="/status" class="card" novalidate>
  <div class="inline-form">
    ${field({ id: 'id', label: 'Application id', hint: 'The id you received after applying.', error: errorMessage,
      control: (d, i) => `<input id="id" name="id" maxlength="36" autocomplete="off" spellcheck="false" required value="${esc(value)}"${d}${i}>` })}
    <button class="button" type="submit">Check status</button>
  </div>
</form>`;
}

function statusPage(value, errorMessage, resultHtml = '') {
  const summary = errorMessage
    ? `<div class="error-summary" role="alert" tabindex="-1" data-focus><h2>We could not show that application</h2><ul><li><a href="#id">${esc(errorMessage)}</a></li></ul></div>`
    : '';
  return layout('Check application status', withAside(`
  <h1>Check application status</h1>
  ${summary}
  ${statusForm(value, errorMessage)}
  ${resultHtml}`, `
    <h2>What the status means</h2>
    <dl>
      <dt>In review</dt><dd>We have your application and have not decided yet.</dd>
      <dt>Approved</dt><dd>Your application was accepted.</dd>
      <dt>Rejected</dt><dd>Your application was not accepted. The reason is shown.</dd>
    </dl>
    <p>No id yet? <a href="/apply">Apply for a loan</a>.</p>`), 'status');
}

// One look per known status. Anything else (a new status added later) is shown as plain text, neutral.
const STATUS_VIEW = {
  submitted: { symbol: '\u23F3', label: 'In review', text: 'We have your application. A decision has not been made yet. Check again later.' },
  approved: { symbol: '\u2714', label: 'Approved', text: 'Good news: your application was approved.' },
  rejected: { symbol: '\u2716', label: 'Rejected', text: 'We are sorry: your application was not approved.' },
};

// Shows an RFC 3339 time as "21 Dec 2026, 10:00 UTC"; if it cannot be read, shows it as it came.
function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' UTC';
}

function statusResult(s) {
  const known = Object.hasOwn(STATUS_VIEW, s.status);
  const view = known ? STATUS_VIEW[s.status] : { symbol: '', label: String(s.status), text: '' };
  const cls = known ? s.status : 'unknown'; // only our own class names reach the HTML
  const result = `
<section class="card status-card ${cls}" aria-labelledby="result-title">
  <h2 id="result-title">Your application</h2>
  <p class="badge ${cls}">${view.symbol ? `<span aria-hidden="true">${view.symbol}</span> ` : ''}${esc(view.label)}</p>
  ${view.text ? `<p>${esc(view.text)}</p>` : ''}
  <dl class="details">
    <dt>Application id</dt><dd><code>${esc(s.applicationId)}</code></dd>
    <dt>Decided at</dt><dd>${s.decidedAt ? `<time datetime="${esc(s.decidedAt)}">${esc(formatTime(s.decidedAt))}</time>` : 'Not decided yet'}</dd>
    <dt>Reason</dt><dd>${s.reason ? esc(s.reason) : 'No reason given'}</dd>
  </dl>
  <a class="button secondary small" href="/status?id=${encodeURIComponent(s.applicationId)}">Check again</a>
</section>`;
  return statusPage(s.applicationId, '', result);
}

// For 404, 502 and the like. `reference` is the request id: it helps support find the log line
// and says nothing about the inside of the system.
function errorPage(code, title, message, reference) {
  return layout(title, `
<div class="error-page">
  <p class="error-code" aria-hidden="true">${esc(code)}</p>
  <h1>${esc(title)}</h1>
  <p>${esc(message)}</p>
  ${reference ? `<p class="muted">Reference: <code>${esc(reference)}</code></p>` : ''}
  <p><a class="button" href="/">Back to the home page</a></p>
</div>`);
}

module.exports = { esc, home, applyForm, submitted, statusPage, statusResult, errorPage };
