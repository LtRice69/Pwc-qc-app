// 1.0.10 setup: one setup code (links locked inside setup.js by the build) and the setup QR (shown after the Lead PIN, read from a camera picture).
// Run: node tests/setup.test.js   (serves www/ itself on port 8479). Fake code, fake links, fake names and PINs only.
const { chromium } = require('playwright');
const { spawnSync } = require('child_process');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { mock } = require('./mock-api');
const ROOT = path.join(__dirname, '..', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(b); } }); });
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS', m); } else { fail++; console.log('FAIL', m); } }
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const CODE = 'shop-TEST-42', SCHED = 'https://script.google.com/macros/s/TESTSCHED/exec', QC = 'https://script.google.com/macros/s/TESTQC/exec', KEY = 'test-key-word';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pwcsetup-'));
const make = (env, name) => { const f = path.join(tmp, name); const r = spawnSync('node', [path.join(__dirname, '..', 'scripts', 'make-setup.js'), f], { env: Object.assign({ PATH: process.env.PATH }, env), encoding: 'utf8' }); return { code: r.status, out: r.stdout, js: fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '' }; };
async function pin(p, digits) { for (const k of digits) await p.click(`#sheet [data-k="${k}"]`); await p.click('#sheet [data-k="OK"]'); }

(async () => {
  // the build step
  const none = make({}, 'none.js'); ok(none.code === 0 && /PWC_SETUP = null/.test(none.js), 'build with no secrets: app asks for its links as before');
  ok(make({ PWC_SETUP_CODE: 'short', PWC_SCHED_URL: SCHED }, 'bad1.js').code === 1, 'build stops on a setup code under 8 characters');
  ok(make({ PWC_SETUP_CODE: CODE, PWC_SCHED_URL: 'https://example.com/x' }, 'bad2.js').code === 1, 'build stops on a schedule link that is not a script link');
  ok(make({ PWC_SETUP_CODE: CODE, PWC_SCHED_URL: SCHED, PWC_QC_URL: QC }, 'bad3.js').code === 1, 'build stops when the QC link has no key word');
  const good = make({ PWC_SETUP_CODE: CODE, PWC_SCHED_URL: SCHED, PWC_QC_URL: QC, PWC_QC_KEY: KEY }, 'good.js');
  ok(good.code === 0 && /"ct":/.test(good.js), 'build locks the links with the setup code');
  ok(!/TESTSCHED|TESTQC|test-key-word|shop-TEST|script\.google/.test(good.js + good.out), 'nothing readable in setup.js or in the build log');
  ok(good.js !== make({ PWC_SETUP_CODE: CODE, PWC_SCHED_URL: SCHED, PWC_QC_URL: QC, PWC_QC_KEY: KEY }, 'good2.js').js, 'every build uses a new salt');

  await new Promise(r => srv.listen(8479, r));
  const b = await chromium.launch();
  try {
    const M = mock(iso(new Date()));
    const newDevice = async (setupJs) => {
      const ctx = await b.newContext({ viewport: { width: 800, height: 1200 }, hasTouch: true, serviceWorkers: 'block' });
      const sent = [];
      await ctx.route('https://script.google.com/macros/s/**', async rt => {
        let body; try { body = JSON.parse(rt.request().postData()); } catch (e) { return rt.fulfill({ status: 400, body: 'bad' }); }
        sent.push({ url: rt.request().url(), body }); let res; try { res = { ok: true, data: M.handle(body) }; } catch (e) { res = { ok: false, error: e.message }; }
        rt.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) });
      });
      await ctx.route('https://api.github.com/**', rt => rt.abort());
      await ctx.route('**/setup.js', rt => rt.fulfill({ contentType: 'text/javascript', body: setupJs }));
      const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
      await p.goto('http://localhost:8479/index.html'); await p.waitForSelector('#sheet:not([hidden])');
      return { ctx, p, sent, errs };
    };

    // 1. new tablet, setup code
    const A = await newDevice(good.js), p = A.p;
    ok(await p.isVisible('#sCode') && await p.isVisible('#sScan') && await p.isVisible('#sHand'), 'new device asks for the setup code, with Scan and By hand next to it');
    await p.fill('#sCode', 'wrong-code-1'); await p.click('#sGo'); await p.waitForFunction(() => /not right/.test(document.querySelector('#se').textContent), null, { timeout: 15000 });
    ok((await p.evaluate(() => localStorage.getItem('pwc_api'))) === null && A.sent.length === 0, 'wrong code: nothing unlocked, nothing sent');
    await p.waitForFunction(() => !document.querySelector('#sGo').disabled);
    await p.fill('#sCode', '  ' + CODE + ' '); await p.click('#sGo'); await p.waitForFunction(() => localStorage.getItem('pwc_api'), null, { timeout: 15000 });
    ok((await p.evaluate(() => localStorage.getItem('pwc_api'))) === SCHED, 'right code fills the schedule link');
    const su = await p.evaluate(() => JSON.parse(localStorage.getItem('pwc_qc_setup')));
    ok(su.url === QC && su.key === KEY, 'right code fills the QC link and key word');
    ok(A.sent.length > 0 && A.sent.every(x => x.url.indexOf(SCHED) === 0) && A.sent.every(x => !x.body.pin), 'the app talks to the schedule, without a PIN');
    await p.waitForSelector('[data-w]'); await p.click('[data-w]'); await p.waitForTimeout(300);
    ok(!/, Lead\)/.test(await p.getAttribute('#bMe', 'aria-label')), 'after setup the device is view only until the PIN');

    // the QC form takes the links
    const q = await A.ctx.newPage(); await q.goto('http://localhost:8479/qc.html'); await q.waitForTimeout(1200);
    const kv = await q.evaluate(() => new Promise(res => { const r = indexedDB.open('pwc_qc', 1); r.onsuccess = () => { const st = r.result.transaction('kv').objectStore('kv'), a = st.get('url'), c = st.get('key'); c.onsuccess = () => res({ url: a.result, key: c.result }); }; }));
    ok(kv.url === QC && kv.key === KEY, 'QC form is linked by the setup, nothing to type');
    await q.close();

    // 2. show the setup QR: needs the Lead PIN
    await p.click('#bMe'); await p.waitForSelector('#bQr'); await p.click('#bQr');
    await p.waitForSelector('#sheet [data-k="4"]'); ok(!(await p.$('#qCan')), 'setup QR asks for the Lead PIN first');
    await pin(p, '4321'); await p.waitForSelector('#qCan'); await p.waitForFunction(() => document.querySelector('#qCan').width > 100);
    const png = Buffer.from((await p.evaluate(() => document.querySelector('#qCan').toDataURL('image/png'))).split(',')[1], 'base64');
    ok(png.length > 500, 'setup QR is drawn');
    await p.click('#bX');

    // 3. new tablet with no setup code in the build: scan the QR from a camera picture
    const B = await newDevice(none.js), p2 = B.p;
    ok(await p2.isVisible('#sUrl') && await p2.isVisible('#sScan'), 'build without a code: link box plus Scan the setup QR');
    const blank = await p2.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#888'; g.fillRect(0, 0, 300, 300); return c.toDataURL('image/png').split(',')[1]; });
    await p2.setInputFiles('#sCam', { name: 'wall.png', mimeType: 'image/png', buffer: Buffer.from(blank, 'base64') });
    await p2.waitForFunction(() => /No QR code/.test(document.querySelector('#se').textContent));
    ok((await p2.evaluate(() => localStorage.getItem('pwc_api'))) === null, 'a picture with no code sets nothing');
    const other = await p2.evaluate(async () => { await new Promise(r => { const s = document.createElement('script'); s.src = 'qrgen.js'; s.onload = r; document.head.appendChild(s); }); const q = qrcode(0, 'M'); q.addData('https://example.com/not-pwc'); q.make(); const n = q.getModuleCount(), c = document.createElement('canvas'); c.width = c.height = (n + 8) * 6; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000'; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + 4) * 6, (y + 4) * 6, 6, 6); return c.toDataURL('image/png').split(',')[1]; });
    await p2.setInputFiles('#sCam', { name: 'other.png', mimeType: 'image/png', buffer: Buffer.from(other, 'base64') });
    await p2.waitForFunction(() => /not a PWC setup/.test(document.querySelector('#se').textContent));
    ok((await p2.evaluate(() => localStorage.getItem('pwc_api'))) === null && B.sent.length === 0, 'someone else\'s QR code sets nothing and sends nothing');
    // a photo of the screen: the code small, off centre, on a grey background, in a big picture
    const photo = await p2.evaluate(async (b64) => { const im = new Image(); await new Promise(r => { im.onload = r; im.src = 'data:image/png;base64,' + b64; }); const c = document.createElement('canvas'); c.width = 3000; c.height = 2200; const g = c.getContext('2d'); g.fillStyle = '#5b5148'; g.fillRect(0, 0, c.width, c.height); g.translate(900, 500); g.rotate(0.06); g.drawImage(im, 0, 0, 1100, 1100); return c.toDataURL('image/jpeg', 0.8).split(',')[1]; }, png.toString('base64'));
    await p2.setInputFiles('#sCam', { name: 'qr.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo, 'base64') });
    await p2.waitForFunction(() => localStorage.getItem('pwc_api'), null, { timeout: 15000 });
    const su2 = await p2.evaluate(() => JSON.parse(localStorage.getItem('pwc_qc_setup')));
    ok((await p2.evaluate(() => localStorage.getItem('pwc_api'))) === SCHED && su2.url === QC && su2.key === KEY, 'a camera picture of the setup QR fills the schedule and QC links');
    ok(A.errs.length === 0 && B.errs.length === 0, 'no page errors' + (A.errs.concat(B.errs).length ? ': ' + A.errs.concat(B.errs).join(' | ') : ''));
  } catch (e) { fail++; console.log('FAIL (crash)', e.message); }
  await b.close(); srv.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
