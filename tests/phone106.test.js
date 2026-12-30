// 1.0.6 features: delivery details (contact, Pick up at), Lead edit of a typed-in delivery,
// route planner (Shop Schedule v35 routePlan, and the message when the schedule is older), drafting board (Drafter PIN).
// Run: node tests/phone106.test.js   (serves www/ itself on port 8476). Fake names and PINs only.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { mock } = require('./mock-api');
const ROOT = path.join(__dirname, '..', 'www'), OUT = path.join(__dirname, '..', 'shots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'text/plain' }); r.end(b); } }); });
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS', m); } else { fail++; console.log('FAIL', m); } }
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
async function pin(p, digits) { for (const k of digits) await p.click(`#sheet [data-k="${k}"]`); await p.click('#sheet [data-k="OK"]'); }

(async () => {
  await new Promise(r => srv.listen(8476, r));
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();
  const today = iso(new Date()), M = mock(today);
  const tomorrow = iso(new Date(Date.now() + 864e5));
  M.dl[0].contact = 'Sam Sample';
  M.dl.push({ odoo: 'Sample Shop Pick', type: 'Pick up', date: today, time: '10:00 AM', job: '', manual: true, id: 'm9', site: 'Sample Supply', address: '9 Supply Ln, Anytown', contact: 'Vic Sample', phone: '555-555-0199', note: '', files: 0, fl: [], shipped: '' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.route('https://script.google.com/macros/s/**', async rt => {
    let body; try { body = JSON.parse(rt.request().postData()); } catch (e) { return rt.fulfill({ status: 400, body: 'bad' }); }
    let res; try { res = { ok: true, data: M.handle(body) }; } catch (e) { res = { ok: false, error: e.message }; }
    rt.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) });
  });
  await p.route('https://api.github.com/**', rt => rt.abort());
  await ctx.addInitScript(() => { localStorage.setItem('pwc_api', 'https://script.google.com/macros/s/TEST/exec'); localStorage.setItem('pwc_me', 'Alex'); });
  await p.goto('http://localhost:8476/index.html#deliv');
  await p.waitForSelector('.dlv');
  const txt = await p.textContent('#view');
  ok(/Contact:\s*Sam Sample · 555-555-0100/.test(txt), 'delivery card shows contact name and phone');
  ok(/Ship to:\s*Sample Library, 100 Main St/.test(txt), 'delivery card says Ship to');
  ok(/Pick up at:\s*Sample Supply, 9 Supply Ln/.test(txt), 'pick up card says Pick up at');
  await p.screenshot({ path: `${OUT}/106-1-deliveries.png`, fullPage: true });

  // Lead edit of the typed-in pick up
  await p.click('[data-eddl]');
  await p.waitForSelector('#sheet h2'); await pin(p, '4321');
  await p.waitForSelector('#eGo');
  ok((await p.textContent('#eSl')) === 'PICK UP AT', 'edit sheet: pick up shows PICK UP AT');
  await p.fill('#eC', 'Vic Sample Jr'); await p.fill('#eD', tomorrow); await p.selectOption('#eT', '11:00 AM');
  await p.screenshot({ path: `${OUT}/106-2-edit.png` });
  await p.click('#eGo'); await p.waitForTimeout(600);
  const m9 = M.dl.find(x => x.id === 'm9');
  ok(m9.contact === 'Vic Sample Jr' && m9.date === tomorrow && m9.time === '11:00 AM' && m9.type === 'Pick up', 'updateManual saved contact, date, time, still a pick up');

  // route planner
  await p.waitForSelector('[data-route]');
  await p.click(`[data-route="${today}"]`);
  await p.waitForSelector('#rGo');
  await p.click('[data-rm="set"]'); await p.click('#rGo');
  await p.waitForSelector('.rt');
  const rt = await p.textContent('.rt');
  ok(/42 min · 25.5 mi/.test(rt) && /Back to the shop/.test(rt), 'route: total and the leg back to the shop');
  ok(M.lastRoute.mode === 'set' && M.lastRoute.stops[0].address === '100 Main St, Anytown', 'route: sends stops with addresses and the picked order');
  const href = await p.getAttribute('.rt a', 'href');
  ok(/google\.com\/maps\/dir\/\?api=1/.test(href) && /waypoints=/.test(href), 'route: Open in Google Maps link with waypoints');
  await p.screenshot({ path: `${OUT}/106-3-route.png` });
  await p.click('#bX');
  M.noRoute = true;
  await p.click(`[data-route="${today}"]`); await p.click('#rGo'); await p.waitForTimeout(400);
  ok(/needs the newest Shop Schedule \(v35\)/.test(await p.textContent('#re')), 'route: clear message when the schedule is older than v35');
  await p.click('#bX');

  // drafting board
  await p.click('#tabs [data-tab="pwc"]');
  await p.click('[data-go="draft"]');
  await p.waitForSelector('#bDrPin');
  ok(true, 'drafting board asks for the Drafter PIN with the Lead PIN on');
  await p.click('#bDrPin'); await p.waitForSelector('#sheet h2');
  ok((await p.textContent('#sheet h2')) === 'Drafter PIN', 'PIN sheet titled Drafter PIN');
  await pin(p, '4321'); await p.waitForTimeout(300);
  ok(/not the Drafter PIN/.test(await p.textContent('#pe')), 'Lead PIN is refused for drafting');
  await pin(p, '5678');
  await p.waitForSelector('.drc');
  const dt = await p.textContent('#view');
  ok(/ACTIVE/.test(dt) && /Sample GC - Sample Library/.test(dt) && /SENT FOR SUBMITTAL/.test(dt) && /Waiting on comments/.test(dt), 'board lists jobs by lane');
  await p.screenshot({ path: `${OUT}/106-4-drafting.png`, fullPage: true });
  await p.click('[data-dr="d1"]'); await p.waitForSelector('#dGo');
  await p.selectOption('#dS', 'Sent for Submittal'); await p.check('[data-dk="dwgs"]'); await p.fill('#dN', 'Sent Friday');
  await p.screenshot({ path: `${OUT}/106-5-drafting-edit.png` });
  await p.click('#dGo'); await p.waitForTimeout(600);
  const d1 = M.dr.find(x => x.id === 'd1');
  ok(d1.status === 'Sent for Submittal' && d1.dwgs === true && d1.note === 'Sent Friday', 'edit saved (status, shop dwgs tick, note)');
  await p.click('#bAddDr'); await p.waitForSelector('#dGo');
  await p.click('#dGo'); ok(/customer or project/.test(await p.textContent('#de')), 'add needs a customer or project');
  await p.fill('#dC', 'Sample Builder'); await p.fill('#dP', 'Sample Clinic'); await p.click('#dGo'); await p.waitForTimeout(600);
  ok(M.dr.some(x => x.project === 'Sample Clinic' && x.status === 'Internal Review'), 'new drafting job added');
  await p.click('[data-dr="d2"]'); await p.waitForSelector('#dDel'); await p.click('#dDel'); ok((await p.textContent('#dDel')) === 'Tap again to delete', 'delete asks twice');
  await p.click('#dDel'); await p.waitForTimeout(600); ok(!M.dr.some(x => x.id === 'd2'), 'deleted');
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await b.close(); srv.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
