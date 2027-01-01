// Build step: writes update.json = the list the Android app reads to fetch new screens (native/PwcUpdatePlugin.java).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const dir = process.argv[2], java = fs.readFileSync(path.join(__dirname, '..', 'native', 'PwcUpdatePlugin.java'), 'utf8');
const files = fs.readdirSync(dir).filter(n => n !== 'update.json').sort().map(name => ({ name, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, name))).digest('hex') }));
const version = JSON.parse(fs.readFileSync(path.join(dir, 'version.json'), 'utf8')).version;
fs.writeFileSync(path.join(dir, 'update.json'), JSON.stringify({ version, native: +java.match(/NATIVE_LEVEL = (\d+)/)[1], files }) + '\n');
console.log('update.json', version, files.length + ' files');
