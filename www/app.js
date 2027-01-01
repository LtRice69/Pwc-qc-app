/* PWC Shop phone app (step 1: production schedule).
   Plain JS, no build step. Talks to the Shop Schedule Google Script with
   POST text/plain {phone:1, pin, fn, args} -> {ok, data} | {ok:false, error}. */
(function () {
  'use strict';
  var BUILD = window.PWC_QC_BUILD || {};
  var APP_VER = BUILD.version || '1.0.0';
  var IN_APK = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  /* The schedule link is typed on each device (not kept in this public repo). */
  var API = localStorage.getItem('pwc_api') || '';
  /* 1.0.8 security: the Lead / Drafter PIN is kept only while the app is open (sessionStorage), never on the device for good,
     and edits lock themselves again after 15 minutes without a touch. */
  var LOCK_MS = 15 * 60 * 1000, lastUse = Date.now();
  try { localStorage.removeItem('pwc_pin'); } catch (e) { /* older versions kept it here */ }
  function pinGet() { try { var t = +sessionStorage.getItem('pwc_pin_t') || 0; if (t && Date.now() - t > LOCK_MS) { sessionStorage.removeItem('pwc_pin'); return ''; } return sessionStorage.getItem('pwc_pin') || ''; } catch (e) { return ''; } }
  function pinSet(v) { try { if (v) { sessionStorage.setItem('pwc_pin', v); sessionStorage.setItem('pwc_pin_t', String(Date.now())); } else { sessionStorage.removeItem('pwc_pin'); sessionStorage.removeItem('pwc_pin_t'); } } catch (e) { /* private mode: PIN lives in memory only */ } }
  var REFRESH_MS = 120000;
  var HOLDS = ['H-Matl', 'H-Hdwr', 'H-Dwgs', 'H-Dims', 'H-Finish'];
  var HOLD_TXT = { 'H-Matl': 'Material', 'H-Hdwr': 'Hardware', 'H-Dwgs': 'Drawings', 'H-Dims': 'Dimensions', 'H-Finish': 'Finish' };

  var S = {
    tab: 'today', me: localStorage.getItem('pwc_me') || '', pin: pinGet(),
    role: 'View', boot: null, day: '', range: null, dl: null, schedMode: 'day', schedDay: '', month: '',
    online: navigator.onLine, outbox: load('pwc_outbox', []), loading: false
  };

  /* ---------- small helpers ---------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full: cache is optional */ } }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parse(s) { var p = String(s).slice(0, 10).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(s, n) { var d = parse(s); d.setDate(d.getDate() + n); return iso(d); }
  function monday(s) { var d = parse(s); var w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return iso(d); }
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function nice(s) { var d = parse(s); return DOW[d.getDay()] + ' ' + MON[d.getMonth()] + ' ' + d.getDate(); }
  function today() { return (S.boot && S.boot.today) ? String(S.boot.today).slice(0, 10) : iso(new Date()); }
  function initials(n) { return String(n || '?').split(/\s+/).map(function (w) { return w.charAt(0); }).join('').slice(0, 2).toUpperCase(); }
  function nameOf(w) { return typeof w === 'string' ? w : (w && (w.name || w.worker)) || ''; }
  function workers() { return ((S.boot && S.boot.workers) || []).map(nameOf).filter(Boolean); }
  function isLead() { return S.role === 'Lead' || S.role === 'Admin'; }
  function dayISO(it) { return String(it.date || '').slice(0, 10); }
  function stKey(s) { s = String(s || ''); if (s === 'Done') return 'done'; if (s === 'Active') return 'act'; if (s === 'Cxl') return 'cxl'; if (s.indexOf('H-') === 0) return 'hold'; return 'todo'; }
  function stTxt(s) { s = String(s || 'To Do'); return s.indexOf('H-') === 0 ? 'Hold: ' + (HOLD_TXT[s] || s.slice(2)) : s; }
  function pill(s) { return '<span class="pill p-' + stKey(s) + '">' + esc(stTxt(s)) + '</span>'; }
  function jobOf(id) {
    var js = (S.range && S.range.jobs) || (S.boot && S.boot.jobs) || [];
    for (var i = 0; i < js.length; i++) { var j = js[i]; if (j && (j.id === id || j.name === id || j.short === id)) return j; }
    return { name: id || '', short: id || '', color: '#b8763d' };
  }
  function jobName(id) { var j = jobOf(id); return j.short || j.name || ''; }
  function jobColor(id) { return jobOf(id).color || '#b8763d'; }
  function toast(msg, undo) {
    var t = $('#toast'); t.innerHTML = '<span>' + esc(msg) + '</span>' + (undo ? '<button type="button">Undo</button>' : '');
    t.className = 'show'; clearTimeout(toast.t);
    if (undo) $('button', t).onclick = function () { t.className = ''; undo(); };
    toast.t = setTimeout(function () { t.className = ''; }, undo ? 7000 : 3500);
  }
  var ICON = {
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>',
    truck: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/></svg>',
    qc: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/></svg>',
    list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
    web: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
    map: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>',
    phone: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
    file: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5v14M15 5v14"/></svg>',
    route: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h8a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h8"/></svg>',
    pen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
    draft: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21l3-1 12-12-2-2L4 18zM14 6l2 2"/><path d="M14 21h7"/></svg>'
  };

  /* ---------- API: cache for reads, outbox for writes ---------- */
  var READS = { phoneSync: 1, getBootstrap: 1, getRange: 1, getDeliveries: 1, getJobSchedule: 1, getFiles: 1, getLists: 1, getDrafting: 1 };
  function post(fn, args, pin) {
    return fetch(API, {
      method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ phone: 1, pin: pin || '', fn: fn, args: args || [] })
    }).then(function (r) { return r.text(); }).then(function (t) {
      var j; try { j = JSON.parse(t); } catch (e) { throw new Error('The schedule sent back something unexpected.'); }
      if (!j || !j.ok) { var er = new Error((j && j.error) || 'The schedule refused this.'); er.refused = true; throw er; }
      return j.data;
    });
  }
  function call(fn, args) {
    var key = 'c:' + fn + ':' + JSON.stringify(args || []);
    if (READS[fn]) {
      return post(fn, args, S.pin).then(function (d) { setOnline(true); save(key, d); return d; })
        .catch(function (e) { if (e.refused) throw e; setOnline(false); var c = load(key, null); if (c != null) return c; throw e; });
    }
    if (!S.online && !navigator.onLine) { queue(fn, args); return Promise.resolve({ queued: true }); }
    return post(fn, args, S.pin).then(function (d) { setOnline(true); return d; })
      .catch(function (e) { if (e.refused) throw e; setOnline(false); queue(fn, args); return { queued: true }; });
  }
  /* A change saved offline never keeps the PIN. It only remembers which PIN it needs, and waits until that PIN is entered again. */
  function needOf(fn, args) { return !S.pin || (fn === 'setStatus' && args[1] === 'Done') ? '' : /Drafting$/.test(fn) ? 'draft' : 'lead'; }
  function queue(fn, args) { S.outbox.push({ fn: fn, args: args, need: needOf(fn, args), t: Date.now() }); save('pwc_outbox', S.outbox); drawTop(); }
  function canSend(w) { return !w.need || (w.need === 'draft' ? canDraft() : isLead()); }
  function pinWait() { return S.outbox.filter(function (w) { return !canSend(w); }); }
  if (S.outbox.some(function (w) { return w.pin != null; })) { S.outbox.forEach(function (w) { if (w.pin != null) { w.need = w.pin ? (/Drafting$/.test(w.fn) ? 'draft' : 'lead') : ''; delete w.pin; } }); save('pwc_outbox', S.outbox); }
  function flush() {
    var w = S.outbox.filter(canSend)[0];
    if (!w) return Promise.resolve();
    function drop() { S.outbox = S.outbox.filter(function (x) { return x !== w; }); }
    return post(w.fn, w.args, w.need ? S.pin : '').then(function () { drop(); save('pwc_outbox', S.outbox); return flush(); })
      .catch(function (e) {
        if (e.refused) { drop(); save('pwc_outbox', S.outbox); toast('A saved change was refused: ' + e.message); return flush(); }
        setOnline(false);
      });
  }
  function setOnline(v) { if (S.online !== v) { S.online = v; drawTop(); } }

  /* ---------- data ---------- */
  function rangeFor() {
    var t = S.tab === 'sched' ? S.schedDay : S.day;
    if (S.tab === 'sched' && S.schedMode === 'month') { var m = parse(S.month + '-01'); return [monday(iso(m)), addDays(monday(iso(new Date(m.getFullYear(), m.getMonth() + 1, 0))), 6)]; }
    var mo = monday(t); return [mo, addDays(mo, 6)];
  }
  function refresh(quiet) {
    if (S.loading || !API) return Promise.resolve();
    S.loading = true;
    var r = rangeFor();
    return flush().then(function () {
      /* first open: one quick call gives people, jobs and today's tasks, so Today shows before the week arrives */
      if (S.boot) return null;
      return call('getBootstrap', [true]).then(function (b) { S.boot = b; S.role = b.role || 'View'; if (b.first && !S.range) { S.range = b.first; draw(); } });
    }).then(function () { return sync(r); }).then(function () {
      S.loading = false;
      /* the 2-minute refresh only redraws when something changed, so the list doesn't jump while scrolling */
      if (quiet && JSON.stringify([S.range, S.dl]) === S.drawn) drawTop(); else draw();
    }, function (e) {
      S.loading = false; draw(); if (!quiet) toast(e.message || 'Could not reach the schedule.');
    });
  }
  /* one call per refresh (schedule v29 phoneSync); falls back to the two older calls until v29 is live */
  function sync(r) {
    if (S.noSync) return legacySync(r);
    return call('phoneSync', r).then(function (d) { S.range = d.range; S.dl = d.deliveries || []; })
      .catch(function (e) { if (e.refused && /unknown action/i.test(e.message)) { S.noSync = true; return legacySync(r); } throw e; });
  }
  function legacySync(r) {
    return Promise.all([
      call('getRange', r).then(function (g) { S.range = g; }),
      call('getDeliveries', []).then(function (d) { S.dl = d || []; }).catch(function () { S.dl = S.dl || []; })
    ]);
  }
  function itemsOn(date, who) {
    var it = (S.range && S.range.items) || [];
    return it.filter(function (x) { return dayISO(x) === date && (!who || x.worker === who); })
      .sort(function (a, b) { var da = a.status === 'Done', db = b.status === 'Done'; return da !== db ? (da ? 1 : -1) : (a.rank || 0) - (b.rank || 0); });
  }
  function offOn(date, who) {
    var off = (S.range && S.range.off) || [];
    return off.filter(function (o) { return o && String(o.date || '').slice(0, 10) === date && (o.worker === who || o.worker === '*') && o.reason !== 'Half day'; })[0] || null;
  }
  function patchItem(id, ch) {
    ((S.range && S.range.items) || []).forEach(function (x) { if (x.id === id) Object.keys(ch).forEach(function (k) { x[k] = ch[k]; }); });
  }

  /* ---------- top bar ---------- */
  function drawTop() {
    var top = $('#top'); if (!top) return;
    var title = { today: S.me ? 'Hi, ' + S.me.split(' ')[0] : 'Today', sched: 'Schedule', deliv: 'Deliveries', pwc: 'PWC', draft: 'Drafting' }[S.tab];
    var sub = S.tab === 'today' ? nice(S.day || today()) : S.tab === 'deliv' ? 'Upcoming loads' : S.tab === 'pwc' ? 'Premier Woodworking' : S.tab === 'draft' ? 'Shop drawings board' : 'Production schedule';
    var net = S.online ? '<span class="net on">Online</span>' : '<span class="net off">Offline' + (S.outbox.length ? ' · ' + S.outbox.length + ' to send' : '') + '</span>';
    var pw = S.online ? pinWait() : [];
    if (pw.length) net = '<button type="button" class="net off" id="bPinW">Enter PIN: ' + pw.length + ' to send</button>';
    if (S.qcWait) net += '<span class="net off">QC: ' + S.qcWait + ' to send</span>';
    var lock = isLead() ? 'Lead' : S.role === 'Drafter' ? 'Drafter' : 'View';
    var h = '<div class="hrow"><div class="grow"><div class="sub">' + esc(sub) + '</div><h1>' + esc(title) + '</h1></div>' + net +
      '<button type="button" class="av" id="bMe" aria-label="Change person (' + esc(S.me || 'none') + ', ' + lock + ')">' + esc(initials(S.me)) + '</button></div>';
    if (S.tab === 'today') h += daysStrip(S.day, 'd');
    top.innerHTML = h;
    $('#bMe').onclick = pickPerson;
    if ($('#bPinW')) $('#bPinW').onclick = function () { pinSheet(null, pw[0].need === 'draft' ? 'draft' : ''); };
    $$('[data-d]', top).forEach(function (b) { b.onclick = function () { setDay(b.getAttribute('data-d')); }; });
  }
  function daysStrip(sel, key) {
    var mo = monday(sel), t = today(), h = '<div class="days" role="group" aria-label="Pick a day">';
    for (var i = 0; i < 6; i++) {
      var d = addDays(mo, i), dd = parse(d);
      h += '<button type="button" data-' + key + '="' + d + '" class="' + (d === sel ? 'on ' : '') + (d === t ? 'today' : '') + '" aria-pressed="' + (d === sel) + '"><span class="d1">' + DOW[dd.getDay()] + '</span><span class="d2">' + dd.getDate() + '</span></button>';
    }
    return h + '</div>';
  }
  function setDay(d) {
    var was = rangeFor().join('|'); S.day = d;
    if (rangeFor().join('|') !== was) { S.range = null; draw(); refresh(); } else draw();
  }

  /* ---------- Today ---------- */
  function viewToday() {
    if (!API) return '<div class="card empty">This device is not set up yet.<br><br><button type="button" class="btn pri" id="bSetup">Set up this device</button></div>';
    if (!S.me) return '<div class="card empty">Pick who you are to see your work.<br><br><button type="button" class="btn pri" id="bPick">I am…</button></div>';
    if (!S.range) return skel();
    var list = itemsOn(S.day, S.me), h = '';
    var dl = (S.dl || []).filter(function (d) { return String(d.date || '').slice(0, 10) === S.day && !d.shipped; });
    if (dl.length) h += '<button type="button" class="banner" id="bDl" style="text-align:left;width:100%"><span class="bi">' + ICON.truck + '</span><span><b>' + dl.length + ' deliver' + (dl.length > 1 ? 'ies' : 'y') + ' this day</b><br>' + esc(dl.map(dlvName).join(', ')) + '</span></button>';
    h += noteBox(S.day);
    if (offOn(S.day, S.me)) h += '<div class="card empty">You are off this day (' + esc(offOn(S.day, S.me).reason) + ').</div>';
    var open = list.filter(function (x) { return x.status !== 'Done' && x.status !== 'Cxl'; });
    var now = open.filter(function (x) { return x.status === 'Active'; })[0] || open[0];
    if (now) {
      var hold = stKey(now.status) === 'hold';
      h += '<section class="now" aria-label="Now"><div class="lbl"><b>' + (now.status === 'Active' ? 'NOW' : 'NEXT UP') + '</b>' + pill(now.status) + '</div>' +
        '<div><div class="t">' + esc(now.task || 'Task') + '</div><div class="j">' + esc(jobName(now.job)) + '</div><div class="m">' + esc((now.hrs || 0) + ' h planned') + (now.act ? ' · ' + esc(now.act) + ' h done' : '') + (now.carried ? ' · carried over' : '') + '</div></div>' +
        (now.note ? '<div class="note">' + esc(now.note) + '</div>' : '') +
        '<div class="row2"><button type="button" class="btn pri" data-done="' + esc(now.id) + '">' + ICON.check + ' Mark done</button>' +
        (hold ? '<button type="button" class="btn line" data-todo="' + esc(now.id) + '">Back to To Do</button>' : '<button type="button" class="btn line" data-hold="' + esc(now.id) + '">' + ICON.pause + ' Hold</button>') + '</div></section>';
    }
    var rest = list.filter(function (x) { return x !== now; });
    h += '<div class="sec"><span>' + (now ? 'UP NEXT' : 'MY WORK') + '</span><span>' + rest.length + ' more</span></div>';
    if (!list.length) h += '<div class="card empty">Nothing on the schedule for you this day.</div>';
    rest.forEach(function (x) { h += taskRow(x); });
    return h;
  }
  function taskRow(x, showWho, order) {
    var dn = x.status === 'Done';
    return '<div class="card task' + (dn ? ' done' : '') + '"><span class="bar" style="background:' + esc(jobColor(x.job)) + '"></span>' +
      '<button type="button" class="mid" data-open="' + esc(x.id) + '"><span class="tt">' + esc(x.task || 'Task') + '</span><span class="tj">' + esc(jobName(x.job)) + (showWho ? ' · ' + esc(x.worker) : '') + ' · ' + esc(x.hrs || 0) + ' h</span>' +
      (dn ? '' : '<span>' + pill(x.status) + '</span>') + '</button>' +
      (order && !dn ? '<span style="display:flex;flex-direction:column;gap:4px"><button type="button" class="btn" style="min-height:36px;padding:0 10px" data-up="' + esc(x.id) + '" aria-label="Move up: ' + esc(x.task) + '">▲</button><button type="button" class="btn" style="min-height:36px;padding:0 10px" data-down="' + esc(x.id) + '" aria-label="Move down: ' + esc(x.task) + '">▼</button></span>' : '') +
      '<button type="button" class="chk" ' + (dn ? 'data-undo' : 'data-done') + '="' + esc(x.id) + '" aria-label="' + (dn ? 'Undo done: ' : 'Mark done: ') + esc(x.task) + '">' + ICON.check + '</button></div>';
  }
  function skel() { return '<div class="skel"></div><div class="skel"></div><div class="skel"></div>'; }
  function findItem(id) { return ((S.range && S.range.items) || []).filter(function (x) { return String(x.id) === String(id); })[0]; }

  /* ---------- Done / Hold / Undo ---------- */
  function doneSheet(id) {
    var x = findItem(id); if (!x) return;
    var hrs = +(x.act || x.hrs || 0);
    openSheet('<div class="grab"></div><div><div class="sub">' + esc(jobName(x.job)) + '</div><h2>' + esc(x.task || 'Task') + '</h2></div>' +
      '<label class="k" id="lHrs">HOURS SPENT</label><div class="step" role="group" aria-labelledby="lHrs"><button type="button" class="btn" id="hm" aria-label="Less">−</button><div class="v"><b id="hv">' + hrs + '</b><small>planned ' + esc(x.hrs || 0) + ' h</small></div><button type="button" class="btn" id="hp" aria-label="More">+</button></div>' +
      '<button type="button" class="btn ok pri" id="bOk" style="background:var(--grn);color:#0d2a1b">' + ICON.check + ' Done</button>' +
      '<button type="button" class="btn" id="bX">Cancel</button>');
    function show() { $('#hv').textContent = hrs; }
    $('#hm').onclick = function () { hrs = Math.max(0, hrs - 0.5); show(); };
    $('#hp').onclick = function () { hrs = Math.min(24, hrs + 0.5); show(); };
    $('#bX').onclick = closeSheet;
    $('#bOk').onclick = function () { closeSheet(); setStatus(x, 'Done', hrs); };
  }
  function holdSheet(id) {
    var x = findItem(id); if (!x) return;
    needLead(function () {
      openSheet('<div class="grab"></div><h2>Why on hold?</h2><div class="grid2">' + HOLDS.map(function (s) { return '<button type="button" class="btn" data-h="' + s + '">' + esc(HOLD_TXT[s]) + '</button>'; }).join('') + '</div><button type="button" class="btn" id="bX">Cancel</button>');
      $('#bX').onclick = closeSheet;
      $$('[data-h]', $('#sheet')).forEach(function (b) { b.onclick = function () { closeSheet(); setStatus(x, b.getAttribute('data-h'), x.act); }; });
    });
  }
  function setStatus(x, st, act) {
    var before = { status: x.status, act: x.act };
    patchItem(x.id, { status: st, act: act }); draw();
    call('setStatus', [x.id, st, act]).then(function (r) {
      toast((st === 'Done' ? 'Marked done' : stTxt(st)) + (r && r.queued ? ' (will send when online)' : ''), function () {
        patchItem(x.id, before); draw(); call('setStatus', [x.id, before.status || 'To Do', before.act]).catch(function (e) { toast(e.message); });
      });
    }).catch(function (e) { patchItem(x.id, before); draw(); toast(e.message); });
  }

  /* ---------- people + PIN ---------- */
  function pickPerson() {
    var ws = workers();
    openSheet('<div class="grab"></div><h2>Who are you?</h2><div class="ppl">' + (ws.length ? ws.map(function (w) {
      return '<button type="button" class="btn' + (w === S.me ? ' on' : '') + '" data-w="' + esc(w) + '">' + esc(w) + '</button>';
    }).join('') : '<div class="empty">Loading people…</div>') + '</div>' +
      '<button type="button" class="btn" id="bLink">Change schedule link</button><button type="button" class="btn" id="bQr">Show setup QR (Lead)</button><button type="button" class="btn" id="bLock">' + (isLead() ? 'Lock (back to view only)' : 'Lead sign in (PIN)') + '</button><button type="button" class="btn" id="bX">Close</button><div class="hint">PWC Shop ' + APP_VER + '</div>');
    $$('[data-w]', $('#sheet')).forEach(function (b) { b.onclick = function () { S.me = b.getAttribute('data-w'); localStorage.setItem('pwc_me', S.me); closeSheet(); draw(); }; });
    $('#bX').onclick = closeSheet;
    $('#bLink').onclick = function () { closeSheet(); setupSheet(true); };
    $('#bQr').onclick = function () { closeSheet(); needLead(qrSheet); };
    $('#bLock').onclick = function () {
      if (isLead()) { S.pin = ''; S.role = 'View'; pinSet(''); closeSheet(); draw(); toast('Locked. View only.'); }
      else { closeSheet(); pinSheet(function () { toast('Lead edits on.'); }); }
    };
  }
  /* 1.0.10: one setup code. The build locks the links inside setup.js (AES-GCM, key from the code); typing the code once unlocks them on this device. */
  function b64(s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }
  function unlockSetup(code) {
    var P = window.PWC_SETUP, C = window.crypto && window.crypto.subtle;
    if (!P || !C) return Promise.reject(new Error('none'));
    return C.importKey('raw', new TextEncoder().encode(String(code).trim().normalize('NFKC')), 'PBKDF2', false, ['deriveKey'])
      .then(function (k) { return C.deriveKey({ name: 'PBKDF2', salt: b64(P.salt), iterations: P.iter, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['decrypt']); })
      .then(function (k) { return C.decrypt({ name: 'AES-GCM', iv: b64(P.iv) }, k, b64(P.ct)); })
      .then(function (buf) { return JSON.parse(new TextDecoder().decode(buf)); });
  }
  /* Fill this device from a setup (typed code or scanned QR): check the schedule answers, then keep the links. */
  function applySetup(cfg, say, btn) {
    var was = API;
    if (!cfg || !/^https:\/\/script\.google\.com\/.+\/exec$/.test(cfg.api || '')) { say('That is not a PWC setup.'); if (btn) btn.disabled = false; return; }
    API = cfg.api; say('Connecting…');
    post('getBootstrap', [false], '').then(function (bt) {
      localStorage.setItem('pwc_api', cfg.api);
      S.boot = bt; if (!S.pin) S.role = 'View'; S.online = true; closeSheet(); toast('This device is set up.');
      refresh().then(function () { if (!S.me) pickPerson(); });
    }, function (e) { API = was; if (btn) btn.disabled = false; say(e.refused ? e.message : 'The setup is right, but the schedule did not answer. Check the Wi-Fi and try again.'); });
  }
  function loadLib(src, name) {
    if (window[name]) return Promise.resolve();
    return new Promise(function (res, rej) { var sc = document.createElement('script'); sc.src = src; sc.onload = function () { res(); }; sc.onerror = function () { rej(new Error('lib')); }; document.head.appendChild(sc); });
  }
  var QR_TAG = 'PWCSETUP1:';
  function qrText(cfg) { return QR_TAG + btoa(unescape(encodeURIComponent(JSON.stringify(cfg)))); }
  function qrParse(t) { if (String(t).indexOf(QR_TAG) !== 0) return null; try { return JSON.parse(decodeURIComponent(escape(atob(String(t).slice(QR_TAG.length))))); } catch (e) { return null; } }
  /* Read a QR from a camera picture. Tries a few sizes, because a big photo of a small code reads better scaled down. */
  function readQrFile(file) {
    return loadLib('jsqr.js', 'jsQR').then(function () {
      return new Promise(function (res, rej) {
        var url = URL.createObjectURL(file), im = new Image();
        im.onload = function () {
          var out = null, sizes = [1000, 1600, 640];
          for (var i = 0; i < sizes.length && !out; i++) {
            var k = Math.min(1, sizes[i] / Math.max(im.width, im.height)), c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
            var g = c.getContext('2d'); g.drawImage(im, 0, 0, c.width, c.height);
            var r = window.jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height); if (r && r.data) out = r.data;
          }
          URL.revokeObjectURL(url); res(out);
        };
        im.onerror = function () { URL.revokeObjectURL(url); rej(new Error('img')); };
        im.src = url;
      });
    });
  }
  var SCAN_BTN = '<button type="button" class="btn" id="sScan">Scan the setup QR</button><input id="sCam" type="file" accept="image/*" capture="environment" hidden>';
  function wireScan(say) {
    $('#sScan').onclick = function () { $('#sCam').value = ''; $('#sCam').click(); };
    $('#sCam').onchange = function () {
      var f = this.files && this.files[0]; if (!f) return; say('Reading the picture…');
      readQrFile(f).then(function (t) {
        if (!t) return say('No QR code found in that picture. Fill the screen with the code and try again.');
        var cfg = qrParse(t); if (!cfg) return say('That QR code is not a PWC setup code.');
        applySetup(cfg, say);
      }, function () { say('Could not read that picture. Try again.'); });
    };
  }
  function codeSheet() {
    openSheet('<div class="grab"></div><h2>Set up this device</h2><div class="sub">Type the setup code once, or scan the setup QR from a device that is already set up. Ask Martin.</div>' +
      '<label class="k" for="sCode">SETUP CODE</label><input id="sCode" type="password" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">' +
      '<div class="err" id="se" role="alert"></div><button type="button" class="btn pri" id="sGo">Start</button>' + SCAN_BTN + '<button type="button" class="btn" id="sHand">Type the links by hand</button>');
    var say = function (m) { $('#se').textContent = m; };
    $('#sHand').onclick = function () { closeSheet(); setupSheet(true); };
    wireScan(say);
    var tries = 0;
    $('#sGo').onclick = function () {
      var code = $('#sCode').value; if (!code.trim()) return; $('#sGo').disabled = true; say('Checking…');
      unlockSetup(code).then(function (cfg) { applySetup(cfg, say, $('#sGo')); },
        function () { tries++; setTimeout(function () { $('#sGo').disabled = false; say('That setup code is not right.'); }, Math.min(8000, 800 * tries)); });
    };
  }
  /* QC reports waiting on this device. The QC form keeps them; its own page, opened unseen, sends them while any Shop screen is open. */
  function qcWaiting() {
    return new Promise(function (res) {
      try {
        var r = indexedDB.open('pwc_qc', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
        r.onerror = function () { res(0); };
        r.onsuccess = function () { var db = r.result, q = db.transaction('kv').objectStore('kv').get('waiting'); q.onsuccess = function () { db.close(); res(q.result || 0); }; q.onerror = function () { db.close(); res(0); }; };
      } catch (e) { res(0); }
    });
  }
  var qcFrame = null, qcT = 0;
  function qcSend() {
    if (qcFrame && Date.now() - qcT > 900000) { qcFrame.remove(); qcFrame = null; }
    if (qcFrame || document.hidden || !API) return;
    qcWaiting().then(function (n) {
      if (n !== S.qcWait) { S.qcWait = n; drawTop(); }
      if (!n || !navigator.onLine || qcFrame) return;
      qcT = Date.now(); qcFrame = document.createElement('iframe'); qcFrame.hidden = true; qcFrame.title = 'Sending QC reports'; qcFrame.src = 'qc.html?send=1'; document.body.appendChild(qcFrame);
    });
  }
  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin || !qcFrame || e.source !== qcFrame.contentWindow || !e.data || e.data.pwcqc == null) return;
    var was = S.qcWait; qcFrame.remove(); qcFrame = null; S.qcWait = e.data.pwcqc; drawTop(); if (S.qcWait < was) toast('QC: ' + (was - S.qcWait) + (was - S.qcWait === 1 ? ' report sent.' : ' reports sent.'));
  });
  function qrSheet() {
    openSheet('<div class="grab"></div><h2>Setup QR</h2><div class="sub" id="qSub">On the new device tap Scan the setup QR and take a picture of this code. It holds your schedule link, so show it only to your own people.</div>' +
      '<canvas id="qCan" width="10" height="10" style="display:block;margin:10px auto;max-width:100%;background:#fff"></canvas><div class="err" id="se" role="alert"></div><button type="button" class="btn" id="bX">Close</button>');
    $('#bX').onclick = closeSheet;
    loadLib('qrgen.js', 'qrcode').then(function () {
      if (!$('#qCan')) return;
      var cfg = { api: API };
      var q = window.qrcode(0, 'M'); q.addData(qrText(cfg)); q.make();
      var n = q.getModuleCount(), px = Math.max(3, Math.floor(Math.min(window.innerWidth - 60, 420) / (n + 8))), c = $('#qCan'), g = c.getContext('2d');
      c.width = c.height = (n + 8) * px; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
      for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + 4) * px, (y + 4) * px, px, px);
    }, function () { if ($('#se')) $('#se').textContent = 'Could not draw the code.'; });
  }
  function setupSheet(byHand) {
    if (!API && !byHand && window.PWC_SETUP && window.crypto && window.crypto.subtle) return codeSheet();
    openSheet('<div class="grab"></div><h2>Set up this phone</h2><div class="sub">Paste the Shop Schedule link once. Ask Martin for it.</div>' +
      '<label class="k" for="sUrl">SCHEDULE LINK</label><input id="sUrl" type="url" autocomplete="off" autocapitalize="off" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(API) + '">' +
      '<div class="err" id="se" role="alert"></div><button type="button" class="btn pri" id="sGo">Start</button>' + SCAN_BTN + (API ? '<button type="button" class="btn" id="bX">Cancel</button>' : ''));
    if ($('#bX')) $('#bX').onclick = closeSheet;
    wireScan(function (m) { $('#se').textContent = m; });
    $('#sGo').onclick = function () {
      var u = $('#sUrl').value.trim(), was = API;
      if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(u)) { $('#se').textContent = 'Paste the whole link (starts with https://script.google.com and ends with /exec).'; return; }
      $('#se').textContent = 'Checking…'; API = u;
      post('getBootstrap', [false], '').then(function (bt) {
        localStorage.setItem('pwc_api', u); S.boot = bt; S.role = bt.role || 'View'; S.online = true; closeSheet();
        refresh().then(function () { if (!S.me) pickPerson(); });
      }).catch(function (e) { API = was; $('#se').textContent = e.refused ? e.message : 'Could not reach that link. Check it and the connection.'; });
    };
  }
  function needLead(fn, cancel) { if (isLead()) fn(); else pinSheet(fn, '', cancel); }
  function pinSheet(then, kind, cancel) {
    var dr = kind === 'draft';
    var pin = '';
    openSheet('<div class="grab"></div><h2>' + (dr ? 'Drafter PIN' : 'Lead PIN') + '</h2><div class="sub">' + (dr ? 'Opens the drafting board. On this phone the schedule then shows the drafters.' : 'Needed for holds, moves and edits.') + '</div><div class="pindots" id="pd" aria-hidden="true"></div><div class="err" id="pe" role="alert"></div><div class="pinpad">' +
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 'C', 0, 'OK'].map(function (k) { return '<button type="button" class="btn' + (k === 'OK' ? ' pri' : '') + '" data-k="' + k + '"' + (k === 'C' ? ' aria-label="Clear"' : '') + '>' + k + '</button>'; }).join('') +
      '</div><button type="button" class="btn" id="bX">Cancel</button>');
    function dots() { $('#pd').innerHTML = pin.split('').map(function () { return '<i class="f"></i>'; }).join('') || '<i></i><i></i><i></i><i></i>'; }
    dots(); onDismiss = cancel || null;
    $('#bX').onclick = dismiss;
    $$('[data-k]', $('#sheet')).forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-k');
        if (k === 'C') pin = ''; else if (k !== 'OK') { if (pin.length < 8) pin += k; }
        dots();
        if (k !== 'OK' || !pin) return;
        $('#pe').textContent = 'Checking…';
        post('getBootstrap', [false], pin).then(function (bt) {
          if (dr ? (bt.role === 'Drafter' || bt.role === 'Admin') : (bt.role === 'Lead' || bt.role === 'Admin')) {
            S.pin = pin; S.role = bt.role; S.boot = bt; lastUse = Date.now(); pinSet(pin); closeSheet(); draw(); if (S.outbox.length) refresh(true); if (then) then();
          } else { pin = ''; dots(); $('#pe').textContent = dr ? 'That PIN is not the Drafter PIN.' : 'That PIN is not a Lead PIN.'; }
        }).catch(function (e) { pin = ''; dots(); $('#pe').textContent = e.refused ? e.message : 'No connection. Try again when online.'; });
      };
    });
  }

  /* ---------- Schedule ---------- */
  function viewSched() {
    var m = S.schedMode, h = '<div class="seg" role="group" aria-label="View">' + ['day', 'week', 'month'].map(function (k) {
      return '<button type="button" data-m="' + k + '" aria-pressed="' + (m === k) + '">' + k.charAt(0).toUpperCase() + k.slice(1) + '</button>';
    }).join('') + '</div>';
    if (m === 'day' || m === 'week') {
      h += '<div class="row2"><button type="button" class="btn" data-nav="-1" aria-label="Back">‹ ' + (m === 'day' ? 'Day' : 'Week') + '</button><button type="button" class="btn" data-nav="0">' + esc(m === 'day' ? nice(S.schedDay) : 'Week of ' + nice(monday(S.schedDay))) + '</button><button type="button" class="btn" data-nav="1" aria-label="Next">' + (m === 'day' ? 'Day' : 'Week') + ' ›</button></div>';
    } else {
      var md = parse(S.month + '-01');
      h += '<div class="row2"><button type="button" class="btn" data-nav="-1">‹</button><button type="button" class="btn" data-nav="0">' + MON[md.getMonth()] + ' ' + md.getFullYear() + '</button><button type="button" class="btn" data-nav="1">›</button></div>';
    }
    if (!S.range) return h + skel();
    if (m === 'day') h += schedDay();
    else if (m === 'week') h += schedWeek();
    else h += schedMonth();
    return h;
  }
  function noteBox(date) {
    var n = S.range && S.range.notes && S.range.notes[date];
    return n ? '<button type="button" class="banner" data-note="' + date + '" style="text-align:left;width:100%"><span><b>Day note</b><br>' + esc(n) + '</span></button>' : '';
  }
  function schedDay() {
    var d = S.schedDay, h = noteBox(d) + '<div class="row2"><button type="button" class="btn pri" data-add="">+ Add task</button><button type="button" class="btn" data-note="' + d + '">Day note</button></div>';
    workers().forEach(function (w) {
      var l = itemsOn(d, w), off = offOn(d, w);
      h += '<div class="sec"><span>' + esc(w.toUpperCase()) + '</span><span>' + l.reduce(function (s, x) { return s + (+x.hrs || 0); }, 0) + ' h</span></div>';
      if (off) h += '<div class="card empty">' + esc(off.reason || 'Off') + '</div>';
      l.forEach(function (x) { h += taskRow(x, false, true); });
      h += '<div class="row2"><button type="button" class="btn" data-add="' + esc(w) + '">+ Task for ' + esc(w.split(' ')[0]) + '</button><button type="button" class="btn" data-off="' + esc(w) + '">' + (off ? 'Off: change' : 'Day off') + '</button></div>';
    });
    return h;
  }
  function schedWeek() {
    var mo = monday(S.schedDay), t = today(), days = [0, 1, 2, 3, 4, 5].map(function (i) { return addDays(mo, i); });
    var h = '<div class="card wk" style="--n:6"><div class="wh"><span></span>' + days.map(function (d) { var dd = parse(d); return '<span class="' + (d === t ? 'td' : '') + '">' + DOW[dd.getDay()] + ' ' + dd.getDate() + '</span>'; }).join('') + '</div>';
    workers().forEach(function (w, i) {
      var cols = ['#f0a23b', '#5aa9e6', '#3fbf7f', '#ef5b4c', '#c79bf2', '#b8763d'];
      h += '<div class="wr"><div class="who"><i style="background:' + cols[i % cols.length] + '">' + esc(initials(w)) + '</i>' + esc(w.split(' ')[0]) + '</div>';
      days.forEach(function (d) {
        h += '<div class="cell' + (d === t ? ' td' : '') + '">';
        if (offOn(d, w)) h += '<span class="off">Off</span>';
        itemsOn(d, w).forEach(function (x) { h += '<button type="button" class="blk' + (x.status === 'Done' ? ' dn' : '') + '" data-open="' + esc(x.id) + '" style="background:' + esc(jobColor(x.job)) + '">' + esc(jobName(x.job)) + '<br>' + esc(x.task) + '</button>'; });
        h += '</div>';
      });
      h += '</div>';
    });
    return h + '</div>';
  }
  function schedMonth() {
    var md = parse(S.month + '-01'), first = (md.getDay() + 6) % 7, n = new Date(md.getFullYear(), md.getMonth() + 1, 0).getDate(), t = today();
    var dls = {}; (S.dl || []).forEach(function (d) { var k = String(d.date || '').slice(0, 10); dls[k] = (dls[k] || 0) + 1; });
    var h = '<div class="card mon">' + ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(function (x) { return '<b>' + x + '</b>'; }).join('');
    for (var i = 0; i < first; i++) h += '<span class="blank"></span>';
    for (var d = 1; d <= n; d++) {
      var k = S.month + '-' + pad(d), c = itemsOn(k).length;
      h += '<button type="button" data-goday="' + k + '" class="' + (k === t ? 'td ' : '') + (dls[k] ? 'dl' : '') + '" aria-label="' + esc(nice(k)) + ', ' + c + ' tasks' + (dls[k] ? ', ' + dls[k] + ' deliveries' : '') + '">' + d + '<small>' + (dls[k] ? dls[k] + ' dlv' : c ? c + ' tasks' : '') + '</small></button>';
    }
    return h + '</div>';
  }
  function schedNav(n) {
    var m = S.schedMode;
    if (m === 'day') S.schedDay = n ? addDays(S.schedDay, n) : today();
    else if (m === 'week') S.schedDay = n ? addDays(S.schedDay, 7 * n) : today();
    else { var md = parse(S.month + '-01'); md = n ? new Date(md.getFullYear(), md.getMonth() + n, 1) : new Date(); S.month = iso(md).slice(0, 7); }
    S.range = null; draw(); refresh();
  }

  /* ---------- Lead: add task, reorder, delete, day off, day note ---------- */
  function jobsList() { return ((S.range && S.range.jobs) || (S.boot && S.boot.jobs) || []).filter(function (j) { return j && j.id && !j.done && !j.archived; }); }
  function opts(list, sel) { return list.map(function (o) { var v = typeof o === 'string' ? o : o.v, t = typeof o === 'string' ? o : o.t; return '<option value="' + esc(v) + '"' + (v === sel ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join(''); }
  function addTaskSheet(worker, date) {
    needLead(function () {
      var tasks = ((S.boot && S.boot.tasks) || []).map(String);
      openSheet('<div class="grab"></div><h2>Add task</h2>' +
        '<label class="k" for="aW">PERSON</label><select id="aW">' + opts(workers(), worker || S.me) + '</select>' +
        '<label class="k" for="aD">DAY</label><input type="date" id="aD" value="' + esc(date) + '">' +
        '<label class="k" for="aJ">JOB</label><select id="aJ"><option value="">Pick a job…</option>' + opts(jobsList().map(function (j) { return { v: j.id, t: j.short || j.name }; })) + '</select>' +
        '<label class="k" for="aT">TASK</label><input id="aT" list="aTl" autocomplete="off" placeholder="Pick or type"><datalist id="aTl">' + opts(tasks) + '</datalist>' +
        '<label class="k" id="lAH">HOURS</label><div class="step" role="group" aria-labelledby="lAH"><button type="button" class="btn" id="ahm" aria-label="Less">−</button><div class="v"><b id="ahv">4</b><small>hours</small></div><button type="button" class="btn" id="ahp" aria-label="More">+</button></div>' +
        '<label class="k" for="aN">NOTE</label><textarea id="aN"></textarea>' +
        '<label style="display:flex;gap:10px;align-items:center;min-height:44px"><input type="checkbox" id="aTop" style="width:24px;min-height:24px"> Put it first in their day</label>' +
        '<div class="err" id="ae" role="alert"></div><button type="button" class="btn pri" id="aGo">Add task</button><button type="button" class="btn" id="bX">Cancel</button>');
      var hrs = 4;
      $('#ahm').onclick = function () { hrs = Math.max(0.5, +$('#ahv').textContent - 0.5); $('#ahv').textContent = hrs; };
      $('#ahp').onclick = function () { hrs = Math.min(24, +$('#ahv').textContent + 0.5); $('#ahv').textContent = hrs; };
      $('#bX').onclick = closeSheet;
      $('#aGo').onclick = function () {
        hrs = +$('#ahv').textContent; var k = snap('aGo'), a = { date: $('#aD').value, worker: $('#aW').value, job: $('#aJ').value, task: $('#aT').value.trim(), hrs: hrs, act: '', status: 'To Do', note: $('#aN').value.trim(), top: $('#aTop').checked };
        if (!a.job) { $('#ae').textContent = 'Pick a job.'; return; }
        if (!a.task) { $('#ae').textContent = 'Pick or type a task.'; return; }
        if (!a.date) { $('#ae').textContent = 'Pick a day.'; return; }
        closeSheet();
        var tmp = { id: 'new-' + Date.now(), date: a.date, worker: a.worker, job: a.job, task: a.task, hrs: a.hrs, act: '', status: 'To Do', note: a.note, rank: a.top ? -1 : 999 };
        if (S.range && S.range.items) S.range.items.push(tmp);
        draw();
        call('saveAssignment', [a]).then(function (r) { toast('Task added' + (r && r.queued ? ' (will send when online)' : '')); refresh(true); })
          .catch(function (e) { if (S.range && S.range.items) S.range.items = S.range.items.filter(function (x) { return x !== tmp; }); draw(); reopen(k, e, function () { addTaskSheet(worker, date); }); });
      };
    });
  }
  function moveRank(id, dir) {
    var x = findItem(id); if (!x) return;
    needLead(function () {
      var l = itemsOn(dayISO(x), x.worker).filter(function (y) { return y.status !== 'Done'; }), i = l.indexOf(x), j = i + dir;
      if (i < 0 || j < 0 || j >= l.length) return;
      l.splice(i, 1); l.splice(j, 0, x);
      l.forEach(function (y, k) { y.rank = k + 1; });
      draw();
      call('reorder', [l.map(function (y) { return y.id; })]).catch(function (e) { toast(e.message); refresh(true); });
    });
  }
  function deleteTask(x) {
    needLead(function () {
      openSheet('<div class="grab"></div><h2>Delete this task?</h2><div class="sub">' + esc(x.task) + ' · ' + esc(jobName(x.job)) + ' · ' + esc(x.worker) + ' · ' + esc(nice(dayISO(x))) + '</div>' +
        '<button type="button" class="btn bad pri" id="dGo" style="background:var(--red);color:#2a0d0a">Delete task</button><button type="button" class="btn" id="bX">Keep it</button>');
      $('#bX').onclick = closeSheet;
      $('#dGo').onclick = function () {
        closeSheet(); var keep = S.range.items.slice();
        S.range.items = S.range.items.filter(function (y) { return y !== x; }); draw();
        call('deleteAssignment', [x.id]).then(function (r) {
          toast('Task deleted' + (r && r.queued ? ' (will send when online)' : ''), r && r.queued ? null : function () {
            var a = { date: dayISO(x), worker: x.worker, job: x.job, task: x.task, hrs: x.hrs, act: x.act, status: x.status, note: x.note };
            call('saveAssignment', [a]).then(function () { refresh(true); }).catch(function (e) { toast(e.message); });
          });
        }).catch(function (e) { S.range.items = keep; draw(); toast(e.message); });
      };
    });
  }
  var OFF_WHY = ['PTO', 'Sick', 'Holiday', 'Half day', 'Training'];
  function offSheet(worker, date) {
    needLead(function () {
      var cur = offOn(date, worker);
      openSheet('<div class="grab"></div><h2>Day off</h2>' +
        '<label class="k" for="oW">PERSON</label><select id="oW">' + opts(workers(), worker) + '</select>' +
        '<div class="row2"><div><label class="k" for="oF">FROM</label><input type="date" id="oF" value="' + esc(date) + '"></div><div><label class="k" for="oT">TO</label><input type="date" id="oT" value="' + esc(date) + '"></div></div>' +
        '<label class="k">REASON</label><div class="grid2">' + OFF_WHY.map(function (r) { return '<button type="button" class="btn' + (cur && cur.reason === r ? ' pri' : '') + '" data-why="' + r + '">' + r + '</button>'; }).join('') +
        '<button type="button" class="btn line" data-why="">Clear (working)</button></div>' +
        '<div class="hint">Their unfinished tasks stay where they are. Move them from the task if needed.</div><button type="button" class="btn" id="bX">Cancel</button>');
      $('#bX').onclick = closeSheet;
      $$('[data-why]', $('#sheet')).forEach(function (b) {
        b.onclick = function () {
          var w = $('#oW').value, f = $('#oF').value, t = $('#oT').value || f, why = b.getAttribute('data-why');
          if (t < f) t = f;
          closeSheet();
          call('setOff', [w, f, t, why]).then(function (r) { toast((why ? w + ': ' + why : w + ' is working') + (r && r.queued ? ' (will send when online)' : '')); refresh(true); }).catch(function (e) { toast(e.message); });
        };
      });
    });
  }
  function noteSheet(date) {
    needLead(function () {
      var cur = (S.range && S.range.notes && S.range.notes[date]) || '';
      openSheet('<div class="grab"></div><h2>Day note</h2><div class="sub">' + esc(nice(date)) + ' · everyone sees it</div><textarea id="nT">' + esc(cur) + '</textarea>' +
        '<button type="button" class="btn pri" id="nGo">Save note</button><button type="button" class="btn" id="bX">Cancel</button>');
      $('#bX').onclick = closeSheet;
      $('#nGo').onclick = function () {
        var n = $('#nT').value.trim(), k = snap('nGo'); closeSheet();
        if (S.range) { S.range.notes = S.range.notes || {}; S.range.notes[date] = n; } draw();
        call('setDayNote', [date, n]).then(function (r) { toast('Note saved' + (r && r.queued ? ' (will send when online)' : '')); }).catch(function (e) { refresh(true); reopen(k, e, function () { noteSheet(date); }); });
      };
    });
  }

  /* lead edit: move / note / hours */
  function editSheet(id) {
    var x = findItem(id); if (!x) return;
    var ws = workers();
    openSheet('<div class="grab"></div><div><div class="sub">' + esc(jobName(x.job)) + ' · ' + esc(x.worker) + ' · ' + esc(nice(dayISO(x))) + '</div><h2>' + esc(x.task) + '</h2></div>' + pill(x.status) +
      (x.note ? '<div class="card empty" style="text-align:left">' + esc(x.note) + '</div>' : '') +
      '<div class="row2"><button type="button" class="btn ok" id="eDone">' + ICON.check + ' Done</button><button type="button" class="btn line" id="eHold">Hold</button></div>' +
      '<label class="k" for="eW">MOVE TO</label><select id="eW">' + ws.map(function (w) { return '<option' + (w === x.worker ? ' selected' : '') + '>' + esc(w) + '</option>'; }).join('') + '</select>' +
      '<input type="date" id="eD" value="' + esc(dayISO(x)) + '" aria-label="Move to date">' +
      '<label class="k" for="eN">NOTE</label><textarea id="eN">' + esc(x.note || '') + '</textarea>' +
      '<label class="k" for="eH">PLANNED HOURS</label><input id="eH" type="number" inputmode="decimal" step="0.5" min="0" value="' + esc(x.hrs || 0) + '">' +
      '<button type="button" class="btn pri" id="eSave">Save (Lead)</button><button type="button" class="btn line" id="eDel" style="color:var(--red);border-color:#6b2a24">Delete task</button><button type="button" class="btn" id="bX">Close</button>');
    $('#eDel').onclick = function () { closeSheet(); deleteTask(x); };
    $('#bX').onclick = closeSheet;
    $('#eDone').onclick = function () { closeSheet(); doneSheet(id); };
    $('#eHold').onclick = function () { closeSheet(); holdSheet(id); };
    $('#eSave').onclick = function () {
      var w = $('#eW').value, d = $('#eD').value, note = $('#eN').value, hrs = +$('#eH').value || 0, k = snap('eSave');
      if (!d) { toast('Pick a day.'); return; }
      closeSheet();
      needLead(function () {
        var jobs = [];
        if (note !== (x.note || '') || hrs !== +(x.hrs || 0)) {
          jobs.push(call('saveAssignment', [{ id: x.id, date: dayISO(x), worker: x.worker, job: x.job, task: x.task, hrs: hrs, act: x.act, status: x.status, note: note }]));
          patchItem(x.id, { note: note, hrs: hrs });
        }
        if (w !== x.worker || d !== dayISO(x)) { jobs.push(call('moveAssignment', [x.id, d, w])); patchItem(x.id, { worker: w, date: d }); }
        draw();
        Promise.all(jobs).then(function () { toast(jobs.length ? 'Saved' : 'No changes'); refresh(true); }).catch(function (e) { toast(e.message); refresh(true); });
      }, function () { reopen(k, { message: '' }, function () { editSheet(id); }); });
    };
  }

  /* ---------- Deliveries ---------- */
  function dlvTime(d) { return d.time || (d.driver && d.driver.time) || ''; }
  function dlvList() {
    var t = today();
    return (S.dl || []).filter(function (d) { return String(d.date || '').slice(0, 10) >= addDays(t, -1); })
      .sort(function (a, b) { return (String(a.date).slice(0, 10) + mins(dlvTime(a))).localeCompare(String(b.date).slice(0, 10) + mins(dlvTime(b))); });
  }
  function mins(t) { var m = /(\d+):(\d+)\s*(AM|PM)?/i.exec(t || ''); if (!m) return '9999'; var h = +m[1] % 12 + (/pm/i.test(m[3] || '') ? 12 : 0); return String(h * 60 + +m[2]).padStart(4, '0'); }
  function dlvName(d) { return d.odoo || jobName(d.job) || 'Delivery'; }
  function viewDeliv() {
    if (!S.dl) return skel();
    var t = today(), list = dlvList();
    var h = '<button type="button" class="btn pri" id="bAddDl">+ Add delivery</button>', last = '';
    if (!list.length) return h + '<div class="card empty">No deliveries coming up.</div>';
    list.forEach(function (d, i) {
      var day = String(d.date).slice(0, 10);
      if (day !== last) { last = day; var nAd = list.filter(function (x) { return String(x.date).slice(0, 10) === day && !x.shipped && x.address; }).length;
        h += '<div class="sec"><span>' + esc(day === t ? 'TODAY' : nice(day).toUpperCase()) + '</span><span>' + (nAd ? '<button type="button" class="lnk" data-route="' + esc(day) + '">' + ICON.route + ' Plan route (' + nAd + ')</button>' : '') + '</span></div>'; }
      h += dlvCard(d, i);
    });
    return h;
  }
  function filesOf(d) { return Array.isArray(d.fl) ? d.fl : Array.isArray(d.files) ? d.files : []; }
  function dlvCard(d, i) {
    var dd = parse(d.date), files = filesOf(d), nFiles = files.length || (+d.files || 0);
    var drv = d.driver && d.driver.name ? d.driver : null, time = d.time || (drv && drv.time) || '';
    var pick = /pick/i.test(d.type || '');
    var load = d.load || null; // step 2: {qc:[done,total], loaded:[done,total]}
    var loadedOk = !load || (load.loaded && load.loaded[0] >= load.loaded[1]);
    function bar(lbl, v, col) { var p = v ? Math.round(100 * v[0] / Math.max(1, v[1])) : 0; return '<div><div class="sl"><span>' + lbl + '</span><span>' + (v ? v[0] + '/' + v[1] : '—') + '</span></div><div class="tr"><i style="width:' + p + '%;background:' + col + '"></i></div></div>'; }
    var h = '<article class="card dlv' + (d.shipped ? ' shipped' : '') + '"><div class="when"><b>' + esc(DOW[dd.getDay()].toUpperCase()) + '</b><span>' + esc(time || (dd.getMonth() + 1) + '/' + dd.getDate()) + '</span></div><div class="body">' +
      '<div><div class="nm">' + esc(dlvName(d)) + '</div><div class="meta">' + esc([pick ? 'Pick up' : d.type, drv ? 'Driver: ' + drv.name : ''].filter(Boolean).join(' · ')) + '</div>' +
      (d.site || d.address ? '<div class="meta"><b>' + (pick ? 'Pick up at' : 'Ship to') + ':</b> ' + esc([d.site, d.address].filter(Boolean).join(', ')) + '</div>' : '') +
      (d.contact || d.phone ? '<div class="meta"><b>Contact:</b> ' + esc([d.contact, d.phone].filter(Boolean).join(' · ')) + '</div>' : '') +
      (d.note ? '<div class="meta">' + esc(d.note) + '</div>' : '') + '</div>' +
      (d.shipped ? '<span>' + '<span class="pill p-done">Delivered</span></span>' :
        '<div class="steps">' + bar('CHECK LIST', nFiles ? [1, 1] : [0, 1], 'var(--grn)') + bar('QC', load && load.qc, 'var(--amb)') + bar('LOADED', load && load.loaded, 'var(--blu)') + '</div>') +
      '<div class="acts">' +
      (d.address ? '<a class="btn" href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(d.address) + '" target="_blank" rel="noopener">' + ICON.map + ' Map</a>' : '') +
      (d.phone ? '<a class="btn" href="tel:' + esc(String(d.phone).replace(/[^\d+]/g, '')) + '">' + ICON.phone + ' Call</a>' : '') +
      (files.length ? '<a class="btn" href="' + esc(files[0].url) + '" target="_blank" rel="noopener">' + ICON.file + ' List</a>' : '') +
      (d.manual && !d.shipped ? '<button type="button" class="btn" data-eddl="' + i + '" aria-label="Edit this delivery">' + ICON.pen + ' Edit</button><button type="button" class="btn" data-rmdl="' + i + '" aria-label="Remove this delivery">Remove</button>' : '') + '</div>' +
      (d.shipped ? '' : '<button type="button" class="btn ok" data-ship="' + i + '"' + (loadedOk ? '' : ' disabled') + '>' + ICON.check + (loadedOk ? ' Delivered' : ' Load the truck first') + '</button>') +
      '</div></article>';
    return h;
  }
  function delivered(idx) {
    var d = dlvList()[idx]; if (!d) return;
    openSheet('<div class="grab"></div><h2>Mark delivered?</h2><div class="sub">' + esc(dlvName(d)) + ' · ' + esc(nice(String(d.date).slice(0, 10))) + '</div><button type="button" class="btn ok pri" id="bOk">' + ICON.check + ' Yes, delivered</button><button type="button" class="btn" id="bX">Cancel</button>');
    $('#bX').onclick = closeSheet;
    $('#bOk').onclick = function () {
      closeSheet();
      var day = String(d.date).slice(0, 10), keys = [d.odoo, d.id, d.job].filter(Boolean).map(String);
      call('getRange', [day, day]).then(function (g) {
        var card = ((g && g.items) || []).filter(function (x) { return x.dv && keys.indexOf(String(x.dv)) >= 0; })[0];
        if (card) return call('setStatus', [card.id, 'Done', card.act || card.hrs]);
        return new Promise(function (res, rej) { needLead(function () { call('setShipped', [d.odoo || d.id, true]).then(res, rej); }); });
      }).then(function (r) { d.shipped = true; draw(); toast('Delivered' + (r && r.queued ? ' (will send when online)' : '')); })
        .catch(function (e) { toast(e.message); });
    };
  }

  function addDlvSheet() {
    needLead(function () {
      var times = []; for (var m = 5 * 60; m <= 18 * 60; m += 15) { var hh = Math.floor(m / 60), mm = m % 60; times.push((hh % 12 || 12) + ':' + pad(mm) + (hh < 12 ? ' AM' : ' PM')); }
      openSheet('<div class="grab"></div><h2>Add delivery</h2>' +
        '<label class="k" for="vJ">JOB</label><input id="vJ" list="vJl" autocomplete="off" placeholder="Pick or type the job"><datalist id="vJl">' + opts(jobsList().map(function (j) { return j.name; })) + '</datalist>' +
        '<div class="row2"><div><label class="k" for="vD">DATE</label><input type="date" id="vD" value="' + esc(today()) + '"></div><div><label class="k" for="vT">TIME</label><select id="vT"><option value="">No time</option>' + opts(times, '7:30 AM') + '</select></div></div>' +
        '<label class="k" for="vR">DRIVER</label><select id="vR"><option value="">No driver yet</option>' + opts(workers()) + '</select>' +
        '<label class="k" for="vH">DRIVER HOURS</label><input id="vH" type="number" inputmode="decimal" step="0.5" min="0" value="4">' +
        '<label class="k" for="vS">SITE</label><input id="vS" autocomplete="off" placeholder="Building or room">' +
        '<label class="k" for="vA">ADDRESS</label><input id="vA" autocomplete="off" placeholder="Street, town">' +
        '<div class="row2"><div><label class="k" for="vC">CONTACT</label><input id="vC" autocomplete="off"></div><div><label class="k" for="vF">PHONE</label><input id="vF" type="tel" autocomplete="off"></div></div>' +
        '<label class="k" for="vN">NOTE</label><textarea id="vN"></textarea>' +
        '<label style="display:flex;gap:10px;align-items:center;min-height:44px"><input type="checkbox" id="vP" style="width:24px;min-height:24px"> This is a pick up (we collect it)</label>' +

        '<div class="err" id="ve" role="alert"></div><button type="button" class="btn pri" id="vGo">Add delivery</button><button type="button" class="btn" id="bX">Cancel</button>');
      $('#bX').onclick = closeSheet;
      $('#vGo').onclick = function () {
        var f = { name: $('#vJ').value.trim(), date: $('#vD').value, time: $('#vT').value, site: $('#vS').value.trim(), address: $('#vA').value.trim(), contact: $('#vC').value.trim(), phone: $('#vF').value.trim(), note: $('#vN').value.trim(), pickup: $('#vP').checked }, drv = $('#vR').value, tm = $('#vT').value, hrs = +$('#vH').value || 4, k = snap('vGo');
        if (!f.name) { $('#ve').textContent = 'Pick or type the job.'; return; }
        if (!f.date) { $('#ve').textContent = 'Pick a date.'; return; }
        closeSheet();
        var tmp = { odoo: f.name, type: f.pickup ? 'Pick up' : 'Ship date', date: f.date, time: tm, site: f.site, address: f.address, contact: f.contact, phone: f.phone, manual: true, note: f.note, driver: drv ? { name: drv, time: tm, hrs: hrs } : null, files: 0 };
        S.dl = (S.dl || []).concat([tmp]); draw();
        var added = false;
        call('addManual', [f]).then(function (r) {
          added = true;
          return drv ? call('setDriver', [f.name, f.date, drv, tm, hrs, f.pickup]) : r;
        }).then(function (r) { toast('Delivery added' + (r && r.queued ? ' (will send when online)' : '')); refresh(true); })
          .catch(function (e) { S.dl = S.dl.filter(function (x) { return x !== tmp; }); draw(); if (added) { toast('Delivery added, but the driver was not: ' + e.message); refresh(true); } else reopen(k, e, addDlvSheet); });
      };
    });
  }
  function removeDlv(idx) {
    var d = dlvList()[idx]; if (!d || !d.manual) return;
    needLead(function () {
      openSheet('<div class="grab"></div><h2>Remove this delivery?</h2><div class="sub">' + esc(dlvName(d)) + ' · ' + esc(nice(String(d.date).slice(0, 10))) + '. Its driver card is removed too.</div>' +
        '<button type="button" class="btn pri" id="rGo" style="background:var(--red);color:#2a0d0a">Remove delivery</button><button type="button" class="btn" id="bX">Keep it</button>');
      $('#bX').onclick = closeSheet;
      $('#rGo').onclick = function () {
        closeSheet(); var keep = S.dl.slice(); S.dl = S.dl.filter(function (x) { return x !== d; }); draw();
        (d.driver && d.driver.name ? call('setDriver', [d.odoo, String(d.date).slice(0, 10), '', '', 0, false]) : Promise.resolve())
          .then(function () { return call('deleteManual', [d.id]); })
          .then(function (r) { toast('Delivery removed' + (r && r.queued ? ' (will send when online)' : '')); refresh(true); })
          .catch(function (e) { S.dl = keep; draw(); toast(e.message); });
      };
    });
  }

  /* ---------- 1.0.6: edit a delivery typed in by hand (Lead) ---------- */
  function timeList() { var times = []; for (var m = 5 * 60; m <= 18 * 60; m += 15) { var hh = Math.floor(m / 60), mm = m % 60; times.push((hh % 12 || 12) + ':' + pad(mm) + (hh < 12 ? ' AM' : ' PM')); } return times; }
  function editDlvSheet(idx) {
    var d = dlvList()[idx]; if (!d || !d.manual) return;
    needLead(function () {
      var pick = /pick/i.test(d.type || ''), times = timeList(), tm = dlvTime(d); if (tm && times.indexOf(tm) < 0) times.unshift(tm);
      openSheet('<div class="grab"></div><h2>Edit delivery</h2>' +
        '<label class="k" for="eJ">JOB</label><input id="eJ" list="eJl" autocomplete="off" value="' + esc(d.odoo) + '"><datalist id="eJl">' + opts(jobsList().map(function (j) { return j.name; })) + '</datalist>' +
        '<div class="row2"><div><label class="k" for="eD">DATE</label><input type="date" id="eD" value="' + esc(String(d.date).slice(0, 10)) + '"></div><div><label class="k" for="eT">TIME</label><select id="eT"><option value="">No time</option>' + opts(times, tm) + '</select></div></div>' +
        '<label class="k" for="eS" id="eSl">' + (pick ? 'PICK UP AT' : 'SHIP TO') + '</label><input id="eS" autocomplete="off" value="' + esc(d.site || '') + '" placeholder="Building or room">' +
        '<label class="k" for="eA">ADDRESS</label><input id="eA" autocomplete="off" value="' + esc(d.address || '') + '" placeholder="Street, town">' +
        '<div class="row2"><div><label class="k" for="eC">CONTACT</label><input id="eC" autocomplete="off" value="' + esc(d.contact || '') + '"></div><div><label class="k" for="eF">PHONE</label><input id="eF" type="tel" autocomplete="off" value="' + esc(d.phone || '') + '"></div></div>' +
        '<label class="k" for="eN">NOTE</label><textarea id="eN">' + esc(d.note || '') + '</textarea>' +
        '<label style="display:flex;gap:10px;align-items:center;min-height:44px"><input type="checkbox" id="eP" style="width:24px;min-height:24px"' + (pick ? ' checked' : '') + '> This is a pick up (we collect it)</label>' +
        '<div class="err" id="ee" role="alert"></div><button type="button" class="btn pri" id="eGo">Save delivery</button><button type="button" class="btn" id="bX">Cancel</button>');
      $('#eP').onchange = function () { $('#eSl').textContent = $('#eP').checked ? 'PICK UP AT' : 'SHIP TO'; };
      $('#bX').onclick = closeSheet;
      $('#eGo').onclick = function () {
        var f = { name: $('#eJ').value.trim(), date: $('#eD').value, time: $('#eT').value, site: $('#eS').value.trim(), address: $('#eA').value.trim(), contact: $('#eC').value.trim(), phone: $('#eF').value.trim(), note: $('#eN').value.trim(), pickup: $('#eP').checked }, k = snap('eGo');
        if (!f.name) { $('#ee').textContent = 'Type the job.'; return; }
        if (!f.date) { $('#ee').textContent = 'Pick a date.'; return; }
        closeSheet();
        var keep = JSON.stringify(d), drv = d.driver && d.driver.name ? d.driver : null, moved = f.name !== d.odoo || f.date !== String(d.date).slice(0, 10);
        Object.assign(d, { odoo: f.name, date: f.date, time: f.time, site: f.site, address: f.address, contact: f.contact, phone: f.phone, note: f.note, type: f.pickup ? 'Pick up' : 'Ship date' }); draw();
        call('updateManual', [d.id, f]).then(function (r) {
          /* the driver card follows a move on the schedule; a new time goes on the card too */
          return drv && !moved && f.time !== drv.time ? call('setDriver', [f.name, f.date, drv.name, f.time, drv.hrs || 4, f.pickup]) : r;
        }).then(function (r) { toast('Delivery saved' + (r && r.queued ? ' (will send when online)' : '')); refresh(true); })
          .catch(function (e) { Object.assign(d, JSON.parse(keep)); draw(); reopen(k, e, function () { editDlvSheet(dlvList().map(function (x) { return x.id; }).indexOf(d.id)); }); });
      };
    });
  }

  /* ---------- 1.0.6: plan a route for one day (Shop Schedule v35 routePlan) ---------- */
  function routeSheet(day) {
    var list = dlvList().filter(function (d) { return String(d.date).slice(0, 10) === day && !d.shipped && d.address; });
    if (!list.length) return;
    openSheet('<div class="grab"></div><h2>Plan route · ' + esc(nice(day)) + '</h2><div class="sub">Starts and ends at the shop. Untick a stop that goes on another truck.</div>' +
      list.map(function (d, k) { return '<label class="rchk"><input type="checkbox" data-rs="' + k + '" checked><span><b>' + esc(dlvName(d)) + '</b>' + (dlvTime(d) ? ' · ' + esc(dlvTime(d)) : '') + '<br><small>' + esc(d.address) + '</small></span></label>'; }).join('') +
      '<div class="seg" role="group" aria-label="Order by"><button type="button" aria-pressed="true" data-rm="time">Fastest</button><button type="button" aria-pressed="false" data-rm="dist">Shortest</button><button type="button" aria-pressed="false" data-rm="set">By time</button></div>' +
      '<div class="err" id="re" role="alert"></div><div id="rOut"></div><button type="button" class="btn pri" id="rGo">' + ICON.route + ' Plan route</button><button type="button" class="btn" id="bX">Close</button>');
    var mode = 'time';
    $$('[data-rm]', $('#sheet')).forEach(function (b) { b.onclick = function () { mode = b.getAttribute('data-rm'); $$('[data-rm]', $('#sheet')).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); }; });
    $('#bX').onclick = closeSheet;
    $('#rGo').onclick = function () {
      var pick = $$('[data-rs]', $('#sheet')).filter(function (c) { return c.checked; }).map(function (c) { return list[+c.getAttribute('data-rs')]; });
      if (!pick.length) { $('#re').textContent = 'Tick at least one stop.'; return; }
      if (pick.length > 8) { $('#re').textContent = 'A route can have 8 stops at most. Split it into two trucks.'; return; }
      var stops = pick.map(function (d, k) { var m = mins(dlvTime(d)); return { id: String(d.id || d.odoo + '|' + k), name: dlvName(d), address: d.address, time: dlvTime(d), min: m === '9999' ? '' : +m, contact: d.contact || '', phone: d.phone || '', note: d.note || '' }; });
      $('#re').textContent = ''; $('#rGo').disabled = true; $('#rOut').innerHTML = '<div class="sub">Asking Google Maps…</div>';
      post('routePlan', [stops, mode, []], S.pin).then(function (r) {
        $('#rGo').disabled = false;
        var url = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=' + encodeURIComponent(r.shop) + '&destination=' + encodeURIComponent(r.shop) +
          '&waypoints=' + encodeURIComponent(r.order.map(function (x) { return x.address; }).join('|'));
        $('#rOut').innerHTML = '<div class="card rt"><div class="nm">' + esc(r.totalMin) + ' min · ' + esc(r.totalMi) + ' mi</div><ol>' +
          r.order.map(function (x, k) { var l = r.legs[k] || {}; return '<li><b>' + esc(x.name) + '</b>' + (x.time ? ' · ' + esc(x.time) : '') + '<br><small>' + esc(x.address) + ' · ' + esc(l.min) + ' min, ' + esc(l.mi) + ' mi</small></li>'; }).join('') +
          '<li><b>Back to the shop</b><br><small>' + esc((r.legs[r.order.length] || {}).min) + ' min, ' + esc((r.legs[r.order.length] || {}).mi) + ' mi</small></li></ol>' +
          '<a class="btn ok" href="' + esc(url) + '" target="_blank" rel="noopener">' + ICON.map + ' Open in Google Maps</a></div>';
      }).catch(function (e) {
        $('#rGo').disabled = false; $('#rOut').innerHTML = '';
        $('#re').textContent = /unknown action|not allowed: routeplan/i.test(e.message) ? 'The route planner needs the newest Shop Schedule (v35). Ask the office to update it.' : e.refused ? e.message : 'No connection. Route planning needs internet.';
      });
    };
  }

  /* ---------- 1.0.6: drafting board (Drafter PIN or Admin) ---------- */
  var DR_ST = ['Internal Review', 'In Progress', 'Sent for Submittal', 'Done'], DR_LANES = [['Active', 'ACTIVE'], ['Awaiting', 'SENT FOR SUBMITTAL'], ['Completed', 'DONE']];
  function canDraft() { return S.role === 'Drafter' || S.role === 'Admin'; }
  function needDraft(fn) { if (canDraft()) fn(); else pinSheet(function () { S.range = null; refresh(true); fn(); }, 'draft'); }
  function loadDrafting() { return call('getDrafting', []).then(function (d) { S.dr = d || []; draw(); }).catch(function (e) { S.dr = S.dr || []; S.drErr = e.message; draw(); }); }
  function drName(x) { return [x.customer, x.project].filter(Boolean).join(' - ') || 'Job'; }
  function viewDraft() {
    if (!canDraft()) return '<div class="card empty">The drafting board is for drafters.<br><br><button type="button" class="btn pri" id="bDrPin">Enter the Drafter PIN</button></div>';
    if (!S.dr) { loadDrafting(); return skel(); }
    var h = '<button type="button" class="btn pri" id="bAddDr">+ Add drafting job</button>' + (S.drErr ? '<div class="err">' + esc(S.drErr) + '</div>' : '');
    var t = today();
    DR_LANES.forEach(function (ln) {
      var l = S.dr.filter(function (x) { return x.lane === ln[0]; }).sort(function (a, b) { return (a.due || '9999').localeCompare(b.due || '9999'); });
      if (ln[0] === 'Completed') l = l.slice(0, 10);
      h += '<div class="sec"><span>' + ln[1] + '</span><span>' + l.length + '</span></div>';
      if (!l.length) h += '<div class="card empty" style="padding:14px">None.</div>';
      l.forEach(function (x) {
        var late = x.due && x.due < t && x.lane !== 'Completed';
        h += '<button type="button" class="card drc" data-dr="' + esc(x.id) + '"><div class="nm">' + esc(drName(x)) + '</div>' +
          '<div class="meta">' + esc([x.task, x.status, x.drafter ? 'Drafter: ' + x.drafter : '', x.ball ? 'Ball: ' + x.ball : ''].filter(Boolean).join(' · ')) + '</div>' +
          '<div class="meta">' + (x.due ? '<span' + (late ? ' style="color:#ff9388;font-weight:700"' : '') + '>Due ' + esc(nice(x.due)) + '</span>' : 'No due date') + (x.ship ? ' · Ships ' + esc(nice(x.ship)) : '') + '</div>' +
          '<div class="chips">' + [['dwgs', 'Shop dwgs'], ['hwsub', 'HW submittal'], ['hwest', 'HW estimate']].map(function (c) { return '<span class="chip' + (x[c[0]] ? ' on' : '') + '">' + (x[c[0]] ? '✓ ' : '') + c[1] + '</span>'; }).join('') + '</div>' +
          (x.note ? '<div class="meta">' + esc(x.note) + '</div>' : '') + '</button>';
      });
    });
    return h;
  }
  function draftSheet(id) {
    needDraft(function () {
      var x = id ? (S.dr || []).filter(function (y) { return y.id === id; })[0] : { status: 'Internal Review' }; if (!x) return;
      var drafters = workers();
      openSheet('<div class="grab"></div><h2>' + (id ? 'Drafting job' : 'Add drafting job') + '</h2>' +
        '<div class="row2"><div><label class="k" for="dC">CUSTOMER</label><input id="dC" autocomplete="off" value="' + esc(x.customer || '') + '"></div><div><label class="k" for="dP">PROJECT</label><input id="dP" autocomplete="off" value="' + esc(x.project || '') + '"></div></div>' +
        '<label class="k" for="dT">TASK</label><input id="dT" autocomplete="off" value="' + esc(x.task || '') + '" placeholder="Shop drawings, revisions…">' +
        '<label class="k" for="dS">STATUS</label><select id="dS">' + opts(DR_ST, x.status) + '</select>' +
        '<div class="row2"><div><label class="k" for="dW">DRAFTER</label><select id="dW"><option value="">Not set</option>' + opts(drafters.indexOf(x.drafter) < 0 && x.drafter ? [x.drafter].concat(drafters) : drafters, x.drafter) + '</select></div><div><label class="k" for="dB">BALL IN COURT</label><input id="dB" autocomplete="off" value="' + esc(x.ball || '') + '" placeholder="PWC, GC, Architect"></div></div>' +
        '<label class="k" for="dD">DUE</label><input type="date" id="dD" value="' + esc(x.due || '') + '">' +
        [['dwgs', 'Shop drawings done'], ['hwsub', 'Hardware submittal done'], ['hwest', 'Hardware estimate done']].map(function (c) { return '<label style="display:flex;gap:10px;align-items:center;min-height:44px"><input type="checkbox" data-dk="' + c[0] + '" style="width:24px;min-height:24px"' + (x[c[0]] ? ' checked' : '') + '> ' + c[1] + '</label>'; }).join('') +
        '<label class="k" for="dN">NOTE</label><textarea id="dN">' + esc(x.note || '') + '</textarea>' +
        '<div class="err" id="de" role="alert"></div><button type="button" class="btn pri" id="dGo">Save</button>' + (id ? '<button type="button" class="btn" id="dDel">Delete</button>' : '') + '<button type="button" class="btn" id="bX">Cancel</button>');
      $('#bX').onclick = closeSheet;
      if (id) $('#dDel').onclick = function () {
        if ($('#dDel').getAttribute('data-sure') !== '1') { $('#dDel').setAttribute('data-sure', '1'); $('#dDel').textContent = 'Tap again to delete'; $('#dDel').className = 'btn bad'; return; }
        closeSheet(); var keep = S.dr.slice(); S.dr = S.dr.filter(function (y) { return y.id !== id; }); draw();
        call('deleteDrafting', [id]).then(function (r) { toast('Deleted' + (r && r.queued ? ' (will send when online)' : '')); loadDrafting(); }).catch(function (e) { S.dr = keep; draw(); toast(e.message); });
      };
      $('#dGo').onclick = function () {
        var o = { id: id || '', customer: $('#dC').value.trim(), project: $('#dP').value.trim(), task: $('#dT').value.trim(), status: $('#dS').value, drafter: $('#dW').value, ball: $('#dB').value.trim(), due: $('#dD').value, note: $('#dN').value.trim() }, k = snap('dGo');
        $$('[data-dk]', $('#sheet')).forEach(function (c) { o[c.getAttribute('data-dk')] = c.checked; });
        if (!o.customer && !o.project) { $('#de').textContent = 'Type the customer or project.'; return; }
        closeSheet();
        call('saveDrafting', [o]).then(function (r) { toast((id ? 'Saved' : 'Added') + (r && r.queued ? ' (will send when online)' : '')); loadDrafting(); }).catch(function (e) { reopen(k, e, function () { draftSheet(id); }); });
      };
    });
  }

  /* ---------- PWC (step 2 placeholder) ---------- */
  function viewPwc() {
    var mine = S.range ? itemsOn(today(), S.me).filter(function (x) { return x.status !== 'Done'; }).length : 0;
    function tile(ic, col, t, s, attr) { return '<button type="button" class="card tile" ' + attr + '><span class="ic" style="background:' + col + '">' + ic + '</span><span><b>' + t + '</b><br><small>' + s + '</small></span></button>'; }
    return '<div class="card" style="padding:18px;background:#2a1f10;border-color:#6b4a1c"><div class="sub" style="color:var(--amb);letter-spacing:1px">PREMIER WOODWORKING</div><h2 style="margin:4px 0 0;font-family:\'Space Grotesk\',Inter,sans-serif">Shop floor</h2><div class="sub">QC, pallets and truck loading.</div></div>' +
      '<div class="tiles">' +
      tile(ICON.list, 'var(--amb)', 'My tasks', mine + ' open today', 'data-go="today"') +
      tile(ICON.truck, 'var(--blu)', 'Deliveries', ((S.dl || []).filter(function (d) { return !d.shipped; }).length) + ' coming up', 'data-go="deliv"') +
      tile(ICON.qc, 'var(--grn)', 'QC check', 'Cabinets, parts, photos', 'data-qc') +
      tile(ICON.truck, 'var(--wood)', 'Load truck', 'Pallets and truck photos', 'data-qc') +
      tile(ICON.draft, '#9b7bd4', 'Drafting board', canDraft() ? 'Shop drawings, due dates' : 'Drafter PIN', 'data-go="draft"') +
      '</div>' + (API ? '<a class="btn" href="' + esc(API) + '" target="_blank" rel="noopener">' + ICON.web + ' Open full schedule on the web</a>' : '') +
      '<div class="card verc"><span><b>PWC Shop ' + esc(APP_VER) + '</b><br><small>New versions come by Wi-Fi.</small></span><button type="button" class="btn" id="bChk"' + (S.chk ? ' disabled>Checking…' : '>Check for update') + '</button></div>';
  }

  /* ---------- sheet ---------- */
  var lastFocus = null;
  function openSheet(html) {
    lastFocus = document.activeElement; onDismiss = null; typed = false;
    var s = $('#sheet'); s.innerHTML = '<div class="sh" role="dialog" aria-modal="true">' + html + '</div>'; s.hidden = false;
    var f = $('button, input, select, textarea', s); if (f) f.focus();
  }
  /* what was typed, so a refused save can open the same form again with everything still in it */
  var onDismiss = null, typed = false;
  function fields() { return $$('input:not([type=file]), select, textarea, #ahv', $('#sheet')); }
  function snap(btn) { return { btn: btn, v: fields().map(function (f) { return f.id === 'ahv' ? f.textContent : f.type === 'checkbox' ? f.checked : f.value; }) }; }
  function reopen(k, e, open) {
    if (!$('#sheet').hidden) { toast(e.message); return; }
    open(); if (!$('#' + k.btn)) { if (e.message) toast(e.message); return; }
    fields().forEach(function (f, i) { var v = k.v[i]; if (v == null) return; if (f.id === 'ahv') f.textContent = v; else if (f.type === 'checkbox') f.checked = v; else f.value = v; });
    var er = $('.err', $('#sheet')); if (er) er.textContent = e.message; else if (e.message) toast(e.message);
    typed = true;
  }
  /* tap outside or Esc: never throws away typing */
  function dismiss() { if (typed && $('#sheet textarea, #sheet input:not([type=file])')) { toast('Tap Cancel to close without saving.'); return; } var c = onDismiss; closeSheet(); if (c) c(); }
  $('#sheet').addEventListener('input', function () { typed = true; });
  $('#sheet').addEventListener('change', function () { typed = true; });
  function closeSheet() { var s = $('#sheet'); onDismiss = null; typed = false; s.hidden = true; s.innerHTML = ''; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
  $('#sheet').addEventListener('click', function (e) { if (e.target.id === 'sheet') dismiss(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('#sheet').hidden) dismiss(); });

  /* ---------- draw + events ---------- */
  function draw() {
    drawTop();
    $$('#tabs button').forEach(function (b) { if (b.getAttribute('data-tab') === (S.tab === 'draft' ? 'pwc' : S.tab)) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    var v = $('#view'), h = S.upd ? '<div class="upd"><span>Version ' + esc(S.upd) + ' is ready.' + (S.updUrl ? ' Tap Update, then Install.' : '') + '</span><button type="button" class="btn" id="bUpd">Update</button></div>' : '';
    S.drawn = JSON.stringify([S.range, S.dl]);
    h += S.tab === 'today' ? viewToday() : S.tab === 'sched' ? viewSched() : S.tab === 'deliv' ? viewDeliv() : S.tab === 'draft' ? viewDraft() : viewPwc();
    v.innerHTML = h;
  }
  $('#view').addEventListener('click', function (e) {
    var b = e.target.closest('button, [data-go]'); if (!b) return;
    var a = ['data-done', 'data-undo', 'data-hold', 'data-todo', 'data-open', 'data-up', 'data-down'].map(function (k) { return b.getAttribute(k); }).filter(Boolean)[0];
    if (a && String(a).indexOf('new-') === 0) { toast(S.online ? 'This task is still being added. Try again in a moment.' : 'This task is waiting to be sent. Change it when you are online.'); return; }
    if ((a = b.getAttribute('data-done')) != null) doneSheet(a);
    else if ((a = b.getAttribute('data-undo')) != null) { var x = findItem(a); if (x) setStatus(x, 'To Do', x.act); }
    else if ((a = b.getAttribute('data-hold')) != null) holdSheet(a);
    else if ((a = b.getAttribute('data-todo')) != null) { var y = findItem(a); if (y) needLead(function () { setStatus(y, 'To Do', y.act); }); }
    else if ((a = b.getAttribute('data-open')) != null) editSheet(a);
    else if ((a = b.getAttribute('data-m')) != null) { S.schedMode = a; S.range = null; draw(); refresh(); }
    else if ((a = b.getAttribute('data-nav')) != null) schedNav(+a);
    else if ((a = b.getAttribute('data-goday')) != null) { S.schedDay = a; S.schedMode = 'day'; S.range = null; draw(); refresh(); }
    else if ((a = b.getAttribute('data-ship')) != null) delivered(+a);
    else if ((a = b.getAttribute('data-go')) != null) setTab(a);
    else if ((a = b.getAttribute('data-add')) != null) addTaskSheet(a, S.tab === 'sched' ? S.schedDay : S.day);
    else if ((a = b.getAttribute('data-up')) != null) moveRank(a, -1);
    else if ((a = b.getAttribute('data-down')) != null) moveRank(a, 1);
    else if ((a = b.getAttribute('data-off')) != null) offSheet(a, S.schedDay);
    else if ((a = b.getAttribute('data-note')) != null) noteSheet(a);
    else if ((a = b.getAttribute('data-rmdl')) != null) removeDlv(+a);
    else if ((a = b.getAttribute('data-eddl')) != null) editDlvSheet(+a);
    else if ((a = b.getAttribute('data-route')) != null) routeSheet(a);
    else if ((a = b.getAttribute('data-dr')) != null) draftSheet(a);
    else if (b.id === 'bAddDr') draftSheet('');
    else if (b.id === 'bDrPin') needDraft(function () { S.dr = null; draw(); });
    else if (b.id === 'bAddDl') addDlvSheet();
    else if (b.hasAttribute('data-qc')) location.href = 'qc.html';
    else if (b.id === 'bPick') pickPerson();
    else if (b.id === 'bSetup') setupSheet();
    else if (b.id === 'bDl') setTab('deliv');
    else if (b.id === 'bUpd') doUpdate();
    else if (b.id === 'bChk') checkNow();
  });
  function setTab(t) {
    var was = rangeFor().join('|'); S.tab = t; location.hash = t;
    if (rangeFor().join('|') !== was) { S.range = null; draw(); refresh(); } else { draw(); }
    $('#view').scrollTop = 0;
  }
  $$('#tabs button').forEach(function (b) { b.onclick = function () { setTab(b.getAttribute('data-tab')); }; });

  window.addEventListener('online', function () { setOnline(true); refresh(true); qcSend(); });
  window.addEventListener('offline', function () { setOnline(false); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { if (openNew(60000)) return; refresh(true); checkUpdate(); qcSend(); } });
  setInterval(function () { if (!document.hidden) refresh(true); }, REFRESH_MS);

  /* ---------- updates ---------- */
  function newer(a, b) { a = String(a).split('.').map(Number); b = String(b).split('.').map(Number); for (var i = 0; i < Math.max(a.length, b.length); i++) { if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); } return false; }
  var UPD = IN_APK && window.Capacitor.Plugins && window.Capacitor.Plugins.PwcUpdate;
  /* opens downloaded screens when nobody is in the middle of something (they also open at the next start) */
  function openNew(idle) {
    if (!UPD || !S.upd || S.updUrl || !$('#sheet').hidden || S.tab === 'draft' || document.hidden || document.querySelector('iframe')) return false;
    if (Date.now() - lastUse < idle) return false;
    UPD.apply().catch(function () { S.upd = ''; draw(); }); return true;
  }
  function checkUpdate(viaInstall) {
    if (S.updUrl || (S.upd && !UPD) || !navigator.onLine) return;
    if (UPD && !viaInstall) {
      /* new screens come down by themselves; only a change in the app itself needs an install */
      UPD.check().then(function (r) {
        if (r && r.install) checkUpdate(true);
        else if (r && r.ready && S.upd !== r.ready) { S.upd = r.ready; if ($('#sheet').hidden) draw(); }
      }).catch(function () { /* offline: try later */ });
      return;
    }
    if (IN_APK) {
      /* APK: newest GitHub Release of this repo carries the APK (same as the QC tablets) */
      if (!BUILD.repo) return;
      fetch('https://api.github.com/repos/' + BUILD.repo + '/releases/latest', { headers: { Accept: 'application/vnd.github+json' } }).then(function (r) { return r.ok ? r.json() : null; }).then(function (rel) {
        if (!rel) return; var v = String(rel.tag_name || '').replace(/^v/, ''), apk = (rel.assets || []).filter(function (a) { return /\.apk$/i.test(a.name); })[0];
        if (apk && newer(v, APP_VER)) { S.upd = v; S.updUrl = apk.browser_download_url; draw(); }
      }).catch(function () { /* offline */ });
      return;
    }
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (v) {
      if (v && v.version && newer(v.version, APP_VER)) { S.upd = v.version; draw(); }
    }).catch(function () { /* offline: try later */ });
  }
  /* the Check for update button: always gives an answer */
  function checkNow() {
    if (!navigator.onLine) { toast('No Wi-Fi. Connect and try again.'); return; }
    if (S.chk) return; S.chk = true; draw();
    var end = function (msg, v, url) {
      S.chk = false; if (v) { S.upd = v; S.updUrl = url || ''; } draw();
      if (!v) { toast(msg); return; }
      if (!$('#sheet').hidden) return;
      openSheet('<div class="grab"></div><h2>New version ready</h2><div class="sub">Version ' + esc(v) + (url ? '. Tap Download, open the file, then tap Install.' : ' is here. Nothing to install.') + '</div><button type="button" class="btn pri" id="bNow">' + (url ? 'Download' : 'Open it now') + '</button><button type="button" class="btn" id="bX">Later</button>');
      $('#bNow').onclick = function () { closeSheet(); doUpdate(); }; $('#bX').onclick = closeSheet;
    };
    var newest = 'You have the newest version (' + APP_VER + ').', no = 'Could not check. Look at the Wi-Fi and try again.';
    var store = function () {
      if (!BUILD.repo) { end(newest); return; }
      fetch('https://api.github.com/repos/' + BUILD.repo + '/releases/latest', { headers: { Accept: 'application/vnd.github+json' } }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (rel) {
        var v = String(rel.tag_name || '').replace(/^v/, ''), apk = (rel.assets || []).filter(function (a) { return /\.apk$/i.test(a.name); })[0];
        if (apk && newer(v, APP_VER)) end('', v, apk.browser_download_url); else end(newest);
      }).catch(function () { end(no); });
    };
    /* an empty answer in no time = the app is already checking: ask again in a moment */
    var ask = function (left) { var t = Date.now(); UPD.check().then(function (r) { r = r || {};
      if (r.install) store(); else if (r.ready) end('', r.ready); else if (r.error) end(no);
      else if (left && Date.now() - t < 60) setTimeout(function () { ask(left - 1); }, 1500); else end(newest); }).catch(function () { end(no); }); };
    if (UPD) ask(4); else if (IN_APK) store();
    else fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (v) { if (v.version && newer(v.version, APP_VER)) end('', v.version); else end(newest); }).catch(function () { end(no); });
  }
  function doUpdate() {
    if (!S.updUrl && UPD) { UPD.apply().catch(function () { S.upd = ''; draw(); }); return; }
    if (!S.updUrl) { location.reload(); return; }
    var L = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AppLauncher;
    if (L) L.openUrl({ url: S.updUrl }).catch(function () { window.open(S.updUrl, '_blank'); }); else window.open(S.updUrl, '_blank');
  }
  if (!IN_APK && 'serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(function () { /* app still works without offline cache */ });
  }

  /* ---------- start ---------- */
  var hs = (location.hash || '').slice(1); if (['today', 'sched', 'deliv', 'pwc', 'draft'].indexOf(hs) >= 0) S.tab = hs;
  S.day = S.schedDay = iso(new Date()); S.month = S.day.slice(0, 7);
  var cb = load('c:getBootstrap:[true]', null); if (cb) { S.boot = cb; S.role = cb.role || 'View'; }
  if (!S.pin) S.role = 'View';   /* no PIN this session: view only, whatever the saved copy says */
  function autoLock() { if (!S.pin) return; if (Date.now() - lastUse < LOCK_MS) return; S.pin = ''; S.role = 'View'; pinSet(''); closeSheet(); draw(); toast('Locked after 15 minutes. View only.'); }
  ['pointerdown', 'keydown'].forEach(function (ev) { document.addEventListener(ev, function () { autoLock(); lastUse = Date.now(); if (S.pin) { try { sessionStorage.setItem('pwc_pin_t', String(lastUse)); } catch (e) { /* ignore */ } } }, true); });
  setInterval(autoLock, 20000); document.addEventListener('visibilitychange', function () { if (!document.hidden) autoLock(); });
  draw();
  if (!API) setupSheet(); else refresh().then(function () {
    if (S.boot && S.boot.today) { var t = String(S.boot.today).slice(0, 10); if (S.day !== t) { S.day = S.schedDay = t; S.month = t.slice(0, 7); S.range = null; refresh(true); } }
    if (!S.me && S.boot) pickPerson();
  });
  if (UPD) { UPD.ok({ version: APP_VER }).catch(function () { /* nothing on trial */ }); setInterval(function () { openNew(300000); }, 60000); setInterval(function () { checkUpdate(); }, 1800000); }
  checkUpdate(); qcSend(); setInterval(qcSend, 60000);
  window.__pwcShop = { S: S, ver: APP_VER };
})();
