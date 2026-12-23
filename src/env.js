'use strict';
const fs = require('node:fs');
// Minimal .env loader (no dependencies). Real environment variables win.
exports.loadEnv = (file) => {
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
    }
  } catch { /* no .env file */ }
};
