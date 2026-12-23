'use strict';
const crypto = require('node:crypto');
const N = 16384, KEYLEN = 64;
// scrypt with a unique random salt per password: scrypt$N$salt$hash
exports.hashPassword = (pw) => {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, KEYLEN, { N, r: 8, p: 1 });
  return `scrypt$${N}$${salt.toString('base64')}$${h.toString('base64')}`;
};
exports.verifyPassword = (pw, stored) => {
  const [alg, n, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const h = crypto.scryptSync(pw, Buffer.from(salt, 'base64'), KEYLEN, { N: +n, r: 8, p: 1 });
  const want = Buffer.from(hash, 'base64');
  return want.length === h.length && crypto.timingSafeEqual(h, want);
};
const DUMMY = exports.hashPassword('dummy-password-for-timing');
exports.dummyVerify = (pw) => { exports.verifyPassword(pw, DUMMY); };
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const DAYS = 14;
exports.createSession = (db, userId) => {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)')
    .run(sha(token), userId, Date.now() + DAYS * 864e5);
  return token;
};
exports.getSessionUser = (db, token) => {
  if (!token) return null;
  const row = db.prepare(`SELECT u.id,u.name,u.email,u.role,u.created_at,s.expires_at FROM sessions s
    JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND u.is_active=1`).get(sha(token));
  if (!row) return null;
  if (row.expires_at < Date.now()) { exports.destroySession(db, token); return null; }
  const { expires_at, ...u } = row; return u;
};
exports.destroySession = (db, token) => { db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(token)); };
exports.cookieMaxAge = DAYS * 86400;
// Simple in-memory sliding-window rate limiter.
const hits = new Map();
exports.rateLimit = (key, max, windowMs) => {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= max) { hits.set(key, arr); return false; }
  arr.push(now); hits.set(key, arr); return true;
};
exports.resetRateLimits = () => hits.clear();
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some((t) => now - t < 36e5)) hits.delete(k); }, 6e5).unref();
