// Build step: locks the shop's links inside the app with the setup code (AES-256-GCM, key = PBKDF2-SHA256 of the code).
// Reads PWC_SETUP_CODE, PWC_SCHED_URL, PWC_QC_URL, PWC_QC_KEY from the environment (GitHub Actions secrets) and writes www/setup.js.
// Nothing readable goes into the file. With no secrets it writes "no setup" and the app asks for the links as before.
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const out = process.argv[2] || path.join(__dirname, '..', 'www', 'setup.js');
const code = (process.env.PWC_SETUP_CODE || '').trim(), api = (process.env.PWC_SCHED_URL || '').trim(), qcUrl = (process.env.PWC_QC_URL || '').trim(), qcKey = (process.env.PWC_QC_KEY || '').trim();
const none = '/* written by the build: no setup code set, the app asks for its links */\nwindow.PWC_SETUP = null;\n';
if (!code && !api && !qcUrl && !qcKey) { fs.writeFileSync(out, none); console.log('setup: no secrets, app asks for its links'); process.exit(0); }
const bad = [];
if (code.length < 8) bad.push('PWC_SETUP_CODE must be 8 or more characters');
if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(api)) bad.push('PWC_SCHED_URL must be the Shop Schedule link (https://script.google.com/.../exec)');
if (qcUrl && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(qcUrl)) bad.push('PWC_QC_URL must be the QC script link (https://script.google.com/.../exec)');
if (!!qcUrl !== !!qcKey) bad.push('PWC_QC_URL and PWC_QC_KEY go together');
if (bad.length) { bad.forEach(b => console.log('::error::' + b)); process.exit(1); }
const ITER = 600000, salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
const key = crypto.pbkdf2Sync(code.normalize('NFKC'), salt, ITER, 32, 'sha256');
const c = crypto.createCipheriv('aes-256-gcm', key, iv);
const ct = Buffer.concat([c.update(JSON.stringify({ api, qcUrl, qcKey }), 'utf8'), c.final(), c.getAuthTag()]);
fs.writeFileSync(out, '/* written by the build: the links, locked with the setup code */\nwindow.PWC_SETUP = ' + JSON.stringify({ v: 1, iter: ITER, salt: salt.toString('base64'), iv: iv.toString('base64'), ct: ct.toString('base64') }) + ';\n');
console.log('setup: links locked with the setup code (' + (qcUrl ? 'schedule + QC' : 'schedule only') + ')');
