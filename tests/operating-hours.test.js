const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

const hours = (...t) => {
  const [a, b, c, d, e, f] = t;
  const stop = { WD_FirstBus: a, WD_LastBus: b, SAT_FirstBus: c, SAT_LastBus: d, SUN_FirstBus: e, SUN_LastBus: f };
  return JSON.parse(JSON.stringify(loadApp().run(`operatingHours(${JSON.stringify(stop)})`)));
};

test('days with the same hours share a line', () => {
  assert.deepEqual(hours('0600', '2330', '0600', '2330', '0600', '2330'), [['Daily', '06:00 – 23:30']]);
  assert.deepEqual(hours('0520', '2345', '0520', '2345', '0540', '2330'), [['Mon to Sat', '05:20 – 23:45'], ['Sun and Public Holidays', '05:40 – 23:30']]);
});

test('hours written in words use the 24-hour clock', () => {
  assert.equal(loadApp().run(`to24Hour('Daily 5:30am – 12:00am, 12:15pm, 9:00pm')`), 'Daily 05:30 – 00:00, 12:15, 21:00');
});

test('days without service, single trips and times after midnight', () => {
  assert.deepEqual(hours('0620', '1930', '0620', '1500', '-', '-'), [['Mon to Fri', '06:20 – 19:30'], ['Sat', '06:20 – 15:00'], ['Sun and Public Holidays', 'No Service']]);
  assert.deepEqual(hours('0658', '0658', '-', '-', '-', '-'), [['Mon to Fri', '06:58 Only'], ['Sat, Sun and Public Holidays', 'No Service']]);
  assert.deepEqual(hours('0540', '2400', '0540', '2400', '0540', '2415'), [['Mon to Sat', '05:40 – 00:00'], ['Sun and Public Holidays', '05:40 – 00:15']]);
  assert.deepEqual(hours('-', '-', '-', '-', '-', '-'), []);
});
