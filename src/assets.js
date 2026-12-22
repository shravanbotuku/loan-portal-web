'use strict';
// Static files (CSS, a little JS, the icon). They are read from the public/ folder once, when the
// process starts, and kept in memory: nothing is written to disk, so a read-only root filesystem is fine.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const FILES = {
  '/static/site.css': { file: 'site.css', type: 'text/css; charset=utf-8' },
  '/static/site.js': { file: 'site.js', type: 'text/javascript; charset=utf-8' },
  '/static/favicon.svg': { file: 'favicon.svg', type: 'image/svg+xml' },
};

const dir = path.join(__dirname, '..', 'public');
const assets = new Map();
const hash = crypto.createHash('sha256');
for (const [url, { file, type }] of Object.entries(FILES)) {
  const body = fs.readFileSync(path.join(dir, file)); // fails at startup if a file is missing
  assets.set(url, { body, type });
  hash.update(body);
}

// Pages link to /static/site.css?v=<version>. The version changes whenever a file changes, so the
// browser may keep each file for a year and still get the new one after a release.
const version = hash.digest('hex').slice(0, 10);

const get = (pathname) => assets.get(pathname);

module.exports = { get, version };
