// One test per bug that has reached users, so it can't come back.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, PUBLIC } = require('./load-app');

const seat = (now, args) => { const app = loadApp({ now }); app.run('calcSun()'); return app.run(`seatRec(${args.map(a => JSON.stringify(a) ?? "undefined").join()})`); };

test('live seat advice uses the direction of travel, not its reverse', () => {
  // Northbound: the next bus is north of the one behind it.
  const north = ['1.32', '103.85', '1.30', '103.85'], south = ['1.30', '103.85', '1.32', '103.85'];
  assert.equal(seat('2026-03-21T09:00+08:00', north).side, 'left');
  assert.equal(seat('2026-03-21T09:00+08:00', south).side, 'right');
  assert.equal(seat('2026-03-21T17:00+08:00', north).side, 'right');
});

test('no seat advice is made up when a bus has no position', () => {
  for (const args of [['', '', '', ''], ['1.32', '103.85', '0.0', '0.0'], ['1.32', '103.85', undefined, undefined]]) {
    const rec = seat('2026-03-21T09:00+08:00', args);
    assert.equal(rec.intensity, 'unknown');
  }
  const app = loadApp({ now: '2026-03-21T09:00+08:00' });
  app.run('calcSun()');
  assert.match(app.run('buildPanel(seatRec("", "", "", ""), false)'), /no seat advice/);
});

// fetch() stub inside the app: replies come back when the test releases them.
const stubFetch = app => app.run(`
  var calls = [], release = {};
  fetch = url => { calls.push(url); return new Promise(ok => { release[url.split(/[=]/).pop()] = body => ok({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }); }); };
  var els = {};
  document.getElementById = id => (els[id] ||= { style: {}, classList: { add() {}, remove() {}, toggle() {} }, value: '', innerHTML: '', querySelector: () => null });
`);
const settle = () => new Promise(r => setImmediate(r));

test('first/last bus works for a service after another route was loaded', async () => {
  const app = loadApp();
  stubFetch(app);
  app.run('fetchBusRoute("65")');
  await settle();
  app.run('release["65"]([])');
  await settle();
  app.run('toggleStopTiming(0, "66", "10009")');
  await settle();
  app.run('release["66"]([{ ServiceNo: "66", BusStopCode: "10009", WD_FirstBus: "0530", WD_LastBus: "2345" }])');
  await settle();
  assert.match(app.run('els.sti0.innerHTML'), /05:30/);
});

test('a route is requested once, and again after a failure', async () => {
  const app = loadApp();
  stubFetch(app);
  app.run('fetchBusRoute("65"); fetchBusRoute("065")');
  await settle();
  assert.equal(app.run('calls.length'), 1);
  app.run('fetch = async () => ({ ok: false }); fetchBusRoute("70").catch(() => {})');
  await settle();
  assert.equal(app.run('_routeCache.has("70")'), false);
});

test('a slow answer for an earlier stop does not replace the current one', async () => {
  const app = loadApp();
  stubFetch(app);
  app.run('var shown = []; render = code => shown.push(code); rememberStopHistory = updateFavButtons = () => {}; ALL_STOPS = [{ BusStopCode: "10001" }, { BusStopCode: "10002" }]');
  for (const code of ['10001', '10002']) { app.run(`els.stopInput = { value: "${code}" }; doSearch()`); await settle(); }
  app.run('release["10002"]({ Services: [] })');
  await settle();
  app.run('release["10001"]({ Services: [] })');
  await settle();
  assert.equal(app.run('shown.join()'), '10002');
});

test('"& PH" services run on a public holiday that falls midweek', () => {
  const open = (hours, now) => loadApp({ now }).run(`isServiceOperatingNow(${JSON.stringify(hours)})`);
  const busD = 'Fri/Sat/Sun & PH, 6:00pm – 9:00pm';
  assert.equal(open(busD, '2027-03-10T19:00+08:00'), true); // Hari Raya Puasa, a Wednesday
  assert.equal(open(busD, '2027-03-10T12:00+08:00'), false);
  assert.equal(open(busD, '2027-03-11T19:00+08:00'), false);
  assert.equal(open('Monday to Friday (excl PH). One trip at 6.00pm', '2026-12-26T18:00+08:00'), false);
});

// Shape of a live LTA reply; the disruption values are made up.
const disrupted = { Status: 2, AffectedSegments: [{ Line: 'NSL', Direction: 'Both', Stations: 'NS15,NS16,NS17', FreePublicBus: 'NS15,NS16', FreeMRTShuttle: '' }],
  Message: [{ Content: 'EWL: unrelated', CreatedDate: '2026-12-24 07:30:00' }, { Content: 'NSL: No train service', CreatedDate: '2026-12-24 07:40:00' }] };

async function withAlerts(value) {
  const app = loadApp();
  stubFetch(app);
  app.run('fetchTrainAlerts()');
  await settle();
  app.run(`release[calls.at(-1).split('=').pop()](${JSON.stringify({ value })})`);
  await settle();
  return app;
}

test('train disruptions are read from LTA and shown in the banner', async () => {
  const app = await withAlerts(disrupted);
  assert.equal(app.run('TRAIN_ALERTS.length'), 1);
  assert.match(app.run('els["train-alert-banner-title"].textContent'), /NSL/);
  assert.equal(app.run('els["train-alert-banner-msg"].textContent'), 'NSL: No train service');
  app.run('MRT_LOOKUP = { "ang mo kio": [{ stn_code: "NS16", mrt_line: "North South Line" }] }');
  assert.equal(app.run('alertsForStopName("Ang Mo Kio Int").length'), 1);
});

test('normal train service shows no alert', async () => {
  const app = await withAlerts({ Status: 1, AffectedSegments: [], Message: [] });
  assert.equal(app.run('TRAIN_ALERTS.length'), 0);
  assert.ok(app.run('_trainAlertsFetchedAt') > 0);
});

test('a planned journey keeps the banner for its own line only', async () => {
  const app = await withAlerts(disrupted);
  assert.equal(app.run('alertsForLines(new Set([mrtLineName("NS16").abbr])).length'), 1);
  assert.equal(app.run('alertsForLines(new Set([mrtLineName("DT10").abbr])).length'), 0);
});

test('typing after a service search brings the list of services back', () => {
  const app = loadApp();
  app.run(`
    var out = {}, header = { style: {} };
    document.getElementById = id => (out[id] ||= { style: {}, value: '', innerHTML: '' });
    document.querySelector = () => header;
    ALL_SERVICES = indexServices([{ ServiceNo: '961', Direction: 1, Operator: 'SMRT' }, { ServiceNo: '14', Direction: 1, Operator: 'SBST' }]);
    setServiceBrowseVisible(false);
    out['results-service'] = { style: {}, innerHTML: 'route of 961' };
    out.serviceInput = { value: '1' };
    onServiceInput();
  `);
  assert.equal(app.run(`out['svc-browse-list'].style.display`), '');
  assert.match(app.run(`out['svc-browse-list'].innerHTML`), /selectService\('14'\)/);
  assert.equal(app.run(`out['results-service'].innerHTML`), '');
});

test('coming back to the tab while the page is still loading does nothing yet', () => {
  const core = fs.readFileSync(path.join(PUBLIC, 'scripts/core.js'), 'utf8');
  assert.doesNotMatch(core, /^document\.addEventListener\('visibilitychange'/m, 'it would use scripts that are not there yet');
  assert.match(core, /^ +document\.addEventListener\('visibilitychange', onVisibilityChange\)/m);
});
