const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

const daily = { s: '14', d: 1, wd: ['0530', '2345'], sat: ['0530', '2345'], sun: ['0545', '2345'] };
const pastMidnight = { s: '2', d: 1, wd: ['0540', '0010'], sat: ['0540', '0010'], sun: ['0600', '2359'] };
const weekdays = { s: '10e', d: 1, wd: ['0700', '1900'], sat: [null, null], sun: [null, null] };
const ask = (now, t) => {
  const app = loadApp({ now });
  app.run(`_stopTimes['75009'] = [${JSON.stringify(t)}]`);
  return { why: app.run(`notRunningText(_stopTimes['75009'][0])`), last: app.run(`lastBusHtml('75009', '${t.s}', 1)`).replace(/<[^>]*>/g, '').trim(), app };
};

test('the last bus is announced in its last hour, and a little after for a late bus', () => {
  assert.equal(ask('2026-12-22T22:30:00+08:00', daily).last, '');
  assert.equal(ask('2026-12-22T22:50:00+08:00', daily).last, 'Last Bus 23:45');
  assert.equal(ask('2026-12-23T00:05:00+08:00', daily).last, 'Last Bus 23:45');
  assert.equal(ask('2026-12-23T00:30:00+08:00', daily).last, '');
  assert.equal(ask('2026-12-22T23:30:00+08:00', pastMidnight).last, 'Last Bus 00:10');
  assert.equal(ask('2026-12-23T00:05:00+08:00', pastMidnight).last, 'Last Bus 00:10');
});

test('buses that are not running say when they start again', () => {
  const why = (now, t) => ask(now, t).why;
  assert.equal(why('2026-12-22T23:50:00+08:00', daily), 'Service Ended, First Bus 05:30');
  assert.equal(why('2026-12-23T00:30:00+08:00', pastMidnight), 'Service Ended, First Bus 05:40');
  assert.equal(why('2026-12-23T05:00:00+08:00', daily), 'First Bus 05:30');
  assert.equal(why('2026-12-22T12:00:00+08:00', daily), 'No Times Now, Last Bus 23:45');
  assert.equal(why('2026-12-25T00:10:00+08:00', daily), 'Service Ended, First Bus 05:45', 'Christmas runs Sunday times');
  assert.equal(why('2026-12-18T20:00:00+08:00', weekdays), 'Service Ended, First Bus Mon 07:00');
  assert.equal(why('2026-12-20T12:00:00+08:00', weekdays), 'No Service Today, First Bus Tomorrow 07:00');
  assert.equal(why('2026-12-19T12:00:00+08:00', weekdays), 'No Service Today, First Bus Mon 07:00');
});

test('no usual time is shown on a day with other hours', () => {
  const { app } = ask('2026-12-24T23:00:00+08:00', daily);
  app.run(`NEWS = [{ id: 'x', kind: 'hours', dates: ['2026-12-24'], services: ['14'], title: 'Later Last Buses' }]`);
  assert.match(app.run(`lastBusHtml('75009', '14', 1)`), /Different Today/);
  assert.match(app.run(`notRunningText(_stopTimes['75009'][0])`), /Different Today/);
});
