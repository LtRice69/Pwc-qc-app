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

  /* ---------- 1. checked-off Shipping Check List ---------- */
  async function listPdf(o) {
    var L = await lib(), job = o.job, rep = o.rep, S = o.S || { items: {}, pallets: {}, loadQ: {}, hwDone: {} };
    var doc = await L.PDFDocument.create(), F = await doc.embedFont(L.StandardFonts.Helvetica), FB = await doc.embedFont(L.StandardFonts.HelveticaBold);
    var w = new Writer(L, doc, F, FB, "Shipping Check List (checked off) - " + job.name), M = w.M, W = w.W, red = w.rgb(0.72, 0.1, 0.1), grn = w.rgb(0.05, 0.42, 0.18), gry = w.rgb(0.42, 0.42, 0.42);
    var rows = (job.cabinets || []).concat(job.parts || []), multi = (job.loads || 1) > 1;
    var st = function (r) { var s = S.items[r.id]; return { s: s, pass: !!(s && s.last && s.last.pass), fail: !!(s && s.last && !s.last.pass), loaded: !!(s && s.loaded) }; };
    var nPass = rows.filter(function (r) { return st(r).pass; }).length, nFail = rows.filter(function (r) { return st(r).fail; }).length, nLoad = rows.filter(function (r) { return st(r).loaded; }).length;
    w.text("P W C", M, 22, true); w.text("SHIPPING CHECK LIST", M + 90, 14, true); w.text("checked off at QC", M + 258, 10, false, gry); w.y -= 26;
    w.text("Project: " + w.fit(job.name, W - 2 * M - 60, 12, true), M, 12, true); w.y -= 16;
    w.text("QC by: " + rep.by + "      Date: " + when(rep.t) + "      Report: " + rep.id, M, 9.5); w.y -= 15;
    w.text(rows.length + " items:  " + nPass + " passed,  " + nFail + " failed,  " + (rows.length - nPass - nFail) + " not checked yet,  " + nLoad + " loaded on the truck", M, 10, true, nFail ? red : grn); w.y -= 14;
    w.box(M, "yes", 8); w.text("passed QC", M + 12, 8.5); w.box(M + 70, "no", 8); w.text("failed QC", M + 82, 8.5); w.box(M + 138, "", 8); w.text("not checked yet", M + 150, 8.5); w.y -= 16;
    var X = { box: M + 2, num: M + 18, name: M + 70, qty: M + 262, pal: M + 290, qc: M + 338, load: W - M - 34 };
    var headRow = function () { w.need(30); w.text("QC", X.box - 2, 8, true, gry); w.text("No.", X.num, 8, true, gry); w.text("Description", X.name, 8, true, gry); w.text("Qty", X.qty, 8, true, gry); w.text("Pallet", X.pal, 8, true, gry); w.text("Checked by", X.qc, 8, true, gry); w.text("Loaded", X.load - 2, 8, true, gry); w.y -= 13; };
    var loads = []; rows.forEach(function (r) { var l = r.load || 1; if (loads.indexOf(l) < 0) loads.push(l); }); loads.sort(function (a, b) { return a - b; });
    loads.forEach(function (l) {
      var inLoad = rows.filter(function (r) { return (r.load || 1) === l; }), rooms = []; inLoad.forEach(function (r) { if (rooms.indexOf(r.room || "") < 0) rooms.push(r.room || ""); });
      if (multi) { w.need(60); w.text("LOAD " + l, M, 12, true); w.y -= 16; }
      rooms.forEach(function (room) {
        var rr = inLoad.filter(function (r) { return (r.room || "") === room; }); w.need(64);
        w.bar(room || "No room", rr.filter(function (r) { return st(r).pass; }).length + " of " + rr.length + " passed"); headRow();
        rr.forEach(function (r) { var q = st(r), s = q.s, last = s && s.last, note = q.fail ? clean(last.comment || "FAILED") : ""; w.need(note ? 28 : 16);
          w.rule(); w.box(X.box, q.pass ? "yes" : q.fail ? "no" : ""); w.text(w.fit(r.num, 48, 10, true), X.num, 10, true); w.text(w.fit((r.kind === "part" ? "" : "") + (r.name || ""), X.qty - X.name - 6, 9.5), X.name, 9.5);
          w.text(String(r.qty || 1), X.qty + 4, 9.5); w.text(w.fit(s && s.pallet || "", 44, 9), X.pal, 9);
          w.text(last ? w.fit(last.by + "  " + when(last.t), X.load - X.qc - 8, 8.5) : "", X.qc, 8.5, false, q.fail ? red : undefined); w.box(X.load + 8, q.loaded ? "yes" : "");
          w.y -= 14; if (note) { w.text(w.fit("Failed: " + note, W - M - X.name, 8.5), X.name, 8.5, false, red); w.y -= 12; } });
        w.y -= 6;
      });
      var lq = S.loadQ && S.loadQ[l]; if (lq) { w.need(20); w.text((multi ? "Load " + l + ": " : "") + "Hanging cleat / toe kick: " + (lq.cleat || "-") + "      Installation print: " + (lq.print || "-") + "      (" + lq.by + " " + when(lq.t) + ")", M, 9); w.y -= 16; }
    });
    /* items checked that are not on the office list */
    var known = {}; rows.forEach(function (r) { known[r.id] = 1; }); var extra = Object.keys(S.items).filter(function (k) { return !known[k]; });
    if (extra.length) { w.bar("Added at QC (not on the list)"); extra.forEach(function (k) { var s = S.items[k], last = s.last || {}; w.need(16); w.rule(); w.box(X.box, last.pass ? "yes" : "no"); w.text(w.fit(s.num || "", 48, 10, true), X.num, 10, true); w.text(w.fit(s.name || "", X.qty - X.name - 6, 9.5), X.name, 9.5); w.text(w.fit(s.pallet || "", 44, 9), X.pal, 9); w.text(last.by ? w.fit(last.by + "  " + when(last.t), X.load - X.qc - 8, 8.5) : "", X.qc, 8.5); w.box(X.load + 8, s.loaded ? "yes" : ""); w.y -= 14; }); w.y -= 6; }
    /* hardware */
    var hw = rep.hw, hwList = hw ? hw.items : (job.hardware || []).map(function (n) { return { name: n, val: "" }; });
    if (hwList.length) { var done = S.hwDone || {}; w.bar("Hardware", hw ? "checked in this report" : Object.keys(done).length ? "checked earlier by " + done[Object.keys(done)[0]].by : "not checked yet");
      hwList.forEach(function (x) { w.need(16); w.rule(); w.box(X.box, x.val === "Yes" ? "yes" : x.val === "No" ? "no" : ""); w.text(w.fit(x.name, 300, 9.5), X.num, 9.5); w.text(w.fit((x.val === "N/A" ? "N/A" : "") + (x.qty ? "  qty " + x.qty : "") + (x.keyNo ? "  key # " + x.keyNo : ""), 180, 9), X.qc, 9); w.y -= 14; });
      if (hw && hw.special && hw.special.text) { w.need(16); w.para("Special order: " + hw.special.text, X.num, 9, W - M - X.num); }
      if (hw) { w.need(16); w.text("Hardware loaded on the truck: " + (hw.loaded === true ? "Yes" : hw.loaded === false ? "No" : "-"), X.num, 9, true); w.y -= 14; } w.y -= 6; }
    w.need(70); w.y -= 18; w.text("Loaded by: ______________________      Driver: ______________________      Received by: ______________________", M, 9.5); w.y -= 22; w.text("Date: ______________", M, 9.5);
    w.foot("PWC Shipping Check List - " + job.name + " - QC " + rep.by + " " + when(rep.t));
    return doc.save();
  }

  /* ---------- 2. QC report ---------- */
  async function qcPdf(o) {
    var L = await lib(), job = o.job, rep = o.rep, S = o.S || { items: {}, pallets: {} };
    var doc = await L.PDFDocument.create(), F = await doc.embedFont(L.StandardFonts.Helvetica), FB = await doc.embedFont(L.StandardFonts.HelveticaBold);
    var w = new Writer(L, doc, F, FB, "QC report - " + job.name + " - " + rep.by + " " + when(rep.t)), M = w.M, W = w.W, red = w.rgb(0.72, 0.1, 0.1), grn = w.rgb(0.05, 0.42, 0.18), gry = w.rgb(0.42, 0.42, 0.42);
    var items = rep.items || [], fails = items.filter(function (i) { return i.pass === false; }), pics = [];
    var pic = function (list, cap) { (list || []).forEach(function (p) { if (p && p.data && /^data:image\/jpe?g/.test(p.data)) pics.push({ data: p.data, cap: cap }); }); };
    w.text("P W C", M, 22, true); w.text("QUALITY CONTROL REPORT", M + 90, 14, true); w.y -= 26;
    w.text("Project: " + w.fit(job.name, W - 2 * M - 60, 12, true), M, 12, true); w.y -= 16;
    w.text("Date: " + when(rep.t) + "      QC by: " + rep.by + "      Report: " + rep.id, M, 9.5); w.y -= 15;
    w.text((rep.pallets || []).length + " pallet(s),  " + items.length + " item(s),  " + fails.length + " failed", M, 10, true, fails.length ? red : grn); w.y -= 20;
    var line = function (it) { var note = it.comment ? clean(it.comment) : ""; w.need(note ? 28 : 16); w.rule(); w.box(M + 2, it.pass ? "yes" : "no"); w.text(w.fit(it.num || "", 50, 10, true), M + 18, 10, true); w.text(w.fit(it.name || "", 230, 9.5), M + 72, 9.5); w.text(w.fit(it.room || "", 120, 9), M + 310, 9, false, gry); w.text(it.pass ? "PASS" : "FAIL", W - M - 34, 9.5, true, it.pass ? grn : red); w.y -= 14;
      if (note) { w.para((it.pass ? "Note: " : "Failed: ") + note, M + 72, 8.5, W - M - (M + 72), it.pass ? gry : red); w.y -= 1; } pic(it.photos, (it.num || "") + " " + (it.name || "")); pic(it.labelPhoto, (it.num || "") + " label"); };
    var used = {};
    (rep.pallets || []).forEach(function (pl) { var sp = S.pallets && S.pallets[pl.pallet] || {};
      w.bar("Pallet " + pl.pallet + ((job.loads || 1) > 1 ? "   Load " + (pl.load || 1) : ""), (pl.loaded ? "Loaded on the truck" : "Not loaded yet") + "   label: " + (pl.label ? "yes" : pl.label === false ? "no" : "-"));
      items.filter(function (it) { return it.pallet === pl.pallet; }).forEach(function (it) { used[it.key] = 1; line(it); });
      var before = (sp.keys || pl.keys || []).filter(function (k) { return !items.some(function (it) { return it.key === k && it.pallet === pl.pallet; }); });
      if (before.length) { w.need(14); w.text(w.fit("Already on this pallet from earlier reports: " + before.map(function (k) { var s = S.items && S.items[k]; return s ? s.num : k; }).join(", "), W - 2 * M - 20, 8.5), M + 18, 8.5, false, gry); w.y -= 13; }
      pic(pl.photos, "Pallet " + pl.pallet); pic(pl.loadPhotos, "Pallet " + pl.pallet + " on the truck"); w.y -= 6; });
    var loose = items.filter(function (it) { return !used[it.key]; });
    if (loose.length) { w.bar("Single checks / not on a pallet"); loose.forEach(line); w.y -= 6; }
    if (rep.hw) { var hw = rep.hw; w.bar("Hardware check" + ((job.loads || 1) > 1 ? "   Load " + (hw.load || 1) : ""), "loaded on the truck: " + (hw.loaded === true ? "Yes" : hw.loaded === false ? "No" : "-"));
      hw.items.forEach(function (x) { w.need(16); w.rule(); w.box(M + 2, x.val === "Yes" ? "yes" : x.val === "No" ? "no" : ""); w.text(w.fit(x.name, 300, 9.5), M + 18, 9.5); w.text(w.fit((x.val || "-") + (x.qty ? "   qty " + x.qty : "") + (x.keyNo ? "   key # " + x.keyNo : ""), 200, 9.5), M + 330, 9.5, x.val === "No", x.val === "No" ? red : undefined); w.y -= 14; pic(x.photos, "Hardware: " + x.name); });
      if (hw.special && hw.special.text) w.para("Special order: " + hw.special.text, M + 18, 9, W - 2 * M - 18); if (hw.note) w.para("Note: " + hw.note, M + 18, 9, W - 2 * M - 18);
      pic(hw.special && hw.special.photos, "Hardware: special order"); pic(hw.loadedPhotos, "Hardware on the truck"); pic(hw.extraPhotos, "Hardware: extra photo"); w.y -= 6; }
    (rep.loadQ || []).forEach(function (q) { w.need(18); w.text(((job.loads || 1) > 1 ? "Load " + q.load + ":  " : "") + "Hanging cleat / toe kick: " + (q.cleat || "-") + "      Installation print: " + (q.print || "-"), M, 10, true); w.y -= 16; pic(q.printPhoto, "Install print" + ((job.loads || 1) > 1 ? " load " + q.load : "")); });
    w.y -= 6; w.para("I acknowledge that I have reviewed and inspected the product/work for quality assurance. All necessary checks have been completed, and any discrepancies have been addressed accordingly.", M, 8.5, W - 2 * M, gry);
    w.need(20); w.y -= 4; w.text("Quality control done by: " + rep.by + "      " + when(rep.t), M, 10, true); w.y -= 16;
    /* photos: 6 to a page */
    var max = 36, shown = pics.slice(0, max), cw = (W - 2 * M - 12) / 2, ch = 205;
    for (var i = 0; i < shown.length; i++) { if (i % 6 === 0) { w.page(); w.text("Photos", M, 12, true); w.y -= 14; }
      var col = i % 2, row = Math.floor((i % 6) / 2), x = M + col * (cw + 12), top = 792 - M - 34 - row * (ch + 22);
      try { var b64 = shown[i].data.split(",")[1], img = await doc.embedJpg(Uint8Array.from(atob(b64), function (c) { return c.charCodeAt(0); })), k = Math.min(cw / img.width, ch / img.height);
        w.pg.drawImage(img, { x: x + (cw - img.width * k) / 2, y: top - img.height * k, width: img.width * k, height: img.height * k }); } catch (e) {}
      w.pg.drawText(w.fit(shown[i].cap, cw, 8.5), { x: x, y: top - ch - 11, size: 8.5, font: F, color: w.rgb(0.25, 0.25, 0.25) }); }
    if (pics.length > max) { w.page(); w.text((pics.length - max) + " more photo(s) are with the report the office files.", M, 10); }
    w.foot("PWC QC report - " + job.name + " - " + rep.by + " " + when(rep.t));
    return doc.save();
  }

  async function make(o) {
    var base = "QC_" + stamp(o.rep.t, o.rep.by), out = { qc: { name: base + ".pdf", bytes: await qcPdf(o) }, list: null };
    if (o.job && o.job.hasList && ((o.job.cabinets || []).length || (o.job.parts || []).length)) out.list = { name: base + "_Shipping_Check_List.pdf", bytes: await listPdf(o) };
    return out;
  }
  window.PWCQCDocs = { make: make, stamp: stamp, safe: safe };
})();
