// QC form: PDFs made at Send, the "Print and save" screen, print + save bridge, tablet sizes.
// Demo mode only (no server, no real names). Run: node tests/qcdocs.test.js
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'www'), OUT = path.join(__dirname, 'out'); fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'text/plain' }); r.end(b); } }); });
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'ok   ' : 'FAIL ') + m); };
const SIZES = [{ n: 'tab-portrait', w: 800, h: 1280 }, { n: 'tab-landscape', w: 1280, h: 800 }, { n: 'fire-landscape', w: 1024, h: 600 }, { n: 'phone', w: 390, h: 844 }];

// fills a draft the way the screens do: pallet P1 with 3 cabinets (one failed), a photo, then the Sign screen
function fill(jobIx) {
  const j = ST.jobs[jobIx]; ST.job = j.name; ST.load = 1;
  const c = document.createElement('canvas'); c.width = 320; c.height = 240; const x = c.getContext('2d'); x.fillStyle = '#bb9988'; x.fillRect(0, 0, 320, 240); x.fillStyle = '#333333'; x.fillRect(40, 60, 200, 120);
  const ph = () => ({ id: 'ph_' + Math.random().toString(36).slice(2), name: 'p.jpg', data: c.toDataURL('image/jpeg', 0.78) });
  const d = draft(), p = draftPallet('P1', 1);
  j.cabinets.concat(j.parts).slice(0, 3).forEach((it, i) => { p.keys.push(it.id); d.items.push({ kind: it.kind, key: it.id, num: it.num, name: it.name, room: it.room, load: 1, manual: false, recheck: false, pallet: 'P1', photos: i === 1 ? [ph()] : [], labelPhoto: [], comment: i === 1 ? 'Door scratched' : '', pass: i !== 1 }); });
  p.photos.push(ph()); p.label = false; p.truck = 'skip';
  { const g = document.createElement('canvas'); g.width = 200; g.height = 60; const k = g.getContext('2d'); k.fillStyle = '#fff'; k.fillRect(0, 0, 200, 60); k.beginPath(); k.moveTo(20, 40); k.lineTo(90, 15); k.lineTo(170, 45); k.stroke(); d.sig = g.toDataURL('image/png'); }
  d.ack = true; persist(); go('sign');
}

// the page ships in "app" mode (APK); these runs switch it to its built-in test mode
const demo = p => p.route('**/qc.html', async r => { const body = fs.readFileSync(path.join(ROOT, 'qc.html'), 'utf8').replace('window.PWC_QC_CONFIG={mode:"app"}', 'window.PWC_QC_CONFIG={mode:"demo"}'); await r.fulfill({ contentType: 'text/html', body }); });

// real app mode against a made-up QC script: the PDFs go up with the report, and a refused PDF never holds the report back
async function appMode(b, refusePdf) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } }); const p = await ctx.newPage(); const T = 'app mode' + (refusePdf ? ' (script refuses PDFs)' : '') + ': ';
  const got = { photos: [], report: null };
  const JOB = { name: 'Sample - Test Job', hasList: true, loads: 1, hwFrom: '', cabinets: [1, 2, 3].map(n => ({ id: 'c:B' + n + '@101', kind: 'cab', num: 'B' + n, name: 'Base ' + n, room: '101', load: 1, qty: 1 })), parts: [], hardware: [] };
  await p.route('https://script.google.com/macros/s/TESTQC/exec', async r => { const m = JSON.parse(r.request().postData()), q = m.fn === 'qcCall' ? Object.assign({ action: m.args[1] }, m.args[2]) : m; let out = {};
    if (m.fn === 'qcPair') out = { token: m.args[0] + '.' + 'x'.repeat(43) }; else if (q.action === 'jobs') out = { t: 1, jobs: [JOB], reports: {} };
    else if (q.action === 'photo') { if (refusePdf && /\.pdf$/.test(q.name)) out = { error: 'Only photos' }; else { got.photos.push({ name: q.name, head: q.data.slice(0, 28) }); out = { file: 'F_' + q.name }; } }
    else if (q.action === 'submit') got.report = q.report;
    await r.fulfill({ contentType: 'application/json', body: JSON.stringify(out.error ? { ok: false, error: out.error } : { ok: true, data: out }) }); });
  await p.addInitScript(() => localStorage.setItem('pwc_api', 'https://script.google.com/macros/s/TESTQC/exec'));
  await p.goto('http://localhost:8476/qc.html'); await p.fill('#kw', '4321'); await p.click('#kwGo'); await p.waitForSelector('[data-job]');
  await p.evaluate(fill, 0); await p.waitForSelector('#send');
  for (let i = 0; i < 40; i++) { const open = await p.evaluate(() => draft().loadQ.map((q, i) => (q.std.some(x => !x.val) ? 'st' + i + '_' + q.std.findIndex(x => !x.val) : !q.cleat ? 'cl' + i : !q.print ? 'pr' + i : !q.scribe ? 'us' + i : !q.toe ? 'tk' + i : '')).filter(Boolean)); if (!open.length) break; await p.click('[data-seg="' + open[0] + '"] button >> nth=0'); }
  await p.fill('#by', 'ZZ'); await p.click('#send'); await p.waitForSelector('#sentDone'); if (refusePdf) { await p.waitForFunction(() => ST.outbox.length && ST.outbox[0].err); ok(!got.report, T + 'a refused PDF is tried again before the report goes without it'); for (let i = 0; i < 2; i++) await p.evaluate(() => flushOutbox('tap')); } await p.waitForFunction(() => !ST.outbox.length, null, { timeout: 15000 });
  ok(!!got.report, T + 'the report reached the QC script');
  const pdfs = got.photos.filter(x => /\.pdf$/.test(x.name));
  if (refusePdf) { ok(pdfs.length === 0 && got.report.docs.length === 0, T + 'report sent without PDFs'); await p.waitForSelector('text=The office PC makes the QC PDF'); ok(true, T + 'screen says the office PC makes the QC PDF'); }
  else { ok(pdfs.length === 2 && pdfs.every(x => x.head.startsWith('data:application/pdf;base64,')), T + 'both PDFs went up'); ok(got.report.docs.length === 2 && got.report.docs.every(d => d.file && d.name && d.kind), T + 'the report names both PDFs (docs)'); await p.waitForSelector('text=Both PDFs went to the office'); ok(true, T + 'screen says both PDFs went to the office'); }
  ok(got.photos.filter(x => /\.jpg$/.test(x.name)).length === 2 && !JSON.stringify(got.report).includes('base64'), T + 'photos still go up one by one, report stays small');
  await ctx.close();
}

async function flow(b, size, jobIx, native) {
  const ctx = await b.newContext({ viewport: { width: size.w, height: size.h }, acceptDownloads: true });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  if (native) await p.addInitScript(() => {
    window.__calls = [];
    window.Capacitor = { isNativePlatform: () => true, Plugins: { PwcPrint: {
      printPdf: async a => { window.__calls.push({ m: 'print', name: a.name, head: atob(a.b64.slice(0, 8)) }); },
      savePdf: async a => { window.__calls.push({ m: 'save', name: a.name, folder: a.folder, head: atob(a.b64.slice(0, 8)) }); return { folder: 'Download/PWC QC/' + a.folder, name: a.name }; } } } };
  });
  await demo(p); await p.goto('http://localhost:8476/qc.html'); await p.waitForSelector('[data-job]');
  const T = size.n + (native ? ' app' : ' web') + ' job' + jobIx + ': ';
  const hasList = await p.evaluate(i => !!ST.jobs[i].hasList && (ST.jobs[i].cabinets.length + ST.jobs[i].parts.length > 0), jobIx);
  await p.evaluate(fill, jobIx); await p.waitForSelector('#send');
  // each answer redraws the screen, so answer one question at a time
  for (let i = 0; i < 40; i++) {
    const open = await p.evaluate(() => draft().loadQ.map((q, i) => (q.std.some(x => !x.val) ? 'st' + i + '_' + q.std.findIndex(x => !x.val) : !q.cleat ? 'cl' + i : !q.print ? 'pr' + i : !q.scribe ? 'us' + i : !q.toe ? 'tk' + i : '')).filter(Boolean));
    if (!open.length) break;
    await p.click('[data-seg="' + open[0] + '"] button >> nth=0');
  }
  await p.fill('#by', 'ZZ'); await p.screenshot({ path: OUT + '/qc-' + size.n + '-1-sign.png' });
  ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), T + 'Sign screen fits the width');
  await p.click('#send'); await p.waitForSelector('#sentDone', { timeout: 20000 });
  ok(true, T + 'Send opens the Print and save screen');
  const D = await p.evaluate(() => { const d = ST.docs[ST.docs.length - 1]; return d && { files: d.files.map(f => ({ kind: f.kind, name: f.name, head: atob(f.b64.slice(0, 8)) })) }; });
  ok(D && D.files[0].kind === 'qc' && /^QC_.*\.pdf$/.test(D.files[0].name) && D.files[0].head.startsWith('%PDF'), T + 'QC report PDF made');
  ok(hasList ? (D.files.length === 2 && /_Shipping_Check_List\.pdf$/.test(D.files[1].name) && D.files[1].head.startsWith('%PDF')) : D.files.length === 1, T + (hasList ? 'checked-off Shipping Check List PDF made' : 'no check list PDF for a job without a list'));
  ok(!!(await p.$('#prList')) === !!hasList, T + 'Print check list button ' + (hasList ? 'shown' : 'hidden'));
  ok(!!(await p.$('#prQc')), T + 'Print QC report button shown');
  ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), T + 'Print and save screen fits the width');
  const small = await p.evaluate(() => [...document.querySelectorAll('#app button:not(.small)')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 40).map(b => b.textContent.trim().slice(0, 20)));
  ok(!small.length, T + 'buttons are finger size' + (small.length ? ' (' + small.join(' | ') + ')' : ''));
  await p.screenshot({ path: OUT + '/qc-' + size.n + '-2-sent.png', fullPage: true });
  if (native) {
    await p.waitForFunction(n => window.__calls.filter(c => c.m === 'save').length >= n, D.files.length);
    const calls = await p.evaluate(() => window.__calls);
    ok(calls.filter(c => c.m === 'save').every(c => c.head.startsWith('%PDF') && c.folder && !/[\\/:*?"<>|]/.test(c.folder)), T + 'PDFs saved on the tablet at Send, in the job folder');
    await p.waitForSelector('text=Saved on this tablet');
    ok(true, T + 'screen says where they were saved');
    if (hasList) {
      await p.click('#prList'); await p.waitForFunction(() => window.__calls.some(c => c.m === 'print'));
      const c = (await p.evaluate(() => window.__calls)).find(c => c.m === 'print');
      ok(/Shipping_Check_List$/.test(c.name) && c.head.startsWith('%PDF'), T + 'Print check list hands the PDF to the tablet print screen');
    }
    const before = (await p.evaluate(() => window.__calls)).filter(c => c.m === 'print').length;
    await p.click('#prQc'); await p.waitForFunction(n => window.__calls.filter(c => c.m === 'print').length > n, before);
    const pr = (await p.evaluate(() => window.__calls)).filter(c => c.m === 'print').pop();
    ok(/^QC_/.test(pr.name) && !/Check_List/.test(pr.name), T + 'Print QC report hands the QC PDF to the print screen');
  } else {
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-dl="0"]')]);
    const f = OUT + '/' + size.n + '-' + dl.suggestedFilename(); await dl.saveAs(f);
    ok(fs.readFileSync(f).slice(0, 4).toString() === '%PDF', T + 'Save button downloads a real PDF');
    if (hasList) {
      const [d2] = await Promise.all([p.waitForEvent('download'), p.click('[data-dl="1"]')]);
      const f2 = OUT + '/' + size.n + '-' + d2.suggestedFilename(); await d2.saveAs(f2);
      ok(fs.statSync(f2).size > 1500, T + 'check list PDF downloads');
    }
  }
  await p.click('#prHelp'); await p.waitForSelector('.sheet');
  ok((await p.textContent('.sheet')).includes('same Wi-Fi'), T + 'Printer not listed? help opens');
  await p.click('.sheet [data-close]');
  await p.waitForFunction(() => !ST.outbox.length, null, { timeout: 15000 });
  await p.click('#sentDone'); await p.waitForSelector('[data-doc]');
  ok(true, T + 'Done goes to the jobs list, which offers Print again');
  await p.click('[data-doc] >> nth=0'); await p.waitForSelector('#prQc'); ok(true, T + 'Print again reopens the report');
  await p.reload(); await p.waitForSelector('[data-doc]'); ok(true, T + 'the PDFs are still there after the app restarts');
  ok(!errs.length, T + 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}

(async () => {
  await new Promise(r => srv.listen(8476, r));
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext(); const p = await ctx.newPage(); await demo(p); await p.goto('http://localhost:8476/qc.html'); await p.waitForSelector('[data-job]');
    const jobs = await p.evaluate(() => ST.jobs.map(j => ({ n: j.name, l: !!j.hasList && j.cabinets.length + j.parts.length > 0 }))); await ctx.close();
    const withList = jobs.findIndex(j => j.l), noList = jobs.findIndex(j => !j.l);
    for (const s of SIZES) await flow(b, s, withList, s.n !== 'phone');
    await flow(b, SIZES[0], withList, false);
    if (noList >= 0) await flow(b, SIZES[1], noList, true); else console.log('note: demo has no job without a list');
    await appMode(b, false); await appMode(b, true);
  } catch (e) { fail++; console.log('FAIL crashed: ' + (e.stack || e)); }
  await b.close(); srv.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
