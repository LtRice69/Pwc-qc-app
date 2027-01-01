// The app updates its own screens: when it opens them, when it waits, and when it still asks for an install.
// Run: node tests/update.test.js   (serves www/ itself on port 8478). The download itself is tested on the emulator (tests/android-update.js).
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { mock } = require('./mock-api');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, q.url.split('?')[0]); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(/build\.js$/.test(f) ? 'window.PWC_QC_BUILD = { version: "1.0.13", repo: "test/test" };' : b); }); });
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('PASS', m); } else { fail++; console.log('FAIL', m); } };

(async () => {
  await new Promise(r => srv.listen(8478, r)); const b = await chromium.launch(), M = mock(new Date().toISOString().slice(0, 10)), errs = [];
  const open = async (answer, page, released) => {
    const ctx = await b.newContext({ viewport: { width: 800, height: 1200 }, serviceWorkers: 'block' });
    await ctx.route('https://script.google.com/macros/s/**', rt => { let res; try { res = { ok: true, data: M.handle(JSON.parse(rt.request().postData())) }; } catch (e) { res = { ok: false, error: e.message }; } rt.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) }); });
    const asked = []; await ctx.route('https://api.github.com/**', rt => { asked.push(1); rt.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ tag_name: 'v' + released, assets: [{ name: 'PWC_QC.apk', browser_download_url: 'https://github.com/x.apk' }] }) }); });
    await ctx.addInitScript(a => { window.calls = []; localStorage.setItem('pwc_api', 'https://script.google.com/macros/s/TEST/exec'); localStorage.setItem('pwc_me', 'Alex');
      window.Capacitor = { isNativePlatform: () => true, Plugins: { AppLauncher: { openUrl: async o => { calls.push(['url', o.url]); } }, PwcUpdate: { check: async () => a, apply: async () => { calls.push(['apply']); }, ok: async o => { calls.push(['ok', o.version]); } } } }; }, answer);
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.clock.install(); await p.goto('http://localhost:8478/' + page); await p.waitForTimeout(700); p.asked = asked; return p;
  };
  const calls = p => p.evaluate(() => JSON.stringify(calls)), applied = async p => /apply/.test(await calls(p));
  const show = p => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

  let p = await open({ ready: '1.0.14' }, 'index.html', '1.0.13');
  ok(/\["ok","1.0.13"\]/.test(await calls(p)), 'a good start is reported');
  ok(/1\.0\.14 is ready/.test(await p.innerText('.upd')) && !/Install/.test(await p.innerText('.upd')), 'new screens: a short line, no word about installing');
  ok(!p.asked.length, 'no look at the install page when the screens can update');
  await show(p); ok(!await applied(p), 'does not jump while someone just used it');
  await p.click('#bMe'); await p.clock.fastForward(10 * 60000); ok(!await applied(p), 'does not jump while a box is open');
  await p.keyboard.press('Escape'); await p.clock.fastForward(2 * 60000); ok(!await applied(p), 'waits until nobody touched it for 5 minutes');
  await p.clock.fastForward(5 * 60000); ok(await applied(p), 'then opens the new screens by itself');
  await p.context().close();
  p = await open({ ready: '1.0.14' }, 'index.html', '1.0.13'); await p.click('#bUpd'); ok(await applied(p) && !/url/.test(await calls(p)), 'Update opens them right away, no download page'); await p.context().close();
  p = await open({ install: true }, 'index.html', '1.0.14'); ok(/then Install/.test(await p.innerText('.upd')), 'a change in the app itself still asks for an install');
  await p.click('#bUpd'); ok(/x\.apk/.test(await calls(p)) && !await applied(p), 'and Update opens the download'); await p.context().close();
  p = await open({}, 'index.html', '1.0.14'); await show(p); ok(!await p.$('.upd'), 'up to date: nothing shown'); await p.context().close();

  const tap = async p => { await p.click('[data-tab="pwc"]'); await p.click('#bChk'); }, says = (p, re) => p.waitForFunction(x => new RegExp(x).test(document.querySelector('#toast').textContent), re, { timeout: 12000 }).then(() => true, () => false);
  p = await open({}, 'index.html', '1.0.13'); await p.click('[data-tab="pwc"]'); fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true }); await p.screenshot({ path: path.join(__dirname, 'out', 'update-button.png') });
  await p.evaluate(() => { Capacitor.Plugins.PwcUpdate.check = () => new Promise(r => setTimeout(() => r({}), 200)); }); await p.click('#bChk'); ok(await p.isDisabled('#bChk') && /Checking/.test(await p.innerText('#bChk')), 'Check for update: shows that it is checking'); ok(await says(p, 'newest version \\(1.0.13') && await p.isEnabled('#bChk'), 'Check for update: says when this is the newest');
  await p.evaluate(() => { let n = 0; Capacitor.Plugins.PwcUpdate.check = async () => ++n < 3 ? {} : { ready: '1.0.14' }; }); await p.click('#bChk'); await p.waitForSelector('#bNow', { timeout: 12000 }); ok(/1\.0\.14 is here\. Nothing to install/.test(await p.innerText('#sheet')), 'Check for update: waits when the app is already checking, then offers the new one'); await p.waitForTimeout(4500); await p.screenshot({ path: path.join(__dirname, 'out', 'update-ready.png') });
  await p.click('#bNow'); ok(await applied(p), 'Check for update: Open it now opens it'); await p.context().close();
  p = await open({ error: 'x' }, 'index.html', '1.0.13'); await tap(p); ok(await says(p, 'Could not check'), 'Check for update: says when it could not check'); await p.context().close();
  p = await open({ install: true }, 'index.html', '1.0.14'); await tap(p); await p.waitForSelector('#bNow'); ok(/Install/.test(await p.innerText('#sheet')), 'Check for update: says when an install is needed'); await p.context().close();
  p = await open({ ready: '1.0.14' }, 'qc.html?practice=1', '1.0.13'); await p.evaluate(() => checkAppUpdate()); ok(!await p.$('#upNow'), 'QC form: never in the way by itself');
  await p.evaluate(() => checkAppUpdate(true)); await p.waitForSelector('#upNow'); ok(/Nothing to install/.test(await p.innerText('body')), 'QC form: "check for update" offers it, nothing to install');
  await p.click('#upNow'); ok(await applied(p), 'QC form: Open it now opens the new screens'); await p.context().close();
  ok(!errs.length, 'no script errors ' + errs.join('; '));
  await b.close(); srv.close(); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
