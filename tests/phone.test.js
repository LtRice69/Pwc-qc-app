// Phone-size browser test of the shop app against a fake schedule.
// Run: node tests/phone.test.js   (serves www/ itself on port 8475)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { mock } = require('./mock-api');
const ROOT = path.join(__dirname, '..', 'www'), OUT = path.join(__dirname, '..', 'shots');
const API = 'https://script.google.com/macros/s/**';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'text/plain' }); r.end(b); } }); });
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS', m); } else { fail++; console.log('FAIL', m); } }
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

(async () => {
  await new Promise(r => srv.listen(8475, r));
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();
  for (const dev of [{ n: 'iphone', w: 390, h: 844 }, { n: 'android', w: 360, h: 780 }]) {
    const today = iso(new Date()), M = mock(today);
    let offline = false;
    const ctx = await b.newContext({ viewport: { width: dev.w, height: dev.h }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    const p = await ctx.newPage(), errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !/favicon|404|ERR_INTERNET_DISCONNECTED|ERR_FAILED/.test(m.text())) errs.push(m.text()); });
    await p.route(API, async rt => {
      if (offline) return rt.abort('internetdisconnected');
      let body; try { body = JSON.parse(rt.request().postData()); } catch (e) { return rt.fulfill({ status: 400, body: 'bad' }); }
      let res; try { res = { ok: true, data: M.handle(body) }; } catch (e) { res = { ok: false, error: e.message }; }
      rt.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) });
    });
    await p.route('https://api.github.com/**', rt => rt.abort());
    const T = dev.n + ': ';
    const LINK = 'https://script.google.com/macros/s/TEST/exec';
    if (dev.n === 'android') { await ctx.addInitScript(l => localStorage.setItem('pwc_api', l), LINK); M.noSync = true; }
    await p.goto('http://localhost:8475/index.html');
    if (dev.n === 'iphone') {
      await p.waitForSelector('#sUrl');
      ok(M.calls.length === 0, T + 'no schedule calls before the link is set');
      await p.fill('#sUrl', 'https://example.com/x');
      await p.click('#sGo');
      ok((await p.textContent('#se')).includes('whole link'), T + 'wrong link is refused');
      await p.fill('#sUrl', LINK);
      await p.screenshot({ path: `${OUT}/${dev.n}-0-setup.png` });
      await p.click('#sGo');
    }
    await p.waitForSelector('[data-w]');
    ok(await p.isVisible('text=Who are you?'), T + 'asks who you are on first open');
    await p.click('[data-w="Alex"]');
    await p.waitForSelector('.now');
    ok((await p.textContent('.now .t')).includes('Assemble base cabinets'), T + 'NOW card shows the active task');
    ok((await p.textContent('#top h1')).includes('Alex'), T + 'greets the person');
    const over = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    ok(!over, T + 'no sideways scrolling on Today');
    await p.screenshot({ path: `${OUT}/${dev.n}-1-today.png` });

    // Done with hours stepper + undo
    await p.click('.now [data-done]');
    await p.click('#hp'); await p.click('#hp');
    ok((await p.textContent('#hv')) === '7', T + 'hours start at planned (6) and step by 0.5');
    await p.screenshot({ path: `${OUT}/${dev.n}-2-done-sheet.png` });
    await p.click('#bOk');
    await p.waitForSelector('#toast.show');
    let last = M.calls[M.calls.length - 1];
    ok(last.fn === 'setStatus' && last.args[0] === 't1' && last.args[1] === 'Done' && last.args[2] === 7, T + 'Done sends setStatus with hours');
    ok(await p.isVisible('.now >> text=Edgeband panels'), T + 'next task moves up to NOW');
    await p.click('#toast button');
    await p.waitForTimeout(300);
    last = M.calls[M.calls.length - 1];
    ok(last.fn === 'setStatus' && last.args[1] === 'Active', T + 'Undo puts the old status back');
    await p.waitForSelector('.now >> text=Assemble base cabinets');

    // Hold needs Lead PIN
    await p.click('.now [data-hold]');
    await p.waitForSelector('text=Lead PIN');
    for (const k of '1111') await p.click(`[data-k="${k}"]`);
    await p.click('[data-k="OK"]');
    await p.waitForFunction(() => /not a Lead PIN/.test(document.querySelector('#pe').textContent));
    ok(true, T + 'wrong PIN is refused');
    for (const k of '4321') await p.click(`[data-k="${k}"]`);
    await p.click('[data-k="OK"]');
    await p.waitForSelector('[data-h="H-Matl"]');
    await p.screenshot({ path: `${OUT}/${dev.n}-3-hold.png` });
    await p.click('[data-h="H-Matl"]');
    await p.waitForTimeout(300);
    last = M.calls[M.calls.length - 1];
    ok(last.fn === 'setStatus' && last.args[1] === 'H-Matl' && last.pin === '4321', T + 'Hold: Material sent with the Lead PIN');
    ok(await p.isVisible('.now >> text=Hold: Material'), T + 'NOW card shows the hold');

    // Schedule week / month / day + lead move
    await p.click('#tabs [data-tab="sched"]');
    await p.waitForSelector('.task');
    ok(await p.isVisible('text=SAM'), T + 'Day view lists people');
    await p.click('[data-m="week"]');
    await p.waitForSelector('.wk .blk');
    ok(await p.isVisible('.wk >> text=Install hardware'), T + 'Week view shows tomorrow');
    await p.screenshot({ path: `${OUT}/${dev.n}-4-week.png` });
    await p.click('.wk [data-open="t4"]');
    await p.selectOption('#eW', 'Jordan');
    await p.click('#eSave');
    await p.waitForTimeout(400);
    ok(M.calls.some(c => c.fn === 'moveAssignment' && c.args[0] === 't4' && c.args[2] === 'Jordan'), T + 'Lead move sends moveAssignment');
    // Lead: add task, reorder, delete, day off, day note (still signed in with the Lead PIN)
    await p.click('[data-m="day"]');
    await p.waitForSelector('[data-add=""]');
    await p.click('[data-add="Alex"]');
    await p.selectOption('#aJ', 'J2');
    await p.fill('#aT', 'Sand doors');
    await p.click('#ahp');
    await p.screenshot({ path: `${OUT}/${dev.n}-4b-add-task.png` });
    await p.click('#aGo');
    await p.waitForSelector('text=Sand doors');
    await p.waitForTimeout(500);
    const added = M.items.find(i => i.task === 'Sand doors');
    ok(added && added.worker === 'Alex' && added.hrs === 4.5 && added.job === 'J2', T + 'Add task saves person, job, task and hours');
    await p.click(`[data-up="${added.id}"]`);
    await p.waitForTimeout(400);
    let rc = M.calls.filter(c => c.fn === 'reorder').pop();
    ok(rc && rc.args[0].indexOf(added.id) < rc.args[0].length - 1, T + 'Move up sends the new order');
    await p.click(`[data-open="${added.id}"]`);
    await p.click('#eDel');
    await p.click('#dGo');
    await p.waitForTimeout(400);
    ok(!M.items.some(i => i.task === 'Sand doors'), T + 'Delete task removes it');
    await p.click('[data-off="Jordan"]');
    await p.click('[data-why="Sick"]');
    await p.waitForSelector('.card.empty >> text=Sick');
    ok(M.off.some(o => o.worker === 'Jordan' && o.reason === 'Sick'), T + 'Day off saves the reason');
    await p.click(`[data-note="${today}"] >> nth=0`);
    await p.fill('#nT', 'Truck leaves at 7');
    await p.click('#nGo');
    await p.waitForSelector('.banner >> text=Truck leaves at 7');
    ok(M.notes[today] === 'Truck leaves at 7', T + 'Day note saved and shown');
    await p.click('[data-m="month"]');
    await p.waitForSelector('.mon button');
    await p.screenshot({ path: `${OUT}/${dev.n}-5-month.png` });
    await p.click(`[data-goday="${today}"]`);
    await p.waitForSelector('[data-m="day"][aria-pressed="true"]');
    ok(true, T + 'Month day tap opens that day');

    // Deliveries
    await p.click('#tabs [data-tab="deliv"]');
    await p.waitForSelector('.dlv');
    ok(await p.getAttribute('.dlv a[href^="tel:"]', 'href') === 'tel:555-555-0100'.replace(/-/g, ''), T + 'Call button dials the site');
    ok((await p.getAttribute('.dlv a[href*="maps"]', 'href')).includes('Main'), T + 'Map button opens the address');
    ok((await p.getAttribute('.dlv a[href$="cl.pdf"]', 'href')) === 'https://example.com/cl.pdf', T + 'List button opens the checklist PDF');
    await p.screenshot({ path: `${OUT}/${dev.n}-6-deliveries.png` });
    await p.click('[data-ship="0"]');
    await p.click('#bOk');
    await p.waitForSelector('.dlv.shipped');
    ok(M.calls.some(c => c.fn === 'setStatus' && c.args[0] === 'dv1' && c.args[1] === 'Done'), T + 'Delivered ticks the driver card Done');

    // Add a delivery with a driver, then remove it
    await p.click('#bAddDl');
    await p.fill('#vJ', 'Sample Gym');
    await p.fill('#vA', '200 Oak Ave, Anytown');
    await p.fill('#vF', '555-555-0199');
    await p.selectOption('#vR', 'Casey');
    await p.screenshot({ path: `${OUT}/${dev.n}-6b-add-delivery.png` });
    await p.click('#vGo');
    await p.waitForSelector('.dlv >> text=Sample Gym');
    await p.waitForTimeout(500);
    const nd = M.dl.find(d => d.odoo === 'Sample Gym');
    ok(nd && nd.driver && nd.driver.name === 'Casey' && nd.driver.time === '7:30 AM' && nd.address === '200 Oak Ave, Anytown' && nd.phone === '555-555-0199', T + 'Add delivery saves date, time, address, phone and driver');
    await p.click('.dlv:has-text("Sample Gym") [data-rmdl]');
    await p.click('#rGo');
    await p.waitForTimeout(500);
    ok(!M.dl.some(d => d.odoo === 'Sample Gym'), T + 'Remove delivery deletes it');

    // QC / Loaded bars from the PC, Delivered locked until loaded
    const sch = p.locator('.dlv:has-text("Sample School")');
    ok((await sch.textContent()).includes('1/3') && await sch.locator('[data-ship]').isDisabled(), T + 'Delivered locked until the truck is loaded (1/3)');
    // one schedule call per refresh
    const n0 = M.calls.length; await p.evaluate(() => window.dispatchEvent(new Event('online'))); await p.waitForTimeout(600);
    const fresh = M.calls.slice(n0).map(c => c.fn);
    if (M.noSync) ok(fresh.join(',') === 'getRange,getDeliveries', T + 'works with the older schedule too (' + fresh.join(',') + ')'); else ok(fresh.length === 1 && fresh[0] === 'phoneSync', T + 'refresh is one schedule call (' + fresh.join(',') + ')');

    // Offline: change saved, sent later
    offline = true;
    await p.click('#tabs [data-tab="today"]');
    await p.click('.task [data-done="t2"]').catch(() => {});
    if (await p.isVisible('#bOk')) await p.click('#bOk');
    await p.waitForSelector('.net.off');
    ok((await p.textContent('.net')).includes('1 to send'), T + 'offline change is kept to send later');
    await p.screenshot({ path: `${OUT}/${dev.n}-7-offline.png` });
    offline = false;
    await p.evaluate(() => window.dispatchEvent(new Event('online')));
    await p.waitForSelector('.net.on');
    ok(M.items.find(i => i.id === 't2').status === 'Done', T + 'saved change sent when back online');

    // PWC -> QC page
    await p.click('#tabs [data-tab="pwc"]');
    await p.screenshot({ path: `${OUT}/${dev.n}-8-pwc.png` });
    await p.click('[data-qc] >> nth=0');
    await p.waitForURL(/qc\.html/);
    await p.waitForSelector('#toShop');
    ok(true, T + 'QC opens the QC form');
    await p.screenshot({ path: `${OUT}/${dev.n}-9-qc.png` });
    await p.click('#toShop');
    await p.waitForSelector('.tile');
    ok(/#pwc/.test(p.url()), T + '‹ Shop goes back to the PWC tab');
    ok(errs.length === 0, T + 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
