'use strict';
// Usage: ADMIN_EMAIL=you@site.com ADMIN_PASSWORD='long-password' npm run create-admin
const path = require('node:path');
require('../src/env').loadEnv(path.join(__dirname, '..', '.env'));
const { openDb } = require('../src/db'); const { hashPassword } = require('../src/auth'); const V = require('../src/validate');
const fs = require('node:fs');
const dir = path.resolve(process.env.DATA_DIR || './data'); fs.mkdirSync(dir, { recursive: true });
const db = openDb(path.join(dir, 'webmarket.db'));
const email = V.email(process.env.ADMIN_EMAIL), pw = process.env.ADMIN_PASSWORD, name = process.env.ADMIN_NAME || 'Administrator';
if (!email || !V.password(pw) || pw.length < 12) { console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD (min 12 chars) in the environment.'); process.exit(1); }
const ex = db.prepare('SELECT id FROM users WHERE email=?').get(email);
if (ex) { db.prepare(`UPDATE users SET role='admin',is_active=1,password_hash=? WHERE id=?`).run(hashPassword(pw), ex.id); console.log('Existing user promoted to admin and password updated:', email); }
else { db.prepare(`INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?, 'admin')`).run(name, email, hashPassword(pw)); console.log('Admin created:', email); }
