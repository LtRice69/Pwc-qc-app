/* PWC Shop - QC papers made on the tablet at Send (Jan 2027):
   1. the checked-off Shipping Check List (only for a job that has a list)  2. the QC report.
   Same data the QC screens use: job = the lists the office PC sent, rep = the report being sent,
   S = statusFrom(every report of the job, this one included). Needs pdf-lib (pdf-lib.min.js, loaded on first use).
   PWCQCDocs.make({job, rep, S}) -> {qc:{name,bytes}, list:{name,bytes}|null} */
(function () {
  "use strict";
  var libP = null;
  function lib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    if (!libP) libP = new Promise(function (res, rej) { var s = document.createElement("script"); s.src = "pdf-lib.min.js"; s.onload = function () { res(window.PDFLib); }; s.onerror = function () { libP = null; rej(new Error("PDF maker missing")); }; document.head.appendChild(s); });
    return libP;
  }
  var clean = function (s) { return String(s == null ? "" : s).replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF]/g, ""); };
  var z = function (n) { return String(n).padStart(2, "0"); };
  var when = function (t) { var d = new Date(t), h = d.getHours(); return (d.getMonth() + 1) + "/" + d.getDate() + "/" + String(d.getFullYear()).slice(2) + " " + ((h % 12) || 12) + ":" + z(d.getMinutes()) + (h < 12 ? " AM" : " PM"); };
  var stamp = function (t, by) { var d = new Date(t); return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()) + "_" + z(d.getHours()) + z(d.getMinutes()) + "_" + String(by || "").replace(/[^A-Za-z0-9]/g, ""); };
  var safe = function (s) { return String(s || "").replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim(); };

  /* a small page writer: text, wrapping, page breaks, a running header */
  function Writer(L, doc, F, FB, head) {
    var W = 612, H = 792, M = 36, rgb = L.rgb, self = this; this.W = W; this.M = M; this.pg = null; this.y = 0; this.n = 0; this.F = F; this.FB = FB; this.rgb = rgb;
    this.page = function () { self.pg = doc.addPage([W, H]); self.n++; self.y = H - M; if (self.n > 1 && head) { self.text(head, M, 8.5, false, rgb(0.4, 0.4, 0.4)); self.y -= 14; } };
    this.need = function (h) { if (self.y - h < M + 14) self.page(); };
    this.text = function (s, x, sz, b, col) { self.pg.drawText(clean(s), { x: x, y: self.y, size: sz || 10, font: b ? FB : F, color: col || rgb(0.1, 0.1, 0.1) }); };
    this.fit = function (s, max, sz, b) { s = clean(s); var f = b ? FB : F; if (f.widthOfTextAtSize(s, sz) <= max) return s; while (s.length > 1 && f.widthOfTextAtSize(s + "...", sz) > max) s = s.slice(0, -1); return s + "..."; };
    this.wrap = function (s, max, sz) { var out = [], line = ""; clean(s).split(/\s+/).forEach(function (w) { var t = line ? line + " " + w : w; if (F.widthOfTextAtSize(t, sz) > max && line) { out.push(line); line = w; } else line = t; }); if (line) out.push(line); return out; };
    this.para = function (s, x, sz, max, col) { self.wrap(s, max || W - M - x, sz || 10).forEach(function (l) { self.need(sz + 4); self.text(l, x, sz, false, col); self.y -= (sz || 10) + 3; }); };
    this.bar = function (s, right) { self.need(34); self.pg.drawRectangle({ x: M, y: self.y - 5, width: W - 2 * M, height: 18, color: rgb(0.92, 0.9, 0.86) }); self.text(s, M + 6, 11, true); if (right) self.text(right, W - M - 6 - F.widthOfTextAtSize(clean(right), 9), 9); self.y -= 22; };
    /* a check box: "yes" = tick, "no" = X, anything else = empty */
    this.box = function (x, v, size) { var s = size || 10, y = self.y - 1.5, p = self.pg; p.drawRectangle({ x: x, y: y, width: s, height: s, borderColor: rgb(0.15, 0.15, 0.15), borderWidth: 0.9 });
      if (v === "yes") { p.drawLine({ start: { x: x + s * 0.18, y: y + s * 0.5 }, end: { x: x + s * 0.42, y: y + s * 0.2 }, thickness: 1.6, color: rgb(0.05, 0.42, 0.18) }); p.drawLine({ start: { x: x + s * 0.42, y: y + s * 0.2 }, end: { x: x + s * 0.86, y: y + s * 0.84 }, thickness: 1.6, color: rgb(0.05, 0.42, 0.18) }); }
      if (v === "no") { p.drawLine({ start: { x: x + s * 0.2, y: y + s * 0.2 }, end: { x: x + s * 0.8, y: y + s * 0.8 }, thickness: 1.6, color: rgb(0.72, 0.1, 0.1) }); p.drawLine({ start: { x: x + s * 0.2, y: y + s * 0.8 }, end: { x: x + s * 0.8, y: y + s * 0.2 }, thickness: 1.6, color: rgb(0.72, 0.1, 0.1) }); } };
    this.rule = function () { self.pg.drawLine({ start: { x: M, y: self.y + 9 }, end: { x: W - M, y: self.y + 9 }, thickness: 0.4, color: rgb(0.78, 0.76, 0.72) }); };
    this.foot = function (txt) { var ps = doc.getPages(); ps.forEach(function (p, i) { p.drawText(clean(txt + "   Page " + (i + 1) + " of " + ps.length), { x: M, y: 20, size: 8, font: F, color: rgb(0.45, 0.45, 0.45) }); }); };
    this.page();
  }

  /* ---------- 1. checked-off Shipping Check List ----------
     Same page as the office PC's Shipping Check List (PWC Custom App > Shipping): header boxes, HARDWARE and
     LOOSE PARTS tables, then the CABINETS page by room, with # | PART | ROOM # | SIZE | QTY | COUNTED | SHIPPED | REVIEWED | NOTE.
     Filled in from QC:  REVIEWED = passed QC (X = failed),  SHIPPED = loaded on the truck,  COUNTED = the qty that was checked,
     NOTE = pallet and who checked it, or why it failed.  job.sheet (sent by the PC from 4.9.8) carries the header boxes. */
  async function listPdf(o) {
    var L = await lib(), job = o.job, rep = o.rep, S = o.S || { items: {}, pallets: {}, loadQ: {}, hwDone: {} }, sh = job.sheet || {}, co = sh.co || {}, dl = sh.deliv || {};
    var doc = await L.PDFDocument.create(), rgb = L.rgb;
    var F = await doc.embedFont(L.StandardFonts.Helvetica), FB = await doc.embedFont(L.StandardFonts.HelveticaBold), T = await doc.embedFont(L.StandardFonts.TimesRoman), TB = await doc.embedFont(L.StandardFonts.TimesRomanBold);
    var W = 612, H = 792, M = 32, CW = W - 2 * M, RH = 20, black = rgb(0, 0, 0), grey = rgb(0.45, 0.45, 0.45), light = rgb(0.91, 0.91, 0.91), mid = rgb(0.55, 0.55, 0.55), red = rgb(0.72, 0.1, 0.1);
    var pg = null, y = 0, pageNo = 0, title = clean(sh.title || "PACKING LIST"), logo = clean(co.logo || "PWC"), multi = (job.loads || 1) > 1;
    var text = function (t, x, yy, size, font, color) { pg.drawText(clean(t), { x: x, y: yy, size: size, font: font, color: color || black }); };
    var fit = function (t, font, size, max, min) { t = clean(t); var q = size; while (q > min && font.widthOfTextAtSize(t, q) > max) q -= 0.5; return q; };
    var cut = function (t, font, size, max) { t = clean(t); if (font.widthOfTextAtSize(t, size) <= max) return t; while (t.length > 1 && font.widthOfTextAtSize(t + "...", size) > max) t = t.slice(0, -1); return t + "..."; };
    var lines = function (t, font, size, max, n) { var out = [], cur = ""; clean(t).split(/\s+/).forEach(function (w) { var k = cur ? cur + " " + w : w; if (font.widthOfTextAtSize(k, size) > max && cur) { out.push(cur); cur = w; } else cur = k; }); if (cur) out.push(cur); if (out.length > n) { out = out.slice(0, n); out[n - 1] = cut(out[n - 1] + " ...", font, size, max); } return out; };
    var line = function (x1, y1, x2, y2, th, c) { pg.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: th, color: c || black }); };
    /* a 13pt box: "yes" = tick, "no" = X */
    var box = function (cx, cy, v) { var s = 13, x = cx - 6.5, yy = cy - 6.5; pg.drawRectangle({ x: x, y: yy, width: s, height: s, borderColor: black, borderWidth: 1.2, color: rgb(1, 1, 1) });
      if (v === "yes") { line(x + 2.6, yy + 6.6, x + 5.4, yy + 3, 1.8); line(x + 5.4, yy + 3, x + 10.6, yy + 10.4, 1.8); }
      if (v === "no") { line(x + 3, yy + 3, x + 10, yy + 10, 1.8, red); line(x + 3, yy + 10, x + 10, yy + 3, 1.8, red); } };
    var phN = {}; (rep.items || []).forEach(function (it) { var n = (it.photos || []).length + (it.labelPhoto || []).length; if (n) phN[it.key] = n; });
    var st = function (id) { var s = S.items[id], last = s && s.last; return { s: s, last: last, pass: !!(last && last.pass), fail: !!(last && !last.pass), loaded: !!(s && s.loaded), extra: phN[id] ? (phN[id] > 1 ? phN[id] + " photos" : "photo") : "" }; };
    var rows = (job.cabinets || []).concat(job.parts || []);
    var pcs = (job.parts || []).reduce(function (a, r) { return a + (r.qty || 1); }, 0), cabN = (job.cabinets || []).reduce(function (a, r) { return a + (r.qty || 1); }, 0);
    var roomsOf = function (list) { var out = [], cur = null; list.forEach(function (c) { var k = (multi ? "Load " + (c.load || 1) + " · " : "") + "Room: " + (c.room || "-"); if (!cur || cur.k !== k) { cur = { k: k, items: [] }; out.push(cur); } cur.items.push(c); }); return out; };
    var head = function (kind) {
      var big = kind === "first", lz = fit(logo, TB, big ? 32 : 24, big ? 78 : 58, 10), lw = Math.max(big ? 84 : 64, TB.widthOfTextAtSize(logo, lz) + 10);
      text(logo, M, y - (big ? 30 : 24), lz, TB);
      if (co.name) text(co.name, M + lw, y - 12, big ? 9.5 : 8.5, TB);
      if (co.address) text(co.address + (big || !co.phone ? "" : " · " + co.phone), M + lw, y - 23, 8, T);
      if (big && co.phone) text(co.phone, M + lw, y - 33, 8, T);
      text(title, W - M - FB.widthOfTextAtSize(title, big ? 15 : 13), y - 16, big ? 15 : 13, FB);
      var sub = (big ? "Hardware and Loose Parts" : "Cabinets") + " · checked off at QC"; text(sub, W - M - FB.widthOfTextAtSize(sub, 8), y - 28, 8, FB);
      y -= big ? 42 : 34; line(M, y, W - M, y, 2);
      var bh = 32, w1 = CW * 0.5, w2 = CW * 0.2, w3 = CW * 0.15;
      pg.drawRectangle({ x: M, y: y - bh, width: CW, height: bh, borderColor: black, borderWidth: 1.2 });
      [w1, w1 + w2, w1 + w2 + w3].forEach(function (dx) { line(M + dx, y, M + dx, y - bh, 0.8); });
      text("JOB", M + 6, y - 9, 6.5, F, grey); if (sh.phase) { var ph = "PHASE / SCHOOL: " + sh.phase; text(ph, M + 30, y - 9, fit(ph, F, 6.5, w1 - 40, 5), F); }
      text(job.name, M + 6, y - 25, fit(job.name, FB, 14, w1 - 12, 8), FB);
      text("SHIP DATE", M + w1 + 6, y - 9, 6.5, F, grey); if (sh.shipDate) text(sh.shipDate, M + w1 + 6, y - 25, fit(sh.shipDate, FB, 11, w2 - 10, 7), FB);
      if (big) { text("LOOSE PIECES", M + w1 + w2 + 6, y - 9, 6.5, F, grey); if (pcs) text(String(pcs), M + w1 + w2 + 6, y - 25, 11, FB); }
      else { text("ROOMS", M + w1 + w2 + 6, y - 9, 6.5, F, grey); text(String(roomsOf(job.cabinets || []).length), M + w1 + w2 + 6, y - 25, 11, FB); }
      text("CABINETS", M + w1 + w2 + w3 + 6, y - 9, 6.5, F, grey); if (cabN) text(String(cabN), M + w1 + w2 + w3 + 6, y - 25, 11, FB);
      y -= bh;
      var dh = 44, d1 = CW * 0.56, d2 = CW * 0.24;
      pg.drawRectangle({ x: M, y: y - dh, width: CW, height: dh, borderColor: black, borderWidth: 1.2 });
      [d1, d1 + d2].forEach(function (dx) { line(M + dx, y, M + dx, y - dh, 0.8); });
      text("SHIP TO", M + 6, y - 9, 6.5, F, grey); String(dl.ship || "").split("\n").slice(0, 3).forEach(function (l, i) { text(cut(l, F, 8.5, d1 - 12), M + 6, y - 20 - i * 10, 8.5, F); });
      text("SITE CONTACT", M + d1 + 6, y - 9, 6.5, F, grey); if (dl.contact) text(cut(dl.contact, FB, 10, d2 - 10), M + d1 + 6, y - 24, 10, FB);
      text("PHONE", M + d1 + d2 + 6, y - 9, 6.5, F, grey); if (dl.phone) text(cut(dl.phone, FB, 10, CW - d1 - d2 - 10), M + d1 + d2 + 6, y - 24, 10, FB);
      y -= dh;
      var nh = 20; pg.drawRectangle({ x: M, y: y - nh, width: CW, height: nh, borderColor: black, borderWidth: 1.2 });
      text("DELIVERY NOTE", M + 6, y - 12.5, 6.5, F, grey); if (dl.note) text(dl.note, M + 74, y - 13, fit(dl.note, FB, 9.5, CW - 84, 6.5), FB);
      y -= nh;
      /* QC strip: who, when, the counts, and what the marks mean */
      var qh = 20, nP = rows.filter(function (r) { return st(r.id).pass; }).length, nF = rows.filter(function (r) { return st(r.id).fail; }).length, nL = rows.filter(function (r) { return st(r.id).loaded; }).length;
      pg.drawRectangle({ x: M, y: y - qh, width: CW, height: qh, color: rgb(0.96, 0.96, 0.96), borderColor: black, borderWidth: 1.2 });
      text("QC", M + 6, y - 12.5, 6.5, F, grey); var qs = "by " + rep.by + "  " + when(rep.t) + "   ·   " + rows.length + " lines:  " + nP + " reviewed,  " + nF + " failed,  " + nL + " loaded"; text(qs, M + 22, y - 13, fit(qs, FB, 9, CW * 0.6, 6.5), FB, nF ? red : black);
      var kx = W - M - 150; box(kx, y - 10, "yes"); text("= done", kx + 10, y - 12.5, 7, F); box(kx + 50, y - 10, "no"); text("= failed QC", kx + 60, y - 12.5, 7, F);
      y -= qh + 11;
    };
    var newPage = function (kind) { pg = doc.addPage([W, H]); pageNo++; y = H - M; if (kind) { head(kind); return; }
      text(logo + "  " + title, M, y - 10, 9, FB); var jn = job.name + "  (continued)"; text(jn, W - M - FB.widthOfTextAtSize(clean(jn), 9), y - 10, 9, FB); y -= 16; line(M, y, W - M, y, 1.5); y -= 6; };
    var tableHeader = function (t, note, cl) { pg.drawRectangle({ x: M, y: y - 15, width: CW, height: 15, color: light, borderColor: black, borderWidth: 1.2 });
      text(t, M + 6, y - 11, 9.5, FB); text(note, W - M - F.widthOfTextAtSize(clean(note), 7) - 6, y - 10.5, 7, F); y -= 15;
      pg.drawRectangle({ x: M, y: y - 12, width: CW, height: 12, borderColor: black, borderWidth: 1 });
      cl.forEach(function (c) { var center = ["no", "qty", "cnt", "shp", "rev"].indexOf(c.k) >= 0, tw = FB.widthOfTextAtSize(c.h, 6); text(c.h, center ? c.x + (c.w - tw) / 2 : c.x + 4, y - 8.5, 6, FB); if (c.x > M) line(c.x, y, c.x, y - 12, 0.6); });
      y -= 12; };
    var grid = function (cl, top, bot) { pg.drawRectangle({ x: M, y: bot, width: CW, height: top - bot, borderColor: mid, borderWidth: 0.5 }); cl.forEach(function (c) { if (c.x > M) line(c.x, top, c.x, bot, 0.5, mid); }); line(M, top, M, bot, 1.2); line(W - M, top, W - M, bot, 1.2); };
    var center = function (t, c, cy, size, font, color) { t = clean(t); text(t, c.x + (c.w - font.widthOfTextAtSize(t, size)) / 2, cy, size, font, color); };
    /* the three QC columns + note for one line. q = st(id) for a cabinet / part, or {hw: "Yes"|"No"|"N/A"|"", loaded} for hardware */
    var marks = function (cl, q, qty, cy, bot) { var C = {}; cl.forEach(function (c) { C[c.k] = c; });
      var done = q.pass || q.fail, note = "";
      if (q.pass) center(String(qty || 1), C.cnt, cy - 4, 11, FB);
      if (q.na) center("N/A", C.rev, cy - 3, 8, FB); else box(C.rev.x + C.rev.w / 2, cy, q.pass ? "yes" : q.fail ? "no" : "");
      box(C.shp.x + C.shp.w / 2, cy, q.loaded ? "yes" : "");
      if (q.fail) note = "FAILED: " + (q.last && q.last.comment || q.why || "see QC report"); else if (done || q.by) note = [q.s && q.s.pallet, (q.last && q.last.by) || q.by].filter(Boolean).join(" · ");
      if (q.extra) note = [note, q.extra].filter(Boolean).join(" · ");
      lines(note, F, 6.5, C.note.w - 6, 2).forEach(function (l, i, all) { text(l, C.note.x + 3, bot + (all.length === 1 ? 7.5 : 11 - i * 7.5), 6.5, F, q.fail ? red : black); }); };
    var tail = function (label) { if (y - 82 < 18) newPage();
      pg.drawRectangle({ x: M, y: y - 46, width: CW, height: 46, borderColor: black, borderWidth: 1.2 }); text("SHORTAGES / DAMAGE / REMARKS" + (label ? " - " + label : ""), M + 6, y - 9, 6.5, F, grey);
      var rem = []; rows.forEach(function (r) { var q = st(r.id); if (q.fail) rem.push(r.num + " failed QC" + (q.last.comment ? ": " + q.last.comment : "")); });
      var lq = S.loadQ || {}; Object.keys(lq).forEach(function (l) { rem.push((multi ? "Load " + l + ": " : "") + "hanging cleat / toe kick " + (lq[l].cleat || "-") + ", installation print " + (lq[l].print || "-")); });
      lines(rem.join("   |   "), F, 7.5, CW - 14, 3).forEach(function (l, i) { text(l, M + 6, y - 20 - i * 9, 7.5, F); });
      y -= 70; var SO = (sh.signoff && sh.signoff.length ? sh.signoff : ["Packed by", "Checked by", "Driver", "Received by", "Date"]).slice(0, 6), sw = (CW - (SO.length - 1) * 12) / SO.length;
      SO.forEach(function (l, k) { var sx = M + k * (sw + 12); if (/^checked by$/i.test(l)) text(rep.by + "  " + when(rep.t), sx + 2, y + 3, fit(rep.by + "  " + when(rep.t), FB, 9, sw - 4, 6), FB); line(sx, y, sx + sw, y, 1.2); text(l.toUpperCase(), sx, y - 9, 6.5, F); });
      y -= 20; };
    var setX = function (cl, flex) { cl[flex].w = CW - cl.reduce(function (a, c) { return a + c.w; }, 0); var x = M; cl.forEach(function (c) { c.x = x; x += c.w; }); return cl; };
    var cols = setX([{ k: "no", w: 20, h: "#" }, { k: "part", w: 0, h: "PART" }, { k: "room", w: 74, h: "ROOM #" }, { k: "size", w: 88, h: "SIZE" }, { k: "qty", w: 40, h: "QTY" }, { k: "cnt", w: 46, h: "COUNTED" }, { k: "shp", w: 44, h: "SHIPPED" }, { k: "rev", w: 48, h: "REVIEWED" }, { k: "note", w: 70, h: "NOTE" }], 1);
    var section = function (t, list, note, each) { if (!list.length) return; if (y - 15 - 12 - RH * 2 < M + 20) newPage(); tableHeader(t, note, cols);
      list.forEach(function (r, i) { if (y - RH < M + 14) { line(M, y, W - M, y, 1.2); newPage(); tableHeader(t + " (cont.)", "", cols); }
        var top = y, bot = y - RH, cy = bot + RH / 2; grid(cols, top, bot); center(String(i + 1), cols[0], cy - 2.5, 7, F, grey);
        var pw = cols[1].w - 8; text(r.part, cols[1].x + 4, cy - 3.2, fit(r.part, FB, 9.5, pw, 6.5), FB);
        if (r.room) text(r.room, cols[2].x + 4, cy - 3, fit(r.room, F, 8.5, cols[2].w - 8, 6), F);
        if (r.size) text(r.size, cols[3].x + 4, cy - 3, fit(r.size, FB, 8.5, cols[3].w - 8, 6), FB);
        if (r.qty !== "" && r.qty != null) center(String(r.qty), cols[4], cy - 4, 11, FB);
        marks(cols, each(r), r.qty, cy, bot); y = bot; });
      line(M, y, W - M, y, 1.2); y -= 10; };
    /* hardware lines: the PC's own rows when it sent them (job.sheet.hw), else the names; the tablet's answers are matched by name */
    var hwRep = rep.hw, hwDone = S.hwDone || {}, hwBy = hwRep ? rep.by : (Object.keys(hwDone).length ? hwDone[Object.keys(hwDone)[0]].by : ""), nm = function (v) { return String(v || "").toLowerCase().replace(/[^a-z0-9]/g, ""); };
    var hwRows = (sh.hw && sh.hw.length ? sh.hw : (job.hardware || []).map(function (n) { return { part: n }; })).map(function (r) { return { part: [r.part, sh.hw && sh.hw.length ? "" : ""].join(""), room: r.room || "", size: r.size || "", qty: r.qty == null ? "" : r.qty, key: nm([r.part, r.size].filter(Boolean).join(" ")) }; });
    var hwAns = {}; if (hwRep) hwRep.items.forEach(function (x) { hwAns[nm(x.name)] = x; });
    newPage("first");
    section("HARDWARE", hwRows, hwRows.length + " line" + (hwRows.length === 1 ? "" : "s") + (hwRep ? " · checked in this report" : hwBy ? " · checked earlier by " + hwBy : " · not checked yet"), function (r) { var a = hwAns[r.key] || hwAns[nm(r.part)], v = a ? a.val : "";
      return { pass: v === "Yes", fail: v === "No", na: v === "N/A", loaded: !!(hwRep && hwRep.loaded === true && v === "Yes"), by: v ? rep.by : "", why: "missing", extra: a ? [a.qty ? "qty " + a.qty : "", a.keyNo ? "key # " + a.keyNo : "", (a.photos || []).length ? "photo" : ""].filter(Boolean).join(" ") : "" }; });
    var loose = (job.parts || []).map(function (r) { return { id: r.id, part: r.num, room: (multi ? "L" + (r.load || 1) + " " : "") + (r.room || ""), size: r.name || "", qty: r.qty || 1 }; });
    section("LOOSE PARTS", loose, loose.length + " line" + (loose.length === 1 ? "" : "s") + (pcs ? " · " + pcs + " pieces" : ""), function (r) { return st(r.id); });
    var cabs = job.cabinets || [];
    /* checked at QC but not on the office list */
    var known = {}; rows.forEach(function (r) { known[r.id] = 1; }); var extra = Object.keys(S.items).filter(function (k) { return !known[k]; }).map(function (k) { var s = S.items[k]; return { id: k, part: [s.num, s.name].filter(Boolean).join(" "), room: s.room || "", size: "", qty: "" }; });
    section("ADDED AT QC (NOT ON THE LIST)", extra, extra.length + " line" + (extra.length === 1 ? "" : "s"), function (r) { return st(r.id); });
    tail(cabs.length ? "HARDWARE AND LOOSE PARTS" : "");
    if (cabs.length) {
      newPage("cab");
      var cc = setX([{ k: "no", w: 32, h: "ID" }, { k: "name", w: 0, h: "CABINET" }, { k: "size", w: 132, h: "W x H x D" }, { k: "qty", w: 34, h: "QTY" }, { k: "cnt", w: 46, h: "COUNTED" }, { k: "shp", w: 44, h: "SHIPPED" }, { k: "rev", w: 48, h: "REVIEWED" }, { k: "note", w: 70, h: "NOTE" }], 1), groups = roomsOf(cabs);
      tableHeader("CABINETS", cabN + " cabinet" + (cabN === 1 ? "" : "s") + " · " + groups.length + " room" + (groups.length === 1 ? "" : "s"), cc);
      groups.forEach(function (g) {
        if (y - 14 - RH < M + 14) { line(M, y, W - M, y, 1.2); newPage(); tableHeader("CABINETS (cont.)", "", cc); }
        pg.drawRectangle({ x: M, y: y - 14, width: CW, height: 14, color: rgb(0.95, 0.95, 0.95), borderColor: black, borderWidth: 0.9 }); text(g.k, M + 6, y - 10, 8, FB);
        var gp = g.items.filter(function (c) { return st(c.id).pass; }).length, gt = gp + " of " + g.items.length + " reviewed"; text(gt, W - M - 6 - F.widthOfTextAtSize(gt, 7), y - 10, 7, F); y -= 14;
        g.items.forEach(function (c) { if (y - RH < M + 14) { line(M, y, W - M, y, 1.2); newPage(); tableHeader("CABINETS (cont.)", "", cc); }
          var top = y, bot = y - RH, cy = bot + RH / 2; grid(cc, top, bot);
          text(cut(c.num, FB, 8.5, cc[0].w - 6), cc[0].x + 4, cy - 3, 8.5, FB); text(c.name || "", cc[1].x + 4, cy - 3.2, fit(c.name || "", FB, 9.5, cc[1].w - 8, 6), FB);
          if (c.size) text(c.size, cc[2].x + 4, cy - 3, fit(c.size, FB, 8.5, cc[2].w - 8, 6), FB);
          center(String(c.qty || 1), cc[3], cy - 4, 11, FB); marks(cc, st(c.id), c.qty, cy, bot); y = bot; });
      });
      line(M, y, W - M, y, 1.2); y -= 10; tail("CABINETS");
    }
    var ps = doc.getPages(); ps.forEach(function (p, k) { p.drawText(clean(logo + " Shipping Check List · " + job.name + " · checked off at QC"), { x: M, y: 16, size: 6.5, font: F, color: grey });
      var pt = "QC " + rep.by + " " + when(rep.t) + " · Page " + (k + 1) + " of " + ps.length; p.drawText(pt, { x: W - M - F.widthOfTextAtSize(pt, 6.5), y: 16, size: 6.5, font: F, color: grey }); });
    return doc.save();
  }

  /* ---------- 2. QC report ----------
     Laid out like the shop's own QC report form: a logo / company box on every page, Customer Name | Project Name,
     then boxes of rows with the answer on the left and its photos on the right:
     one block per pallet (Cabinet Number, Pass QC, Comment | Pallet Number, loaded photo | Quality Check Photo),
     one per loose part (Part Number, Part Label Photo ...), the hardware rows, Hanging Cleat/Toe Kick, Installation Print,
     Quality Control Done By + the hand-drawn initial, and the SIGN OFF page. */
  async function qcPdf(o) {
    var L = await lib(), job = o.job, rep = o.rep, S = o.S || { items: {}, pallets: {} }, rgb = L.rgb, co = (job.sheet && job.sheet.co) || {};
    var doc = await L.PDFDocument.create(), F = await doc.embedFont(L.StandardFonts.Helvetica), FB = await doc.embedFont(L.StandardFonts.HelveticaBold), TB = await doc.embedFont(L.StandardFonts.TimesRomanBold), TR = await doc.embedFont(L.StandardFonts.TimesRoman);
    var W = 612, H = 792, M = 24, CW = W - 2 * M, MID = M + CW / 2, black = rgb(0, 0, 0), red = rgb(0.72, 0.1, 0.1), grey = rgb(0.4, 0.4, 0.4), pg = null, y = 0, multi = (job.loads || 1) > 1;
    var coName = clean(co.name || "PREMIER WOODWORKING CONCEPTS, LTD");
    var text = function (t, x, yy, size, font, color) { pg.drawText(clean(t), { x: x, y: yy, size: size, font: font || F, color: color || black }); };
    var wrap = function (t, font, size, max) { var out = []; clean(t).split("\n").forEach(function (par) { var cur = ""; par.split(/\s+/).forEach(function (w) { var k = cur ? cur + " " + w : w; if (font.widthOfTextAtSize(k, size) > max && cur) { out.push(cur); cur = w; } else cur = k; }); out.push(cur); }); return out.length ? out : [""]; };
    var imgs = {}, embed = async function (p) { if (!p || !p.data) return null; if (imgs[p.id || p.data.length + p.data.slice(-24)]) return imgs[p.id || p.data.length + p.data.slice(-24)];
      try { var b = Uint8Array.from(atob(p.data.split(",")[1]), function (c) { return c.charCodeAt(0); }), im = /^data:image\/png/.test(p.data) ? await doc.embedPng(b) : await doc.embedJpg(b); imgs[p.id || p.data.length + p.data.slice(-24)] = im; return im; } catch (e) { return null; } };
    var head = function () { pg = doc.addPage([W, H]); y = H - 18; var hh = 76;
      pg.drawRectangle({ x: M, y: y - hh, width: CW, height: hh, borderColor: black, borderWidth: 1 }); pg.drawLine({ start: { x: MID, y: y }, end: { x: MID, y: y - hh }, thickness: 1, color: black });
      var lg = "P W C", lw = TB.widthOfTextAtSize(lg, 34); text(lg, M + (CW / 2 - lw) / 2, y - 40, 34, TB);
      var n1 = "PREMIER WOODWORKING", n2 = "CONCEPTS, LTD"; text(n1, M + (CW / 2 - TR.widthOfTextAtSize(n1, 9)) / 2, y - 53, 9, TR); text(n2, M + (CW / 2 - TR.widthOfTextAtSize(n2, 9)) / 2, y - 63, 9, TR);
      var r = function (t, yy, size, font) { t = clean(t); if (t) text(t, W - M - 14 - font.widthOfTextAtSize(t, size), yy, size, font); };
      r(coName, y - 16, 9.5, F); r(co.address || "", y - 31, 7.5, F); r(co.phone || "", y - 45, 7.5, F);
      y -= hh + 20; };
    var need = function (h) { if (y - h < 40) head(); };
    var TW = 62, TH = 47, GAP = 5;   /* photo thumbnails on the right side */
    /* one box: rows on the left [label, value, red?], a title + photo groups on the right [{label, photos}] */
    var block = async function (left, right, opt) { opt = opt || {};
      var lw = CW / 2, vx = opt.vx || 138, rowsH = 0, L2 = left.map(function (r) { var ls = r[1] == null || r[1] === "" ? [""] : wrap(String(r[1]), F, 8.5, (right ? lw : CW) - vx - 10); rowsH += Math.max(1, ls.length) * 11 + 4; return { k: r[0], ls: ls, red: r[2] }; });
      var G = []; for (var i = 0; i < (right || []).length; i++) { var g = right[i], im = []; for (var j = 0; j < (g.photos || []).length; j++) { var e = await embed(g.photos[j]); if (e) im.push(e); else if (g.photos[j] && !g.photos[j].data) im.push(null); } G.push({ label: g.label, im: im, big: g.big }); }
      var per = Math.floor((lw - 20) / (TW + GAP)) || 1, rh = 0; G.forEach(function (g) { var h2 = g.big ? 60 : TH, pr = g.big ? 1 : per; g.rows = Math.ceil(g.im.length / pr); g.h = 15 + g.rows * (h2 + GAP); rh += g.h; });
      var h = Math.max(rowsH + 10, rh + 8, opt.min || 0); need(h);
      pg.drawRectangle({ x: M, y: y - h, width: CW, height: h, borderColor: black, borderWidth: 1 }); if (right) pg.drawLine({ start: { x: MID, y: y }, end: { x: MID, y: y - h }, thickness: 1, color: black });
      var yy = y - 13; L2.forEach(function (r) { text(r.k, M + 12, yy, 7.5, FB); r.ls.forEach(function (l, n) { text(l, M + vx, yy - n * 11, 8.5, F, r.red ? red : black); }); yy -= Math.max(1, r.ls.length) * 11 + 4; });
      yy = y - 6; G.forEach(function (g) { text(g.label, MID + 10, yy - 8, g.head ? 9.5 : 7.5, FB); var w2 = g.big ? 150 : TW, h2 = g.big ? 60 : TH, pr = g.big ? 1 : per;
        g.im.forEach(function (im, n) { var cx = MID + (g.big ? 60 : 10) + (n % pr) * (w2 + GAP), cy = yy - 14 - Math.floor(n / pr) * (h2 + GAP);
          if (!im) { pg.drawRectangle({ x: cx, y: cy - h2, width: w2, height: h2, borderColor: grey, borderWidth: 0.5 }); text("sent", cx + 4, cy - h2 / 2, 7, F, grey); return; }
          var k = Math.min(w2 / im.width, h2 / im.height); pg.drawImage(im, { x: cx, y: cy - im.height * k, width: im.width * k, height: im.height * k }); });
        yy -= g.h; });
      y -= h; };
    var gap = function (n) { y -= n == null ? 8 : n; };
    var yn = function (v) { return v === true ? "Yes" : v === false ? "No" : (v || ""); };
    var items = rep.items || [], used = {};
    head();
    /* Customer Name | Project Name: "Customer - Project" is split at the first dash */
    var nm = String(job.name || ""), cut = nm.search(/\s[-\u2013]\s/), cust = cut > 0 ? nm.slice(0, cut) : "", proj = cut > 0 ? nm.slice(cut).replace(/^\s[-\u2013]\s/, "") : nm;
    need(30); pg.drawRectangle({ x: M, y: y - 26, width: CW, height: 26, borderColor: black, borderWidth: 1 }); pg.drawLine({ start: { x: MID, y: y }, end: { x: MID, y: y - 26 }, thickness: 1, color: black });
    text("Customer Name", M + 12, y - 16, 7.5, FB); text(cust, M + 138, y - 16, 8.5, F); text("Project Name", MID + 10, y - 16, 7.5, FB); text(wrap(proj, F, 8.5, CW / 2 - 130)[0], MID + 122, y - 16, 8.5, F);
    y -= 26;
    var dateLine = "QC date " + when(rep.t) + (multi ? "" : "");
    /* pallets */
    for (var pi = 0; pi < (rep.pallets || []).length; pi++) { var pl = rep.pallets[pi], on = items.filter(function (it) { return it.pallet === pl.pallet; }); on.forEach(function (it) { used[it.key] = 1; });
      var cabs = on.filter(function (it) { return it.kind !== "part"; }), parts = on.filter(function (it) { return it.kind === "part"; }), sp = S.pallets && S.pallets[pl.pallet] || {};
      var before = (sp.keys || pl.keys || []).filter(function (k) { return !on.some(function (it) { return it.key === k; }); }).map(function (k) { var s = S.items && S.items[k]; return s ? s.num : ""; }).filter(Boolean);
      var fails = cabs.filter(function (it) { return it.pass === false; }), notes = cabs.filter(function (it) { return it.comment; }).map(function (it) { return it.num + ": " + it.comment; });
      var itemPh = []; cabs.forEach(function (it) { (it.photos || []).forEach(function (p) { itemPh.push(p); }); });
      if (cabs.length || before.length || !parts.length) {
        await block([["Cabinet Number", cabs.map(function (it) { return it.num; }).concat(before).join(", ")], ["Pass QC", !cabs.length ? "" : fails.length ? "No: " + fails.map(function (it) { return it.num; }).join(", ") : "Yes", fails.length > 0], ["Comment", notes.join("\n"), fails.length > 0]], null, { vx: 300 });
        await block([["Pallet Number", pl.pallet + (multi ? "   (Load " + (pl.load || 1) + ")" : "")], ["Is the pallet loaded for delivery?", pl.loaded ? "Yes" : "No"], ["Pallet label needed", yn(pl.label)]], [{ label: "Quality Check Photo", photos: (pl.photos || []).concat(itemPh) }, { label: "Pallet Loaded into Vehicle Photo", photos: pl.loadPhotos || [] }], { vx: 150, min: 84 });
      }
      for (var q = 0; q < parts.length; q++) { var it = parts[q];
        await block([["Part Number", [it.num, it.name].filter(Boolean).join("  ")], ["Pallet Number", pl.pallet], ["Pass QC", it.pass === false ? "No" : "Yes", it.pass === false], ["Is the pallet loaded for delivery?", pl.loaded ? "Yes" : "No"], ["Comment", it.comment || "", it.pass === false]],
          [{ label: "Part Label Photo", photos: it.labelPhoto || [] }, { label: "Quality Check Photo", photos: it.photos && it.photos.length ? it.photos : (cabs.length ? [] : pl.photos || []) }, { label: "Pallet Loaded in Vehicle Photo", photos: cabs.length ? [] : pl.loadPhotos || [] }], { vx: 150 }); }
      gap(); }
    /* single checks, not on a pallet */
    var loose = items.filter(function (it) { return !used[it.key]; });
    for (var li = 0; li < loose.length; li++) { var it2 = loose[li];
      await block([[it2.kind === "part" ? "Part Number" : "Cabinet Number", [it2.num, it2.name].filter(Boolean).join("  ")], ["Pallet Number", ""], ["Pass QC", it2.pass === false ? "No" : "Yes", it2.pass === false], ["Comment", it2.comment || "", it2.pass === false]], [{ label: "Part Label Photo", photos: it2.labelPhoto || [] }, { label: "Quality Check Photo", photos: it2.photos || [] }], { vx: 150 }); }
    if (loose.length) gap();
    /* hardware */
    if (rep.hw) { var hw = rep.hw;
      for (var hi = 0; hi < hw.items.length; hi++) { var x = hw.items[hi], rows = [[x.name, (x.val || "") + (x.qty ? "   qty " + x.qty : ""), x.val === "No"]]; if (/key/i.test(x.name)) rows.push([x.name + " Number", x.keyNo || ""]);
        await block(rows, [{ label: x.name + " Photo", photos: x.photos || [] }], { vx: 150 }); }
      await block([["Special Order Part", hw.special && hw.special.text ? "Yes" : "No"], ["Special Order Part", hw.special && hw.special.text || ""]], [{ label: "Special Order Part Photo", photos: hw.special && hw.special.photos || [] }], { vx: 150 });
      await block([["Is the pallet loaded for delivery?", yn(hw.loaded)], ["Comment/Note", hw.note || ""]], [{ label: "Pallet Loaded into Vehicle", photos: hw.loadedPhotos || [] }, { label: "Additional Photo As Needed", photos: hw.extraPhotos || [] }], { vx: 150 }); }
    for (var qi = 0; qi < (rep.loadQ || []).length; qi++) { var lq = rep.loadQ[qi], pre = multi ? "Load " + lq.load + ": " : "";
      await block([[pre + "Hanging Cleat/Toe Kick", lq.cleat || ""]], [{ label: "Hanging Cleat/Toe Kick Photo", photos: [] }], { vx: 150 });
      await block([[pre + "Installation Print", lq.print || ""]], [{ label: "Installation Print Photo", photos: lq.printPhoto || [] }], { vx: 150 }); }
    await block([["Quality Control Done By", rep.by + "      " + when(rep.t)]], [{ label: "Initial", photos: rep.sig ? [{ id: "sig", data: rep.sig }] : [], big: true }], { vx: 150, min: 70 });
    /* sign off page */
    head(); var so = "SIGN OFF"; text(so, M + (CW - FB.widthOfTextAtSize(so, 10)) / 2, y + 2, 10, FB); y -= 8;
    await block([["Acknowledgment", ""], ["", "I acknowledge that I have reviewed and inspected the product/work for quality assurance. All necessary checks have been completed, and any discrepancies have been addressed accordingly."], ["", "Thank You"]], [{ label: "Signature", photos: rep.sig ? [{ id: "sig", data: rep.sig }] : [], big: true }], { vx: 12, min: 96 });
    var ps = doc.getPages(); ps.forEach(function (p, i) { var t = "Page " + (i + 1); p.drawText(t, { x: W - M - 6 - F.widthOfTextAtSize(t, 7), y: 22, size: 7, font: F, color: black }); p.drawText(clean("QC report - " + job.name + " - " + rep.by + " " + when(rep.t)), { x: M, y: 22, size: 6.5, font: F, color: grey }); });
    return doc.save();
  }

  async function make(o) {
    var base = "QC_" + stamp(o.rep.t, o.rep.by), out = { qc: { name: base + ".pdf", bytes: await qcPdf(o) }, list: null };
    if (o.job && o.job.hasList && ((o.job.cabinets || []).length || (o.job.parts || []).length)) out.list = { name: base + "_Shipping_Check_List.pdf", bytes: await listPdf(o) };
    return out;
  }
  window.PWCQCDocs = { make: make, stamp: stamp, safe: safe };
})();
