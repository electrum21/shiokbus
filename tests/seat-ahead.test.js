const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

// A road north from 1.30 to 1.40, then the same road back south
const rows = Array.from({ length: 41 }, (_, i) => ({ ServiceNo: '9', Direction: 1, StopSequence: i + 1, BusStopCode: String(10000 + (i <= 20 ? i : 40 - i)) }));
const app = now => {
  const a = loadApp({ now });
  a.run(`ALL_STOPS = ${JSON.stringify(Array.from({ length: 21 }, (_, i) => ({ BusStopCode: String(10000 + i), Description: 'S' + i, Latitude: 1.30 + i * 0.005, Longitude: 103.85 })))}; calcSun();`);
  return a;
};
const advice = (a, stop, visit) => a.run(`seatRecAhead(stopsAhead(${JSON.stringify(rows)}, '${stop}', 1, ${visit}))`);

test('seat advice follows the road ahead, also for a bus without a position', () => {
  const morning = app('2026-03-21T09:00:00+08:00');
  const start = advice(morning, '10000', 1);
  assert.deepEqual([start.side, start.stops], ['left', 10], 'northbound in the morning: sun on the right');
  assert.equal(advice(app('2026-03-21T17:00:00+08:00'), '10000', 1).side, 'right');
  assert.match(morning.run(`buildPanel(${JSON.stringify(start)}, false)`), /left side<\/span> for shade over the next 10 stops/);
});

test('the second visit of a loop is the way back', () => {
  const morning = app('2026-03-21T09:00:00+08:00');
  assert.equal(advice(morning, '10005', 1).side, 'left');
  assert.equal(advice(morning, '10015', 2).side, 'right');
});

test('no side is favoured when the bus turns back halfway', () => {
  assert.equal(advice(app('2026-03-21T09:00:00+08:00'), '10015', 1).intensity, 'both');
});
