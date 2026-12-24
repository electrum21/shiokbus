const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

const NOW = Date.parse('2026-12-24T12:00:00+08:00');
const app = loadApp({ now: NOW });
const at = (lat, mins, extra = {}) => ({ EstimatedArrival: new Date(NOW + mins * 60000).toISOString(), Latitude: String(lat), Longitude: '103.8',
  Load: 'SEA', Type: 'SD', DestinationCode: '99999', VisitNumber: '1', ...extra });
const none = { EstimatedArrival: '', Latitude: '', Longitude: '' };
const list = (...b) => [{ ServiceNo: '14', NextBus: b[0] || none, NextBus2: b[1] || none, NextBus3: b[2] || none }];
const buses = (arrivals, skip = null) => app.run(`publicLiveBuses(${JSON.stringify(arrivals)}, '14', ${JSON.stringify(skip)}, ${NOW})`);

test('a bus reported by several stops is shown once, heading to the nearest one', () => {
  const out = buses({ '10002': list(at(1.3005, 6)), '10001': list(at(1.3, 2)) });
  assert.equal(out.length, 1);
  assert.equal(out[0].stop, '10001');
  assert.equal(out[0].mins, 2);
});

test('two buses running close together stay two', () => {
  assert.equal(buses({ '10001': list(at(1.3, 2), at(1.3004, 3)), '10002': list(at(1.3, 5), at(1.3004, 6)) }).length, 2);
});

test('one bus that calls twice at a stop on a loop is one bus', () => {
  assert.equal(buses({ '10001': list(at(1.3, 2), at(1.3, 40, { VisitNumber: '2' })) }).length, 1);
});

test('buses without a position, of other services or going the other way are left out', () => {
  assert.equal(buses({ '10001': list(at(0, 2)) }).length, 0);
  assert.equal(buses({ '10001': [{ ...list(at(1.3, 2))[0], ServiceNo: '14e' }] }).length, 0);
  assert.equal(buses({ '10001': list(at(1.3, 2)) }, '99999').length, 0);
});

// Reports copied from LTA on 24 Dec 2026: stop|minutes latitude longitude type|…
const REAL = {
  '14': `10091|5 1.2835 103.8248 SD|23 1.2999 103.8407 DD
10131|9 1.2835 103.8248 SD|27 1.2999 103.8407 DD
10519|12 1.2999 103.8407 DD|39 1.3035 103.9012 DD
13159|7 1.2999 103.8407 DD|34 1.3035 103.9012 DD
17151|1 1.3115 103.7784 SD|18 1.2876 103.7947 DD|32 1.2837 103.8248 SD
18131|0 1.2882 103.7936 DD|15 1.2835 103.8248 SD|33 1.2999 103.8407 DD
18141|7 1.2882 103.7936 DD|21 1.2835 103.8248 SD|40 1.2999 103.8407 DD
80141|10 1.3035 103.9012 DD|21 1.3124 103.9240 DD|35 1.3244 103.9529 SD
84061|10 1.3264 103.9297 DD|26 0.0 0.0 DD
85039|0 1.3244 103.9529 SD|15 1.3264 103.9297 DD
92159|2 1.3124 103.9240 DD|17 1.3244 103.9529 SD|33 1.3264 103.9297 DD
93079|13 1.3266 103.9513 SD|29 1.3263 103.9297 DD`,
  '36': `82051|5 1.2925 103.8628 SD|29 1.3046 103.8290 SD|31 1.3028 103.8322 SD
82059|1 1.3017 103.9009 SD|12 1.3072 103.9174 SD|20 1.3117 103.9487 SD
92049|7 1.3072 103.9174 SD|15 1.3117 103.9487 SD|26 1.3509 103.9872 SD
92071|2 1.3059 103.9108 SD|16 1.2925 103.8628 SD|41 1.3046 103.8290 SD
93019|7 1.3117 103.9487 SD|18 1.3522 103.9880 SD
94099|10 1.3509 103.9872 SD|21 0.0 0.0 SD
95109|13 1.3073 103.9281 SD|13 1.3074 103.9280 SD|21 1.3059 103.9108 SD
04111|0 1.2933 103.8524 SD|18 1.3017 103.9009 SD|28 1.3072 103.9174 SD
09111|1 1.3028 103.8322 SD|13 1.2933 103.8524 SD|30 1.3017 103.9009 SD
09159|3 1.3046 103.8290 SD|5 1.3028 103.8322 SD|17 1.2933 103.8524 SD`,
};
test('real reports give the right number of buses', () => {
  const count = svc => {
    const arrivals = Object.fromEntries(REAL[svc].trim().split('\n').map(line => {
      const [stop, ...b] = line.trim().split('|');
      const nb = b.map(x => { const [mins, Latitude, Longitude, Type] = x.split(' '); return at(0, +mins, { Latitude, Longitude, Type }); });
      return [stop, list(...nb)];
    }));
    return buses(arrivals).length;
  };
  assert.equal(count('14'), 8);  // the bus near 103.95 was read twice, 300 m apart
  assert.equal(count('36'), 11); // two pairs run close together: 400 m apart in Orchard, 15 m apart further east
});

test('long routes are sampled evenly within one request, leaving out both ends', () => {
  const codes = Array.from({ length: 90 }, (_, i) => String(10000 + i));
  const out = app.run(`publicLiveStops(${JSON.stringify(codes)})`);
  assert.equal(out.length, 25);
  assert.equal(new Set(out).size, 25);
  assert.equal(out[0], '10001');
  assert.equal(out.at(-1), '10088');
  assert.equal(app.run(`publicLiveStops(['10001', '10002', '10003', '10001'])`).join(), '10002,10003,10001');
});

test('the old map address opens the start page', () => {
  assert.equal(app.run(`NAV_TABS.includes('map')`), false);
});
