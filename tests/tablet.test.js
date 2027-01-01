// The Shop app fills a tablet screen and a phone screen stays as it was. Run: node tests/tablet.test.js (port 8479). Fake names only.
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), { mock } = require('./mock-api');
const ROOT = path.join(__dirname, '..', 'www'), OUT = path.join(__dirname, '..', 'shots'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
let pass = 0, fail = 0; const ok = (c, m, x) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', m, c ? '' : JSON.stringify(x)); };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split(/[?#]/)[0]); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); r.end(b); }); });
const d = new Date(), iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
(async () => {
  await new Promise(r => srv.listen(8479, r)); fs.mkdirSync(OUT, { recursive: true }); const b = await chromium.launch(), M = mock(iso);
  for (const [name, w, h] of [['tablet on its side', 1280, 752], ['tablet upright', 800, 1232], ['phone', 390, 844]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.route('https://script.google.com/macros/s/**', rt => { let res; try { res = { ok: true, data: M.handle(JSON.parse(rt.request().postData())) }; } catch (e) { res = { ok: false, error: e.message }; } rt.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) }); });
    await p.route('https://api.github.com/**', rt => rt.abort());
    await ctx.addInitScript(() => { localStorage.setItem('pwc_api', 'https://script.google.com/macros/s/TEST/exec'); localStorage.setItem('pwc_me', 'Alex'); });
    await p.goto('http://localhost:8479/index.html'); await p.waitForSelector('.task,.now');
    for (const [tab, sel] of [['today', '.task,.now'], ['sched', '.seg'], ['deliv', '.dlv'], ['pwc', '.tile']]) {
      await p.click(`#tabs [data-tab="${tab}"]`); await p.waitForSelector(sel, { timeout: 8000 });
      if (tab === 'sched') { await p.click('.seg button:nth-child(2)'); await p.waitForSelector('.wk .wr'); }
      const m = await p.evaluate(() => ({ app: document.getElementById('app').offsetWidth, over: document.documentElement.scrollWidth - innerWidth, blk: parseFloat((document.querySelector('.wk .blk') ? getComputedStyle(document.querySelector('.wk .blk')) : { fontSize: 0 }).fontSize) }));
      ok(m.app === w && m.over <= 0 && (tab !== 'sched' || m.blk === (w > 700 ? 16 : 12)), `${name}: ${tab} uses the whole width`, m);
      if (w > 700) await p.screenshot({ path: `${OUT}/tablet-${w}-${tab}.png` });
    }
    ok(!errs.length, `${name}: no errors`, errs); await ctx.close();
  }
  await b.close(); srv.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
