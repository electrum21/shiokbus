const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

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

test('each interchange shows the station it is at', () => {
  const app = loadApp();
  app.run(`MRT_LOOKUP = { woodlands: [{ stn_code: 'NS9', mrt_line: 'North South Line' }, { stn_code: 'TE2', mrt_line: 'Thomson-East Coast Line' }], compassvale: [{ stn_code: 'SE1', mrt_line: 'Sengkang LRT' }] }`);
  const codes = name => [...app.run(`stationBadge(${JSON.stringify(name)})`).matchAll(/>(\w+)<\/b>/g)].map(m => m[1]);
  assert.deepEqual(codes('Woodlands Int'), ['NS9', 'TE2']);
  assert.deepEqual(codes('Woodlands Temp Int'), ['NS9', 'TE2'], 'the temporary one is at the same station');
  assert.deepEqual(codes('Compassvale Int'), [], 'not beside the LRT station of that name');
  assert.equal(app.run(`mrtPills('Compassvale Int')`), '');
  assert.match(app.run(`mrtPills('Compassvale Stn Exit A')`), /SE1/);
  assert.match(app.run(`mrtPills('Woodlands Temp Int')`), /NS9.*TE2/);
  assert.match(app.run(`stationBadge('Tengah Int')`), /fa-bus/);
});
