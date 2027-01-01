# PWC Shop - Android app (APK) + iPhone web app

One app for the shop: **Today** (my work, Done / Hold), **Schedule** (day / week / month, Lead moves and edits),
**Deliveries** (map, call, check list, Delivered) and **PWC** (QC form, truck loading).
It talks to the Shop Schedule Google Script. Nothing private is in this repo: the schedule link, QC link, key word and Lead PIN are typed on each device.

- `www/index.html`, `app.js`, `app.css` = the shop app. `www/qc.html` = the QC form (was the whole tablet app).
- Tablets that have PWC QC update into this app and keep their QC link, key word and waiting reports.
- iPhone: open the Pages link in Safari > Share > Add to Home Screen. One-time setup: Settings > Pages > Source: GitHub Actions.
- QC form, after Send: `www/qcdocs.js` makes the QC report PDF and the checked-off Shipping Check List PDF on the device. The APK prints them through the Android print screen (finds Wi-Fi printers) and saves them to Download/PWC QC with the small native plugin in `native/` (copied into the Android project by the build).
- Notes: `www/mic.js` puts a Speak button under every note box. The APK uses Android's own voice typing (`native/PwcSpeechPlugin.java`), the web page uses the browser's.
- Tests: `node tests/qcdocs.test.js` (QC PDFs, print and save, tablet sizes) and `node tests/forms.test.js` (every form keeps what was typed, mistakes can be undone) and `node tests/phone.test.js` (phone-size browser test with a fake schedule). The "Android emulator test" Action runs the APK on an emulator and saves screenshots.

# PWC QC - Android app (APK)

The same QC screens as the web link, packed as an Android app with Capacitor.
Works on Samsung Galaxy and Amazon Fire tablets (no Google Play needed - you install the APK yourself).

## Make the APK (GitHub builds it for you)
1. github.com > **New repository** > name `pwc-qc-app` > **Public** > Create.
   (Public is needed so the tablets can download updates. Nothing private is in here: no QC link, no key word.)
2. **Add file > Upload files** > drag in everything from this folder (including the hidden `.github` folder) > Commit.
3. **Actions** tab > "Build PWC QC APK" runs by itself (~6 minutes). Green tick = done.
4. **Releases** (right side of the repo page) > newest > `PWC_QC.apk`.

## Install on a tablet
1. On the tablet open `github.com/<you>/pwc-qc-app/releases` > tap **PWC_QC.apk**.
2. Open the download > **Install**. First time: allow **Install unknown apps** for Chrome (Galaxy) or Silk (Amazon).
3. Open **PWC QC** > paste the QC link + key word once > **Start**. Allow the camera.

## Updates
The app updates its own screens. A merge to main publishes `www/` to the web page, and the app fetches the new screens from there (`native/PwcUpdatePlugin.java`, list in `update.json`). They open at the next start, or when nobody has touched the app for 5 minutes. Nothing to install, and the setup, sign-in and reports waiting to send stay. No Wi-Fi = the last screens. New screens that do not start are thrown away and the last good ones come back.

An install is only needed when the app itself changes (`native/`, `package.json`, `capacitor.config.json`). Then raise `NATIVE_LEVEL` in `native/PwcUpdatePlugin.java`; the build makes a new Release and the tablets show the Update line with the download. Changes to the Android steps inside the workflow also need a new install: raise `NATIVE_LEVEL` for those too.

Tests: `node tests/update.test.js`, and `tests/android-update.js` on the emulator.

Signing key: the build signs with the key in the Actions secrets `PWC_KEYSTORE_B64`, `PWC_KS_PASS` and `PWC_KEY_PASS` (alias `pwcqc`) when all three exist. Until then it falls back to the old key in `keystore/`, which is public and should be retired. The first build with the new key does not install over the old app: each tablet uninstalls and reinstalls once. Keep a private copy of the new key file and passwords.

One setup code (1.0.10): with the Actions secrets `PWC_SETUP_CODE` (8+ characters) and `PWC_SCHED_URL` set, the build locks the link inside `www/setup.js` (AES-256-GCM, PBKDF2 600,000 rounds, `scripts/make-setup.js`). A new device then only asks for the setup code. Without the secrets the app asks for the links as before. Setup QR (1.0.10): a set up device shows a QR with the schedule link after the Lead PIN (person button > Show setup QR); a new device reads it from a camera picture (Scan the setup QR). Libraries: `www/jsqr.js` (jsQR 1.4.0, Apache-2.0), `www/qrgen.js` (qrcode-generator 1.4.4, MIT).

Security (1.0.8): Lead / Drafter PIN is kept only while the app is open and locks after 15 minutes without a touch; pages carry a Content-Security-Policy; Android backup of app data is off.

QC on the schedule link (1.0.10): the QC form has no link or key word of its own. It uses the Shop Schedule link (script v38: `qcPair` with the Lead PIN once per tablet, then `qcCall` with that tablet's token). Changing the Lead PIN signs every tablet out of QC; waiting reports stay on the tablet. Reports that wait are sent from any screen while the app is open (`qc.html?send=1` in a hidden frame).
