// Browsers keep the site's own files (firebase.json tells them to), so a changed file needs a new address. This writes
// each file's version, taken from its contents, into index.html. It runs by itself before `firebase deploy`; run
// `node version-files.js` after changing a file, or `npm test` will say so.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const PUBLIC = path.join(__dirname, 'public');
const INDEX = path.join(PUBLIC, 'index.html');
const NOT_KEPT = ['news.json']; // edited by hand and asked for again while the app is open: always checked

const read = file => fs.readFileSync(path.join(PUBLIC, file), 'utf8').replace(/\r\n/g, '\n'); // same on Windows and Linux
const version = text => createHash('sha256').update(text).digest('hex').slice(0, 10);
const dataFiles = () => fs.readdirSync(path.join(PUBLIC, 'assets')).filter(f => f.endsWith('.json') && !NOT_KEPT.includes(f)).sort();

// index.html with the version of every script and style sheet, and one for all the data files (assetUrl() in utils.js)
function withVersions(html) {
  return html
    .replace(/((?:src|href)=")((?:scripts\/|assets\/)?[\w-]+\.(?:js|css))(?:\?v=[^"]*)?"/g, (_, start, file) => `${start}${file}?v=${version(read(file))}"`)
    .replace(/<html lang="en"[^>]*>/, `<html lang="en" data-assets="${version(dataFiles().map(f => f + read('assets/' + f)).join('\n'))}">`);
}

module.exports = { withVersions, dataFiles };

if (require.main === module) {
  const html = fs.readFileSync(INDEX, 'utf8'), next = withVersions(html);
  if (next !== html) fs.writeFileSync(INDEX, next);
  console.log(next === html ? 'File versions are up to date.' : 'File versions updated in index.html.');
}
