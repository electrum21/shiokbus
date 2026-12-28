const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, PUBLIC } = require('./load-app');

const read = f => JSON.parse(fs.readFileSync(path.join(PUBLIC, f), 'utf8'));
const stops = read('../dist/stops.json'), routes = read('../dist/bus-routes.json');
const loops = read('assets/dual-loops.json');
const route = svc => Object.values(routes[svc]).flat().sort((a, b) => a.StopSequence - b.StopSequence);

function setUp() {
  const app = loadApp();
  app.run(`ALL_STOPS = ${JSON.stringify(stops)}; DUAL_LOOP_SVCS = ${JSON.stringify(loops)}; LOOP_SVC_MIDPOINTS = ${JSON.stringify(read('assets/loop-midpoints.json'))};
    ALL_SERVICES = ${JSON.stringify(Object.fromEntries(Object.keys(loops).map(s => [s + '-1', { OriginCode: route(s)[0].BusStopCode, DestinationCode: route(s).at(-1).BusStopCode }])))};`);
  for (const svc of Object.keys(loops)) app.run(`_loopSeqCache['dual_${svc}'] = dualLoopPlaces('${svc}', ${JSON.stringify(route(svc))})`);
  app.to = (svc, code) => app.run(`getDualLoopDestLabel('${svc}', '${code}').to`);
  app.tag = (svc, code, visit) => app.run(`dualLoopTag('${svc}', '${code}', '${visit}')`);
  return app;
}

test('at Woodlands Int each berth names only the loop that starts there', () => {
  const app = setUp();
  for (const svc of ['911', '912', '913']) {
    assert.equal(app.to(svc, '46009'), '↻ ' + loops[svc].dir1);
    assert.equal(app.to(svc, '46008'), '↻ ' + loops[svc].dir2);
    for (const code of ['46008', '46009']) assert.equal(app.tag(svc, code, 1), '');
  }
});

test('913 heads for Marsiling Rd after its second start, not back to the interchange', () => {
  const app = setUp();
  assert.deepEqual(['46281', '46789', '46291', '46181', '46079'].map(c => app.to('913', c)),
    ['↻ Woodlands Circle', 'Woodlands Int', '↻ Marsiling Rd', '↻ Marsiling Rd', 'Woodlands Int']);
});

test('where both loops start at one stop, each bus says which it takes', () => {
  const app = setUp();
  assert.equal(app.to('291', '75009'), '↻ Tampines St 81\n↻ Tampines St 32');
  assert.deepEqual([1, 2].map(v => app.tag('291', '75009', v)), ['St 81', 'St 32']);
  assert.equal(app.tag('291', '75129', 1), '', 'the pill says it at the other stops');
});

test('every second loop starts where LTA says the bus comes back', () => {
  const app = setUp(), name = Object.fromEntries(stops.map(s => [s.BusStopCode, s.Description]));
  for (const svc of Object.keys(loops)) {
    const { first, second } = JSON.parse(app.run(`JSON.stringify(dualLoopStarts('${svc}'))`)), line = route(svc);
    const back = line.slice(line.findIndex(s => s.BusStopCode === first) + 1).find((s, i, rest) => name[s.BusStopCode] === name[first] && i < rest.length - 1);
    assert.equal(back?.BusStopCode ?? null, second, svc);
    for (const s of line) assert.ok(app.to(svc, s.BusStopCode), `${svc} at ${s.BusStopCode}`);
  }
});
