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
