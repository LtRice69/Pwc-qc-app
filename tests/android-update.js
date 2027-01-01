// Runs on the emulator (Android emulator test): the app fetches new screens by itself, keeps what is stored, works with no web page,
// and goes back by itself when new screens are broken. Needs the debug APK installed and Node 22.
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), PKG = 'com.premierwoodworking.qc', SITE = path.join(ROOT, 'shots', 'site');
const adb = (...a) => execFileSync('adb', a).toString(), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0, hits = 0, up = true; const check = (n, ok, x) => { console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok || x === undefined ? '' : ' -> ' + JSON.stringify(x))); if (!ok) bad++; };

function site(version, edit) {
  fs.mkdirSync(SITE, { recursive: true });
  fs.cpSync(path.join(ROOT, 'www'), SITE, { recursive: true });
  fs.writeFileSync(SITE + '/build.js', `window.PWC_QC_BUILD = { version: "${version}", repo: "test/test" };`);
  fs.writeFileSync(SITE + '/version.json', JSON.stringify({ version }));
  if (edit) edit();
  execFileSync('node', [path.join(ROOT, 'scripts', 'make-update.js'), SITE]);
}
http.createServer((q, r) => {
  const f = path.join(SITE, path.basename(q.url.split('?')[0])); hits++;
  if (!up || !fs.existsSync(f)) { r.statusCode = 503; return r.end(); } r.end(fs.readFileSync(f));
}).listen(8600);

// runs a line of script inside the app's page
async function js(code) {
  for (let i = 0; i < 20; i++) {
    try {
      const pid = adb('shell', 'pidof', PKG).trim(); adb('forward', 'tcp:9333', 'localabstract:webview_devtools_remote_' + pid);
      const t = (await (await fetch('http://127.0.0.1:9333/json')).json()).find(x => x.type === 'page' && /localhost/.test(x.url));
      const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((a, b) => { ws.onopen = a; ws.onerror = b; });
      const m = await new Promise((a, b) => { ws.onmessage = e => a(JSON.parse(e.data)); setTimeout(() => b(new Error('slow')), 20000); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true } })); });
      ws.close(); if (m.result.exceptionDetails) throw new Error(JSON.stringify(m.result.exceptionDetails)); return m.result.result.value;
    } catch (e) { if (i === 19) throw e; await sleep(2000); }
  }
}
// like a person: leave the app first, then it is closed (Android writes the small stored settings to disk a few seconds later)
const stop = async () => { adb('shell', 'input', 'keyevent', 'HOME'); await sleep(12000); adb('shell', 'am', 'force-stop', PKG); }, pid = () => { try { return adb('shell', 'pidof', PKG).trim(); } catch (e) { return ''; } },
  // a start right after a close can get lost on a busy emulator: start once more. A crash is caught by crashes().
  start = async () => { await sleep(2000); for (let i = 0; i < 2; i++) { console.log(adb('shell', 'am', 'start', '-n', PKG + '/.MainActivity').trim()); await sleep(6000); if (pid()) return; console.log('not running yet, starting again'); } };
const crashes = () => adb('logcat', '-b', 'crash', '-d').split('\n').filter(l => l.includes(PKG));
const ver = async () => { let v; for (let i = 0; i < 15 && !v; i++) { if (i) await sleep(2000); v = await js('(window.PWC_QC_BUILD||{}).version'); } return v; },   // a slow start: wait until the page is there
  look = () => js('Capacitor.Plugins.PwcUpdate.check()');
const state = () => adb('shell', 'run-as', PKG, 'cat', 'shared_prefs/PwcUpdate.xml');
const DB = 'new Promise(function(ok,no){var r=indexedDB.open("upd_test",1);r.onupgradeneeded=function(){r.result.createObjectStore("s")};r.onerror=no;r.onsuccess=function(){';

(async () => {
  // Google Play services updates itself on a new emulator, and Android then closes every app that used its fonts ("depends on provider ... FontsProvider in dying proc").
  // Off for this test, which is also how a Fire tablet is: it has no Google Play services.
  console.log(adb('shell', 'pm', 'disable-user', '--user', '0', 'com.google.android.gms').trim());
  await stop(); site('9.9.1'); await start();
  const first = await ver(); check('starts with the screens that are built in', !!first && first !== '9.9.1', first);
  await js('localStorage.setItem("upd_test","kept")'); await js(DB + 'var t=r.result.transaction("s","readwrite");t.objectStore("s").put("report","k");t.oncomplete=function(){ok(1)}}})');
  let r = await look(); for (let i = 0; i < 10 && !r.ready; i++) { await sleep(2000); r = await look(); }
  check('new screens come down by themselves', r.ready === '9.9.1', r);
  const now = await ver(); check('nothing changes on the screen until they are opened', now === first, [first, now]);
  await stop(); await start();
  check('the next start opens the new screens', await ver() === '9.9.1', await ver());
  const kept = await js('location.origin+" "+localStorage.getItem("upd_test")'); check('same address, stored setup kept', kept === 'https://localhost kept', kept);
  check('waiting reports kept', await js(DB + 'var g=r.result.transaction("s").objectStore("s").get("k");g.onsuccess=function(){ok(g.result)}}})') === 'report');
  check('print, save and voice still reachable', await js('["PwcPrint","PwcSpeech","PwcUpdate"].every(function(n){return Capacitor.isPluginAvailable(n)})') === true);
  await sleep(2000); check('the new screens are marked good', /name="trial" value="0"/.test(state()), state());

  up = false; await stop(); await start(); check('no Wi-Fi: the last screens still open', await ver() === '9.9.1'); check('no Wi-Fi: the check stays quiet', !(await look()).ready); up = true;

  site('9.9.2', () => {}); fs.appendFileSync(SITE + '/app.js', '\n// changed on the way\n');
  r = await look(); check('a file that did not arrive whole is refused', !r.ready && /whole/.test(r.error || ''), r);
  const m = JSON.parse(fs.readFileSync(SITE + '/update.json')); m.native = 99; fs.writeFileSync(SITE + '/update.json', JSON.stringify(m));
  r = await look(); check('screens that need a newer app ask for an install', r.install === true && !r.ready, r);

  site('9.9.3', () => fs.writeFileSync(SITE + '/app.js', 'throw new Error("broken on purpose");'));
  r = await look(); check('broken screens come down (nobody knows yet)', r.ready === '9.9.3', r);
  await js('Capacitor.Plugins.PwcUpdate.apply().then(function(){return 1})').catch(() => {});
  await sleep(8000); check('broken screens open', await ver() === '9.9.3', await ver());
  await sleep(48000); check('the last good screens come back by themselves', await ver() === '9.9.1', await ver());
  check('the broken ones are not fetched again', !(await look()).ready);

  site('9.9.4'); r = await look(); check('the fixed screens come down', r.ready === '9.9.4', r);
  await js('Capacitor.Plugins.PwcUpdate.apply().then(function(){return 1})').catch(() => {});
  await sleep(8000); check('and open without a restart', await ver() === '9.9.4', await ver());
  check('stored setup still there', await js('localStorage.getItem("upd_test")') === 'kept');
  check('the app never crashed', !crashes().length, crashes().slice(0, 5));
  fs.writeFileSync(path.join(ROOT, 'shots', '10-after-update.png'), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 5e7 }));
  console.log(bad ? bad + ' FAILED' : 'Update test OK', hits + ' web requests'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); try { console.log(adb('logcat', '-b', 'crash', '-d')); const big = (...x) => execFileSync('adb', x, { maxBuffer: 2e8 }).toString(); console.log(big('logcat', '-b', 'events', '-d').split('\n').filter(l => /am_(kill|proc_died|proc_start|crash|anr|low_memory)/.test(l) && /premierwoodworking|low_memory|webview/i.test(l)).slice(-40).join('\n')); console.log(big('logcat', '-d').split('\n').filter(l => l.includes(PKG) || /AndroidRuntime|lowmemory/.test(l)).slice(-80).join('\n')); } catch (x) { /* ignore */ } process.exit(1); });
