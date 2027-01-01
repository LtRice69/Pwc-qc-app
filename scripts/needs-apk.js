// Build step: prints apk=yes when the app itself changed since the last Release, so tablets only install when they have to.
const { execSync } = require('child_process'), sh = c => execSync(c).toString().trim();
const PARTS = 'native package.json capacitor.config.json', level = ref => { try { return +(sh(`git show ${ref}:native/PwcUpdatePlugin.java 2>/dev/null`).match(/NATIVE_LEVEL = (\d+)/) || [])[1] || 0; } catch (e) { return 0; } };
let tag = ''; try { tag = sh('git describe --tags --abbrev=0 --match "v*"'); } catch (e) { /* no release yet */ }
const changed = !tag || sh(`git diff --name-only ${tag} HEAD -- ${PARTS}`) !== '';
if (changed && tag && level('HEAD') <= level(tag)) { console.error(`::error::native files changed since ${tag}: raise NATIVE_LEVEL in native/PwcUpdatePlugin.java`); process.exit(1); }
console.log('apk=' + (changed || process.argv[2] === 'workflow_dispatch' ? 'yes' : 'no'));
