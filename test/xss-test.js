// Stores a malicious listing and verifies the browser renders it as inert text.
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:3100';
(async () => {
  const j = async (c, m, u, b) => { const r = await fetch(BASE + u, { method: m, headers: { 'Content-Type': 'application/json', Cookie: c.v || '' }, body: b ? JSON.stringify(b) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) c.v = sc.split(';')[0]; return r.json(); };
  const s = {}, a = {}; const png = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(40)]).toString('base64');
  await j(s, 'POST', '/api/auth/signup', { name: '<img src=x onerror=window.__x=1>', email: 'xss@ui.test', password: 'Password-12345' });
  const evil = '<img src=x onerror="window.__x=1"><script>window.__x=1</script>';
  const l = await j(s, 'POST', '/api/listings', { title: evil + ' site', description: evil + ' long enough description text goes here', price: 20, category: 'Blog', demo_url: 'https://example.com', delivery_url: 'https://example.com/f.zip', new: [png] });
  await j(a, 'POST', '/api/auth/login', { email: 'admin@webmarket.test', password: 'Admin-Password-9876' });
  await j(a, 'PATCH', `/api/admin/listings/${l.listing.id}`, { status: 'approved' });
  const b = await chromium.launch(), p = await b.newPage(); let dialog = false; p.on('dialog', (d) => { dialog = true; d.dismiss(); });
  for (const h of ['/#home', `/#/listing/${l.listing.id}`]) { await p.goto(BASE + h); await p.reload(); await p.waitForTimeout(800); }
  const r = await p.evaluate(() => ({ x: window.__x, injected: document.querySelectorAll('main img[src="x"], main script').length, text: document.body.innerText.includes('<img src=x') }));
  await b.close();
  const ok = !r.x && !r.injected && r.text && !dialog; console.log(ok ? '  ✓ XSS payloads rendered as plain text, nothing executed' : '  ✗ XSS FAILED ' + JSON.stringify(r)); process.exit(ok ? 0 : 1);
})();
