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

  p = await open({ ready: '1.0.14' }, 'qc.html?practice=1', '1.0.13'); await p.evaluate(() => checkAppUpdate()); ok(!await p.$('#upNow'), 'QC form: never in the way by itself');
  await p.evaluate(() => checkAppUpdate(true)); await p.waitForSelector('#upNow'); ok(/Nothing to install/.test(await p.innerText('body')), 'QC form: "check for update" offers it, nothing to install');
  await p.click('#upNow'); ok(await applied(p), 'QC form: Open it now opens the new screens'); await p.context().close();
  ok(!errs.length, 'no script errors ' + errs.join('; '));
  await b.close(); srv.close(); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
