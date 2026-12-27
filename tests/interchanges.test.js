const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, PUBLIC } = require('./load-app');

const stop = (BusStopCode, Description) => ({ BusStopCode, Description });
const list = stops => JSON.parse(JSON.stringify(loadApp().run(`busInterchanges(${JSON.stringify(stops)})`)));

test('interchanges and terminals come from the stop list, with full names in order', () => {
  const { interchanges, terminals } = list([stop('46009', 'Woodlands Int'), stop('43009', 'Bt Batok Int'), stop('64009', 'Hougang Ctrl Int'),
    stop('94009', 'Upp East Coast Ter'), stop('80009', 'Lor 1 Geylang Ter'), stop('52499', "St. Michael's Ter"), stop('95129', 'Changi Airport Ter 2')]);
  assert.deepEqual(interchanges.map(s => s.name), ['Bukit Batok', 'Hougang Central', 'Woodlands']);
  assert.deepEqual(terminals.map(s => s.name), ['Changi Airport T2', 'Lorong 1 Geylang', 'Marina Centre', "St. Michael's", 'Upper East Coast']);
});

test('stops beside an interchange, ferry terminals and Johor Bahru are left out', () => {
  const { interchanges, terminals } = list([stop('65211', 'Bef Punggol Int'), stop('54391', 'Aft Ang Mo Kio Int'), stop('64549', 'Opp Hougang Ctrl Int'),
    stop('64541', 'Hougang Ctrl Int'), stop('76141', 'Tampines Stn/Int'), stop('96219', 'Tanah Merah Ferry Ter'), stop('46239', 'Larkin Ter'), stop('95109', 'Changi Airport Ter 3')]);
  assert.deepEqual([interchanges, terminals.map(s => s.code)], [[], ['02099']]);
});

test('each interchange and terminal shows the stations it is at, everywhere in the app', () => {
  const app = loadApp(), keys = Object.keys(JSON.parse(fs.readFileSync(path.join(PUBLIC, 'assets/mrt-positions.json'), 'utf8')));
  app.run(`MRT_LOOKUP = ${JSON.stringify(Object.fromEntries(keys.map(k => [k, [{ stn_code: k, mrt_line: 'x' }]])))}`);
  const at = name => JSON.parse(app.run(`JSON.stringify(stationsAt(${JSON.stringify(name)}).map(s => s.stn_code))`));
  for (const [name, stations] of Object.entries(JSON.parse(app.run('JSON.stringify(STATIONS_BY_STOP)')))) {
    assert.deepEqual(at(name), stations, `${name}: a station that exists`);
    for (const s of stations) {
      assert.ok(app.run(`mrtPills(${JSON.stringify(name)})`).includes(`>${s}<`), `${name} on stop and route pages`);
      app.run(`TRAIN_ALERTS = [{ Line: 'EWL', Stations: '${s.toUpperCase()}' }]`);
      assert.equal(app.run(`alertsForStopName(${JSON.stringify(name)}).length`), 1, `${name} in train alerts`);
    }
    const button = app.run(`interchangeButton({ code: '1', stop: ${JSON.stringify(name)}, name: 'X', kind: 'Ter' })`);
    assert.equal(button.match(/<i style/g).length, stations.length);
    assert.ok(button.includes(`aria-label="X Terminal, ${stations.join(', ')}"`));
  }
  assert.deepEqual([at('Tuas Ter'), at('Compassvale Int'), at('Compassvale Stn Exit A'), at('Bedok Int')], [['tuas link'], ['sengkang'], ['compassvale'], ['bedok']]);
  ['Bt Merah Int', 'Tampines Nth Int', 'Tengah Int', 'Kent Ridge Ter', 'Kampong Bahru Ter', 'Upp East Coast Ter', 'Beach Stn Ter', 'Changi Village Ter']
    .forEach(n => assert.deepEqual(at(n), [], n));
  assert.equal(app.run(`busInterchanges([]).terminals[0].stop`), 'Marina Ctr Ter');
});

test('interchanges are grouped by area', () => {
  const app = loadApp();
  const area = { North: ['54009', '55509', '58009', '59009', '46009', '47009'], 'North-East': ['63009', '64009', '65009', '66009', '67759', '68009', '69009'],
    East: ['75009', '77009', '82009', '84009', '94009', '99009'], West: ['17009', '22009', '25009', '28009', '29009', '41009', '43009', '44989', '45009'],
    Central: ['01109', '02099', '03239', '10009', '11009', '14009', '16009', '52009', '53009', '80009', '80289'] };
  for (const [name, codes] of Object.entries(area)) codes.forEach(c => assert.equal(app.run(`stopArea('${c}')`), name, c));
});

test('interchanges and terminals are one list, each with its kind', () => {
  const app = loadApp();
  const html = app.run(`var box = {}; document.getElementById = () => box; ALL_STOPS = ${JSON.stringify([stop('25009', 'Tuas Ter'), stop('22009', 'Boon Lay Int'), stop('44989', 'Gali Batu Ter')])}; renderInterchanges(); box.innerHTML`);
  const west = html.split('<h3>West</h3>')[1].split('<h3>')[0];
  assert.deepEqual([...west.matchAll(/int-name">(.+?)<\/span>/g)].map(m => m[1].replace(/<.?small>/g, '')), ['Boon Lay Int', 'Gali Batu Ter', 'Tuas Ter']);
});
