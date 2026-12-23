'use strict';
const CATEGORIES = ['Business', 'E-commerce', 'Portfolio', 'Blog', 'Restaurant', 'Education', 'Landing'];
const clean = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim() : '');
const isUrl = (v) => { try { const u = new URL(v); return ['http:', 'https:'].includes(u.protocol) && !!u.hostname && !u.username && !u.password; } catch { return false; } };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

exports.CATEGORIES = CATEGORIES;
exports.clean = clean;
exports.email = (v) => { const e = clean(v).toLowerCase(); return e.length <= 254 && EMAIL.test(e) ? e : null; };
exports.password = (v) => typeof v === 'string' && v.length >= 8 && v.length <= 128;

// Validates listing fields. partial=true => only validate provided fields.
exports.listing = (b, partial = false) => {
  const e = {}, v = {};
  const has = (k) => !partial || b[k] !== undefined;
  if (has('title')) { const t = clean(b.title); if (t.length < 5 || t.length > 80) e.title = 'Title must be 5–80 characters.'; else v.title = t; }
  if (has('description')) { const d = clean(b.description); if (d.length < 30 || d.length > 2000) e.description = 'Description must be 30–2000 characters.'; else v.description = d; }
  if (has('category')) { if (!CATEGORIES.includes(b.category)) e.category = 'Choose a valid category.'; else v.category = b.category; }
  if (has('price')) {
    const p = Number(b.price), cents = Math.round(p * 100);
    if (!Number.isFinite(p) || cents < 500 || cents > 1000000) e.price = 'Price must be between $5 and $10,000.'; else v.price_cents = cents;
  }
  if (has('demo_url')) { const u = clean(b.demo_url); if (u.length > 300 || !isUrl(u)) e.demo_url = 'Enter a valid http(s) demo URL.'; else v.demo_url = u; }
  if (has('delivery_url')) { const u = clean(b.delivery_url); if (u.length > 500 || !isUrl(u)) e.delivery_url = 'Enter a valid http(s) link to the website files.'; else v.delivery_url = u; }
  return { errors: e, value: v };
};
