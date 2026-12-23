'use strict';
const crypto = require('node:crypto');
// Payment provider: Stripe Checkout (no SDK needed). Disabled unless STRIPE_SECRET_KEY is set.
exports.enabled = () => !!process.env.STRIPE_SECRET_KEY;
exports.createCheckout = async (order, email, baseUrl) => {
  const api = process.env.STRIPE_API_BASE || 'https://api.stripe.com';
  const f = new URLSearchParams({
    mode: 'payment', client_reference_id: String(order.id), customer_email: email,
    'metadata[order_id]': String(order.id),
    'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': order.currency,
    'line_items[0][price_data][unit_amount]': String(order.amount_cents),
    'line_items[0][price_data][product_data][name]': order.listing_title,
    success_url: `${baseUrl}/#/account/orders/${order.id}`, cancel_url: `${baseUrl}/#/account/orders/${order.id}`,
  });
  const r = await fetch(`${api}/v1/checkout/sessions`, {
    method: 'POST', body: f,
    headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.url) throw new Error(d?.error?.message || `Payment provider error (${r.status})`);
  return { id: d.id, url: d.url };
};
// Verifies Stripe's webhook signature (HMAC-SHA256 over "t.payload", 5 min tolerance).
exports.verifyWebhook = (raw, header, secret, now = Date.now()) => {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(String(header).split(',').map((p) => p.split('=')).filter((p) => p.length === 2));
  const t = Number(parts.t); if (!t || Math.abs(now / 1000 - t) > 300) return false;
  const want = crypto.createHmac('sha256', secret).update(`${t}.`).update(raw).digest('hex');
  return String(header).split(',').filter((p) => p.startsWith('v1=')).some((p) => {
    const got = p.slice(3); return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
  });
};
