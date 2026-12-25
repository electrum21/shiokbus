const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

const NOW = '2026-12-28T08:00:00+08:00';
const bus = (mins, Load, more = {}) => ({ mins, bus: { Load, Latitude: '1.3', DestinationCode: '17009', VisitNumber: '1', ...more } });
const seats = (...times) => loadApp().run(`seatsBehind(${JSON.stringify(times)})`);

test('a crowded bus with an emptier one close behind says so', () => {
  assert.equal(seats(bus(2, 'LSD'), bus(5, 'SEA')), 3);
  assert.equal(seats(bus(2, 'LSD'), bus(12, 'SEA')), 10);
  assert.equal(seats(bus(2, 'SDA'), bus(7, 'SEA')), 5);
  assert.equal(seats(bus(-1, 'LSD'), bus(0, 'SEA')), 0);
  assert.match(loadApp().run(`seatsHintHtml(${JSON.stringify([bus(2, 'LSD'), bus(5, 'SEA')])})`), /Next Bus Has Seats, 3 min Later/);
});

test('no such hint when waiting would not help, or is not certain to', () => {
  assert.equal(seats(bus(2, 'SEA'), bus(5, 'SEA')), null, 'the first has seats');
  assert.equal(seats(bus(2, 'LSD'), bus(5, 'SDA')), null, 'the next has none either');
  assert.equal(seats(bus(2, 'LSD'), bus(13, 'SEA')), null, 'too long');
  assert.equal(seats(bus(2, 'SDA'), bus(8, 'SEA')), null, 'too long when standing is possible');
  assert.equal(seats(bus(2, 'LSD'), bus(5, 'SEA', { Latitude: '0.0' })), null, 'it has not set off yet');
  assert.equal(seats(bus(2, 'LSD'), bus(5, 'SEA', { Monitored: 0 })), null, 'time from the timetable');
  assert.equal(seats(bus(2, 'LSD'), bus(5, 'SEA', { VisitNumber: '2' })), null, 'the other loop');
  assert.equal(seats(bus(2, 'LSD'), bus(5, 'SEA', { DestinationCode: '1' })), null, 'it goes somewhere else');
  assert.equal(seats(bus(2, 'LSD')), null);
  assert.equal(seats(), null);
});

// `metres` south of the stop
function leaving(metres, times) {
  const app = loadApp({ now: NOW });
  app.run(`stopByCode = () => ({ Latitude: '1.35', Longitude: '103.85' }); _leaveOn = 'on';
    _here = { lat: 1.35 - ${metres} / 111195, lng: 103.85, at: Date.now() };`);
  return { app, html: () => app.run(`pinHintsHtml({ stop: '75009', svc: '8' }, ${JSON.stringify(times)})`).replace(/<[^>]+>/g, '').trim() };
}

test('time to leave is for the first bus that can still be caught', () => {
  // 300 m is a 5 min walk with the detour
  assert.equal(leaving(300, [bus(9, 'SEA'), bus(20, 'SEA')]).html(), 'Leave in 4 min');
  assert.equal(leaving(300, [bus(5, 'SEA')]).html(), 'Leave Now');
  assert.equal(leaving(300, [bus(4, 'LSD'), bus(9, 'SEA')]).html(), 'Leave in 4 min for the 2nd Bus');
  assert.equal(leaving(300, [bus(1, 'SEA'), bus(3, 'SEA'), bus(15, 'SEA')]).html(), 'Leave in 10 min for the 3rd Bus');
});

test('time to leave says nothing at the stop, far away, or when no bus can be reached', () => {
  for (const [metres, times] of [[40, [bus(9, 'SEA')]], [5000, [bus(60, 'SEA')]], [300, [bus(2, 'SEA')]], [300, []]]) assert.equal(leaving(metres, times).html(), '');
});

test('an old position is not used, and turning it off forgets the position', () => {
  const { app, html } = leaving(300, [bus(9, 'SEA')]);
  app.run('setLeaveOn(false)');
  assert.equal(app.run('_here'), null);
  const old = leaving(300, [bus(9, 'SEA')]);
  old.app.setNow('2026-12-28T08:06:00+08:00');
  assert.equal(old.html(), '');
  assert.equal(html(), '');
});

test('the browser is only asked for the position after a tap', async () => {
  const app = loadApp({ now: NOW });
  app.run(`var asked = 0, state = 'prompt', toasts = []; toast = m => toasts.push(m);
    navigator.geolocation = { getCurrentPosition: ok => { asked++; ok({ coords: { latitude: 1.35, longitude: 103.85, accuracy: 20 } }); } };
    navigator.permissions = { query: async () => ({ state }) };`);
  await app.run('findHere()');
  assert.equal(app.run('asked'), 0, 'not turned on');
  assert.match(app.run('leaveOfferHtml()'), /Show Time to Leave/);
  app.run(`_leaveOn = 'on'`);
  await app.run('findHere()');
  assert.equal(app.run('asked'), 0, 'turned on, but the browser would ask again');
  assert.match(app.run('leaveOfferHtml()'), /Show Time to Leave/);
  await app.run('findHere(true)');
  assert.equal(app.run('asked + _leaveOn + !!_here + leaveOfferHtml()'), '1ontrue');
  app.run(`navigator.geolocation.getCurrentPosition = (ok, no) => no({ code: 1 })`);
  await app.run('findHere(true)');
  assert.equal(app.run('_here'), null);
  assert.match(app.run('toasts.at(-1)'), /Allow it in your browser/);
});
