// What licences and Google's sign-in rules ask for: credits, a privacy page and a way to delete data.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, html, scriptPaths, PUBLIC } = require('./load-app');
const read = p => fs.readFileSync(path.join(PUBLIC, p), 'utf8');

test('the footer credits the data, and the credits page has the rest', () => {
  const footer = html.match(/<footer[\s\S]*<\/footer>/)[0], page = read('credits.html');
  for (const text of ['Unofficial', 'LTA DataMall', 'OneMap', 'data.gov.sg', 'SingaporeOpenDataLicence.html', '/privacy.html', '/credits.html']) assert.ok(footer.includes(text), text);
  for (const text of ['LTA DataMall', 'OneMap', 'data.gov.sg', 'SingaporeOpenDataLicence.html', 'OSRM', 'openstreetmap.org/copyright', 'openstreetmap.org/fixthemap', 'not an official app']) assert.ok(page.includes(text), text);
});

test('every map credits OneMap', () => {
  for (const p of scriptPaths) {
    const code = read(p);
    assert.equal((code.match(/= L\.map\(/g) || []).length, (code.match(/^ +addMapCredits\([^)]*ONEMAP_CREDIT/gm) || []).length, p);
  }
});

test('the privacy page names every outside service the page loads from', () => {
  const page = read('privacy.html');
  for (const text of ['Google', 'Cloudflare', 'OneMap', 'data.gov.sg', 'OSRM', 'cdnjs', 'IP address', 'Delete My Data', 'Last updated']) assert.ok(page.includes(text), text);
  assert.doesNotMatch(page, /<script/i);
});

test('My Buses that were deleted on another device are not sent back', () => {
  const app = loadApp();
  app.run(`
    var store = {}, sent = [], listen;
    localStorage.getItem = k => store[k] ?? null; localStorage.setItem = (k, v) => { store[k] = v; }; localStorage.removeItem = k => { delete store[k]; };
    window._fbDoc = () => 'ref'; window._fbSetDoc = (ref, data) => { sent.push(data); return Promise.resolve(); };
    window._fbOnSnapshot = (ref, f) => { listen = f; return () => {}; };
    var snap = d => ({ data: () => d });
    startPinSync('u1');
    listen(snap({ pins: [{ stop: '01012', svc: '14' }] }));
  `);
  assert.equal(app.run('PINS.length'), 1);
  app.run('listen(snap({ pins: [] })); listen(snap(undefined));');
  assert.equal(app.run('PINS.length'), 0);
  assert.equal(app.run('sent.length'), 0);
});

test('deleting data on this device stops the sync first', () => {
  const app = loadApp();
  app.run(`var stopped = 0; _pinSync = { stop: () => { stopped++; } }; PINS = [{ stop: '01012', svc: '14' }]; forgetPins();`);
  assert.equal(app.run('stopped + "|" + PINS.length + "|" + _pinSync'), '1|0|null');
});
