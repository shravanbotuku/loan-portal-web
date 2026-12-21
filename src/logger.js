'use strict';
// One JSON object per line on stdout. Callers pass only safe fields (never form values).

function log(level, msg, fields = {}) {
  const line = { time: new Date().toISOString(), level, msg, ...fields };
  process.stdout.write(JSON.stringify(line) + '\n');
}

module.exports = { info: (m, f) => log('info', m, f), warn: (m, f) => log('warn', m, f), error: (m, f) => log('error', m, f) };
