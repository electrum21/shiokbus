const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

const app = loadApp();
const sunAt = iso => app.run(`getSunAtTime(new Date(${JSON.stringify(iso + '+08:00')}))`);

test('sun is in the east in the morning, west in the afternoon, down at night', () => {
  const morning = sunAt('2026-03-21T09:00'), afternoon = sunAt('2026-03-21T17:00');
  assert.ok(morning.az > 45 && morning.az < 135, `morning azimuth ${morning.az}`);
  assert.ok(afternoon.az > 225 && afternoon.az < 315, `afternoon azimuth ${afternoon.az}`);
  assert.ok(sunAt('2026-03-21T13:05').alt > 80, 'nearly overhead at solar noon on the equinox');
  assert.ok(sunAt('2026-03-21T23:00').alt < 0);
});

// Two stops on a straight north-south road.
const seat = (iso, from, to) => loadApp({ now: iso + '+08:00' }).run(`computeRouteSeating(
  [{ BusStopCode: '00001' }, { BusStopCode: '00002' }],
  { '00001': { Latitude: ${from}, Longitude: 103.85 }, '00002': { Latitude: ${to}, Longitude: 103.85 } })`);

test('the recommended seat is on the shaded side', () => {
  assert.equal(seat('2026-03-21T09:00', 1.30, 1.32).recSide, 'left', 'northbound in the morning: sun on the right');
  assert.equal(seat('2026-03-21T09:00', 1.32, 1.30).recSide, 'right', 'southbound in the morning: sun on the left');
  assert.equal(seat('2026-03-21T17:00', 1.30, 1.32).recSide, 'right', 'northbound in the afternoon: sun on the left');
});

test('no sun exposure at night', () => {
  assert.equal(seat('2026-03-21T22:00', 1.30, 1.32).avoidPct, 0);
});

test('distance: one degree of latitude is about 111 km', () => {
  assert.ok(Math.abs(app.run('distMetres(1, 103.8, 2, 103.8)') - 111195) < 10);
});

// A trip north, on the seat slider
test('the boarding time decides which side is shaded', () => {
  const app = loadApp({ now: '2026-12-28T22:00:00+08:00' });
  app.run(`planStops = [{ BusStopCode: '00001' }, { BusStopCode: '00002' }];
    planStopMap = { '00001': { Latitude: 1.30, Longitude: 103.85 }, '00002': { Latitude: 1.32, Longitude: 103.85 } };
    planBoardIdx = 0; planAlightIdx = 1; planCircular = false; planSunAnalysis = computeRouteSeating(planStops, planStopMap);`);
  const at = mins => app.run(`_boardMins = ${mins}; tripSeating(planStops)`);
  assert.equal(at(null).avoidPct, 0, 'now, at night');
  assert.equal(at(9 * 60).recSide, 'left');
  assert.equal(app.run('planLastSegResults[0].side'), 'right', 'the map shows the sun of that time');
  assert.equal(at(17 * 60).recSide, 'right');
  assert.equal(app.run('boardingTime().toISOString()'), '2026-12-28T09:00:00.000Z', '17:00 in Singapore, today');
});

test('sun colours go from yellow to red', () => {
  assert.equal(app.run('[0, .5, 1].map(sunColor).join()'), '#ffd000,#ff8800,#ff3333');
});
