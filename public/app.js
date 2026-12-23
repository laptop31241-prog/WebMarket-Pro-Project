'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (c) => '$' + (c / 100).toLocaleString(undefined, { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
const when = (s) => s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
const state = { user: null, cfg: { categories: [], social: {} }, cat: 'All', q: '', sort: 'pop', afterLogin: null, shots: { keep: [], fresh: [] } };

async function api(path, { method = 'GET', body } = {}) {
  let r;
  try { r = await fetch('/api' + path, { method, credentials: 'same-origin', headers: body !== undefined ? { 'Content-Type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch { throw Object.assign(new Error('Network error. Please check your connection.'), { status: 0 }); }
  let d = null; try { d = await r.json(); } catch { /* empty */ }
  if (!r.ok) throw Object.assign(new Error(d?.error || `Request failed (${r.status})`), { status: r.status, fields: d?.fields });
  return d;
}
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200); }
function openM(html, wide) { $('#md').className = 'md' + (wide ? ' wide' : ''); $('#md').innerHTML = '<button class="x" data-action="close" aria-label="Close">×</button>' + html; $('#ov').classList.add('open'); document.body.style.overflow = 'hidden'; const f = $('#md input,#md textarea,#md select'); if (f) f.focus(); }
function closeM() { $('#ov').classList.remove('open'); document.body.style.overflow = ''; }
function showErrors(form, e, fallbackSel) {
  $$('.err', form).forEach((n) => n.remove());
  let shown = false;
  for (const [k, msg] of Object.entries(e.fields || {})) { const el = form.querySelector(`[name="${k}"]`) || (k === 'screenshots' && form.querySelector('[name="files"]')); if (el) { el.insertAdjacentHTML('afterend', `<small class="err">${esc(msg)}</small>`); shown = true; } }
  const box = $('.formerr', form); if (box) box.innerHTML = e.fields && shown ? '' : `<div class="notice bad" role="alert">${esc(e.message)}</div>`;
}
const formData = (f) => Object.fromEntries(new FormData(f).entries());
const busy = (btn, on, label) => { if (!btn) return; btn.disabled = on; if (label) btn.textContent = on ? 'Please wait…' : label; };

/* ---------- nav / auth ---------- */
function renderNav() {
  const u = state.user;
  $('#authArea').innerHTML = u
    ? `<div class="umw"><button class="um" data-action="menu" aria-haspopup="true" aria-expanded="false"><i>${esc(u.name[0].toUpperCase())}</i><span>${esc(u.name)}</span></button><div class="menu" id="umenu"><a href="#/account">My account</a><a href="#/account/orders">My orders</a><a href="#/account/listings">My listings</a>${u.role === 'admin' ? '<a href="#/admin">Admin dashboard</a>' : ''}<button data-action="logout">Log out</button></div></div>`
    : '<button class="login" data-action="login">Login</button><button class="btn sec sm" data-action="signup">Sign Up</button>';
  $('#mAuth').innerHTML = u
    ? `<a href="#/account">My account (${esc(u.name)})</a><a href="#/account/orders">My orders</a><a href="#/account/listings">My listings</a>${u.role === 'admin' ? '<a href="#/admin">Admin dashboard</a>' : ''}<button class="ml" data-action="logout">Log out</button>`
    : '<button class="ml" data-action="login">Login</button><button class="ml" data-action="signup">Sign Up</button>';
}
function authModal(mode) {
  const s = mode === 'signup';
  openM(`<h3>${s ? 'Create your account' : 'Welcome back'}</h3><p>${s ? 'Buy, sell and manage websites in one place.' : 'Log in to access your account.'}</p>
  <form id="af" novalidate>${s ? '<label for="an">Full name</label><input id="an" name="name" required autocomplete="name" maxlength="60">' : ''}
  <label for="ae">Email</label><input id="ae" name="email" type="email" required autocomplete="email" maxlength="254">
  <label for="ap">Password${s ? ' (min. 8 characters)' : ''}</label><input id="ap" name="password" type="password" required autocomplete="${s ? 'new-password' : 'current-password'}" minlength="${s ? 8 : 1}" maxlength="128">
  <div class="formerr"></div><button class="btn pri" type="submit">${s ? 'Sign Up' : 'Login'}</button></form>
  <p style="margin:14px 0 0;text-align:center;font-size:.9rem">${s ? 'Already have an account?' : 'New here?'} <a href="#" data-action="${s ? 'login' : 'signup'}" style="color:var(--blue2)">${s ? 'Login' : 'Create an account'}</a></p>`);
  $('#af').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, b = $('button[type=submit]', f);
    busy(b, true, s ? 'Sign Up' : 'Login');
    try { const d = await api(s ? '/auth/signup' : '/auth/login', { method: 'POST', body: formData(f) }); state.user = d.user; renderNav(); closeM(); toast(s ? `Welcome, ${d.user.name.split(' ')[0]}! Your account is ready.` : `Logged in as ${d.user.name}.`); const cb = state.afterLogin; state.afterLogin = null; cb ? cb() : route(); }
    catch (err) { showErrors(f, err); busy(b, false, s ? 'Sign Up' : 'Login'); }
  };
}
async function logout() { try { await api('/auth/logout', { method: 'POST', body: {} }); } catch { /* ignore */ } state.user = null; renderNav(); toast('You have been logged out.'); location.hash = '#home'; route(); }
const requireLogin = (cb) => { if (state.user) return true; state.afterLogin = cb; authModal('login'); return false; };

/* ---------- home ---------- */
function mockPreview(c1, c2, h) { return `<div class="pv" style="--c1:${c1};--c2:${c2}"><div class="bar"><i></i><i></i><i></i></div><div class="body"><div class="nv"><u></u><s></s></div><div class="hr"><em>${esc(h)}</em><u></u></div><div class="gr"><i></i><i></i><i></i></div></div></div>`; }
function renderMock() { const m = (k, c1, c2, h) => `<div class="${k}" style="position:absolute">${mockPreview(c1, c2, h)}</div>`; $('#mock').innerHTML = [['a pv-wrap', '#1b44c9', '#00a8ff', 'Grow your business'], ['b pv-wrap', '#7b2ff7', '#f107a3', 'Shop the new season'], ['c pv-wrap', '#b91c1c', '#fb923c', 'Taste the tradition']].map(([k, a, b, h]) => mockPreview(a, b, h).replace('class="pv"', `class="pv ${k.split(' ')[0]}"`)).join(''); }
async function loadStats() {
  try {
    const s = await api('/stats');
    $('#stats').innerHTML = [[s.listings, 'Websites for sale'], [s.sellers, 'Active sellers'], [s.users, 'Registered users'], [s.orders, 'Completed orders']].map(([n, l]) => `<div><b>${n.toLocaleString()}</b><span>${l}</span></div>`).join('');
    $$('#cg .cc span').forEach((el) => { const n = s.byCategory[el.dataset.c] || 0; el.textContent = `${n} ${n === 1 ? 'website' : 'websites'} →`; });
    state.total = s.listings;
  } catch { $('#stats').innerHTML = ''; }
}
function card(l) {
  const img = l.screenshots[0] ? `<img src="${esc(l.screenshots[0])}" alt="Screenshot of ${esc(l.title)}" loading="lazy" width="400" height="275">` : '';
  return `<article class="card"><div class="th">${img}${l.sales > 0 ? '<span class="badge">Popular</span>' : ''}</div><div class="in"><span class="cat">${esc(l.category)}</span><h3><a href="#/listing/${l.id}">${esc(l.title)}</a></h3><p>${esc(l.description.length > 120 ? l.description.slice(0, 117) + '…' : l.description)}</p>
  <div class="meta"><span>${l.rating ? `★ ${l.rating} (${l.review_count})` : 'No reviews yet'}</span><span class="price">${money(l.price_cents)}</span></div>
  <div class="ca"><a class="btn sec sm" href="${esc(l.demo_url)}" target="_blank" rel="noopener noreferrer">Live Demo ↗</a><button class="btn pri sm" data-action="buy" data-id="${l.id}">Buy Now</button></div></div></article>`;
}
async function loadListings() {
  const g = $('#grid'); const p = new URLSearchParams({ sort: state.sort }); if (state.q) p.set('q', state.q); if (state.cat !== 'All') p.set('category', state.cat);
  $$('#chips .chip').forEach((c) => { c.classList.toggle('on', c.dataset.c === state.cat); c.setAttribute('aria-pressed', c.dataset.c === state.cat); });
  try {
    const { listings } = await api('/listings?' + p);
    if (listings.length) g.innerHTML = listings.map(card).join('');
    else if (!state.q && state.cat === 'All') g.innerHTML = '<div class="empty-box"><h3>No websites have been listed yet</h3><p>Be the first to sell a website on WebMarket Pro.</p><button class="btn pri" data-action="sell">Sell Your Website</button></div>';
    else g.innerHTML = `<div class="empty-box"><h3>No websites match your search</h3><p>Try a different keyword or category.</p><button class="btn sec" data-action="clear">Clear filters</button></div>`;
  } catch (e) { g.innerHTML = `<div class="empty-box">${esc(e.message)}</div>`; }
}
async function loadReviews() {
  const el = $('#rg');
  try {
    const { reviews } = await api('/reviews/recent');
    el.innerHTML = reviews.length ? reviews.map((r) => `<div class="rv"><div class="s" aria-label="${r.rating} out of 5 stars">${stars(r.rating)}</div><p>“${esc(r.comment)}”</p><div class="who"><i>${esc(r.name[0].toUpperCase())}</i><div><b>${esc(r.name)} <span class="vb">Verified buyer</span></b><span>${esc(r.title)}</span></div></div></div>`).join('')
      : '<div class="empty-box">No reviews yet. Reviews from verified buyers will appear here after the first completed purchases.</div>';
  } catch { el.innerHTML = ''; }
}
function setFilter(c) { state.cat = c; loadListings(); }

/* ---------- buy flow ---------- */
async function startBuy(id) {
  if (!requireLogin(() => startBuy(id))) return;
  let d; try { d = (await api('/listings/' + id)); } catch (e) { return toast(e.message); }
  const l = d.listing;
  if (d.is_owner) return toast('You cannot buy your own website.');
  if (d.purchased) { location.hash = '#/account/orders'; return toast('You already own this website.'); }
  openM(`<h3>Confirm your order</h3><p><b>${esc(l.title)}</b> by ${esc(l.seller_name)}</p><div class="sum"><span>Total</span><b>${money(l.price_cents)}</b></div>
  ${state.cfg.paymentsEnabled ? '<div class="notice">You will be redirected to our payment provider to pay securely. Your download link is released only after payment is confirmed.</div>' : '<div class="notice warn"><b>Payments are not enabled yet.</b> You can place the order, but you will <b>not</b> be charged and no files are released until payment is available.</div>'}
  <button class="btn pri" id="placeOrder">${state.cfg.paymentsEnabled ? 'Continue to payment' : 'Place order (no payment)'}</button>`);
  $('#placeOrder').onclick = async (e) => { busy(e.target, true); try { handleOrderResult(await api('/orders', { method: 'POST', body: { listing_id: id } })); } catch (err) { busy(e.target, false); toast(err.message); } };
}
function handleOrderResult(d) {
  if (d.payment.checkout_url) { location.href = d.payment.checkout_url; return; }
  openM(`<h3>Order #${d.order.id} saved</h3><div class="notice warn">${esc(d.payment.message)}</div><p>You can see it any time under <b>My orders</b>. We’ll show the download link there once payment is confirmed.</p><a class="btn pri" href="#/account/orders/${d.order.id}" data-action="close">View order</a>`);
}

/* ---------- pages ---------- */
const page = () => $('#page-view');
const needUser = () => { if (state.user) return true; page().innerHTML = '<h1>Please log in</h1><p class="crumb">You need an account to view this page.</p><button class="btn pri" data-action="login">Login</button> <button class="btn sec" data-action="signup">Sign Up</button>'; state.afterLogin = route; return false; };
async function listingPage(id) {
  page().innerHTML = '<p class="crumb">Loading…</p>';
  try {
    const d = await api('/listings/' + id), l = d.listing;
    document.title = `${l.title} – WebMarket Pro`;
    const owner = d.is_owner;
    page().innerHTML = `<p class="crumb"><a href="#explore">Marketplace</a> / ${esc(l.category)} / ${esc(l.title)}</p>
    ${l.status !== 'approved' ? `<div class="notice warn">This listing is <b>${esc(l.status)}</b> and not visible to the public.${l.reject_reason ? ' Reason: ' + esc(l.reject_reason) : ''}</div>` : ''}
    <div class="det"><div class="gal"><img class="main" id="mainImg" src="${esc(l.screenshots[0] || '')}" alt="Screenshot of ${esc(l.title)}"><div class="thumbs">${l.screenshots.map((s, i) => `<img src="${esc(s)}" alt="Screenshot ${i + 1}" data-action="thumb" data-src="${esc(s)}" class="${i ? '' : 'on'}">`).join('')}</div></div>
    <div><span class="cat" style="color:var(--blue2);font-weight:700;text-transform:uppercase;font-size:.8rem;letter-spacing:.08em">${esc(l.category)}</span><h1>${esc(l.title)}</h1>
    <div class="meta"><span>by ${esc(l.seller_name)} · ${l.rating ? `★ ${l.rating} (${l.review_count} reviews)` : 'No reviews yet'} · ${l.sales} ${l.sales === 1 ? 'sale' : 'sales'}</span></div>
    <div class="price">${money(l.price_cents)}</div><p class="desc">${esc(l.description)}</p>
    <div class="rowact"><a class="btn sec" href="${esc(l.demo_url)}" target="_blank" rel="noopener noreferrer">Live Demo ↗</a>${owner ? `<a class="btn pri" href="#/sell/${l.id}">Edit listing</a>` : l.status === 'approved' ? (d.purchased ? '<a class="btn pri" href="#/account/orders">View in my orders</a>' : `<button class="btn pri" data-action="buy" data-id="${l.id}">Buy Now</button>`) : ''}</div></div></div>
    <h2 style="margin:44px 0 6px;font-size:1.5rem">Reviews</h2>
    ${d.reviews.length ? d.reviews.map((r) => `<div class="rvc"><span class="s" style="color:#ffc542">${stars(r.rating)}</span><span class="vb">Verified buyer</span><p style="margin:8px 0 4px">${esc(r.comment)}</p><small style="color:var(--mut)">${esc(r.name)} · ${when(r.created_at)}</small></div>`).join('') : '<p style="color:var(--mut)">No reviews yet.</p>'}
    ${d.can_review ? `<div class="panel fm" style="margin-top:18px"><h3>Review your purchase</h3><form id="rf" novalidate><label for="rr">Rating</label><select id="rr" name="rating"><option value="5">5 – Excellent</option><option value="4">4 – Good</option><option value="3">3 – Okay</option><option value="2">2 – Poor</option><option value="1">1 – Bad</option></select><label for="rc">Your review</label><textarea id="rc" name="comment" rows="3" maxlength="500"></textarea><div class="formerr"></div><button class="btn pri" type="submit">Submit review</button></form></div>` : ''}`;
    const rf = $('#rf'); if (rf) rf.onsubmit = async (e) => { e.preventDefault(); try { await api(`/listings/${id}/reviews`, { method: 'POST', body: formData(rf) }); toast('Thanks for your review!'); listingPage(id); } catch (err) { showErrors(rf, err); } };
  } catch (e) { page().innerHTML = `<h1>${e.status === 404 ? 'Website not found' : 'Something went wrong'}</h1><p class="crumb">${esc(e.message)}</p><a class="btn pri" href="#explore">Browse websites</a>`; }
}
const tabs = (base, items, cur) => `<div class="sub-tabs">${items.map(([k, l]) => `<a href="#/${base}${k ? '/' + k : ''}" class="${cur === k ? 'on' : ''}">${l}</a>`).join('')}</div>`;
async function accountPage(tab, arg) {
  if (!needUser()) return; const u = state.user;
  const head = `<h1>My account</h1><p class="crumb">Signed in as ${esc(u.email)}</p>${tabs('account', [['', 'Profile'], ['orders', 'My orders'], ['listings', 'My listings']], tab || '')}`;
  if (tab === 'orders' && arg) {
    page().innerHTML = head + '<p class="crumb">Loading…</p>';
    try {
      const { order: o } = await api('/orders/' + arg);
      page().innerHTML = head + `<div class="panel"><h2 style="margin-bottom:10px">Order #${o.id}</h2><dl class="dl"><dt>Website</dt><dd>${o.listing_id ? `<a href="#/listing/${o.listing_id}" style="color:var(--blue2)">${esc(o.listing_title)}</a>` : esc(o.listing_title) + ' (listing removed)'}</dd><dt>Amount</dt><dd>${money(o.amount_cents)} ${esc(o.currency.toUpperCase())}</dd><dt>Status</dt><dd><span class="bd ${o.status}">${o.status.replace('_', ' ')}</span></dd><dt>Placed</dt><dd>${when(o.created_at)}</dd><dt>Paid</dt><dd>${when(o.paid_at)}</dd></dl>
      ${o.status === 'paid' ? `<div class="notice">Payment confirmed. <a href="${esc(o.delivery_url)}" target="_blank" rel="noopener noreferrer" style="color:#fff;font-weight:700;text-decoration:underline">Download your website files ↗</a></div>${o.has_review || !o.listing_id ? '' : `<a class="btn sec sm" href="#/listing/${o.listing_id}">Leave a review</a>`}`
        : o.status === 'pending_payment' ? `<div class="notice warn">${state.cfg.paymentsEnabled ? 'This order has not been paid yet. If you just paid, confirmation can take a few seconds.' : 'This order is awaiting payment. Online payments are not enabled yet, so nothing has been charged.'}</div><div class="rowact">${state.cfg.paymentsEnabled ? '<button class="btn pri" data-action="pay" data-id="' + o.id + '">Pay now</button>' : ''}<button class="btn sec" data-action="refresh">Refresh status</button></div>` : ''}</div>`;
    } catch (e) { page().innerHTML = head + `<div class="notice bad">${esc(e.message)}</div>`; }
  } else if (tab === 'orders') {
    page().innerHTML = head + '<p class="crumb">Loading…</p>';
    try {
      const { orders } = await api('/orders');
      page().innerHTML = head + (orders.length ? `<div class="tbw"><table><thead><tr><th>Order</th><th>Website</th><th>Amount</th><th>Status</th><th>Date</th><th></th></tr></thead><tbody>${orders.map((o) => `<tr><td>#${o.id}</td><td class="tw">${esc(o.listing_title)}</td><td>${money(o.amount_cents)}</td><td><span class="bd ${o.status}">${o.status.replace('_', ' ')}</span></td><td>${when(o.created_at)}</td><td><a class="btn sec sm" href="#/account/orders/${o.id}">Details</a></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty-box">You haven’t placed any orders yet.<br><a class="btn pri" href="#explore">Browse websites</a></div>');
    } catch (e) { page().innerHTML = head + `<div class="notice bad">${esc(e.message)}</div>`; }
  } else if (tab === 'listings') {
    page().innerHTML = head + '<p class="crumb">Loading…</p>';
    try {
      const { listings } = await api('/my/listings');
      page().innerHTML = head + `<p><a class="btn pri sm" href="#/sell">+ New listing</a></p><br>` + (listings.length ? `<div class="tbw"><table><thead><tr><th>Title</th><th>Category</th><th>Price</th><th>Status</th><th>Sales</th><th>Actions</th></tr></thead><tbody>${listings.map((l) => `<tr><td class="tw"><a href="#/listing/${l.id}" style="color:var(--blue2)">${esc(l.title)}</a>${l.reject_reason ? `<br><small style="color:#fb7185">Rejected: ${esc(l.reject_reason)}</small>` : ''}</td><td>${esc(l.category)}</td><td>${money(l.price_cents)}</td><td><span class="bd ${l.status}">${l.status}</span></td><td>${l.sales}</td><td><div class="rowact"><a class="btn sec sm" href="#/sell/${l.id}">Edit</a><button class="btn danger sm" data-action="del-mine" data-id="${l.id}">Delete</button></div></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty-box">You haven’t listed any websites yet.<br><a class="btn pri" href="#/sell">Sell your first website</a></div>');
    } catch (e) { page().innerHTML = head + `<div class="notice bad">${esc(e.message)}</div>`; }
  } else {
    page().innerHTML = head + `<div class="two"><div class="panel"><h3>Profile</h3><dl class="dl"><dt>Name</dt><dd>${esc(u.name)}</dd><dt>Email</dt><dd>${esc(u.email)}</dd><dt>Account type</dt><dd>${u.role === 'admin' ? 'Administrator' : 'Member (buy &amp; sell)'}</dd><dt>Member since</dt><dd>${when(u.created_at)}</dd></dl><button class="btn sec sm" data-action="logout">Log out</button></div>
    <div class="panel fm"><h3>Change password</h3><form id="pf" novalidate><label for="pc">Current password</label><input id="pc" name="current" type="password" autocomplete="current-password" maxlength="128"><label for="pn">New password (min. 8 characters)</label><input id="pn" name="password" type="password" autocomplete="new-password" maxlength="128"><div class="formerr"></div><button class="btn pri" type="submit">Update password</button></form></div></div>`;
    $('#pf').onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { await api('/me/password', { method: 'POST', body: formData(f) }); f.reset(); $$('.err', f).forEach((n) => n.remove()); toast('Password updated.'); } catch (err) { showErrors(f, err); } };
  }
}
/* sell / edit listing */
function renderShots() {
  const { keep, fresh } = state.shots; const box = $('#shots'); if (!box) return;
  box.innerHTML = keep.map((s, i) => `<div class="it"><img src="${esc(s)}" alt="Existing screenshot ${i + 1}"><button type="button" class="rm" data-action="rm-keep" data-i="${i}" aria-label="Remove screenshot">×</button></div>`).join('') + fresh.map((s, i) => `<div class="it"><img src="${s}" alt="New screenshot ${i + 1}"><button type="button" class="rm" data-action="rm-new" data-i="${i}" aria-label="Remove screenshot">×</button></div>`).join('');
}
async function sellPage(id) {
  if (!needUser()) return;
  let l = null;
  if (id) { try { l = (await api('/listings/' + id)).listing; if (!l.delivery_url) throw Object.assign(new Error('You can only edit your own listings.'), { status: 403 }); } catch (e) { page().innerHTML = `<h1>Cannot edit</h1><p class="crumb">${esc(e.message)}</p>`; return; } }
  state.shots = { keep: l ? [...l.screenshots] : [], fresh: [] };
  const cats = state.cfg.categories;
  page().innerHTML = `<h1>${l ? 'Edit listing' : 'Sell Your Website'}</h1><p class="crumb">${l ? 'Saving changes sends the listing back for review.' : 'Submit your website for review. It goes live once approved by our team.'}</p>
  <div class="panel fm" style="max-width:760px"><form id="sf" novalidate>
  <label for="st">Website title</label><input id="st" name="title" maxlength="80" value="${esc(l?.title || '')}">
  <div class="two" style="gap:16px"><div><label for="sc">Category</label><select id="sc" name="category">${cats.map((c) => `<option ${l?.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
  <div><label for="sp">Price (USD)</label><input id="sp" name="price" type="number" min="5" max="10000" step="0.01" value="${l ? l.price_cents / 100 : ''}"></div></div>
  <label for="sd">Description</label><textarea id="sd" name="description" rows="6" maxlength="2000">${esc(l?.description || '')}</textarea><span class="fnote">30–2000 characters. Describe pages, features, technology and what the buyer receives.</span>
  <label for="su">Live demo URL</label><input id="su" name="demo_url" type="url" maxlength="300" placeholder="https://demo.example.com" value="${esc(l?.demo_url || '')}">
  <label for="sdl">Private download link for the website files</label><input id="sdl" name="delivery_url" type="url" maxlength="500" placeholder="https://… (zip file link)" value="${esc(l?.delivery_url || '')}"><span class="fnote">Never shown publicly. Only buyers with a confirmed payment can see it.</span>
  <label for="sf2">Screenshots (1–4 images, PNG/JPEG/WebP, max 1.5 MB each)</label><input id="sf2" name="files" type="file" accept="image/png,image/jpeg,image/webp" multiple><div class="shots" id="shots"></div>
  <div class="formerr"></div><button class="btn pri" type="submit">${l ? 'Save changes' : 'Submit for review'}</button></form></div>`;
  renderShots();
  $('#sf2').onchange = (e) => {
    const inp = e.target; $$('.err', inp.parentNode).forEach((n) => n.remove());
    for (const f of inp.files) {
      if (state.shots.keep.length + state.shots.fresh.length >= 4) { inp.insertAdjacentHTML('afterend', '<small class="err">Maximum 4 screenshots.</small>'); break; }
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || f.size > 1.5 * 1024 * 1024) { inp.insertAdjacentHTML('afterend', `<small class="err">${esc(f.name)}: must be PNG/JPEG/WebP under 1.5 MB.</small>`); continue; }
      const r = new FileReader(); r.onload = () => { state.shots.fresh.push(r.result); renderShots(); }; r.readAsDataURL(f);
    }
    inp.value = '';
  };
  $('#sf').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, b = $('button[type=submit]', f); busy(b, true, l ? 'Save changes' : 'Submit for review');
    const body = formData(f); delete body.files; body.new = state.shots.fresh; body.keep = state.shots.keep;
    try { await api(l ? '/listings/' + id : '/listings', { method: l ? 'PUT' : 'POST', body }); toast(l ? 'Changes saved and sent for review.' : 'Listing submitted! It will appear once approved.'); location.hash = '#/account/listings'; }
    catch (err) { showErrors(f, err); busy(b, false, l ? 'Save changes' : 'Submit for review'); }
  };
}
/* admin */
async function adminPage(tab = '') {
  if (!needUser()) return;
  if (state.user.role !== 'admin') { page().innerHTML = '<h1>Access denied</h1><p class="crumb">This area is for administrators only.</p>'; return; }
  const head = `<h1>Admin dashboard</h1>${tabs('admin', [['', 'Overview'], ['listings', 'Listings'], ['users', 'Users'], ['orders', 'Orders'], ['messages', 'Messages']], tab)}`;
  page().innerHTML = head + '<p class="crumb">Loading…</p>';
  const tbl = (cols, rows) => `<div class="tbw"><table><thead><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="${cols.length}" style="color:var(--mut)">Nothing here yet.</td></tr>`}</tbody></table></div>`;
  try {
    if (tab === 'listings') {
      const st = state.adminStatus || '';
      const { listings } = await api('/admin/listings' + (st ? '?status=' + st : ''));
      state.adminListings = listings;
      page().innerHTML = head + `<div style="margin-bottom:14px"><label for="fs" style="color:var(--mut);margin-right:8px">Status</label><select class="sort" id="fs">${['', 'pending', 'approved', 'rejected'].map((s) => `<option value="${s}" ${s === st ? 'selected' : ''}>${s || 'All'}</option>`).join('')}</select></div>` +
        tbl(['ID', 'Title', 'Seller', 'Category', 'Price', 'Status', 'Actions'], listings.map((l) => `<tr><td>${l.id}</td><td class="tw"><a href="#/listing/${l.id}" style="color:var(--blue2)">${esc(l.title)}</a></td><td class="tw">${esc(l.seller_name)}<br><small style="color:var(--mut)">${esc(l.seller_email)}</small></td><td>${esc(l.category)}</td><td>${money(l.price_cents)}</td><td><span class="bd ${l.status}">${l.status}</span></td><td><div class="rowact">${l.status !== 'approved' ? `<button class="btn pri sm" data-action="approve" data-id="${l.id}">Approve</button>` : ''}${l.status !== 'rejected' ? `<button class="btn sec sm" data-action="reject" data-id="${l.id}">Reject</button>` : ''}<button class="btn sec sm" data-action="admin-edit" data-id="${l.id}">Edit</button><button class="btn danger sm" data-action="admin-del" data-id="${l.id}">Remove</button></div></td></tr>`).join(''));
      $('#fs').onchange = (e) => { state.adminStatus = e.target.value; adminPage('listings'); };
    } else if (tab === 'users') {
      const { users } = await api('/admin/users');
      page().innerHTML = head + tbl(['ID', 'Name', 'Email', 'Role', 'Listings', 'Orders', 'Joined', 'Status'], users.map((u) => `<tr><td>${u.id}</td><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${u.role}</td><td>${u.listings}</td><td>${u.orders}</td><td>${when(u.created_at)}</td><td>${u.role === 'admin' ? 'Admin' : `<button class="btn ${u.is_active ? 'danger' : 'sec'} sm" data-action="toggle-user" data-id="${u.id}" data-active="${u.is_active ? 0 : 1}">${u.is_active ? 'Deactivate' : 'Reactivate'}</button>`}</td></tr>`).join(''));
    } else if (tab === 'orders') {
      const { orders } = await api('/admin/orders');
      page().innerHTML = head + tbl(['Order', 'Website', 'Buyer', 'Amount', 'Status', 'Provider', 'Date'], orders.map((o) => `<tr><td>#${o.id}</td><td class="tw">${esc(o.listing_title)}</td><td class="tw">${esc(o.buyer_name)}<br><small style="color:var(--mut)">${esc(o.buyer_email)}</small></td><td>${money(o.amount_cents)}</td><td><span class="bd ${o.status}">${o.status.replace('_', ' ')}</span></td><td>${esc(o.provider || '—')}</td><td>${when(o.created_at)}</td></tr>`).join(''));
    } else if (tab === 'messages') {
      const { messages } = await api('/admin/messages');
      page().innerHTML = head + tbl(['Date', 'From', 'Message'], messages.map((m) => `<tr><td>${when(m.created_at)}</td><td class="tw">${esc(m.name)}<br><small style="color:var(--mut)">${esc(m.email)}</small></td><td class="tw" style="min-width:300px">${esc(m.message)}</td></tr>`).join(''));
    } else {
      const o = await api('/admin/overview');
      const k = [[o.users, 'Users'], [o.sellers, 'Sellers'], [o.listings.pending, 'Listings pending review'], [o.listings.approved, 'Listings approved'], [o.listings.rejected, 'Listings rejected'], [o.orders.paid, 'Paid orders'], [o.orders.pending_payment, 'Orders awaiting payment'], [money(o.revenue_cents), 'Paid order volume'], [o.messages, 'Contact messages']];
      page().innerHTML = head + `<div class="kpis">${k.map(([n, l]) => `<div class="kpi"><b>${n}</b><span>${l}</span></div>`).join('')}</div>${o.listings.pending ? '<a class="btn pri" href="#/admin/listings">Review pending listings →</a>' : ''}`;
    }
  } catch (e) { page().innerHTML = head + `<div class="notice bad">${esc(e.message)}</div>`; }
}
function adminEditModal(id) {
  const l = state.adminListings.find((x) => x.id === id); if (!l) return;
  openM(`<h3>Edit listing #${l.id}</h3><form id="ae" class="fm" novalidate><label for="e1">Title</label><input id="e1" name="title" value="${esc(l.title)}" maxlength="80"><label for="e2">Category</label><select id="e2" name="category">${state.cfg.categories.map((c) => `<option ${c === l.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select><label for="e3">Price (USD)</label><input id="e3" name="price" type="number" step="0.01" value="${l.price_cents / 100}"><label for="e4">Demo URL</label><input id="e4" name="demo_url" value="${esc(l.demo_url)}"><label for="e5">Description</label><textarea id="e5" name="description" rows="5">${esc(l.description)}</textarea><div class="formerr"></div><button class="btn pri" type="submit">Save</button></form>`, true);
  $('#ae').onsubmit = async (e) => { e.preventDefault(); try { await api('/admin/listings/' + id, { method: 'PATCH', body: formData(e.target) }); closeM(); toast('Listing updated.'); adminPage('listings'); } catch (err) { showErrors(e.target, err); } };
}
function confirmM(title, text, label, fn) { openM(`<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="rowact"><button class="btn danger" id="cy">${esc(label)}</button><button class="btn sec" data-action="close">Cancel</button></div>`); $('#cy').onclick = async (e) => { busy(e.target, true); try { await fn(); closeM(); } catch (err) { closeM(); toast(err.message); } }; }

/* ---------- contact ---------- */
function contactModal() {
  openM(`<h3>Contact us</h3><p>Send us a message and we’ll reply by email.</p><form id="cf" novalidate><label for="cn">Name</label><input id="cn" name="name" maxlength="60" autocomplete="name" value="${esc(state.user?.name || '')}"><label for="ce">Email</label><input id="ce" name="email" type="email" maxlength="254" autocomplete="email" value="${esc(state.user?.email || '')}"><label for="cm">Message</label><textarea id="cm" name="message" rows="4" maxlength="2000"></textarea><div class="formerr"></div><button class="btn pri" type="submit">Send message</button></form>`);
  $('#cf').onsubmit = async (e) => { e.preventDefault(); const b = $('button[type=submit]', e.target); busy(b, true, 'Send message'); try { await api('/contact', { method: 'POST', body: formData(e.target) }); closeM(); toast('Message sent. Thank you!'); } catch (err) { showErrors(e.target, err); busy(b, false, 'Send message'); } };
}

/* ---------- router ---------- */
function showHome(anchor) { const was = $('#home-view').hidden; $('#home-view').hidden = false; if (was && state.ready) { loadListings(); loadStats(); loadReviews(); } page().hidden = true; document.title = 'WebMarket Pro – Buy and Sell Ready-Made Websites'; if (anchor) { const el = document.getElementById(anchor); if (el) setTimeout(() => el.scrollIntoView({ behavior: 'smooth' }), 30); } else window.scrollTo(0, 0); }
function route() {
  const h = location.hash; closeNav();
  $$('.menu.open').forEach((m) => m.classList.remove('open'));
  if (!h.startsWith('#/')) { showHome(h.slice(1)); setActive(h.slice(1) || 'home'); return; }
  $('#home-view').hidden = true; page().hidden = false; window.scrollTo(0, 0); setActive('');
  const [name, a, b] = h.slice(2).split('/'); document.title = 'WebMarket Pro';
  if (name === 'listing' && /^\d+$/.test(a)) listingPage(+a);
  else if (name === 'account') accountPage(a, b);
  else if (name === 'sell') sellPage(/^\d+$/.test(a) ? +a : null);
  else if (name === 'admin') adminPage(a);
  else page().innerHTML = '<h1>Page not found</h1><p class="crumb">The page you’re looking for doesn’t exist.</p><a class="btn pri" href="#home">Back to home</a>';
}
function setActive(id) { $$('.links a[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === id)); }
function closeNav() { $('#links').classList.remove('open'); $('#burger').setAttribute('aria-expanded', 'false'); }

/* ---------- events ---------- */
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-action],[data-c],[data-cat]'); 
  if (!e.target.closest('.umw')) $$('.menu.open').forEach((m) => m.classList.remove('open'));
  if (t?.dataset.c) { setFilter(t.dataset.c); return; }
  if (t?.dataset.cat) { state.q = ''; $('#q').value = ''; state.cat = t.dataset.cat; if (location.hash === '#explore') { loadListings(); $('#explore').scrollIntoView({ behavior: 'smooth' }); } else { location.hash = '#explore'; loadListings(); } return; }
  if (!t) { if (e.target.closest('#links a')) closeNav(); return; }
  const a = t.dataset.action, id = +t.dataset.id;
  if (t.tagName === 'A' && a !== 'login' && a !== 'signup') { if (a === 'close') closeM(); return; }
  e.preventDefault?.();
  switch (a) {
    case 'close': closeM(); break;
    case 'login': case 'signup': closeNav(); authModal(a); break;
    case 'logout': closeNav(); logout(); break;
    case 'menu': { const m = $('#umenu'); const o = m.classList.toggle('open'); t.setAttribute('aria-expanded', o); break; }
    case 'sell': closeNav(); if (requireLogin(() => { location.hash = '#/sell'; })) location.hash = '#/sell'; break;
    case 'buy': startBuy(id); break;
    case 'clear': state.q = ''; state.cat = 'All'; $('#q').value = ''; loadListings(); break;
    case 'thumb': $('#mainImg').src = t.dataset.src; $$('.thumbs img').forEach((i) => i.classList.toggle('on', i === t)); break;
    case 'refresh': route(); break;
    case 'pay': try { const d = await api(`/orders/${id}/checkout`, { method: 'POST', body: {} }); if (d.payment.checkout_url) location.href = d.payment.checkout_url; else toast(d.payment.message); } catch (err) { toast(err.message); } break;
    case 'rm-keep': state.shots.keep.splice(+t.dataset.i, 1); renderShots(); break;
    case 'rm-new': state.shots.fresh.splice(+t.dataset.i, 1); renderShots(); break;
    case 'del-mine': confirmM('Delete this listing?', 'This permanently removes the listing and its screenshots. Past buyers keep access to files they already paid for.', 'Delete listing', async () => { await api('/listings/' + id, { method: 'DELETE' }); toast('Listing deleted.'); accountPage('listings'); }); break;
    case 'approve': try { await api('/admin/listings/' + id, { method: 'PATCH', body: { status: 'approved' } }); toast('Listing approved.'); adminPage('listings'); } catch (err) { toast(err.message); } break;
    case 'reject': openM(`<h3>Reject listing #${id}</h3><form id="rj" class="fm"><label for="rr">Reason (shown to the seller)</label><textarea id="rr" name="reject_reason" rows="3" maxlength="300"></textarea><div class="formerr"></div><button class="btn danger" type="submit">Reject listing</button></form>`); $('#rj').onsubmit = async (ev) => { ev.preventDefault(); try { await api('/admin/listings/' + id, { method: 'PATCH', body: { status: 'rejected', reject_reason: new FormData(ev.target).get('reject_reason') } }); closeM(); toast('Listing rejected.'); adminPage('listings'); } catch (err) { showErrors(ev.target, err); } }; break;
    case 'admin-edit': adminEditModal(id); break;
    case 'admin-del': confirmM('Remove this listing?', 'It will be permanently deleted along with its screenshots.', 'Remove listing', async () => { await api('/admin/listings/' + id, { method: 'DELETE' }); toast('Listing removed.'); adminPage('listings'); }); break;
    case 'toggle-user': try { await api('/admin/users/' + id, { method: 'PATCH', body: { is_active: t.dataset.active === '1' } }); adminPage('users'); } catch (err) { toast(err.message); } break;
    case 'contact': contactModal(); break;
    default: break;
  }
});
$('#ov').addEventListener('mousedown', (e) => { if (e.target.id === 'ov') closeM(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeM(); });
addEventListener('hashchange', route);
addEventListener('scroll', () => $('header').classList.toggle('sc', scrollY > 10), { passive: true });
$('#burger').onclick = () => { const o = $('#links').classList.toggle('open'); $('#burger').setAttribute('aria-expanded', o); };
$('#heroSearch').addEventListener('submit', (e) => { e.preventDefault(); state.q = $('#q').value.trim(); state.cat = 'All'; loadListings(); $('#explore').scrollIntoView({ behavior: 'smooth' }); });
let qt; $('#q').addEventListener('input', (e) => { clearTimeout(qt); qt = setTimeout(() => { state.q = e.target.value.trim(); loadListings(); }, 250); });
$('#sort').addEventListener('change', (e) => { state.sort = e.target.value; loadListings(); });
const io = new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }), { threshold: 0.1 });
const observeRev = () => $$('.rev:not(.seen)').forEach((el) => { el.classList.add('seen'); io.observe(el); });

/* ---------- init ---------- */
(async function init() {
  $('#yr').textContent = new Date().getFullYear();
  renderMock();
  try { state.cfg = await api('/config'); } catch { /* keep defaults */ }
  const cats = state.cfg.categories, names = { Business: ['💼', 'Business Websites'], 'E-commerce': ['🛍️', 'E-commerce Websites'], Portfolio: ['🎨', 'Portfolio Websites'], Blog: ['✍️', 'Blog Websites'], Restaurant: ['🍽️', 'Restaurant Websites'], Education: ['🎓', 'Education Websites'], Landing: ['🚀', 'Landing Pages'] };
  $('#chips').innerHTML = ['All', ...cats].map((c) => `<button class="chip" data-c="${esc(c)}" aria-pressed="false">${esc(c)}</button>`).join('');
  $('#cg').innerHTML = cats.map((c) => `<button class="cc rev" data-cat="${esc(c)}"><div class="ic">${names[c]?.[0] || '🌐'}</div><h3>${esc(names[c]?.[1] || c)}</h3><span data-c="${esc(c)}">Browse →</span></button>`).join('');
  $('#fcats').innerHTML = cats.map((c) => `<li><button class="lk" data-cat="${esc(c)}">${esc(names[c]?.[1] || c)}</button></li>`).join('');
  const sc = state.cfg.social || {}, soc = [['twitter', 'X'], ['facebook', 'f'], ['instagram', 'ig'], ['linkedin', 'in']].filter(([k]) => /^https?:\/\//.test(sc[k] || ''));
  $('#soc').innerHTML = soc.map(([k, l]) => `<a href="${esc(sc[k])}" target="_blank" rel="noopener noreferrer" aria-label="${k}">${l}</a>`).join('');
  $('#fcontact').innerHTML = (state.cfg.supportEmail ? `<li>✉ <a href="mailto:${esc(state.cfg.supportEmail)}">${esc(state.cfg.supportEmail)}</a></li>` : '') + '<li><button class="lk" data-action="contact">Send us a message →</button></li>';
  try { state.user = (await api('/me')).user; } catch { /* anonymous */ }
  renderNav(); observeRev();
  await Promise.all([loadStats(), loadListings(), loadReviews()]);
  observeRev(); state.ready = true; route();
})();
