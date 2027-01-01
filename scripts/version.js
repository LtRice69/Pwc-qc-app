// Build step: one version number for the web page and the APK = 1.0.<number of commits>. Writes www/build.js and www/version.json.
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const www = path.join(__dirname, '..', 'www'), version = '1.0.' + execSync('git rev-list --count HEAD', { cwd: www }).toString().trim();
const b = { version, repo: process.env.GITHUB_REPOSITORY || '' }; if (process.argv[2] === 'web') b.web = true;
fs.writeFileSync(path.join(www, 'build.js'), 'window.PWC_QC_BUILD = ' + JSON.stringify(b) + ';\n');
fs.writeFileSync(path.join(www, 'version.json'), JSON.stringify({ version }) + '\n');
console.log(version);
