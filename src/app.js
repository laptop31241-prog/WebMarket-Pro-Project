'use strict';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { openDb } = require('./db');
const A = require('./auth');
const V = require('./validate');
const pay = require('./payments');

class HttpError extends Error { constructor(status, msg, fields) { super(msg); this.status = status; this.fields = fields; } }
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const IMG = [['png', Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'png'], ['jpeg', Buffer.from([0xff, 0xd8, 0xff]), 'jpg'], ['webp', Buffer.from('RIFF'), 'webp']];
const MAX_BODY = 6 * 1024 * 1024, MAX_IMG = 1.5 * 1024 * 1024;

exports.createApp = (opts = {}) => {
  const dataDir = path.resolve(opts.dataDir || process.env.DATA_DIR || './data');
  const uploadDir = path.join(dataDir, 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });
  const db = openDb(path.join(dataDir, 'webmarket.db'));
  db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now());
  const publicDir = path.join(__dirname, '..', 'public');
  const R = [];
  const route = (method, re, auth, fn) => R.push({ method, re: new RegExp(`^${re}$`), auth, fn });
  const one = (sql, ...p) => db.prepare(sql).get(...p);
  const all = (sql, ...p) => db.prepare(sql).all(...p);
  const run = (sql, ...p) => db.prepare(sql).run(...p);
  const secure = () => process.env.COOKIE_SECURE === '1';
  const cfg = (k) => process.env[k] || '';
  const baseUrl = () => (cfg('BASE_URL') || `http://localhost:${cfg('PORT') || 3000}`).replace(/\/$/, '');

  // ---------- helpers ----------
  const LISTING_SQL = `SELECT l.*, u.name seller_name,
    (SELECT AVG(rating) FROM reviews WHERE listing_id=l.id) rating,
    (SELECT COUNT(*) FROM reviews WHERE listing_id=l.id) review_count,
    (SELECT COUNT(*) FROM orders WHERE listing_id=l.id AND status='paid') sales
    FROM listings l JOIN users u ON u.id=l.seller_id`;
  const pubListing = (r) => ({
    id: r.id, title: r.title, description: r.description, price_cents: r.price_cents, category: r.category,
    demo_url: r.demo_url, screenshots: JSON.parse(r.screenshots), seller_name: r.seller_name, status: r.status,
    created_at: r.created_at, rating: r.rating ? Math.round(r.rating * 10) / 10 : null, review_count: r.review_count, sales: r.sales,
  });
  const ownerListing = (r) => ({ ...pubListing(r), delivery_url: r.delivery_url, reject_reason: r.reject_reason, seller_id: r.seller_id });
  const orderOut = (o) => {
    const paid = o.status === 'paid';
    return { id: o.id, listing_id: o.listing_id, listing_title: o.listing_title, amount_cents: o.amount_cents, currency: o.currency,
      status: o.status, created_at: o.created_at, paid_at: o.paid_at, has_review: !!o.review_id,
      delivery_url: paid ? (o.cur_delivery || o.delivery_url) : null };
  };
  const ORDER_SQL = `SELECT o.*, l.delivery_url cur_delivery, (SELECT id FROM reviews WHERE order_id=o.id) review_id FROM orders o LEFT JOIN listings l ON l.id=o.listing_id`;
  const needListing = (id) => { const l = one(`${LISTING_SQL} WHERE l.id=?`, id); if (!l) throw new HttpError(404, 'Listing not found.'); return l; };
  const delFiles = (shots) => { for (const s of shots) { const f = path.basename(s); if (/^[a-f0-9]{32}\.(png|jpg|webp)$/.test(f)) fs.rm(path.join(uploadDir, f), { force: true }, () => {}); } };

  function saveImage(dataUrl) {
    const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
    if (!m) throw new HttpError(400, 'Screenshots must be PNG, JPEG or WebP images.', { screenshots: 'Invalid image format.' });
    const buf = Buffer.from(m[2], 'base64');
    const def = IMG.find((x) => x[0] === m[1]);
    if (buf.length > MAX_IMG || !buf.subarray(0, def[1].length).equals(def[1]) || (m[1] === 'webp' && buf.subarray(8, 12).toString() !== 'WEBP'))
      throw new HttpError(400, 'Invalid or oversized screenshot (max 1.5 MB each).', { screenshots: 'Invalid or oversized image.' });
    const name = `${crypto.randomBytes(16).toString('hex')}.${def[2]}`;
    fs.writeFileSync(path.join(uploadDir, name), buf);
    return `/uploads/${name}`;
  }
  // Resolve screenshots for create/update: keep (existing paths) + new (data URLs)
  function resolveShots(body, existing = []) {
    const keep = Array.isArray(body.keep) ? body.keep.filter((k) => existing.includes(k)) : (body.keep === undefined && existing.length ? existing : []);
    const fresh = Array.isArray(body.new) ? body.new : [];
    if (!Array.isArray(fresh) || fresh.length > 4) throw new HttpError(400, 'Too many screenshots.', { screenshots: 'Maximum 4 screenshots.' });
    if (keep.length + fresh.length < 1) throw new HttpError(400, 'Add at least one screenshot.', { screenshots: 'Add at least one screenshot.' });
    if (keep.length + fresh.length > 4) throw new HttpError(400, 'Maximum 4 screenshots.', { screenshots: 'Maximum 4 screenshots.' });
    return { keep, fresh };
  }

  // ---------- public config & stats ----------
  route('GET', '/api/config', null, () => ({
    categories: V.CATEGORIES, paymentsEnabled: pay.enabled(), supportEmail: cfg('SUPPORT_EMAIL'),
    social: { twitter: cfg('SOCIAL_TWITTER'), facebook: cfg('SOCIAL_FACEBOOK'), instagram: cfg('SOCIAL_INSTAGRAM'), linkedin: cfg('SOCIAL_LINKEDIN') },
  }));
  route('GET', '/api/stats', null, () => ({
    listings: one(`SELECT COUNT(*) n FROM listings WHERE status='approved'`).n,
    users: one('SELECT COUNT(*) n FROM users').n,
    sellers: one(`SELECT COUNT(DISTINCT seller_id) n FROM listings WHERE status='approved'`).n,
    orders: one(`SELECT COUNT(*) n FROM orders WHERE status='paid'`).n,
    byCategory: Object.fromEntries(all(`SELECT category c, COUNT(*) n FROM listings WHERE status='approved' GROUP BY category`).map((r) => [r.c, r.n])),
  }));

  // ---------- auth ----------
  const setCookie = (res, token, maxAge) => res.setHeader('Set-Cookie',
    `wm_sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure() ? '; Secure' : ''}`);
  route('POST', '/api/auth/signup', null, ({ body, res, ip }) => {
    if (!A.rateLimit('signup:' + ip, 10, 36e5)) throw new HttpError(429, 'Too many sign-ups from this address. Try again later.');
    const name = V.clean(body.name), email = V.email(body.email), f = {};
    if (name.length < 2 || name.length > 60) f.name = 'Name must be 2–60 characters.';
    if (!email) f.email = 'Enter a valid email address.';
    if (!V.password(body.password)) f.password = 'Password must be 8–128 characters.';
    if (Object.keys(f).length) throw new HttpError(400, 'Please fix the highlighted fields.', f);
    if (one('SELECT id FROM users WHERE email=?', email)) throw new HttpError(409, 'An account with this email already exists.', { email: 'Email already registered.' });
    const r = run('INSERT INTO users(name,email,password_hash) VALUES(?,?,?)', name, email, A.hashPassword(body.password));
    setCookie(res, A.createSession(db, Number(r.lastInsertRowid)), A.cookieMaxAge);
    return [201, { user: one('SELECT id,name,email,role,created_at FROM users WHERE id=?', r.lastInsertRowid) }];
  });
  route('POST', '/api/auth/login', null, ({ body, res, ip }) => {
    const email = V.email(body.email), pw = typeof body.password === 'string' ? body.password.slice(0, 128) : '';
    if (!A.rateLimit('login:' + ip, 10, 9e5) || (email && !A.rateLimit('loginE:' + email, 10, 9e5))) throw new HttpError(429, 'Too many login attempts. Try again in 15 minutes.');
    const u = email ? one('SELECT * FROM users WHERE email=?', email) : null;
    const ok = u ? A.verifyPassword(pw, u.password_hash) : (A.dummyVerify(pw), false);
    if (!ok || !u.is_active) throw new HttpError(401, 'Incorrect email or password.');
    setCookie(res, A.createSession(db, u.id), A.cookieMaxAge);
    return { user: { id: u.id, name: u.name, email: u.email, role: u.role, created_at: u.created_at } };
  });
  route('POST', '/api/auth/logout', null, ({ req, res }) => {
    const t = cookieToken(req); if (t) A.destroySession(db, t);
    setCookie(res, '', 0); return { ok: true };
  });
  route('GET', '/api/me', null, ({ user }) => ({ user: user || null }));
  route('POST', '/api/me/password', 'user', ({ user, body, req }) => {
    const u = one('SELECT * FROM users WHERE id=?', user.id);
    if (!A.rateLimit('pw:' + user.id, 5, 9e5)) throw new HttpError(429, 'Too many attempts.');
    if (!A.verifyPassword(String(body.current || ''), u.password_hash)) throw new HttpError(400, 'Current password is incorrect.', { current: 'Incorrect password.' });
    if (!V.password(body.password)) throw new HttpError(400, 'New password must be 8–128 characters.', { password: '8–128 characters required.' });
    run('UPDATE users SET password_hash=? WHERE id=?', A.hashPassword(body.password), user.id);
    run('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', user.id, crypto.createHash('sha256').update(cookieToken(req)).digest('hex'));
    return { ok: true };
  });

  // ---------- listings ----------
  const esc = (s) => s.replace(/[\\%_]/g, '\\$&');
  route('GET', '/api/listings', null, ({ query }) => {
    const w = [`l.status='approved'`], p = [];
    const q = V.clean(query.get('q') || '').slice(0, 80);
    if (q) { w.push(`(l.title LIKE ? ESCAPE '\\' OR l.description LIKE ? ESCAPE '\\' OR l.category LIKE ? ESCAPE '\\')`); p.push(`%${esc(q)}%`, `%${esc(q)}%`, `%${esc(q)}%`); }
    const c = query.get('category'); if (c && c !== 'All') { if (!V.CATEGORIES.includes(c)) throw new HttpError(400, 'Unknown category.'); w.push('l.category=?'); p.push(c); }
    const ord = { pop: 'sales DESC, l.id DESC', low: 'l.price_cents ASC', high: 'l.price_cents DESC', new: 'l.id DESC' }[query.get('sort')] || 'sales DESC, l.id DESC';
    return { listings: all(`${LISTING_SQL} WHERE ${w.join(' AND ')} ORDER BY ${ord} LIMIT 100`, ...p).map(pubListing) };
  });
  route('GET', '/api/listings/(\\d+)', null, ({ params, user }) => {
    const l = needListing(+params[0]);
    const mine = user && (user.id === l.seller_id || user.role === 'admin');
    if (l.status !== 'approved' && !mine) throw new HttpError(404, 'Listing not found.');
    const reviews = all(`SELECT r.rating,r.comment,r.created_at,u.name FROM reviews r JOIN users u ON u.id=r.user_id WHERE r.listing_id=? ORDER BY r.id DESC LIMIT 50`, l.id)
      .map((r) => ({ ...r, name: r.name.split(' ')[0], verified: true }));
    let can_review = null;
    if (user) can_review = one(`SELECT o.id FROM orders o WHERE o.listing_id=? AND o.buyer_id=? AND o.status='paid' AND NOT EXISTS(SELECT 1 FROM reviews WHERE order_id=o.id)`, l.id, user.id)?.id || null;
    const purchased = user ? !!one(`SELECT id FROM orders WHERE listing_id=? AND buyer_id=? AND status='paid'`, l.id, user.id) : false;
    return { listing: mine ? ownerListing(l) : pubListing(l), reviews, can_review, purchased, is_owner: !!user && user.id === l.seller_id };
  });
  route('POST', '/api/listings', 'user', ({ user, body }) => {
    if (!A.rateLimit('newlisting:' + user.id, 20, 36e5)) throw new HttpError(429, 'Too many submissions. Try again later.');
    const { errors, value } = V.listing(body);
    if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields.', errors);
    const { fresh } = resolveShots({ new: body.new });
    const saved = fresh.map(saveImage);
    const r = run(`INSERT INTO listings(seller_id,title,description,price_cents,category,demo_url,delivery_url,screenshots) VALUES(?,?,?,?,?,?,?,?)`,
      user.id, value.title, value.description, value.price_cents, value.category, value.demo_url, value.delivery_url, JSON.stringify(saved));
    return [201, { listing: ownerListing(needListing(r.lastInsertRowid)) }];
  });
  route('GET', '/api/my/listings', 'user', ({ user }) => ({ listings: all(`${LISTING_SQL} WHERE l.seller_id=? ORDER BY l.id DESC`, user.id).map(ownerListing) }));
  route('PUT', '/api/listings/(\\d+)', 'user', ({ user, params, body }) => {
    const l = needListing(+params[0]);
    if (l.seller_id !== user.id) throw new HttpError(403, 'You can only edit your own listings.');
    const { errors, value } = V.listing(body);
    if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields.', errors);
    const old = JSON.parse(l.screenshots), { keep, fresh } = resolveShots(body, old);
    const shots = [...keep, ...fresh.map(saveImage)];
    delFiles(old.filter((s) => !keep.includes(s)));
    run(`UPDATE listings SET title=?,description=?,price_cents=?,category=?,demo_url=?,delivery_url=?,screenshots=?,status='pending',reject_reason=NULL,updated_at=datetime('now') WHERE id=?`,
      value.title, value.description, value.price_cents, value.category, value.demo_url, value.delivery_url, JSON.stringify(shots), l.id);
    return { listing: ownerListing(needListing(l.id)) };
  });
  const removeListing = (l) => { run('DELETE FROM listings WHERE id=?', l.id); delFiles(JSON.parse(l.screenshots)); };
  route('DELETE', '/api/listings/(\\d+)', 'user', ({ user, params }) => {
    const l = needListing(+params[0]);
    if (l.seller_id !== user.id) throw new HttpError(403, 'You can only delete your own listings.');
    removeListing(l); return { ok: true };
  });

  // ---------- orders & payments ----------
  const PAYMENT_NOTE = 'Online payments are not enabled on this site yet, so nothing was charged. Your order is saved as "Awaiting payment".';
  async function startCheckout(order, user) {
    if (!pay.enabled()) return { configured: false, message: PAYMENT_NOTE };
    try { const s = await pay.createCheckout(order, user.email, baseUrl()); run(`UPDATE orders SET provider='stripe',provider_ref=? WHERE id=?`, s.id, order.id); return { configured: true, checkout_url: s.url }; }
    catch (e) { console.error('[payments]', e.message); throw new HttpError(502, 'The payment provider could not start checkout. Please try again later.'); }
  }
  route('POST', '/api/orders', 'user', async ({ user, body }) => {
    const l = needListing(+body.listing_id || 0);
    if (l.status !== 'approved') throw new HttpError(404, 'Listing not found.');
    if (l.seller_id === user.id) throw new HttpError(400, 'You cannot buy your own website.');
    if (one(`SELECT id FROM orders WHERE buyer_id=? AND listing_id=? AND status='paid'`, user.id, l.id)) throw new HttpError(409, 'You already purchased this website.');
    let o = one(`SELECT * FROM orders WHERE buyer_id=? AND listing_id=? AND status='pending_payment'`, user.id, l.id);
    if (o) run('UPDATE orders SET amount_cents=?, listing_title=? WHERE id=?', l.price_cents, l.title, o.id);
    else run(`INSERT INTO orders(buyer_id,listing_id,listing_title,delivery_url,amount_cents) VALUES(?,?,?,?,?)`, user.id, l.id, l.title, l.delivery_url, l.price_cents);
    o = o ? one('SELECT * FROM orders WHERE id=?', o.id) : one('SELECT * FROM orders WHERE id=last_insert_rowid()');
    const payment = await startCheckout(o, user);
    return [201, { order: orderOut(one(`${ORDER_SQL} WHERE o.id=?`, o.id)), payment }];
  });
  route('POST', '/api/orders/(\\d+)/checkout', 'user', async ({ user, params }) => {
    const o = one('SELECT * FROM orders WHERE id=? AND buyer_id=?', +params[0], user.id);
    if (!o) throw new HttpError(404, 'Order not found.');
    if (o.status !== 'pending_payment') throw new HttpError(409, 'This order is not awaiting payment.');
    return { payment: await startCheckout(o, user) };
  });
  route('GET', '/api/orders', 'user', ({ user }) => ({ orders: all(`${ORDER_SQL} WHERE o.buyer_id=? ORDER BY o.id DESC`, user.id).map(orderOut) }));
  route('GET', '/api/orders/(\\d+)', 'user', ({ user, params }) => {
    const o = one(`${ORDER_SQL} WHERE o.id=? AND o.buyer_id=?`, +params[0], user.id);
    if (!o) throw new HttpError(404, 'Order not found.'); return { order: orderOut(o) };
  });
  route('POST', '/api/webhooks/stripe', 'raw', ({ raw, req }) => {
    if (!pay.verifyWebhook(raw, req.headers['stripe-signature'], cfg('STRIPE_WEBHOOK_SECRET'))) throw new HttpError(400, 'Invalid signature.');
    let ev; try { ev = JSON.parse(raw.toString('utf8')); } catch { throw new HttpError(400, 'Bad payload.'); }
    if (ev.type === 'checkout.session.completed') {
      const s = ev.data?.object || {}, id = Number(s.client_reference_id || s.metadata?.order_id);
      const o = id ? one('SELECT * FROM orders WHERE id=?', id) : null;
      if (o && s.payment_status === 'paid' && s.amount_total === o.amount_cents && o.status !== 'paid') {
        const l = o.listing_id ? one('SELECT delivery_url FROM listings WHERE id=?', o.listing_id) : null;
        run(`UPDATE orders SET status='paid',paid_at=datetime('now'),provider='stripe',provider_ref=?,delivery_url=COALESCE(?,delivery_url) WHERE id=?`, s.id, l?.delivery_url || null, o.id);
      }
    }
    return { received: true };
  });

  // ---------- reviews & contact ----------
  route('POST', '/api/listings/(\\d+)/reviews', 'user', ({ user, params, body }) => {
    const l = needListing(+params[0]);
    const o = one(`SELECT o.id FROM orders o WHERE o.listing_id=? AND o.buyer_id=? AND o.status='paid' AND NOT EXISTS(SELECT 1 FROM reviews WHERE order_id=o.id)`, l.id, user.id);
    if (!o) throw new HttpError(403, 'Only buyers with a completed purchase can review (one review per purchase).');
    const rating = Number(body.rating), comment = V.clean(body.comment), f = {};
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) f.rating = 'Choose 1–5 stars.';
    if (comment.length < 10 || comment.length > 500) f.comment = 'Review must be 10–500 characters.';
    if (Object.keys(f).length) throw new HttpError(400, 'Please fix the highlighted fields.', f);
    run('INSERT INTO reviews(listing_id,user_id,order_id,rating,comment) VALUES(?,?,?,?,?)', l.id, user.id, o.id, rating, comment);
    return [201, { ok: true }];
  });
  route('GET', '/api/reviews/recent', null, () => ({ reviews: all(`SELECT r.rating,r.comment,r.created_at,u.name,l.title FROM reviews r JOIN users u ON u.id=r.user_id JOIN listings l ON l.id=r.listing_id WHERE l.status='approved' ORDER BY r.id DESC LIMIT 6`).map((r) => ({ ...r, name: r.name.split(' ')[0] })) }));
  route('POST', '/api/contact', null, ({ body, ip }) => {
    if (!A.rateLimit('contact:' + ip, 5, 36e5)) throw new HttpError(429, 'Too many messages. Try again later.');
    const name = V.clean(body.name), email = V.email(body.email), message = V.clean(body.message), f = {};
    if (name.length < 2 || name.length > 60) f.name = 'Enter your name.';
    if (!email) f.email = 'Enter a valid email.';
    if (message.length < 10 || message.length > 2000) f.message = 'Message must be 10–2000 characters.';
    if (Object.keys(f).length) throw new HttpError(400, 'Please fix the highlighted fields.', f);
    run('INSERT INTO messages(name,email,message) VALUES(?,?,?)', name, email, message); return [201, { ok: true }];
  });

  // ---------- admin ----------
  route('GET', '/api/admin/overview', 'admin', () => ({
    users: one('SELECT COUNT(*) n FROM users').n,
    sellers: one('SELECT COUNT(DISTINCT seller_id) n FROM listings').n,
    listings: Object.fromEntries(['pending', 'approved', 'rejected'].map((s) => [s, one('SELECT COUNT(*) n FROM listings WHERE status=?', s).n])),
    orders: Object.fromEntries(['pending_payment', 'paid', 'cancelled'].map((s) => [s, one('SELECT COUNT(*) n FROM orders WHERE status=?', s).n])),
    revenue_cents: one(`SELECT COALESCE(SUM(amount_cents),0) n FROM orders WHERE status='paid'`).n,
    messages: one('SELECT COUNT(*) n FROM messages').n,
  }));
  route('GET', '/api/admin/listings', 'admin', ({ query }) => {
    const s = query.get('status'), ok = ['pending', 'approved', 'rejected'].includes(s);
    return { listings: all(`SELECT l.*, u.name seller_name, u.email seller_email, 0 rating, 0 review_count, 0 sales FROM listings l JOIN users u ON u.id=l.seller_id ${ok ? 'WHERE l.status=?' : ''} ORDER BY l.id DESC LIMIT 500`, ...(ok ? [s] : []))
      .map((r) => ({ ...ownerListing(r), seller_email: r.seller_email })) };
  });
  route('PATCH', '/api/admin/listings/(\\d+)', 'admin', ({ params, body }) => {
    const l = needListing(+params[0]);
    const { errors, value } = V.listing(body, true);
    if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields.', errors);
    const set = { ...value };
    if (body.status !== undefined) {
      if (!['pending', 'approved', 'rejected'].includes(body.status)) throw new HttpError(400, 'Invalid status.');
      set.status = body.status; set.reject_reason = body.status === 'rejected' ? V.clean(body.reject_reason).slice(0, 300) || 'Does not meet our listing guidelines.' : null;
    }
    const keys = Object.keys(set); if (!keys.length) throw new HttpError(400, 'Nothing to update.');
    run(`UPDATE listings SET ${keys.map((k) => `${k}=?`).join(',')},updated_at=datetime('now') WHERE id=?`, ...keys.map((k) => set[k]), l.id);
    return { listing: ownerListing(needListing(l.id)) };
  });
  route('DELETE', '/api/admin/listings/(\\d+)', 'admin', ({ params }) => { removeListing(needListing(+params[0])); return { ok: true }; });
  route('GET', '/api/admin/users', 'admin', () => ({ users: all(`SELECT u.id,u.name,u.email,u.role,u.is_active,u.created_at,
    (SELECT COUNT(*) FROM listings WHERE seller_id=u.id) listings,(SELECT COUNT(*) FROM orders WHERE buyer_id=u.id) orders FROM users u ORDER BY u.id DESC LIMIT 500`) }));
  route('PATCH', '/api/admin/users/(\\d+)', 'admin', ({ params, body, user }) => {
    const u = one('SELECT * FROM users WHERE id=?', +params[0]);
    if (!u) throw new HttpError(404, 'User not found.');
    if (u.id === user.id || u.role === 'admin') throw new HttpError(400, 'Admin accounts cannot be deactivated here.');
    run('UPDATE users SET is_active=? WHERE id=?', body.is_active ? 1 : 0, u.id);
    if (!body.is_active) run('DELETE FROM sessions WHERE user_id=?', u.id);
    return { ok: true };
  });
  route('GET', '/api/admin/orders', 'admin', () => ({ orders: all(`SELECT o.id,o.listing_title,o.amount_cents,o.currency,o.status,o.provider,o.created_at,o.paid_at,u.name buyer_name,u.email buyer_email FROM orders o JOIN users u ON u.id=o.buyer_id ORDER BY o.id DESC LIMIT 500`) }));
  route('GET', '/api/admin/messages', 'admin', () => ({ messages: all('SELECT * FROM messages ORDER BY id DESC LIMIT 200') }));

  // ---------- http plumbing ----------
  function cookieToken(req) { const m = /(?:^|;\s*)wm_sid=([\w-]+)/.exec(req.headers.cookie || ''); return m ? m[1] : null; }
  const readRaw = (req) => new Promise((ok, bad) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > MAX_BODY) { bad(new HttpError(413, 'Request too large.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => ok(Buffer.concat(chunks))); req.on('error', bad);
  });
  const send = (res, status, obj) => { const b = JSON.stringify(obj); res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(b); };
  const clientIp = (req) => (cfg('TRUST_PROXY') === '1' && req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : req.socket.remoteAddress) || 'x';

  async function api(req, res, url) {
    try {
      const r = R.find((x) => x.method === req.method && x.re.test(url.pathname));
      if (!r) throw new HttpError(R.some((x) => x.re.test(url.pathname)) ? 405 : 404, 'Not found.');
      const ip = clientIp(req), user = A.getSessionUser(db, cookieToken(req));
      if (r.auth === 'user' && !user) throw new HttpError(401, 'Please log in to continue.');
      if (r.auth === 'admin') { if (!user) throw new HttpError(401, 'Please log in to continue.'); if (user.role !== 'admin') throw new HttpError(403, 'Admin access required.'); }
      let body = {}, raw = null;
      if (req.method !== 'GET') {
        raw = await readRaw(req);
        if (r.auth !== 'raw') {
          // CSRF defences: JSON-only (forces CORS preflight cross-site) + same-origin check
          if (!/^application\/json/i.test(req.headers['content-type'] || '') && !(req.method === 'DELETE' && !raw.length) && !(raw.length === 0 && req.method === 'POST' && req.headers['x-requested-with'] === 'webmarket'))
            throw new HttpError(415, 'Content-Type must be application/json.');
          const o = req.headers.origin; if (o) { try { if (new URL(o).host !== req.headers.host) throw 0; } catch { throw new HttpError(403, 'Cross-origin request blocked.'); } }
          if (raw.length) { try { body = JSON.parse(raw.toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON.'); } if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Invalid JSON body.'); }
        }
      }
      const m = r.re.exec(url.pathname);
      let out = await r.fn({ req, res, user, body, raw, ip, params: m.slice(1), query: url.searchParams });
      let status = 200; if (Array.isArray(out)) [status, out] = out;
      send(res, status, out);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message, ...(e.fields ? { fields: e.fields } : {}) });
      console.error('[error]', req.method, req.url, e); send(res, 500, { error: 'Something went wrong on our side.' });
    }
  }
  function serveFile(res, file, cache) {
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache });
      res.end(data);
    });
  }
  const server = http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    if (secure()) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    let url; try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400); return res.end(); }
    if (url.pathname.startsWith('/api/')) return api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    if (url.pathname.startsWith('/uploads/')) {
      const f = path.basename(url.pathname);
      if (!/^[a-f0-9]{32}\.(png|jpg|webp)$/.test(f)) { res.writeHead(404); return res.end(); }
      return serveFile(res, path.join(uploadDir, f), 'public, max-age=31536000, immutable');
    }
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = path.resolve(publicDir, rel);
    if (!file.startsWith(publicDir + path.sep)) { res.writeHead(403); return res.end(); }
    serveFile(res, file, rel === 'index.html' ? 'no-cache' : 'public, max-age=300');
  });
  return { server, db };
};
