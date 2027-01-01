// QC form 1.0.9: a camera button on every line (pallet items, hardware), sign with a finger, report in the shop's layout.
// Test mode only, made-up names. Run: node tests/qcphoto.test.js
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www'), OUT = path.join(__dirname, 'out'); fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'text/plain' }); r.end(b); } }); });
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'ok   ' : 'FAIL ') + m); };
const demo = p => p.route('**/qc.html', async r => { const body = fs.readFileSync(path.join(ROOT, 'qc.html'), 'utf8').replace('window.PWC_QC_CONFIG={mode:"app"}', 'window.PWC_QC_CONFIG={mode:"demo"}'); await r.fulfill({ contentType: 'text/html', body }); });

(async () => {
  await new Promise(r => srv.listen(8478, r));
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await demo(p); await p.goto('http://localhost:8478/qc.html'); await p.waitForSelector('[data-job]');
    const jpg = Buffer.from((await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#c9a070'; x.fillRect(0, 0, 400, 300); x.fillStyle = '#222'; x.fillRect(60, 60, 280, 180); return c.toDataURL('image/jpeg', 0.8); })).split(',')[1], 'base64');
    const file = { name: 'shot.jpg', mimeType: 'image/jpeg', buffer: jpg };
    // a pallet with three items from the office list
    await p.evaluate(() => { const j = ST.jobs.find(x => x.hasList && x.cabinets.length > 3); ST.job = j.name; ST.load = 1; const d = draft(), pl = draftPallet('P9', 1);
      j.cabinets.slice(0, 3).forEach(it => { pl.keys.push(it.id); d.items.push({ kind: it.kind, key: it.id, num: it.num, name: it.name, room: it.room, load: 1, manual: false, recheck: false, pallet: 'P9', photos: [], labelPhoto: [], comment: '', pass: true }); });
      persist(); ST.pallet = 'P9'; go('pallet'); });
    await p.waitForSelector('.lirow');
    const n = await p.$$eval('.lirow', r => r.length), cams = await p.$$eval('.lirow .rowcam', r => r.length);
    ok(n >= 3 && cams === n, 'pallet screen: every line has its own camera button (' + cams + ' of ' + n + ')');
    ok(await p.$eval('.lirow .rowcam', e => e.getBoundingClientRect().height >= 44), 'camera button is finger size');
    await p.setInputFiles('.lirow:nth-child(2) input[data-phadd]', file); await p.waitForFunction(() => /1/.test(document.querySelector('.lirow:nth-child(2) .rowcam').textContent));
    ok(true, 'a picture taken on line 2 shows its count on that line');
    const where = await p.evaluate(() => draft().items.map(i => i.photos.length));
    ok(where.join() === '0,1,0', 'the picture is saved on that item only', where);
    await p.setInputFiles('.lirow:nth-child(2) input[data-phadd]', file); await p.waitForFunction(() => /2/.test(document.querySelector('.lirow:nth-child(2) .rowcam').textContent));
    ok(true, 'a second picture on the same line is kept too');
    await p.click('.lirow:nth-child(1) .li'); await p.waitForSelector('#app h1'); ok(!(await p.$('.lirow')), 'tapping the line itself still opens the item (to fail it or add a comment)');
    await p.evaluate(() => { ST.form = null; ST.pallet = 'P9'; go('pallet'); }); await p.waitForSelector('.lirow');
    await p.screenshot({ path: OUT + '/qcphoto-1-pallet.png' });
    ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'pallet screen still fits the width');
    // phone width
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(150);
    ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'pallet screen fits a phone too');
    await p.setViewportSize({ width: 1280, height: 800 });

    // hardware: a picture option on every line, whatever the answer
    await p.evaluate(() => go('hw')); await p.waitForSelector('.hwrow');
    const hw = await p.$$eval('.hwrow', r => r.length), hwCam = await p.$$eval('.hwrow [data-cam]', r => r.length);
    ok(hw > 0 && hwCam === hw, 'hardware check: every line has a camera button before it is answered (' + hwCam + ' of ' + hw + ')');
    await p.setInputFiles('.hwrow:nth-child(1) input[data-phadd][capture]', file); await p.waitForSelector('.hwrow:nth-child(1) .ph');
    ok((await p.evaluate(() => draft().hw.items[0].photos.length)) === 1, 'hardware picture saved on that line');
    await p.evaluate(() => { const H = draft().hw; H.items.forEach(x => x.val = x.val || 'Yes'); H.loaded = false; persist(); });

    // sign off: finger signature is needed
    await p.evaluate(() => { const d = draft(), pl = d.pallets[0]; pl.photos.push(d.items[1].photos[0]); pl.label = false; pl.truck = 'skip'; d.ack = true; persist(); go('sign'); });
    await p.waitForSelector('#sig');
    for (let i = 0; i < 40; i++) { const open = await p.evaluate(() => draft().loadQ.map((q, i) => (q.std.some(x => !x.val) ? 'st' + i + '_' + q.std.findIndex(x => !x.val) : !q.cleat ? 'cl' + i : !q.print ? 'pr' + i : !q.scribe ? 'us' + i : !q.toe ? 'tk' + i : '')).filter(Boolean)); if (!open.length) break; await p.click('[data-seg="' + open[0] + '"] button >> nth=0'); }
    await p.fill('#by', 'ZZ'); await p.click('#send'); await p.waitForSelector('.toast, #toast');
    ok(await p.evaluate(() => ST.screen === 'sign' && !ST.outbox.length), 'Send is held back until the form is signed');
    const box = await (await p.$('#sig')).boundingBox(); await p.evaluate(() => document.getElementById('sig').scrollIntoView({ block: 'center' }));
    const bb = await (await p.$('#sig')).boundingBox();
    await p.mouse.move(bb.x + 30, bb.y + 80); await p.mouse.down(); await p.mouse.move(bb.x + 90, bb.y + 30, { steps: 5 }); await p.mouse.move(bb.x + 160, bb.y + 90, { steps: 5 }); await p.mouse.move(bb.x + 240, bb.y + 40, { steps: 5 }); await p.mouse.up();
    ok(/^data:image\/png/.test(await p.evaluate(() => draft().sig || '')), 'drawing in the box saves the signature');
    await p.click('#sigClr'); await p.waitForTimeout(150); ok(!(await p.evaluate(() => draft().sig)), 'Clear signature wipes it');
    const b2 = await (await p.$('#sig')).boundingBox(); await p.mouse.move(b2.x + 30, b2.y + 80); await p.mouse.down(); await p.mouse.move(b2.x + 200, b2.y + 40, { steps: 6 }); await p.mouse.up();
    await p.screenshot({ path: OUT + '/qcphoto-2-sign.png', fullPage: true });
    await p.fill('#by', 'ZZ'); await p.click('#send'); await p.waitForSelector('#sentDone', { timeout: 20000 });
    ok(true, 'signed report sends and opens Print and save');
    const D = await p.evaluate(() => { const d = ST.docs[ST.docs.length - 1]; return d.files.map(f => ({ kind: f.kind, n: f.b64.length, head: atob(f.b64.slice(0, 8)) })); });
    ok(D.length === 2 && D.every(f => f.head.startsWith('%PDF')), 'both PDFs made with the pictures and signature');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-dl="0"]')]); const f = OUT + '/qcphoto-' + dl.suggestedFilename(); await dl.saveAs(f);
    const [d2] = await Promise.all([p.waitForEvent('download'), p.click('[data-dl="1"]')]); await d2.saveAs(OUT + '/qcphoto-' + d2.suggestedFilename());
    ok(fs.statSync(f).size > 9000, 'QC report PDF holds the pictures and signature (' + fs.statSync(f).size + ' bytes)');
    ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  } catch (e) { fail++; console.log('FAIL crashed: ' + (e.stack || e)); }
  await b.close(); srv.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
