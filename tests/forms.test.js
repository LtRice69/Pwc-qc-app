// Every form keeps what was typed, mistakes can be undone, and nothing half filled is sent. Made-up names and PIN only.
// Run: node tests/forms.test.js   (serves www/ itself on port 8482)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { mock } = require('./mock-api.js');
const ROOT = path.join(__dirname, '..', 'www'), OUT = path.join(__dirname, 'out'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0].replace(/\/$/, '/index.html')); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'text/plain' }); r.end(b); } }); });
let pass = 0, fail = 0; const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? 'ok   ' : 'FAIL ') + m + (c || x === undefined ? '' : ' ' + JSON.stringify(x))); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function qc(b, size) {
  const c = await b.newContext({ viewport: size, serviceWorkers: 'block' }), p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); const W = size.width + ' QC: ';
  await p.route('**/qc.html', async r => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(ROOT, 'qc.html'), 'utf8').replace('window.PWC_QC_CONFIG={mode:"app"}', 'window.PWC_QC_CONFIG={mode:"demo"}') }));
  await p.route('https://fonts.googleapis.com/**', r => r.abort());
  const txt = () => p.innerText('#app'), shot = n => p.screenshot({ path: `${OUT}/forms-${size.width}-${n}.png`, fullPage: true }), fits = async n => ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), W + n + ' fits the width');
  await p.goto('http://localhost:8482/qc.html'); await p.click('[data-job="Hargrave - Lemont Fire Station #4"]'); await p.waitForSelector('#newPal'); await p.evaluate(() => { const c = job().cabinets[1]; c.qty = 2; });
  await p.click('#goHw'); await p.waitForSelector('.hwrow'); await fits('Hardware'); await shot('hw'); await p.click('#app [data-back]');
  ok(await p.evaluate(() => !hasDraft(ST.job) && !draft().hw), W + 'looking at the hardware list does not count as a hardware check');
  await p.click('#newPal'); await p.click('[data-all] >> nth=0'); await fits('Pick'); await shot('pick'); ok(await p.evaluate(() => ST.sel.size === 5), W + 'Tick whole room ticks the room');
  await p.click('#addHand'); await p.fill('#ahN', 'b1'); await p.fill('#ahR', 'Kitchen'); await p.locator('.sheet').click({ position: { x: 3, y: 3 } }); ok(await p.isVisible('#ahN'), W + 'a tap outside does not throw away typing');
  await p.click('#ahGo'); ok(await p.evaluate(() => !(ST.manual[ST.job] || []).length), W + 'an item already on the list is not added twice');
  await p.click('#ppGo'); await p.waitForSelector('[data-qc]'); ok(await p.evaluate(() => itemState(job().cabinets[1], liveStatus(job())).done), W + 'a line with Qty 2 is done when it passed, like on the printed list');
  await p.click('[data-qc="c:B1@kitchen"]'); await p.click('[data-seg="pass"] [data-v="No"]'); await p.click('[data-why="Chip"]'); await p.click('[data-why="Scratch"]'); ok(await p.inputValue('#cmt') === 'Chip, Scratch', W + 'reasons fill the comment'); await fits('Item'); await shot('item');
  await p.click('#app [data-back]'); ok(await p.isVisible('#lfSave'), W + 'leaving a changed item asks to save'); await p.keyboard.press('Tab'); await p.evaluate(() => history.back()); await p.waitForFunction(() => !document.querySelector('.sheet')); ok(await p.inputValue('#cmt') === 'Chip, Scratch', W + "the tablet's back key closes the question, not the form");
  await p.click('#app [data-back]'); await p.click('#lfSave'); await p.waitForSelector('#addTo'); ok(await p.evaluate(() => draft().items.find(i => i.num === 'B1').comment === 'Chip, Scratch'), W + 'Save keeps it');
  await p.click('[data-qc="c:B3@kitchen"]'); await p.click('#takeOff'); await p.click('#askYes'); await p.waitForSelector('#addTo'); ok(await p.evaluate(() => !draft().items.some(i => i.num === 'B3') && !draft().pallets[0].keys.some(k => /B3/.test(k))), W + 'an item ticked by mistake comes off the pallet');
  await p.click('[data-qc="c:W1@kitchen"]'); await p.click('#newPalI'); await p.click('#save'); await p.waitForSelector('#delPal'); ok(await p.evaluate(() => draft().pallets.map(x => x.keys.filter(k => /W1/.test(k)).length).join() === '0,1'), W + 'an item moved to another pallet is on one pallet only');
  await p.click('#delPal'); await p.click('#askYes'); await p.waitForSelector('#newPal'); ok(await p.evaluate(() => draft().pallets.length === 1 && !draft().items.some(i => i.num === 'W1')), W + 'a pallet started by mistake can be deleted');
  await fits('Job'); await shot('job'); await p.evaluate(() => { ST.load = 1; }); await p.click('#goHw'); await p.click('[data-seg="hw0"] [data-v="Yes"]'); await p.click('#done'); ok((await p.$$('.hwrow.miss')).length === 11, W + 'hardware lines not answered are outlined'); await p.click('#app [data-back]');
  await p.click('#goSign'); await p.fill('#by', 'zz'); await p.click('#send'); const need = await p.$$eval('[data-need]', x => x.map(y => y.textContent)); ok(need.length === 8 && /pallet photo/.test(need[0]) && /11 items not answered/.test(need[2]), W + 'Send lists everything still missing', need); await fits('Sign'); await shot('sign');
  await p.click('[data-seg="cl0"] [data-v="Yes"]'); ok(await p.inputValue('#by') === 'zz' && (await p.$$('[data-need]')).length === 7, W + 'answering a question keeps the initials and shortens the list');
  await p.click('[data-need="2"]'); await p.click('#hwRest'); ok(await p.evaluate(() => draft().hw.items.every(x => x.val)), W + 'the rest of the hardware is marked N/A in one tap'); await p.click('#done');
  await p.evaluate(() => { ST.pallet = 'P-01'; go('pallet'); }); await p.setInputFiles('.photos input[multiple]', { name: 'a.png', mimeType: 'image/png', buffer: PNG }); await p.waitForSelector('[data-phdel]'); await p.click('[data-phdel]'); await p.click('#phRm >> visible=true').catch(() => {}); ok(await p.evaluate(() => draft().pallets[0].photos.length === 0), W + 'removing a photo shows it first'); await fits('Pallet'); await shot('pallet');
  await p.evaluate(() => saveNow()); await p.reload(); await p.waitForSelector('[data-job]'); ok(/report started/.test(await txt()), W + 'a started report is there after a restart'); await shot('jobs');
  await p.click('[data-job="Hargrave - Lemont Fire Station #4"]'); await p.click('#trash'); await p.click('#askYes'); ok(await p.evaluate(() => !hasDraft(ST.job)), W + 'a started report can be thrown away');
  ok(!errs.length, W + 'no page errors', errs); await c.close();
}
async function full(b) {   /* a tablet without space must not hang or keep quiet */
  const c = await b.newContext({ serviceWorkers: 'block' }), p = await c.newPage(); await p.route('**/qc.html', async r => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(ROOT, 'qc.html'), 'utf8').replace('mode:"app"', 'mode:"demo"') })); await p.route('https://fonts.googleapis.com/**', r => r.abort());
  await p.goto('http://localhost:8482/qc.html'); await p.waitForSelector('[data-job]');
  const done = await p.evaluate(async () => { const o = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...a) { const r = o.apply(this, a); this.transaction.abort(); return r; }; const r = await Promise.race([saveNow().then(() => 'done'), new Promise(x => setTimeout(() => x('hangs'), 3000))]); render(); return r; });
  ok(done === 'done' && /could not save/.test(await p.innerText('#app')), 'storage full: the app says so and goes on', done); await c.close();
}
async function shop(b, size) {
  const c = await b.newContext({ viewport: size, serviceWorkers: 'block' }), p = await c.newPage(), errs = [], W = size.width + ' Shop: '; p.on('pageerror', e => errs.push(e.message));
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10), M = mock(today); let net = true, refuse = null;
  await p.route('https://script.google.com/**', async r => { if (!net) return r.abort(); const q = JSON.parse(r.request().postData()); let o; try { if (refuse === q.fn) throw new Error('Try again, the sheet is busy.'); o = { ok: true, data: M.handle(q) }; } catch (e) { o = { ok: false, error: e.message }; } await r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) }); });
  await p.goto('http://localhost:8482/index.html'); await p.waitForSelector('#sUrl'); await p.locator('#sheet').click({ position: { x: 3, y: 3 } }); ok(await p.isVisible('#bSetup'), W + 'not set up: the first screen offers the setup');
  await p.evaluate(() => { localStorage.setItem('pwc_api', 'https://script.google.com/macros/s/TEST/exec'); localStorage.setItem('pwc_me', 'Alex'); }); await p.reload(); await p.waitForSelector('[data-open]');
  const pin = async () => { for (const k of ['4', '3', '2', '1', 'OK']) await p.click(`[data-k="${k}"]`); };
  await p.click('[data-open="t2"]'); await p.fill('#eN', 'Use the long rails'); await p.locator('#sheet').click({ position: { x: 3, y: 3 } }); ok(await p.isVisible('#eN'), W + 'a tap outside does not throw away typing');
  await p.click('#eSave'); await p.waitForSelector('.pinpad'); await p.click('#bX'); ok(await p.inputValue('#eN') === 'Use the long rails', W + 'cancelling the PIN gives the form back as typed');
  await p.click('#eSave'); await pin(); await p.waitForFunction(() => document.querySelector('#sheet').hidden); await p.waitForTimeout(300); ok(M.items.find(i => i.id === 't2').note === 'Use the long rails', W + 'the PIN saves it');
  refuse = 'addManual'; await p.click('[data-tab="deliv"]'); await p.click('#bAddDl'); await p.fill('#vJ', 'Sample Gym'); await p.fill('#vA', '5 Elm St'); await p.check('#vP'); await p.screenshot({ path: `${OUT}/forms-${size.width}-deliv.png` }); await p.click('#vGo'); await p.waitForFunction(() => /busy/.test((document.querySelector('#ve') || {}).textContent));
  ok(await p.inputValue('#vJ') === 'Sample Gym' && await p.inputValue('#vA') === '5 Elm St' && await p.isChecked('#vP'), W + 'a refused delivery comes back filled in, with the reason'); refuse = null; await p.click('#vGo'); await p.waitForFunction(() => document.querySelector('#sheet').hidden); await p.waitForTimeout(300); ok(M.dl.some(d => d.odoo === 'Sample Gym'), W + 'the second try saves it');
  refuse = 'saveAssignment'; await p.click('[data-tab="sched"]'); await p.click('[data-add=""]'); await p.selectOption('#aJ', 'J1'); await p.fill('#aT', 'Sand doors'); await p.click('#ahp'); await p.click('#aGo'); await p.waitForFunction(() => /busy/.test((document.querySelector('#ae') || {}).textContent)); ok(await p.inputValue('#aT') === 'Sand doors' && await p.innerText('#ahv') === '4.5', W + 'a refused task comes back with its hours'); await p.click('#ahp'); refuse = null; await p.click('#aGo'); await p.waitForTimeout(400); ok(M.items.some(i => i.task === 'Sand doors' && i.hrs === 5), W + 'the hours go on from there');
  net = false; await p.click('[data-note]'); await p.fill('#nT', 'Truck at 7'); await p.click('#nGo'); await p.waitForFunction(() => JSON.parse(localStorage.getItem('pwc_outbox') || '[]').length); ok(!/4321/.test(await p.evaluate(() => JSON.stringify(localStorage))), W + 'a change saved offline does not keep the PIN');
  await p.evaluate(() => sessionStorage.clear()); net = true; await p.reload(); await p.waitForSelector('#bPinW'); ok(!M.notes[today], W + 'after a restart it waits for the PIN and says so'); await p.screenshot({ path: `${OUT}/forms-${size.width}-pinwait.png` });
  ok(!/J1/.test(await p.innerText('#view')), W + 'deliveries are named, not numbered'); await p.click('#bPinW'); await pin(); await p.waitForFunction(() => JSON.parse(localStorage.getItem('pwc_outbox')).length === 0); ok(M.notes[today] === 'Truck at 7', W + 'PIN entered: the change is sent');
  for (const t of ['today', 'sched', 'deliv', 'pwc']) { await p.click(`[data-tab="${t}"]`); await p.waitForTimeout(120); if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) ok(false, W + t + ' fits the width'); await p.screenshot({ path: `${OUT}/forms-${size.width}-${t}.png` }); }
  ok(!errs.length, W + 'no page errors', errs); await c.close();
}
(async () => {
  await new Promise(r => srv.listen(8482, r)); const b = await chromium.launch(), sz = [{ width: 1280, height: 800 }, { width: 390, height: 844 }];
  const go = (f, ...a) => f(b, ...a).catch(e => ok(false, f.name + ' stopped: ' + String(e.message).slice(0, 300) + (e.stack.match(/forms\.test\.js:\d+:\d+/) || [''])[0]));
  try { await Promise.all([go(full), ...sz.map(s => go(qc, s)), ...sz.map(s => go(shop, s))]); } finally { await b.close(); srv.close(); }
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
