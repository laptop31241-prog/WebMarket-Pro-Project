# WebMarket Pro

A marketplace where users register, sell ready-made websites and buy them.
Zero npm dependencies: Node.js 22.13+ (built-in SQLite, crypto, HTTP).

## Quick start
```bash
cp .env.example .env                 # then edit values
ADMIN_EMAIL=you@yourdomain.com ADMIN_PASSWORD='a-long-password-12+' npm run create-admin
npm start                            # http://localhost:3000
npm test                             # 45 API tests
```

## What is real
* Accounts: sign up / login / logout, scrypt-hashed passwords, HttpOnly SameSite sessions (stored hashed), rate limiting.
* Sellers: create / edit / delete listings (title, description, price, category, screenshots, demo URL, private download link). Saved in SQLite (`data/webmarket.db`). New and edited listings are `pending` until an admin approves them.
* Buyers: listing pages, orders, purchase history, verified reviews (paid buyers only).
* Admin dashboard (`/#/admin`): approve / reject / edit / remove listings, users, orders, contact messages. Admin role can only be created with the `create-admin` script.
* Stats and reviews on the homepage come from the database. An empty marketplace shows empty states, not fake numbers.

## Payments (you must connect a provider)
Stripe Checkout is wired in, but **disabled until you set keys**. Without keys, an order is saved as
"Awaiting payment", nothing is charged, and **download links are never released**.
1. Create a Stripe account, copy the secret key into `STRIPE_SECRET_KEY`.
2. Add a webhook endpoint `https://YOUR-DOMAIN/api/webhooks/stripe` for the event `checkout.session.completed`, copy its signing secret into `STRIPE_WEBHOOK_SECRET`.
3. Set `BASE_URL` to your public https URL. Restart.
Orders become `paid` only via a verified webhook whose amount matches the order.
Not included: paying sellers their share (needs Stripe Connect or manual payouts), refunds, invoices/tax.

## Going live checklist
* Serve over HTTPS (reverse proxy such as nginx/Caddy) and set `COOKIE_SECURE=1`, `TRUST_PROXY=1`.
* Back up the `data/` folder (database + uploaded screenshots).
* Add email verification / password reset (needs an email provider) and a privacy policy and terms of sale.
* The rate limiter is in-memory (resets on restart, single server).
* Seller "download link" is a URL the seller provides (e.g. a private cloud link); the platform does not host the website files.
