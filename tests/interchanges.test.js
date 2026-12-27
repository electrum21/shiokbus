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
  const html = name => app.run(`interchangeButton({ code: '1', stop: ${JSON.stringify(name)}, name: 'X' })`);
  const codes = name => html(name).match(/aria-label="X(?:, )?([^"]*)"/)[1].split(', ').filter(Boolean);
  assert.equal(html('Woodlands Int').match(/<i style/g).length, 2);
  assert.deepEqual(codes('Woodlands Int'), ['NS9', 'TE2']);
  assert.deepEqual(codes('Woodlands Temp Int'), ['NS9', 'TE2'], 'the temporary one is at the same station');
  assert.deepEqual(codes('Compassvale Int'), [], 'not beside the LRT station of that name');
  assert.equal(app.run(`mrtPills('Compassvale Int')`), '');
  assert.match(app.run(`mrtPills('Compassvale Stn Exit A')`), /SE1/);
  assert.match(app.run(`mrtPills('Woodlands Temp Int')`), /NS9.*TE2/);
  assert.doesNotMatch(html('Tengah Int'), /int-dots/);
});

test('interchanges are grouped by area', () => {
  const app = loadApp();
  const area = { North: ['54009', '55509', '58009', '59009', '46009', '47009'], 'North-East': ['63009', '64009', '65009', '66009', '67759', '68009', '69009'],
    East: ['75009', '77009', '82009', '84009', '94009', '99009'], West: ['17009', '22009', '25009', '28009', '29009', '41009', '43009', '44989', '45009'],
    Central: ['01109', '02099', '03239', '10009', '11009', '14009', '16009', '52009', '53009', '80009', '80289'] };
  for (const [name, codes] of Object.entries(area)) codes.forEach(c => assert.equal(app.run(`stopArea('${c}')`), name, c));
});
