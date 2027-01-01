/* Speak button under every note box: the words are added to what is already typed.
   Tablet app: Android's own voice typing (native/PwcSpeechPlugin.java). Web page: the browser's speech recognition.
   Neither there: the box opens and says to use the microphone on the keyboard. */
(function () {
  'use strict';
  var KEYS = 'Tap the microphone on the keyboard and talk.', rec = null, on = null;
  var box = function (id) { return document.getElementById(id); };
  var bar = function (id) { var t = box(id); return t && t.nextElementSibling && t.nextElementSibling.className === 'mic' ? t.nextElementSibling : null; };
  function show(id, msg) {
    var b = bar(id); if (!b) return;
    b.firstChild.textContent = on === id ? 'Listening... tap to stop' : 'Speak'; b.firstChild.setAttribute('aria-pressed', on === id); b.lastChild.textContent = msg || '';
  }
  function add(id, said) {
    var t = box(id), old = t && t.value.trim(); said = (said || '').trim(); if (!t || !said) return;
    t.value = old ? old + (/[.,!?:;]$/.test(old) ? ' ' : ', ') + said : said.charAt(0).toUpperCase() + said.slice(1);
    t.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function done(id, msg) { rec = null; on = null; show(id, msg); }
  function keyboard(id) { done(id, KEYS); var t = box(id); if (t) t.focus(); }
  function start(id) {
    var C = window.Capacitor, nat = C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.PwcSpeech, SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (nat) {
      on = id; show(id);
      nat.listen().then(function (r) { add(id, r.text); done(id, r.text ? 'Added. Check the words.' : 'Nothing heard. Tap Speak to try again.'); }, function () { keyboard(id); });
      return;
    }
    if (!SR) { keyboard(id); return; }
    var r = rec = new SR(), said = '', err = ''; r.lang = 'en-US'; r.interimResults = true; on = id; show(id, 'Talk now.');
    r.onresult = function (e) { said = Array.prototype.map.call(e.results, function (x) { return x[0].transcript; }).join(' '); show(id, said); };
    r.onerror = function (e) { err = e.error; };
    r.onend = function () {
      if (rec !== r) return;
      if (said) { add(id, said); done(id, 'Added. Check the words.'); }
      else if (!err || err === 'no-speech' || err === 'aborted') done(id, 'Nothing heard. Tap Speak to try again.');
      else if (err === 'network') done(id, 'Speaking needs Wi-Fi. Type the note, or try again.');
      else keyboard(id);
    };
    try { r.start(); } catch (e) { keyboard(id); }
  }
  function scan() {
    document.querySelectorAll('textarea[id]').forEach(function (t) {
      if (bar(t.id)) return;
      var d = document.createElement('div'), b = document.createElement('button'), s = document.createElement('span'), id = t.id;
      d.className = 'mic'; b.type = 'button'; b.className = 'btn'; s.setAttribute('role', 'status'); d.append(b, s); t.after(d); show(id, on === id ? 'Talk now.' : '');
      b.onclick = function () { if (on === id) { if (rec) rec.stop(); } else if (!on) start(id); };
    });
    if (rec && !box(on)) { var r = rec; rec = on = null; r.abort(); }   /* the form was closed while listening */
  }
  var css = document.createElement('style');
  css.textContent = '.mic{display:flex;align-items:center;gap:10px;margin-top:6px}.mic .btn{flex:none}.mic span{font-size:13px;opacity:.8;min-width:0;overflow-wrap:anywhere}.mic [aria-pressed=true]{background:#b42318;border-color:#b42318;color:#fff}';
  document.head.appendChild(css);
  document.addEventListener('DOMContentLoaded', function () { scan(); new MutationObserver(scan).observe(document.body, { childList: true, subtree: true }); });
})();
