// Browsers keep the site's files for a year, so each needs a version that changes with it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { html, PUBLIC } = require('./load-app');
const { withVersions, dataFiles } = require('../version-files');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'firebase.json'), 'utf8')).hosting;
const kept = p => config.headers.filter(h => h.regex && new RegExp(h.regex).test(p)).flatMap(h => h.headers).filter(h => h.key === 'Cache-Control').map(h => h.value);

test('index.html names the current version of every file', () => {
  assert.ok(withVersions(html) === html, 'a file has changed: run `node version-files.js`');
  const own = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="((?!https:|\/)[^"]+)"/g)].map(m => m[1]);
  assert.ok(own.length > 25);
  own.forEach(u => assert.match(u, /\?v=[0-9a-f]{10}$/, u));
  assert.match(html, /<html lang="en" data-assets="[0-9a-f]{10}">/);
  assert.deepEqual(config.predeploy, ['node version-files.js']);
});

test('only files with a version are kept, each under one rule', () => {
  const scripts = fs.readdirSync(path.join(PUBLIC, 'scripts')).map(f => '/scripts/' + f);
  [...scripts, '/styles.css', '/design.css', '/assets/leaflet.css', ...dataFiles().map(f => '/assets/' + f)]
    .forEach(p => { assert.equal(kept(p).length, 1, p); assert.match(kept(p)[0], /immutable/, p); });
  ['/index.html', '/privacy.html', '/offline.html', '/sw.js', '/manifest.json', '/assets/news.json'].forEach(p => assert.deepEqual(kept(p), ['no-cache'], p));
  assert.deepEqual(config.headers.find(h => h.source === '/').headers[0].value, 'no-cache');
});

test('the scripts ask for data files by version', () => {
  const code = fs.readdirSync(path.join(PUBLIC, 'scripts')).map(f => fs.readFileSync(path.join(PUBLIC, 'scripts', f), 'utf8')).join('\n');
  assert.deepEqual([...code.matchAll(/['"`](?:\.\/)?assets\/([\w-]+\.json)/g)].map(m => m[1]), ['news.json']);
  const asked = [...code.matchAll(/assetUrl\('([^']+)'\)/g)].map(m => m[1]);
  assert.deepEqual([...new Set(asked)].sort(), dataFiles());
});
