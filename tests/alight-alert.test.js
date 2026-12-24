const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

// Stops 400 m apart along a line; `side` is the other side of the same road (30 m away)
const at = (i, side = 0) => [1.3 + side * 0.00027, 103.8 + i * 0.0036];
const ride = (stops, target, path) => {
  const app = loadApp();
  let now = -1;
  return path.map(p => (now = app.run(`alightProgress(${JSON.stringify(stops)}, ${target}, ${now}, ${p[0]}, ${p[1]})`)));
};

test('counts the stops passed along a route, and not backwards', () => {
  const stops = [0, 1, 2, 3, 4, 5, 6].map(i => at(i));
  assert.deepEqual(ride(stops, 6, [at(1), at(1.5), at(2), at(2.6), at(3), at(2), at(4)]), [1, 1, 2, 2, 3, 3, 4]);
});

test('the way back of a loop is not mistaken for progress', () => {
  const out = [0, 1, 2, 3, 4, 5, 6, 7].map(i => at(i)), back = [7, 6, 5, 4, 3, 2, 1, 0].map(i => at(i, 1));
  const stops = [...out, ...back];
  assert.deepEqual(ride(stops, 13, [at(1), at(1.5), at(2), at(2.5), at(3), at(4), at(5), at(6), at(7)]), [1, 1, 2, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(ride(stops, 13, [...[5, 6, 7].map(i => at(i)), ...[7, 6, 5, 4, 3].map(i => at(i, 1))]).slice(-2), [11, 12]);
});

test('catches up after a tunnel or a pause, and waits while far from the route', () => {
  const stops = Array.from({ length: 15 }, (_, i) => at(i));
  assert.deepEqual(ride(stops, 14, [at(1), at(11)]), [1, 11]);
  assert.deepEqual(ride(stops, 14, [[1.4, 103.9], at(2)]), [-1, 2]);
});

test('the alert comes two stops before, once', () => {
  const app = loadApp();
  app.run(`
    var moved, sounded = [], cleared = 0; soundAlert = t => sounded.push(t); prepareAlert = renderAlertBar = () => {};
    navigator.geolocation = { watchPosition: f => { moved = f; return 7; }, clearWatch: id => { cleared = id; } };
    planStopMap = {}; ${JSON.stringify([0, 1, 2, 3, 4, 5].map(i => at(i)))}.forEach(([Latitude, Longitude], i) => { planStopMap['1000' + i] = { Latitude, Longitude, Description: 'Stop ' + i }; });
    planStops = Object.keys(planStopMap).sort().map(BusStopCode => ({ BusStopCode })); routeData = { svc: '14' };
    startAlightAlert(5);`);
  const go = i => app.run(`moved({ coords: { latitude: ${at(i)[0]}, longitude: ${at(i)[1]}, accuracy: 20 } })`);
  go(1); go(2);
  assert.equal(app.run('sounded.length'), 0);
  assert.match(app.run('alightText()'), /Stop 5 · 3 Stops to Go/);
  go(3);
  assert.equal(app.run('sounded.join()'), 'Get Off in 2 Stops');
  assert.equal(app.run('cleared'), 7);
  go(4);
  assert.equal(app.run('sounded.length'), 1);
});
