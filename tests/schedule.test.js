const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

const runsOn = iso => loadApp({ now: `${iso}+08:00` }).run('isServiceOperatingToday("LCS1")');

test('weekday-only services stop at midnight Singapore time on a public holiday', () => {
  assert.equal(runsOn('2026-12-24T23:59'), true);
  assert.equal(runsOn('2026-12-25T00:01'), false);
  assert.equal(runsOn('2026-12-25T07:59'), false); // still 24 Dec in UTC
  assert.equal(runsOn('2026-12-28T07:00'), true);
});

test('the day in lieu of a Sunday holiday counts', () => {
  assert.equal(runsOn('2027-02-08T09:00'), false);
  assert.equal(runsOn('2027-02-09T09:00'), true);
});

// Fails on 1 January if nobody has added the new year's dates (MOM publishes them around the middle of the year before).
test('PUBLIC_HOLIDAYS covers the current year', () => {
  const year = new Date(Date.now() + 8 * 3600e3).getUTCFullYear();
  const count = loadApp().run(`[...PUBLIC_HOLIDAYS].filter(d => d.startsWith("${year}-")).length`);
  assert.ok(count >= 11, `only ${count} public holidays listed for ${year}`);
});

test('12-hour times convert to minutes since midnight', () => {
  const app = loadApp();
  const cases = [['12', '00', 'am', 0], ['12', '10', 'am', 10], ['7', undefined, 'am', 420], ['12', '00', 'pm', 720], ['11', '59', 'PM', 1439]];
  for (const [h, m, ap, want] of cases) assert.equal(app.run(`parse12h(${JSON.stringify(h)}, ${JSON.stringify(m)}, "${ap}")`), want);
});

test('operating hours: past-midnight finish, 45-minute lead-in and day limits', () => {
  const open = (hours, iso) => loadApp({ now: `${iso}+08:00` }).run(`isServiceOperatingNow(${JSON.stringify(hours)})`);
  const daily = 'Daily 7:00am – 12:10am';
  assert.equal(open(daily, '2026-12-23T12:00'), true);
  assert.equal(open(daily, '2026-12-23T00:05'), true);
  assert.equal(open(daily, '2026-12-23T00:30'), false);
  assert.equal(open('Mon-Fri 9:00am - 5:00pm', '2026-12-23T12:00'), true);
  assert.equal(open('Mon-Fri 9:00am - 5:00pm', '2026-12-26T12:00'), false);
  assert.equal(open('Fri/Sat/Sun & PH, 6:00pm – 9:00pm', '2026-12-23T19:00'), false);
  assert.equal(open('Fri/Sat/Sun & PH, 6:00pm – 9:00pm', '2026-12-26T19:00'), true);
  assert.equal(open('', '2026-12-23T03:00'), true);
});
