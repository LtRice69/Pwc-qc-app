# PWC Shop - Android app (APK) + iPhone web app

One app for the shop: **Today** (my work, Done / Hold), **Schedule** (day / week / month, Lead moves and edits),
**Deliveries** (map, call, check list, Delivered) and **PWC** (QC form, truck loading).
It talks to the Shop Schedule Google Script. Nothing private is in this repo: the schedule link, QC link, key word and Lead PIN are typed on each device.

- `www/index.html`, `app.js`, `app.css` = the shop app. `www/qc.html` = the QC form (was the whole tablet app).
- Tablets that have PWC QC update into this app and keep their QC link, key word and waiting reports.
- iPhone: open the Pages link in Safari > Share > Add to Home Screen. One-time setup: Settings > Pages > Source: GitHub Actions.
- QC form, after Send: `www/qcdocs.js` makes the QC report PDF and the checked-off Shipping Check List PDF on the device. The APK prints them through the Android print screen (finds Wi-Fi printers) and saves them to Download/PWC QC with the small native plugin in `native/` (copied into the Android project by the build).
- Tests: `node tests/qcdocs.test.js` (QC PDFs, print and save, tablet sizes) and `node tests/phone.test.js` (phone-size browser test with a fake schedule). The "Android emulator test" Action runs the APK on an emulator and saves screenshots.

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
I send new files > upload them to the repo (replace) > GitHub builds a new Release.
Tablets show **Update available** next time the app opens > Download update > Install. Reports waiting to send are kept.

Signing key: not in this repo. The build reads it from the Actions secrets `PWC_KEYSTORE_B64`, `PWC_KS_PASS` and `PWC_KEY_PASS` (key alias `pwcqc`). Keep a copy of the key file and its passwords somewhere safe: if they are lost, tablets must uninstall and reinstall. The old key that used to be in `keystore/` was public and is no longer used.
