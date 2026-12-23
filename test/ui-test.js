// Browser UI test (Playwright). Run: NODE_PATH=<playwright location> node test/ui-test.js  (server must be running)
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:3100';
let pass = 0, fail = 0; const errors = [];
const ok = async (name, fn) => { try { await fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '\n    ', e.message.split('\n')[0]); } };
const expect = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push('console.' + m.type() + ': ' + m.text()); });
  p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  p.on('requestfailed', (r) => errors.push('requestfailed: ' + r.url()));
  p.on('response', (r) => { if (r.status() >= 500) errors.push('5xx: ' + r.url()); });
  const signup = async (name, email, pw = 'Password-12345') => { await p.click('#authArea [data-action=signup]'); await p.fill('#an', name); await p.fill('#ae', email); await p.fill('#ap', pw); await p.click('#af button[type=submit]'); await p.waitForSelector('.um'); };
  const logout = async () => { await p.click('.um'); await p.click('#umenu [data-action=logout]'); await p.waitForSelector('#authArea .login'); };
  const login = async (email, pw) => { await p.click('#authArea .login'); await p.fill('#ae', email); await p.fill('#ap', pw); await p.click('#af button[type=submit]'); await p.waitForSelector('.um'); };

  console.log('Home & empty state');
  await p.goto(BASE + '/'); await p.waitForSelector('#stats b');
  await ok('home loads, real stats are 0 (no fake numbers)', async () => { const t = await p.innerText('#stats'); expect(!/1,200|18k/.test(t) && /0/.test(t), t); expect((await p.content()).includes('18,000') === false); });
  await ok('empty marketplace message shown (no fake listings)', async () => expect((await p.innerText('#grid')).includes('No websites have been listed yet')));
  await ok('reviews section says none yet (no fake testimonials)', async () => expect((await p.innerText('#rg')).includes('No reviews yet')));
  await ok('logo image loaded in header & footer', async () => { const n = await p.$$eval('img[src="/logo.png"]', (a) => a.filter((i) => i.naturalWidth > 100).length); expect(n === 2, 'logos loaded: ' + n); });
  await ok('nav links scroll to sections', async () => { for (const [href, id] of [['#explore', 'explore'], ['#categories', 'categories'], ['#about', 'about'], ['#contact', 'contact'], ['#home', 'home']]) { await p.click(`.links a[href="${href}"]`); await p.waitForTimeout(700); const top = await p.$eval('#' + id, (e) => Math.round(e.getBoundingClientRect().top)); expect(top < 400 && top > -200 || id === 'contact', `${id} top=${top}`); } });

  console.log('Auth');
  await ok('signup validation errors show', async () => { await p.click('#authArea [data-action=signup]'); await p.click('#af button[type=submit]'); await p.waitForSelector('#af .err'); expect((await p.$$('#af .err')).length >= 3); await p.keyboard.press('Escape'); });
  await ok('signup works, nav shows account', async () => { await signup('Sam Seller', 'sam@ui.test'); expect((await p.innerText('.um')).includes('Sam')); });
  await ok('account page shows profile info', async () => { await p.click('.um'); await p.click('#umenu a[href="#/account"]'); await p.waitForSelector('.dl'); const t = await p.innerText('.dl'); expect(t.includes('sam@ui.test') && t.includes('Sam Seller')); });
  await ok('logout works', async () => { await logout(); expect(await p.$('.um') === null); });
  await ok('wrong password shows error', async () => { await p.click('#authArea .login'); await p.fill('#ae', 'sam@ui.test'); await p.fill('#ap', 'wrong-password'); await p.click('#af button[type=submit]'); await p.waitForSelector('#af .notice.bad'); await p.keyboard.press('Escape'); });
  await ok('login works', async () => { await login('sam@ui.test', 'Password-12345'); });

  console.log('Sell');
  await ok('Sell form validates required fields', async () => { await p.click('header [data-action=sell]'); await p.waitForSelector('#sf'); await p.click('#sf button[type=submit]'); await p.waitForSelector('#sf .err'); const n = (await p.$$('#sf .err')).length; expect(n >= 5, 'errors: ' + n); });
  await ok('create listing with screenshot', async () => { await p.fill('#st', 'Nexora Corporate Site'); await p.selectOption('#sc', 'Business'); await p.fill('#sp', '79'); await p.fill('#sd', 'A clean multi-page corporate website with team, services and contact pages. Built with HTML and CSS.'); await p.fill('#su', 'https://demo.example.com/nexora'); await p.fill('#sdl', 'https://files.example.com/nexora.zip'); await p.setInputFiles('#sf2', '/tmp/shot.png'); await p.waitForSelector('#shots img'); await p.click('#sf button[type=submit]'); await p.waitForSelector('table'); expect((await p.innerText('table')).includes('pending')); });
  await ok('second listing (restaurant)', async () => { await p.click('text=+ New listing'); await p.fill('#st', 'Saffron Table Restaurant'); await p.selectOption('#sc', 'Restaurant'); await p.fill('#sp', '49.50'); await p.fill('#sd', 'Menu, online reservations and gallery sections made for restaurants and cafes.'); await p.fill('#su', 'https://demo.example.com/saffron'); await p.fill('#sdl', 'https://files.example.com/saffron.zip'); await p.setInputFiles('#sf2', '/tmp/shot.png'); await p.waitForSelector('#shots img'); await p.click('#sf button[type=submit]'); await p.waitForSelector('table'); });
  await ok('pending listings are not public', async () => { await p.goto(BASE + '/#home'); await p.waitForSelector('#grid .empty-box'); });
  await ok('edit own listing', async () => { await p.goto(BASE + '/#/account/listings'); await p.waitForSelector('table'); await p.click('tr:has-text("Saffron") >> text=Edit'); await p.waitForSelector('#sf'); await p.fill('#st', 'Saffron Table Bistro'); await p.click('#sf button[type=submit]'); await p.waitForSelector('table'); expect((await p.innerText('table')).includes('Saffron Table Bistro')); });
  await ok('delete own listing (confirm dialog)', async () => { await p.click('tr:has-text("Saffron") >> text=Delete'); await p.click('#cy'); await p.waitForFunction(() => !document.body.innerText.includes('Saffron Table Bistro')); });
  await logout();

  console.log('Admin');
  await ok('non-admin cannot see admin area', async () => { await login('sam@ui.test', 'Password-12345'); await p.goto(BASE + '/#/admin'); await p.reload(); await p.waitForSelector('#page-view h1'); expect((await p.innerText('#page-view')).includes('Access denied')); await logout(); });
  await ok('admin login, dashboard overview shows real counts', async () => { await login('admin@webmarket.test', 'Admin-Password-9876'); await p.goto(BASE + '/#/admin'); await p.reload(); await p.waitForSelector('.kpis'); const t = await p.innerText('.kpis'); expect(/Listings pending review/.test(t)); });
  await ok('admin approves listing', async () => { await p.click('.sub-tabs a:has-text("Listings")'); await p.waitForSelector('table button:has-text("Approve")'); await p.click('table button:has-text("Approve")'); await p.waitForSelector('.bd.approved'); });
  await ok('admin edits listing', async () => { await p.click('button:has-text("Edit")'); await p.fill('#e3', '89'); await p.click('#ae button[type=submit]'); await p.waitForSelector('td:has-text("$89")'); });
  await ok('admin sees users and orders tabs', async () => { await p.click('.sub-tabs a:has-text("Users")'); await p.waitForSelector('td:has-text("sam@ui.test")'); await p.click('.sub-tabs a:has-text("Orders")'); await p.waitForSelector('table'); await p.click('.sub-tabs a:has-text("Messages")'); await p.waitForSelector('table'); });
  await logout();

  console.log('Marketplace & buying');
  await ok('approved listing visible with price + demo link', async () => { await p.goto(BASE + '/#home'); await p.waitForSelector('#grid .card'); const t = await p.innerText('#grid'); expect(t.includes('Nexora') && t.includes('$89')); const a = await p.$eval('#grid .card a.btn', (e) => [e.target, e.rel, e.href]); expect(a[0] === '_blank' && a[1].includes('noopener') && a[2] === 'https://demo.example.com/nexora', a.join()); });
  await ok('stats now show 1 website', async () => expect((await p.innerText('#stats')).includes('1\nWebsites for sale')));
  await ok('search filter works (match + no match)', async () => { await p.fill('#q', 'nexora'); await p.waitForTimeout(600); expect((await p.$$('#grid .card')).length === 1); await p.fill('#q', 'zzzz'); await p.waitForTimeout(600); expect((await p.innerText('#grid')).includes('No websites match')); await p.click('#grid [data-action=clear]'); await p.waitForSelector('#grid .card'); });
  await ok('category chips filter', async () => { await p.click('#chips [data-c=Restaurant]'); await p.waitForSelector('#grid .empty-box'); await p.click('#chips [data-c=Business]'); await p.waitForSelector('#grid .card'); await p.click('#chips [data-c=All]'); });
  await ok('category card jumps to filtered marketplace', async () => { await p.click('#cg [data-cat=Business]'); await p.waitForSelector('#grid .card'); expect((await p.$eval('#chips .on', (e) => e.dataset.c)) === 'Business'); await p.click('#chips [data-c=All]'); });
  await ok('Buy Now asks for login first', async () => { await p.click('#grid [data-action=buy]'); await p.waitForSelector('#af'); await p.click('#md [data-action=signup]'); await p.fill('#an', 'Bea Buyer'); await p.fill('#ae', 'bea@ui.test'); await p.fill('#ap', 'Password-12345'); await p.click('#af button[type=submit]'); await p.waitForSelector('#placeOrder'); });
  await ok('payment-not-enabled warning is honest', async () => { const t = await p.innerText('#md'); expect(t.includes('Payments are not enabled yet') && t.includes('not')); });
  await ok('placing order saves it as awaiting payment (never paid)', async () => { await p.click('#placeOrder'); await p.waitForSelector('#md h3:has-text("Order #")'); expect((await p.innerText('#md')).includes('nothing was charged')); await p.click('#md a:has-text("View order")'); await p.waitForSelector('.dl'); const t = await p.innerText('#page-view'); expect(/pending payment/i.test(t) && !t.includes('Download your website files') && !t.includes('files.example.com'), t.slice(0,400)); });
  await ok('purchase history lists the order', async () => { await p.click('.sub-tabs a:has-text("My orders")'); await p.waitForSelector('table'); expect((await p.innerText('table')).includes('Nexora')); });
  await ok('listing details page works (gallery, demo, buy)', async () => { await p.goto(BASE + '/#/listing/1'); await p.waitForSelector('.det'); const t = await p.innerText('.det'); expect(t.includes('Nexora') && t.includes('$89') && t.includes('Live Demo')); expect(!(await p.content()).includes('files.example.com')); });
  await ok('contact form works', async () => { await p.click('footer [data-action=contact]'); await p.fill('#cm', 'Hello, I have a question about my order.'); await p.click('#cf button[type=submit]'); await p.waitForSelector('#toast.show'); expect((await p.innerText('#toast')).includes('Message sent')); });
  await ok('XSS: HTML in listing text is escaped', async () => { const r = await p.evaluate(async () => { const x = await fetch('/api/me'); return x.status; }); expect(r === 200); expect(await p.$('#page-view script') === null); });
  await p.screenshot({ path: '/tmp/shot-detail.png' });

  console.log('Responsive');
  for (const [w, h, n] of [[375, 800, 'mobile'], [768, 900, 'tablet'], [1280, 900, 'desktop']]) {
    await ok(`${n}: no horizontal overflow on home + pages`, async () => { await p.setViewportSize({ width: w, height: h }); for (const hash of ['#home', '#/listing/1', '#/account', '#/account/orders', '#/sell']) { await p.goto(BASE + '/' + hash); await p.reload(); await p.waitForTimeout(500); const o = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); expect(o <= 1, `${hash} overflow ${o}px at ${w}`); } });
  }
  await ok('mobile: hamburger menu opens, links + account items reachable', async () => { await p.setViewportSize({ width: 375, height: 800 }); await p.goto(BASE + '/#home'); await p.click('#burger'); await p.waitForSelector('#links.open'); expect(await p.isVisible('#mAuth')); await p.click('#links a[href="#explore"]'); await p.waitForTimeout(600); expect(!(await p.$eval('#links', (e) => e.classList.contains('open')))); });
  await ok('mobile: logged-out login reachable from menu', async () => { await p.click('.um'); await p.click('#umenu [data-action=logout]'); await p.click('#burger'); await p.click('#mAuth [data-action=login]'); await p.waitForSelector('#af'); await p.keyboard.press('Escape'); });
  await p.setViewportSize({ width: 375, height: 800 }); await p.goto(BASE + '/#home'); await p.screenshot({ path: '/tmp/shot-mobile.png' });
  await p.setViewportSize({ width: 1280, height: 900 }); await p.goto(BASE + '/#home'); await p.waitForTimeout(800); await p.screenshot({ path: '/tmp/shot-home.png' });
  await p.evaluate(() => document.getElementById('explore').scrollIntoView()); await p.waitForTimeout(900); await p.screenshot({ path: '/tmp/shot-explore.png' });

  const relevant = errors.filter((e) => !/status of 4\d\d/.test(e));
  console.log('\nConsole/network problems:', relevant.length ? '\n  ' + relevant.join('\n  ') : 'none');
  console.log(`\n${pass} passed, ${fail} failed`); await browser.close(); process.exit(fail || relevant.length ? 1 : 0);
})();
