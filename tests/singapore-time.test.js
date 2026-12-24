const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');
process.env.TZ = 'America/New_York'; // a phone that is not set to Singapore time

test('days and times are those of Singapore, whatever the phone is set to', () => {
  assert.notEqual(new Date().getTimezoneOffset(), -480);
  const app = loadApp({ now: '2026-12-24T18:30:00+08:00' });
  assert.equal(app.run('sgNow().getHours() * 60 + sgNow().getMinutes()'), 18 * 60 + 30);
  assert.equal(app.run('newsToday()'), '2026-12-24');
  assert.equal(app.run("isServiceOperatingNow('Fri/Sat/Sun 6:00pm – 9:00pm')"), false); // a Thursday
  app.setNow('2026-12-26T00:30:00+08:00');
  assert.equal(app.run('sgNow().getDay()'), 6);
  assert.equal(app.run('newsToday()'), '2026-12-25', 'buses after midnight belong to the evening before');
});
