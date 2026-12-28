const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

const plain = v => JSON.parse(JSON.stringify(v));
const stops = [['46008', 'Woodlands Int'], ['46009', 'Woodlands Int'], ['46069', 'Opp Woodlands Int']].map(([BusStopCode, Description]) => ({ BusStopCode, Description, RoadName: 'Woodlands Sq' }));

test('both codes of Woodlands Int lead to one page', () => {
  const app = loadApp();
  assert.deepEqual(['46008', '46009', '75009'].map(c => app.run(`pageOf('${c}')`)), ['46009', '46009', '75009']);
  app.run(`ALL_STOPS = ${JSON.stringify(stops)}`);
  assert.deepEqual(plain(app.run(`onePerPage(ALL_STOPS).map(s => s.BusStopCode)`)), ['46009', '46069']);
});

test('the page has the buses of every berth, each with its own', async () => {
  const app = loadApp();
  app.run(`var asked; fetchArrivalsFor = async codes => { asked = codes; return { 46009: [{ ServiceNo: '913' }], 46008: [{ ServiceNo: '913' }, { ServiceNo: '913M' }] }; }`);
  assert.deepEqual(plain((await app.run(`fetchPageArrivals('46009')`)).Services),
    [{ ServiceNo: '913', berth: '46009' }, { ServiceNo: '913', berth: '46008' }, { ServiceNo: '913M', berth: '46008' }]);
  assert.deepEqual(plain(app.run('asked')), ['46009', '46008'], 'in one request');
});

test('half of an interchange is never shown as all of it', async () => {
  const app = loadApp();
  app.run(`fetchArrivalsFor = async () => ({ 46009: [] }); logError = () => {};`);
  await assert.rejects(app.run(`fetchPageArrivals('46009')`), /unavailable/);
});

test('other stops load as before', async () => {
  const app = loadApp();
  app.run(`fetchLTA = async code => ({ Services: [{ ServiceNo: '10', from: code }] })`);
  assert.deepEqual(plain((await app.run(`fetchPageArrivals('75009')`)).Services), [{ ServiceNo: '10', from: '75009' }]);
});
