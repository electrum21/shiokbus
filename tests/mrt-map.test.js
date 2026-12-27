const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, PUBLIC } = require('./load-app');

const positions = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'assets/mrt-positions.json'), 'utf8'));

test('lines follow the station codes, and loops close', () => {
  const app = loadApp();
  const lines = codes => JSON.parse(app.run(`JSON.stringify(mrtLines(${JSON.stringify(codes)}).map(l => l.join(' ')))`));
  assert.deepEqual(lines(['NS10', 'NS9', 'NS2', 'NS1']), ['NS1 NS2 NS9 NS10'], 'by number, not by text');
  assert.deepEqual(lines(['CC4', 'CC5', 'CC32', 'CE1', 'CE2']), ['CC4 CC5 CC32 CE2 CE1 CC4']);
  assert.deepEqual(lines(['EW4', 'EW5', 'CG1', 'CG2']), ['EW4 EW5', 'EW4 CG1 CG2']);
  assert.deepEqual(lines(['BP1', 'BP6', 'BP7', 'BP13']), ['BP1 BP6 BP7 BP13 BP6']);
  assert.deepEqual(lines(['STC', 'SE1', 'SE5', 'PTC']), ['STC SE1 SE5 STC']);
});

test('stations on several lines are one dot, and those without a position are left out', () => {
  const app = loadApp();
  app.run(`MRT_LOOKUP = { newton: [{ stn_code: 'NS21', mrt_line: 'North South Line' }, { stn_code: 'DT11', mrt_line: 'Downtown Line' }], 'new one': [{ stn_code: 'XX1', mrt_line: 'x' }] };
    MRT_CODE_LOOKUP = { NS21: { name: 'Newton' }, DT11: { name: 'Newton' }, XX1: { name: 'New One' } };`);
  const list = JSON.parse(app.run(`JSON.stringify(mrtStations(${JSON.stringify(positions)}))`));
  assert.equal(list.length, 1);
  assert.deepEqual([list[0].name, list[0].codes, list[0].colours.length], ['Newton', ['NS21', 'DT11'], 2]);
});

test('every position is in Singapore', () => {
  assert.ok(Object.keys(positions).length >= 187);
  for (const [name, [lat, lng]] of Object.entries(positions)) assert.ok(lat > 1.24 && lat < 1.47 && lng > 103.6 && lng < 104.05, name);
});

test('nothing of LTA is copied into the site: no system map, no posters, no font', () => {
  assert.ok(!fs.existsSync(path.join(PUBLIC, 'assets/mrt-map.png')));
  assert.ok(!fs.existsSync(path.join(PUBLIC, 'scripts/pdf')));
  assert.ok(!fs.existsSync(path.join(PUBLIC, 'assets/LTAIdentity.ttf')));
  assert.doesNotMatch(fs.readFileSync(path.join(PUBLIC, 'scripts/news.js'), 'utf8'), /endpoint=Poster/);
});
