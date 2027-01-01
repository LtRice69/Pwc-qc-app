// QC on the Shop Schedule link: PIN once per tablet, waiting reports, refused reports, sending from the Shop screens. Made-up names and PIN only.
// Run: node tests/qcsend.test.js   (serves www/ itself on port 8481). PWC_SCRIPT=<test server of the real script> uses that instead of the small fake below.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0]); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'text/plain' }); r.end(b); } }); });
let pass = 0, fail = 0; const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'ok   ' : 'FAIL ') + m + (c || x === undefined ? '' : ' ' + JSON.stringify(x))); };
const today = new Date().toISOString().slice(0, 10), token = d => d + '.' + 'x'.repeat(43);
const LIST = n => ({ name: n, hasList: true, loads: 1, cabinets: [1, 2, 3].map(i => ({ id: `c:10${i}@a`, kind: 'cab', num: '10' + i, name: 'Base', room: 'A', load: 1, qty: 1 })), parts: [], hardware: [] });
function fake() {
  const g = { reports: [], photos: [], calls: [], signOut: false };
  g.post = b => { g.calls.push(b.fn === 'qcCall' ? b.args[1] : b.fn);
    if (b.fn === 'qcPair') return b.pin === '4321' ? { ok: true, data: { token: token(b.args[0]) } } : { ok: false, error: 'Wrong PIN.' };
    if (b.fn === 'getBootstrap') return { ok: true, data: { role: 'View', workers: ['Ann'], groups: {}, jobs: [], tasks: [], statuses: [], today, workDays: [1, 2, 3, 4, 5] } };
    if (b.fn === 'phoneSync') return { ok: true, data: { range: { items: [], jobs: [], notes: {}, off: [] }, deliveries: [], today } };
    if (b.fn !== 'qcCall') return { ok: true, data: [] };
    const [t, a, e] = b.args; if (g.signOut || t !== token(t.split('.')[0])) return { ok: false, error: 'QC sign in: enter the PIN on this tablet again.' };
    if (a === 'jobs') return { ok: true, data: { t: Date.now(), hidden: e.all ? 0 : 1, jobs: ['Sample - School', 'Maple - Gym'].map(LIST).concat(e.all ? [{ name: 'Old folder', hasList: false, loads: 1, cabinets: [], parts: [], hardware: [] }] : []), reports: {} } };
    if (a === 'photo') { g.photos.push(e); return { ok: true, data: { file: 'f' + g.photos.length } }; }
    if (a === 'submit') { if (!g.reports.some(r => r.id === e.report.id)) g.reports.push(e.report); return { ok: true, data: { dup: false } }; }
    return { ok: true, data: { reports: g.reports.filter(r => r.job === e.job) } }; };
  return g;
}
(async () => {
  let g = fake(); if (process.env.PWC_SCRIPT) { g = require(process.env.PWC_SCRIPT).make(); g.pc('qcSetJobs', { pc: 'PC1', jobs: [Object.assign(LIST('Sample - School'), { listT: 5 }), Object.assign(LIST('Maple - Gym'), { listT: 5 }), { name: 'Old folder' }] }); g.calls = []; const p0 = g.post; g.post = b => { g.calls.push(b.fn === 'qcCall' ? b.args[1] : b.fn); return g.signOut && b.fn === 'qcCall' ? { ok: false, error: 'QC sign in: enter the PIN on this tablet again.' } : p0(b); }; Object.defineProperty(g, 'reports', { get: () => g.pc('qcList').reports }); }
  let wifi = true, refuse = null; const bodies = [];
  await new Promise(r => srv.listen(8481, r)); const b = await chromium.launch();
  try {
    const c = await b.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true, serviceWorkers: 'block' });
    await c.route('https://script.google.com/**', async r => { if (!wifi) return r.abort(); const q = JSON.parse(r.request().postData()); bodies.push(q); const no = refuse && refuse(q); await r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(no ? { ok: false, error: no } : g.post(q)) }); });
    for (const u of ['https://fonts.googleapis.com/**', 'https://api.github.com/**']) await c.route(u, r => r.abort());
    const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); const url = 'http://localhost:8481/', txt = () => p.innerText('body');
    await p.goto(url + 'qc.html'); await p.waitForSelector('a.btn.primary'); ok(/Set up this tablet first/.test(await txt()), 'not set up: points to the setup, no link to type');
    await p.evaluate(() => { localStorage.setItem('pwc_api', 'https://script.google.com/macros/s/TEST/exec'); localStorage.setItem('pwc_me', 'Ann'); });
    await p.reload(); await p.waitForSelector('#kw'); await p.fill('#kw', '1111'); await p.click('#kwGo'); await p.waitForFunction(() => document.querySelector('#kwErr').textContent); ok(/Wrong PIN/.test(await txt()), 'wrong PIN says so');
    await p.fill('#kw', '4321'); await p.click('#kwGo'); await p.waitForSelector('[data-job]'); ok((await p.$$('[data-job]')).length === 2 && /1 other folder/.test(await txt()), 'right PIN opens QC with the real jobs only');
    await p.click('#allJobs'); await p.waitForFunction(() => document.querySelectorAll('[data-job]').length === 3); ok(true, 'Show all folders brings the rest');
    await p.reload(); await p.waitForSelector('[data-job]'); ok(!(await p.$('#kw')), 'PIN is asked once per tablet');
    ok(bodies.filter(q => q.fn === 'qcCall').every(q => !q.pin), 'the PIN is not sent or kept after that');
    const kv = await p.evaluate(() => Promise.all(['key', 'dev'].map(k => Store.get(k)))); ok(!/4321/.test(JSON.stringify(kv) + await p.evaluate(() => JSON.stringify(localStorage))), 'the PIN is not stored on the tablet');

    // a whole report through the screens
    const jpg = Buffer.from((await p.evaluate(() => { const k = document.createElement('canvas'); k.width = 400; k.height = 300; const x = k.getContext('2d'); x.fillStyle = '#c9a070'; x.fillRect(0, 0, 400, 300); x.fillStyle = '#222'; for (let i = 0; i < 300; i += 20) x.fillRect(i, i, 60, 8); return k.toDataURL('image/jpeg'); })).split(',')[1], 'base64');
    const report = async job => {
      await p.click(`[data-job="${job}"]`); await p.click('#newPal'); await p.waitForSelector('#app h1');
      await p.evaluate(() => { const d = draft(), pl = d.pallets.slice(-1)[0]; job().cabinets.slice(0, 2).forEach(it => { pl.keys.push(it.id); d.items.push({ kind: 'cab', key: it.id, num: it.num, name: it.name, room: it.room, load: 1, pallet: pl.pallet, photos: [], labelPhoto: [], comment: '', pass: true }); }); ST.pallet = pl.pallet; go('pallet'); });
      await p.setInputFiles('.photos input[multiple]', { name: 'a.jpg', mimeType: 'image/jpeg', buffer: jpg }); await p.waitForSelector('.ph img'); await p.click('[data-seg="lbl"] button:nth-child(1)'); await p.click('[data-back]'); await p.click('#goSign'); await p.waitForSelector('#sig');
      await p.click('[data-seg="tr0"] button:nth-child(1)'); if (await p.$('[data-seg="cl0"]')) { await p.click('#sr0'); await p.click('[data-seg="cl0"] button:nth-child(2)'); await p.fill('#qcl0', '3'); await p.click('[data-seg="tk0"] [data-v="No"]'); await p.click('[data-seg="pr0"] button:nth-child(2)'); await p.click('[data-seg="us0"] button:nth-child(2)'); await p.fill('#qus0', '4'); } await p.check('#ack');
      const s = await p.locator('#sig').boundingBox(); await p.locator('#sig').scrollIntoViewIfNeeded(); const s2 = await p.locator('#sig').boundingBox() || s; await p.mouse.move(s2.x + 30, s2.y + 40); await p.mouse.down(); await p.mouse.move(s2.x + 150, s2.y + 80, { steps: 4 }); await p.mouse.up(); await p.fill('#by', 'zz'); };
    await report('Sample - School'); await p.click('#send'); await p.waitForFunction(() => /Both PDFs went to the office/.test(document.body.innerText), null, { timeout: 20000 });
    ok(g.reports.length === 1 && g.reports[0].by === 'ZZ', 'report sent: picture, both PDFs and the report reached the office'); ok(g.calls.filter(x => x === 'photo').length === 3, 'one picture and two PDFs went up', g.calls); { const up = bodies.map(q => /data:(application\/pdf|image)/.exec(JSON.stringify(q.args || ''))).filter(Boolean).map(m => m[1]); ok(up.join() === 'application/pdf,application/pdf,image', 'both PDFs go up before the pictures', up); }
    await p.click('#sentDone'); await p.waitForSelector('[data-job]');

    // no Wi-Fi: typing on the sign screen is not wiped by the timer
    await report('Sample - School'); wifi = false; await p.evaluate(async () => { ST.outbox.push({ id: 'r_waiting001', job: 'Maple - Gym', by: 'YY', t: Date.now(), items: [], pallets: [], loadQ: [], hw: null }); await flushOutbox(); });
    ok((await p.inputValue('#by')) === 'zz' && /1 waiting/.test(await p.innerText('#netTag')), 'the background try does not clear initials on the Sign screen');
    ok((await p.evaluate(() => ST.pallet)) === 'P-02', 'next pallet number follows the sent report');
    await p.click('#send'); await p.waitForFunction(() => /waiting to send/.test((document.querySelector('.toast') || {}).textContent || '') && document.querySelector('#sentDone'), null, { timeout: 20000 }); ok(/No connection/.test(await p.innerText('.toast')) && g.reports.length === 1, 'no Wi-Fi: saved, and it says no connection');
    wifi = true; refuse = q => q.fn === 'qcCall' && q.args[1] === 'submit' && q.args[2].report.job === 'Maple - Gym' ? 'The sheet is full' : '';
    await p.evaluate(() => flushOutbox('tap')); ok(g.reports.length === 2 && (await p.evaluate(() => ST.outbox.length)) === 1, 'one refused report does not hold back the next one');
    await p.click('#sentDone'); ok(/Maple - Gym: the office answered "The sheet is full"/.test(await txt()) && !/No Wi-Fi/.test(await txt()), 'the real reason is shown, not "No Wi-Fi"'); await p.screenshot({ path: path.join(process.env.OUT || require('os').tmpdir(), 'qcsend-refused.png') });
    ok((await p.evaluate(() => ST.outbox[0].nextT > Date.now())), 'a refused report is tried again later, not every 15 seconds');
    refuse = null;
    // Shop screens send what is waiting, and a report somebody started stays
    await p.evaluate(async () => { ST.outbox[0].nextT = 0; ST.job = 'Maple - Gym'; draftPallet('P-07', 1).label = true; await saveNow(); });
    await p.goto(url + 'index.html'); await p.waitForFunction(() => /QC: 1 report sent/.test(document.body.innerText), null, { timeout: 20000 }); ok(g.reports.length === 3 && !(await p.$('iframe')), 'the Shop screen sends the waiting report by itself');
    await p.goto(url + 'qc.html'); await p.waitForSelector('[data-job]'); ok(await p.evaluate(() => ST.outbox.length === 0 && ST.drafts['Maple - Gym'].pallets[0].pallet === 'P-07'), 'nothing waits any more and the started report is still there');
    // signed out by a PIN change: report kept, goes out after the PIN
    g.signOut = true; await p.evaluate(async () => { ST.outbox.push({ id: 'r_waiting002', job: 'Maple - Gym', by: 'YY', t: Date.now(), items: [], pallets: [], loadQ: [], hw: null }); await flushOutbox('tap'); });
    ok(/needs the PIN again/.test(await txt()) && (await p.evaluate(() => ST.outbox.length)) === 1, 'after a PIN change the report is kept and the tablet asks for the PIN');
    g.signOut = false; await p.click('#pinNow'); await p.fill('#kw', '4321'); await p.click('#kwGo'); await p.waitForFunction(() => ST.outbox.length === 0 && ST.screen === 'jobs'); ok(g.reports.length === 4, 'PIN entered: the report goes out');
    ok(!errs.length, 'no page errors', errs);
  } catch (e) { fail++; console.log('FAIL (crash)', e.message); }
  await b.close(); srv.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
