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
    var needOf = {}; (job.cabinets || []).concat(job.parts || []).forEach(function (r) { needOf[r.id] = +r.qty || 1; });
    var phN = {}; (rep.items || []).forEach(function (it) { var n = (it.photos || []).length + (it.labelPhoto || []).length; if (n) phN[it.key] = n; });
    var st = function (id) { var s = S.items[id], last = s && s.last; return { s: s, last: last, pass: !!(last && last.pass), fail: !!(last && !last.pass), loaded: !!(s && s.loaded), got: s && s.count, need: needOf[id], extra: phN[id] ? (phN[id] > 1 ? phN[id] + " photos" : "photo") : "" }; };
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
      /* only a number somebody counted; a single piece that passed is 1 */
      var got = q.got != null && q.got !== "" ? q.got : q.pass && !q.hw && +(qty || 1) === 1 ? "1" : "", dif = got !== "" && q.need ? +got - q.need : 0;
      if (q.pass && got !== "") center(String(got), C.cnt, cy - 4, 11, FB, dif < 0 ? red : black);
      if (q.na) center("N/A", C.rev, cy - 3, 8, FB); else box(C.rev.x + C.rev.w / 2, cy, q.pass ? "yes" : q.fail ? "no" : "");
      box(C.shp.x + C.shp.w / 2, cy, q.loaded ? "yes" : "");
      if (q.fail && q.hw) note = [q.why.toUpperCase(), q.by].filter(Boolean).join(" · "); else if (q.fail) note = "FAILED: " + (q.last && q.last.comment || q.why || "see QC report"); else if (done || q.by) note = [q.s && q.s.pallet, (q.last && q.last.by) || q.by].filter(Boolean).join(" · ");
      if (dif && !q.fail) note = [dif < 0 ? -dif + " SHORT" : dif + " extra", note].filter(Boolean).join(" · ");
      if (q.extra) note = [note, q.extra].filter(Boolean).join(" · ");
      lines(note, F, 6.5, C.note.w - 6, 2).forEach(function (l, i, all) { text(l, C.note.x + 3, bot + (all.length === 1 ? 7.5 : 11 - i * 7.5), 6.5, F, q.fail || dif < 0 ? red : black); }); };
    var tail = function (label) { if (y - 82 < 18) newPage();
      pg.drawRectangle({ x: M, y: y - 46, width: CW, height: 46, borderColor: black, borderWidth: 1.2 }); text("SHORTAGES / DAMAGE / REMARKS" + (label ? " - " + label : ""), M + 6, y - 9, 6.5, F, grey);
      var rem = []; rows.forEach(function (r) { var q = st(r.id); if (q.fail) rem.push(r.num + " failed QC" + (q.last.comment ? ": " + q.last.comment : "")); else if (q.pass && q.got && +q.got < q.need) rem.push(r.num + " " + (q.need - q.got) + " short"); });
      if (rep.hw) rep.hw.items.forEach(function (x) { if (x.val === "Yes" && x.need && x.qty && +x.qty < x.need) rem.push(x.name + " " + (x.need - x.qty) + " short"); else if (x.val === "No") rem.push(x.name + " missing"); });
      (rep.loadQ || []).forEach(function (l) { (l.std || []).forEach(function (x) { if (x.val === "No") rem.push(x.name + " missing"); }); });
      var lq = S.loadQ || {}; Object.keys(lq).forEach(function (l) { rem.push((multi ? "Load " + l + ": " : "") + (lq[l].toe ? "hanging cleat " + lq[l].cleat + (lq[l].cleatQty ? " (" + lq[l].cleatQty + ")" : "") + ", toe kick " + lq[l].toe + (lq[l].toeQty ? " (" + lq[l].toeQty + ")" : "") : "hanging cleat / toe kick " + (lq[l].cleat || "-")) + ", installation print " + (lq[l].print || "-") + (lq[l].scribe ? ", upper ceiling scribe " + lq[l].scribe + (lq[l].scribeQty ? " (" + lq[l].scribeQty + ")" : "") : "")); });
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
    var hwN = {}; hwRows.forEach(function (r) { hwN[r.key] = (hwN[r.key] || 0) + 1; });
    var hwAns = {}; if (hwRep) hwRep.items.forEach(function (x) { hwAns[nm(x.name)] = x; });
    newPage("first");
    section("HARDWARE", hwRows, hwRows.length + " line" + (hwRows.length === 1 ? "" : "s") + (hwRep ? " · checked in this report" : hwBy ? " · checked earlier by " + hwBy : " · not checked yet"), function (r) { var a = hwAns[r.key] || hwAns[nm(r.part)], v = a ? a.val : "";
      var one = (hwN[r.key] || 0) < 2, same = a && a.need && +a.qty === a.need;   /* the same part on several lines is counted once, together */
      return { hw: true, got: v !== "Yes" ? "" : one ? (/^\d+$/.test(a.qty || "") ? a.qty : "") : same ? parseInt(r.qty, 10) || "" : "", need: one && a ? a.need : 0, pass: v === "Yes", fail: v === "No", na: v === "N/A", loaded: !!(hwRep && hwRep.loaded === true && v === "Yes"), by: v ? rep.by : "", why: "missing", extra: a ? [a.qty && !one && !same ? "counted " + a.qty + " of " + a.need + " in all" : a.qty && !/^\d+$/.test(a.qty) ? "qty " + a.qty : "", a.keyNo ? "key # " + a.keyNo : "", (a.photos || []).length ? "photo" : ""].filter(Boolean).join(" ") : "" }; });
    var loose = (job.parts || []).map(function (r) { return { id: r.id, part: r.num, room: (multi ? "L" + (r.load || 1) + " " : "") + (r.room || ""), size: r.name || "", qty: r.qty || 1 }; });
    section("LOOSE PARTS", loose, loose.length + " line" + (loose.length === 1 ? "" : "s") + (pcs ? " · " + pcs + " pieces" : ""), function (r) { return st(r.id); });
    var cabs = job.cabinets || [];
    /* checked at QC but not on the office list */
    var known = {}; rows.forEach(function (r) { known[r.id] = 1; }); var extra = Object.keys(S.items).filter(function (k) { return !known[k]; }).map(function (k) { var s = S.items[k]; return { id: k, part: [s.num, s.name].filter(Boolean).join(" "), room: s.room || "", size: "", qty: "" }; });
    section("ADDED AT QC (NOT ON THE LIST)", extra, extra.length + " line" + (extra.length === 1 ? "" : "s"), function (r) { return st(r.id); });
    /* the standard hardware questions of the Sign off page: what is in the box, or missing. N/A ones go in one line. */
    Object.keys(S.loadQ || {}).forEach(function (l) { var q = S.loadQ[l], std = q.std || []; if (!std.length) return; var rows2 = std.filter(function (x) { return x.val === "Yes" || x.val === "No"; }), na = std.filter(function (x) { return x.val === "N/A"; }).map(function (x) { return x.name; });
      section("STANDARD HARDWARE" + (multi ? " - LOAD " + l : ""), rows2.map(function (x) { return { part: x.name, room: "", size: "", qty: "", x: x }; }), "asked at sign off · " + rows2.length + " of " + std.length + " needed", function (r) { return { hw: true, pass: r.x.val === "Yes", fail: r.x.val === "No", why: "missing", by: q.by === "(this report)" ? rep.by : q.by, extra: [r.x.qty ? "qty " + r.x.qty : "", r.x.keyNo ? (/key/i.test(r.x.name) ? "key # " : "") + r.x.keyNo : "", (r.x.photos || []).length ? "photo" : ""].filter(Boolean).join(" ") }; });
      if (na.length) { if (y - 24 < M + 14) newPage(); lines("Standard hardware" + (multi ? ", load " + l : "") + " not needed (N/A): " + na.join(", "), F, 7.5, CW, 2).forEach(function (t, i) { text(t, M, y - 2 - i * 9, 7.5, F, grey); }); y -= 24; } });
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

  /* ---------- 2. QC report (new look) ----------
     Everything the shop's own QC form asks, in reading order: job and result at the top, failed items with big photos first,
     then one card per pallet, loose items, hardware, load checks, and the sign off. Empty rows are left out. Reads well in black and white. */
  async function qcPdf(o) {
    var L = await lib(), job = o.job, rep = o.rep, S = o.S || { items: {}, pallets: {} }, rgb = L.rgb, co = (job.sheet && job.sheet.co) || {};
    var doc = await L.PDFDocument.create(), F = await doc.embedFont(L.StandardFonts.Helvetica), FB = await doc.embedFont(L.StandardFonts.HelveticaBold), TB = await doc.embedFont(L.StandardFonts.TimesRomanBold);
    var W = 612, H = 792, O = 36, OW = W - 2 * O, M = 46, CW = W - 2 * M, BOT = 44, pg = null, y = 0, multi = (job.loads || 1) > 1;
    var ink = rgb(0.12, 0.13, 0.15), grey = rgb(0.42, 0.44, 0.47), line = rgb(0.82, 0.82, 0.81), soft = rgb(0.955, 0.95, 0.94), white = rgb(1, 1, 1), brown = rgb(0.48, 0.29, 0.15), green = rgb(0.1, 0.45, 0.23), greenS = rgb(0.9, 0.96, 0.92), red = rgb(0.74, 0.11, 0.09), redS = rgb(0.995, 0.93, 0.92), amber = rgb(0.58, 0.36, 0);
    var wd = function (t, size, font) { return (font || F).widthOfTextAtSize(clean(t), size); };
    var text = function (t, x, yy, size, font, color) { pg.drawText(clean(t), { x: x, y: yy, size: size, font: font || F, color: color || ink }); };
    var right = function (t, x, yy, size, font, color) { text(t, x - wd(t, size, font), yy, size, font, color); };
    var cut = function (t, size, font, max) { t = clean(t); if (wd(t, size, font) <= max) return t; while (t.length > 1 && wd(t + "...", size, font) > max) t = t.slice(0, -1); return t + "..."; };
    var wrap = function (t, font, size, max) { var out = []; clean(t).split("\n").forEach(function (par) { var cur = ""; par.split(/\s+/).forEach(function (w) { var k = cur ? cur + " " + w : w; if (font.widthOfTextAtSize(k, size) > max && cur) { out.push(cur); cur = w; } else cur = k; }); if (cur) out.push(cur); }); return out; };
    var rect = function (x, yy, w, h, fill, edge) { pg.drawRectangle({ x: x, y: yy, width: w, height: h, color: fill, borderColor: edge, borderWidth: edge ? 0.8 : 0 }); };
    var rule = function (yy, c, th, x1, x2) { pg.drawLine({ start: { x: x1 || O, y: yy }, end: { x: x2 || W - O, y: yy }, thickness: th || 0.6, color: c || line }); };
    /* tick or X, drawn, so it prints on any printer */
    var mark = function (x, yy, good, s) { s = s || 8; var c = good ? green : red, ln = function (a, b, d, e) { pg.drawLine({ start: { x: x + a * s, y: yy + b * s }, end: { x: x + d * s, y: yy + e * s }, thickness: s * 0.19, color: c, lineCap: L.LineCapStyle.Round }); }; if (good) { ln(0.05, 0.42, 0.36, 0.08); ln(0.36, 0.08, 0.95, 0.86); } else { ln(0.12, 0.08, 0.88, 0.84); ln(0.12, 0.84, 0.88, 0.08); } };
    var pill = function (t, xr, yy, kind) { var c = kind === "ok" ? [greenS, green] : kind === "bad" ? [redS, red] : [white, grey], w = wd(t, 8, FB) + 14; rect(xr - w, yy - 4.5, w, 15, c[0], c[1]); text(t, xr - w + 7, yy, 8, FB, c[1]); return xr - w - 6; };
    var imgs = {}, embed = async function (p) { if (!p || !p.data) return null; var k = p.id || p.data.length + p.data.slice(-24); if (imgs[k]) return imgs[k];
      try { var b = Uint8Array.from(atob(p.data.split(",")[1]), function (c) { return c.charCodeAt(0); }); return imgs[k] = /^data:image\/png/.test(p.data) ? await doc.embedPng(b) : await doc.embedJpg(b); } catch (e) { return null; } };
    var nm = String(job.name || ""), at = nm.search(/\s[-\u2013]\s/), cust = at > 0 ? nm.slice(0, at) : "", proj = at > 0 ? nm.slice(at).replace(/^\s[-\u2013]\s/, "") : nm;
    var page = function () { pg = doc.addPage([W, H]); y = H - 34; if (doc.getPageCount() === 1) return; text("PWC", O, y, 12, TB); text(cut(job.name, 9, FB, 330), O + 40, y + 0.5, 9, FB); right("Quality Control Report", W - O, y + 0.5, 9, F, grey); y -= 9; rule(y, brown, 1.2); y -= 22; };
    /* a box around every section and every pallet: closed at the foot of a page and opened again on the next one */
    var box = null, band = function (t, more) { rect(O, y - 8, OW, 22, soft); rule(y - 8, ink, 0.8); text(t + (more ? " (continued)" : ""), M, y - 1, 12, FB); }, boxLine = function () { rect(O, y, OW, box.top - y, undefined, ink); };
    var boxOpen = function (head) { box = { top: y + 14, head: head }; head(); }, boxEnd = function () { if (!box) return; boxLine(); box = null; y -= 26; };
    var need = function (h) { if (y - h < BOT) { if (box) boxLine(); page(); if (box) { box.top = y + 14; box.head(true); } return true; } return false; };
    var section = function (t, note, room) { boxEnd(); need((room || 60) + 29); boxOpen(function (more) { band(t, more); if (note && !more) right(note, W - M, y - 0.5, 9, F, grey); y -= 26; }); };
    /* photos in rows, same height, as wide as the picture is, a caption under each: [{p, cap, red}] */
    var photos = async function (list, h) { var g = 10, row = [], used = 0;
      var flush = function () { if (!row.length) return; need(h + 22); var x = M; row.forEach(function (c) { if (c.im) pg.drawImage(c.im, { x: x, y: y - h + (h - c.h) / 2, width: c.w, height: c.h }); else { rect(x, y - h, c.w, h, soft, line); text("sent earlier", x + 8, y - h / 2, 8, F, grey); }
          if (c.red) rect(x, y - h, c.w, h, undefined, red); text(cut(c.cap, 8, F, c.w), x, y - h - 10, 8, F, c.red ? red : grey); x += c.w + g; }); y -= h + 22; row = []; used = 0; };
      for (var i = 0; i < list.length; i++) { var im = await embed(list[i].p), w = im ? h * im.width / im.height : h, hh = h; if (w > CW) { hh = h * CW / w; w = CW; } if (used + w > CW + 0.5) flush(); row.push({ im: im, w: w, h: hh, cap: list[i].cap, red: list[i].red }); used += w + g; }
      flush(); };
    var items = rep.items || [], pals = rep.pallets || [], fails = items.filter(function (i) { return i.pass === false; }), yn = function (v) { return v === true ? "Yes" : v === false ? "No" : v || ""; };
    var isPart = function (i) { return i.kind === "part"; }, count = function (n, w) { return n + " " + w + (n === 1 ? "" : "s"); };
    var label = function (i) { return [i.num, i.name].filter(Boolean).join("  "); };

    /* ---- top of page 1 ---- */
    page(); y = H - 62;
    text("P W C", O, y, 30, TB); text(co.name || "PREMIER WOODWORKING CONCEPTS, LTD", O, y - 14, 7.5, FB, grey); if (co.address || co.phone) text([co.address, co.phone].filter(Boolean).join("   "), O, y - 25, 7.5, F, grey);
    right("Quality Control Report", W - O, y + 6, 18, FB); right(when(rep.t), W - O, y - 9, 10, F, grey); y -= 36; rule(y, brown, 2); y -= 20;
    var q = OW / 12, info = [["CUSTOMER", cust, 0, 3.2], ["PROJECT", proj, 3.3, 5.1], ["QC DONE BY", rep.by, 8.6, 3.3]].filter(function (r) { return r[1]; }), deep = 1;
    info.forEach(function (r) { text(r[0], O + r[2] * q, y, 7, FB, grey); var ls = wrap(r[1], FB, 12, r[3] * q).slice(0, 2); deep = Math.max(deep, ls.length); ls.forEach(function (l, n) { text(l, O + r[2] * q, y - 15 - n * 14, 12, FB); }); });
    y -= 15 + deep * 14 + 6;
    var short = items.filter(function (i) { return i.pass && i.need && i.count !== "" && i.count != null && +i.count < i.need; }).length + (rep.hw ? rep.hw.items.filter(function (x) { return x.val === "Yes" && x.need && x.qty && +x.qty < x.need; }).length : 0);
    var cntT = function (need, got) { return got === "" || got == null ? "" : !need ? "qty " + got : got + " of " + need + (+got > need ? " (" + (got - need) + " extra)" : +got < need ? " (" + (need - got) + " short)" : ""); };
    var gone = (rep.hw ? rep.hw.items : []).concat((rep.loadQ || []).reduce(function (a, l) { return a.concat(l.std || []); }, [])).filter(function (x) { return x.val === "No"; }).length;
    /* result bar */
    var allOk = !fails.length, cabs = items.filter(function (i) { return !isPart(i); }), parts = items.filter(isPart), loaded = pals.filter(function (p) { return p.loaded; }).length;
    var bw = 168; rect(O, y - 46, OW, 46, soft, line); rect(O, y - 46, bw, 46, items.length ? (allOk ? green : red) : grey);
    text(!items.length ? "NO ITEMS" : allOk ? "ALL PASSED" : fails.length + " FAILED", O + 14, y - 23, 16, FB, white); text(!items.length ? "in this report" : allOk ? count(items.length, "item") + " checked" + (short ? " · " + short + " short" : "") + (gone ? " · " + gone + " missing" : "") : (items.length - fails.length) + " of " + items.length + " items passed", O + 14, y - 37, 8.5, F, white);
    [[pals.length, "pallet" + (pals.length === 1 ? "" : "s")], [cabs.length, "cabinet" + (cabs.length === 1 ? "" : "s")], [parts.length, "loose part" + (parts.length === 1 ? "" : "s")], [loaded + " of " + pals.length, "pallets loaded"]].forEach(function (s, n) { var x = O + bw + 16 + n * ((OW - bw - 10) / 4); text(String(s[0]), x, y - 22, 15, FB); text(s[1], x, y - 36, 8.5, F, grey); });
    y -= 72;

    /* ---- failed first, photos big enough to see the circle ---- */
    if (fails.length) { section("Needs attention", "These stay off the truck until they pass a re-check", 190);
      for (var fi = 0; fi < fails.length; fi++) { var it = fails[fi], ph = (it.photos || []).slice().sort(function (a, b) { return (b.marked ? 1 : 0) - (a.marked ? 1 : 0); }), ls = wrap(it.comment || "No comment", F, 10.5, CW - 28), hh = 30 + ls.length * 13; need(hh + (ph.length ? 200 : 10));
        rect(M, y - hh + 10, CW, hh, redS); rect(M, y - hh + 10, 4, hh, red); mark(M + 13, y - 4, false, 9); text(cut(label(it), 12, FB, 330), M + 28, y - 4, 12, FB); right([it.room ? (/^room\b/i.test(it.room) ? "" : "Room ") + it.room : "", it.pallet ? "Pallet " + it.pallet : "", it.recheck && !it.photoOnly ? "Re-check" : ""].filter(Boolean).join("   "), W - M - 10, y - 4, 9, F, grey);
        ls.forEach(function (l, n) { text(l, M + 28, y - 20 - n * 13, 10.5, F, red); }); y -= hh + 2;
        await photos(ph.map(function (p) { return { p: p, cap: p.marked ? "Problem circled" : it.num, red: !!p.marked }; }), 180); y -= 8; }
      y += 6; boxEnd(); }

    /* ---- pallets ---- */
    var used = {}, list = function (arr) {   /* ticked items: two columns with names, or a tight row of numbers */
      var plain = arr.every(function (i) { return !i.name && !i.room; }), wide = arr.reduce(function (m, i) { return Math.max(m, wd(i.num, 10.5, FB)); }, 0) + 26, col = plain ? Math.max(1, Math.min(6, Math.floor((CW) / wide))) : 2, cw = (CW) / col;
      for (var i = 0; i < arr.length; i += col) { need(18); arr.slice(i, i + col).forEach(function (a, n) { var x = M + n * cw; mark(x, y, a.pass !== false, 8); text(a.num, x + 14, y, 10.5, FB, a.pass === false ? red : ink);
        if (!plain) { var nx = x + 14 + Math.max(36, wd(a.num, 10.5, FB) + 8); var rm = a.room ? (a.name ? " · " : "") + a.room : "", rw = Math.min(wd(rm, 9), 90); rm = cut(rm, 9, F, 90); text(cut(a.name || "", 9, F, x + cw - nx - 8 - rw) + rm, nx, y, 9, F, grey); } }); y -= 16; } };
    var counted = function (arr) { arr.filter(function (i) { return i.pass && i.need && cntT(i.need, i.count); }).forEach(function (i) { need(14); text(cut(label(i), 9.5, F, 330) + ": counted " + cntT(i.need, i.count), M, y, 9.5, +i.count < i.need ? FB : F, +i.count < i.need ? red : ink); y -= 13; }); };
    
    for (var pi = 0; pi < pals.length; pi++) { var pl = pals[pi], on = items.filter(function (i) { return i.pallet === pl.pallet; }); on.forEach(function (i) { used[i.key] = 1; });
      var sp = S.pallets && S.pallets[pl.pallet] || {}, old = (sp.keys || pl.keys || []).filter(function (k) { return !on.some(function (i) { return i.key === k; }); }).map(function (k) { return S.items && S.items[k] ? S.items[k].num : ""; }).filter(Boolean), bad = on.filter(function (i) { return i.pass === false; }).length;
      var ph2 = (pl.photos || []).map(function (p) { return { p: p, cap: "Pallet " + pl.pallet }; }); on.forEach(function (i) { if (i.pass !== false) (i.photos || []).forEach(function (p) { ph2.push({ p: p, cap: label(i) }); }); (i.labelPhoto || []).forEach(function (p) { ph2.push({ p: p, cap: "Label " + i.num }); }); }); (pl.loadPhotos || []).forEach(function (p) { ph2.push({ p: p, cap: "On the truck" }); });
      var head = function (more) { band((/pallet/i.test(pl.pallet) ? "" : "Pallet ") + pl.pallet, more); if (more) { y -= 26; return; }
        var x = W - M; x = pill(bad ? bad + " failed" : on.length ? "Passed" : "Loaded only", x, y - 0.5, bad ? "bad" : on.length ? "ok" : ""); x = pill(pl.loaded ? "Loaded" : "Not loaded yet", x, y - 0.5, pl.loaded ? "ok" : ""); right([multi ? "Load " + (pl.load || 1) : "", count(on.length + old.length, "item"), pl.label === true ? "Label wanted" : ""].filter(Boolean).join("   "), x - 4, y, 9, F, grey); y -= 26; };
      var small = on.every(function (i) { return !i.name && !i.room; }); need(Math.min(420, 30 + Math.ceil(on.length / (small ? 6 : 2)) * 16 + (ph2.length ? 130 : 0))); boxOpen(head);
      list(on.filter(function (i) { return !isPart(i); })); list(on.filter(isPart));
      if (old.length) wrap("Checked in an earlier report: " + old.join(", "), F, 9, CW).forEach(function (l) { need(14); text(l, M, y, 9, F, grey); y -= 13; });
      counted(on);
      on.filter(function (i) { return i.comment && i.pass !== false; }).forEach(function (i) { wrap(i.num + ": " + i.comment, F, 9.5, CW).forEach(function (l) { need(14); text(l, M, y, 9.5, F); y -= 13; }); });
      y += 4; await photos(ph2, 94); boxEnd(); }

    /* ---- checked without a pallet ---- */
    var loose = items.filter(function (i) { return !used[i.key]; });
    if (loose.length) { section("Checked without a pallet"); list(loose); counted(loose); var lp = []; loose.forEach(function (i) { if (i.pass !== false) (i.photos || []).forEach(function (p) { lp.push({ p: p, cap: label(i) }); }); (i.labelPhoto || []).forEach(function (p) { lp.push({ p: p, cap: "Label " + i.num }); }); }); y += 4; await photos(lp, 94); }

    /* ---- yes / no answers in two columns ---- */
    var answers = function (rows) { var cw = (CW - 20) / 2, half = Math.ceil(rows.length / 2);
      for (var i = 0; i < half; i++) { need(20); [rows[i], rows[i + half]].forEach(function (r, n) { if (!r) return; var x = M + n * (cw + 20), a = r[1] || "-", c = a === "Yes" ? green : a === "No" ? red : grey;
          text(cut(r[0], 9.5, F, cw - 74), x + 4, y, 9.5, F); right(a, x + cw - 4, y, 9.5, FB, c); if (r[2]) text(cut(r[2], 8, F, cw - 8 - wd(r[0], 9.5) - 44), x + 12 + wd(cut(r[0], 9.5, F, cw - 74), 9.5), y, 8, r[3] ? FB : F, r[3] ? red : grey); rule(y - 6, line, 0.5, x, x + cw); }); y -= 18; } y -= 4; };
    if (rep.hw) { var hw = rep.hw, sx = hw.special || {}, hp = []; section("Hardware", hw.loaded === true ? "Loaded for delivery" : "Not loaded yet" , 90);
      if (hw.items.length) answers(hw.items.map(function (x) { return [x.name, x.val, [cntT(x.need, x.qty), x.keyNo ? "key # " + x.keyNo : ""].filter(Boolean).join(", "), x.val === "Yes" && x.need && x.qty && +x.qty < x.need]; }));
      [["Special order part", sx.text], ["Note", hw.note]].forEach(function (r) { if (!r[1]) return; wrap(r[0] + ": " + r[1], F, 9.5, CW - 8).forEach(function (l) { need(14); text(l, M + 4, y, 9.5, F); y -= 13; }); });
      hw.items.forEach(function (x) { (x.photos || []).forEach(function (p) { hp.push({ p: p, cap: x.name }); }); }); (sx.photos || []).forEach(function (p) { hp.push({ p: p, cap: "Special order" }); }); (hw.extraPhotos || []).forEach(function (p) { hp.push({ p: p, cap: "Hardware" }); }); (hw.loadedPhotos || []).forEach(function (p) { hp.push({ p: p, cap: "On the truck" }); });
      await photos(hp, 94); }
    for (var qi = 0; qi < (rep.loadQ || []).length; qi++) { var lq = rep.loadQ[qi], std = lq.std || [], sp2 = []; if (!std.length) continue; section("Standard hardware" + (multi ? " - Load " + lq.load : ""), std.some(function (x) { return x.val === "No"; }) ? "Something is missing" : "", 90);
      answers(std.map(function (x) { return [x.name, x.val, [x.qty ? "qty " + x.qty : "", x.keyNo ? (/key/i.test(x.name) ? "key # " : "") + x.keyNo : ""].filter(Boolean).join(", ")]; })); std.forEach(function (x) { (x.photos || []).forEach(function (p) { sp2.push({ p: p, cap: x.name }); }); }); await photos(sp2, 94); }
    if ((rep.loadQ || []).length) { section("Load checks"); var lr = [], lph = []; rep.loadQ.forEach(function (l) { var pre = multi ? "Load " + l.load + ": " : ""; if (l.toe) lr.push([pre + "Hanging cleat", l.cleat, l.cleatQty ? "qty " + l.cleatQty : ""], [pre + "Toe kick", l.toe, l.toeQty ? "qty " + l.toeQty : ""]); else lr.push([pre + "Hanging cleat / toe kick", l.cleat]); lr.push([pre + "Installation print", l.print]); if (l.scribe) lr.push([pre + "Upper ceiling scribe", l.scribe, l.scribeQty ? "qty " + l.scribeQty : ""]); (l.printPhoto || []).forEach(function (p) { lph.push({ p: p, cap: pre + "Installation print" }); }); });
      answers(lr); await photos(lph, 94); }

    /* ---- sign off, always in one piece ---- */
    section("Sign off", "", 100); var sg = rep.sig ? await embed({ id: "sig", data: rep.sig }) : null, lw = CW * 0.52, ly = y;
    wrap("I acknowledge that I have reviewed and inspected the product/work for quality assurance. All necessary checks have been completed, and any discrepancies have been addressed accordingly.", F, 9.5, lw - 20).forEach(function (l) { text(l, M, ly, 9.5, F); ly -= 13; });
    text("QC done by", M, ly - 10, 8, FB, grey); text(rep.by, M, ly - 25, 13, FB); text("Date", M + 110, ly - 10, 8, FB, grey); text(when(rep.t), M + 110, ly - 25, 11, F);
    var sxx = M + lw, sw = CW - lw, sh = 76; if (sg) { var k2 = Math.min((sw - 10) / sg.width, sh / sg.height); pg.drawImage(sg, { x: sxx + (sw - sg.width * k2) / 2, y: y + 8 - sh, width: sg.width * k2, height: sg.height * k2 }); } rule(y + 4 - sh, ink, 0.9, sxx, W - M); text("Signature", sxx, y - 8 - sh, 8, FB, grey); y -= 20 + sh; boxEnd();

    var ps = doc.getPages(); ps.forEach(function (p, i) { pg = p; rule(34, line, 0.5); text("QC report   " + cut(job.name, 7.5, F, 300) + "   " + when(rep.t) + "   " + rep.by, O, 22, 7.5, F, grey); right("Page " + (i + 1) + " of " + ps.length, W - O, 22, 7.5, F, grey); });
    return doc.save();
  }

  async function make(o) {
    var base = "QC_" + stamp(o.rep.t, o.rep.by), out = { qc: { name: base + ".pdf", bytes: await qcPdf(o) }, list: null };
    if (o.job && o.job.hasList && ((o.job.cabinets || []).length || (o.job.parts || []).length)) out.list = { name: base + "_Shipping_Check_List.pdf", bytes: await listPdf(o) };
    return out;
  }
  /* pallet label, same look as the office's: size "4x6" = Zebra upright, "dymo" = 4 x 2-1/8 */
  async function label(o) { return labels({ job: o.job, size: o.size, pallets: [{ pallet: o.pallet, load: o.load }] }); }
  async function labels(o) {   /* one page for each pallet */
    var L = await lib(), doc = await L.PDFDocument.create(); for (var i = 0; i < o.pallets.length; i++) await labelPage(L, doc, { job: o.job, size: o.size, pallet: o.pallets[i].pallet, load: o.pallets[i].load });
    return { name: "Pallet label" + (o.pallets.length > 1 ? "s " + safe(o.job) : " " + safe(o.job) + " " + safe(o.pallets[0].pallet)) + ".pdf", bytes: await doc.save() };
  }
  async function labelPage(L, doc, o) {
    var up = o.size !== "dymo", W = 288, H = up ? 432 : 153, FB = await doc.embedFont(L.StandardFonts.HelveticaBold), F = await doc.embedFont(L.StandardFonts.Helvetica), T = await doc.embedFont(L.StandardFonts.TimesRoman), pg = doc.addPage([W, H]), K = L.rgb(0, 0, 0);
    var fit = function (t, f, s, mw) { while (s > 6 && f.widthOfTextAtSize(t, s) > mw) s -= 0.5; return s; }, put = function (t, x, y, s, f) { pg.drawText(t, { x: x, y: y, size: s, font: f, color: K }); };
    var mid = function (t, l, r, y, s, f) { s = fit(t, f, s, r - l); put(t, l + (r - l - f.widthOfTextAtSize(t, s)) / 2, y, s, f); }, rule = function (l, y, r, w) { pg.drawLine({ start: { x: l, y: y }, end: { x: r, y: y }, thickness: w, color: K }); };
    var job = clean(o.job), pal = clean(o.pallet), load = "LOAD " + (o.load || 1), d = new Date(), dt = (d.getMonth() + 1) + "/" + d.getDate() + "/" + d.getFullYear();
    if (up) {
      put("P W C", 18, 387, 34, T); [["PREMIER WOODWORKING", T, 7.5], ["CONCEPTS, LTD", T, 7.5], ["1016 RAIL DRIVE WOODSTOCK IL 60098", T, 6.8], ["815-334-0888", FB, 7]].forEach(function (a, i) { put(a[0], 130, 410 - i * 8.6, fit(a[0], a[1], a[2], 140), a[1]); });
      rule(18, 374, 270, 1.2); mid(job, 18, 270, 347, 19, FB); rule(18, 337, 270, 1.2);
      mid("PALLET", 18, 270, 307, 14, FB); var ps = fit(pal, FB, 150, 252); mid(pal, 18, 270, 179 - ps * 0.36, ps, FB); rule(18, 61, 270, 1.2); mid(load + "   \u00b7   " + dt, 18, 270, 31, 16, FB);
    } else {
      [["P W C", T, 46, 46], ["PREMIER WOODWORKING", T, 9, 60], ["CONCEPTS, LTD", T, 9, 72], ["815-334-0888", FB, 7.5, 84]].forEach(function (a) { var s = fit(a[0], a[1], a[2], H - 26); pg.drawText(a[0], { x: a[3], y: (H - a[1].widthOfTextAtSize(a[0], s)) / 2, size: s, font: a[1], rotate: L.degrees(90), color: K }); });
      pg.drawLine({ start: { x: 89, y: 12 }, end: { x: 89, y: H - 12 }, thickness: 0.8, color: K }); mid(job, 96, 274, H - 30, 15, FB); rule(96, H - 38, 274, 1.2); put("PALLET", 96, H - 54, 9, FB); mid(pal, 96, 274, 44, 54, FB); rule(96, 34, 274, 1.2); put(load, 96, 16, 14, FB); put(dt, 274 - F.widthOfTextAtSize(dt, 9), 18, 9, F);
    }
  }
  window.PWCQCDocs = { make: make, label: label, labels: labels, stamp: stamp, safe: safe };
})();
