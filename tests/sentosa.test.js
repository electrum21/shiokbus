const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, PUBLIC } = require('./load-app');

const data = fs.readFileSync(path.join(PUBLIC, 'assets', 'sentosa-services.json'), 'utf8');
// Arrival times shown for one stop of a service at a given moment
function times(service, stopName, now) {
  const app = loadApp({ now: now + '+08:00' });
  app.run(`var svc = Object.values(${data}).find(s => s.ServiceNo === ${JSON.stringify(service)}), dir = svc.Directions['1'];
    var r = synthesisePrivateArrivals(svc, dir, dir.Stops.find(s => s.Description.startsWith(${JSON.stringify(stopName)})));`);
  return app.run(`r ? r.map(a => a.hhmm).join(' ') : ''`);
}

test('Sentosa Bus A and B follow the published frequency through the day', () => {
  assert.equal(times('Sentosa Bus A', 'Beach Station', '2026-12-28T06:50:00'), '07:00 07:30');
  assert.equal(times('Sentosa Bus A', 'Beach Station', '2026-12-28T08:31:00'), '08:30 09:00 09:15');
  assert.equal(times('Sentosa Bus A', 'Beach Station', '2026-12-28T20:50:00'), '21:00 21:30');
  assert.equal(times('Sentosa Bus B', 'Beach Station', '2026-12-28T07:05:00'), '07:15 07:30 07:45');
  assert.equal(times('Sentosa Bus B', 'Beach Station', '2026-12-28T20:50:00'), '21:00 21:30');
});

test('the last bus from Beach Station is 11pm, and it still shows at later stops', () => {
  for (const s of ['Sentosa Bus A', 'Sentosa Bus B']) {
    assert.equal(times(s, 'Beach Station', '2026-12-28T22:50:00'), '23:00');
    assert.equal(times(s, 'Beach Station', '2026-12-28T23:05:00'), '');
  }
  assert.equal(times('Sentosa Bus A', 'Resorts World', '2026-12-28T23:05:00'), '23:12');
});

test('Bus B skips W Hotel after 10pm', () => {
  assert.equal(times('Sentosa Bus B', 'W Hotel', '2026-12-28T21:40:00'), '21:43');
  assert.equal(times('Sentosa Bus B', 'Sentosa Cove', '2026-12-28T22:10:00'), '22:16 22:46');
  assert.equal(times('Sentosa Bus B', 'W Hotel', '2026-12-28T22:10:00'), '');
});

test('a loop is on its way to where it turns round, then back', () => {
  const app = loadApp();
  const pill = (key, code) => app.run(`(() => { const s = ${data}[${JSON.stringify(key)}], p = privatePlaces(s, s.Directions['1'], '${code}'); return p.from + ' ' + p.to; })()`);
  for (const code of ['14519', '14141']) assert.equal(pill('RWS8', code), 'Resorts World Sentosa ↻ Opp HarbourFront Int');
  for (const code of ['14121', '14139']) assert.equal(pill('RWS8', code), 'Opp HarbourFront Int → Resorts World Sentosa');
  for (const s of Object.values(JSON.parse(data))) {
    if (s.LoopDesc) assert.ok(s.Directions['1'].Stops.some(x => x.Description === s.LoopDesc), `${s.ServiceNo} calls at ${s.LoopDesc}`);
  }
});

test('RWS8 runs 5.30am to midnight, and to 1am on Christmas Eve and New Year\'s Eve', () => {
  assert.equal(times('RWS8', 'Resorts World', '2026-12-28T05:20:00'), '05:30 05:38 05:46');
  assert.equal(times('RWS8', 'Resorts World', '2026-12-28T04:40:00'), '');
  assert.equal(times('RWS8', 'HarbourFront', '2026-12-29T00:05:00'), '00:03 00:09');
  assert.equal(times('RWS8', 'Resorts World', '2026-12-29T00:10:00'), '');
  assert.match(times('RWS8', 'Resorts World', '2026-12-25T00:50:00'), /01:00$/);
  assert.equal(times('RWS8', 'Resorts World', '2026-12-26T00:50:00'), '');
});

test('the HarbourFront shuttle runs on weekend evenings, and longer and more often on holidays', () => {
  const at = now => times('Sentosa Bus D', 'Beach Station', now);
  assert.equal(at('2027-01-15T18:00:00'), '18:00 18:10 18:20', 'ordinary Friday');
  assert.equal(at('2027-01-15T15:30:00'), '');
  assert.equal(at('2027-01-14T18:30:00'), '', 'Thursday');
  assert.equal(at('2026-12-25T15:00:00'), '15:00 15:10 15:20', 'Christmas Day');
  assert.equal(at('2026-12-25T18:30:00'), '18:30 18:35 18:40');
  assert.equal(at('2026-12-26T15:00:00'), '15:00 15:10 15:20', 'long weekend');
  assert.equal(at('2027-05-20T15:00:00'), '15:00 15:10 15:20', 'a holiday on a Thursday');
  assert.equal(times('Sentosa Bus D', 'HarbourFront', '2026-12-25T18:30:00'), '');
});

test('stops are listed in travel order', () => {
  for (const svc of Object.values(JSON.parse(data))) {
    const stops = svc.Directions['1'].Stops;
    assert.deepEqual(stops.map(s => s.StopSequence), stops.map((_, i) => i + 1), svc.ServiceNo);
    assert.ok(stops.every((s, i) => !i || s.StopOffsetMins >= stops[i - 1].StopOffsetMins), svc.ServiceNo);
  }
});
