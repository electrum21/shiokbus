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

test('lines follow the tracks from station to station, and are straight where no track is known', () => {
  const app = loadApp(), file = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'assets/mrt-lines.json'), 'utf8')), { tracks, sides } = file;
  const points = (line, at, t) => JSON.parse(app.run(`JSON.stringify(mrtLinePoints(${JSON.stringify(line)}, ${JSON.stringify(at)}, ${JSON.stringify(t)}))`));
  assert.deepEqual(points(['A1', 'A2', 'A3'], { A1: [1, 2], A3: [3, 4] }, {}), [[1, 2, 0], [3, 4, 0]]);
  assert.ok(Object.keys(tracks).length > 200);
  let points_ = 0;
  for (const leg of Object.keys(tracks)) {
    const track = points(leg.split('-'), { [leg.split('-')[0]]: [0, 0], [leg.split('-')[1]]: [0, 0] }, file);
    if (sides[leg]) assert.equal(sides[leg].length, track.length, leg);
    track.forEach(p => assert.ok(Math.abs(p[2]) <= 1, leg));
    points_ += track.length;
    track.forEach(([lat, lng]) => assert.ok(lat > 1.24 && lat < 1.47 && lng > 103.6 && lng < 104.05, leg));
  }
  assert.ok(points_ > 1500, 'curves, not straight lines');
  // Each track starts where the one before it ended
  for (const [a, b, c] of [['NS1', 'NS2', 'NS3'], ['CC2', 'CC3', 'CC4'], ['DT15', 'DT16', 'DT17'], ['SW7', 'SW8', 'STC']]) {
    const at = { [a]: [0, 0], [b]: [0, 0], [c]: [0, 0] };
    assert.deepEqual(points([a, b], at, file).at(-1).slice(0, 2), points([b, c], at, file)[0].slice(0, 2), b);
  }
});

test('two lines in one corridor are drawn side by side', () => {
  const app = loadApp(), file = fs.readFileSync(path.join(PUBLIC, 'assets/mrt-lines.json'), 'utf8');
  const at = { NS25: [0, 0], NS26: [0, 0], EW13: [0, 0], EW14: [0, 0] };
  const xy = line => JSON.parse(app.run(`JSON.stringify(mrtShift(mrtLinePoints(${JSON.stringify(line)}, ${JSON.stringify(at)}, ${file}).map(([lat, lng, side]) => ({ x: lng * 1e4, y: -lat * 1e4, side })), 1))`));
  // City Hall to Raffles Place: halfway, the red and the green line are apart, on different sides of the tracks
  const sides = line => JSON.parse(app.run(`JSON.stringify(mrtLinePoints(${JSON.stringify(line)}, ${JSON.stringify(at)}, ${file}).map(p => p[2]))`));
  const mid = l => l[Math.floor(l.length / 2)];
  assert.equal(mid(sides(['NS25', 'NS26'])) * mid(sides(['EW13', 'EW14'])), -1, 'both run south there');
  assert.ok(xy(['NS25', 'NS26']).every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));
  assert.deepEqual(JSON.parse(app.run(`JSON.stringify(mrtShift([{ x: 0, y: 0, side: 1 }, { x: 10, y: 0, side: 1 }], 2))`)), [{ x: 0, y: -2 }, { x: 10, y: -2 }], 'left of the way east is up');
});

test('no line makes a sharp corner', () => {
  const app = loadApp(), file = fs.readFileSync(path.join(PUBLIC, 'assets/mrt-lines.json'), 'utf8');
  for (const leg of Object.keys(JSON.parse(file).tracks)) {
    const points = JSON.parse(app.run(`JSON.stringify(mrtLinePoints(${JSON.stringify(leg.split('-'))}, { '${leg.split('-')[0]}': [0, 0], '${leg.split('-')[1]}': [0, 0] }, ${file}))`));
    const way = i => Math.atan2(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]) * 180 / Math.PI;
    for (let i = 1; i < points.length - 1; i++) {
      const turn = Math.abs((way(i) - way(i - 1) + 540) % 360 - 180);
      assert.ok(turn < 60, `${leg} turns ${Math.round(turn)} degrees at ${points[i]}`);
    }
  }
});
