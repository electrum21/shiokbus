const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { loadApp } = require('./load-app');

test("Near Me buttons work for stops with an apostrophe in the name or road", () => {
  const app = loadApp();
  app.run(`
    var out = {};
    document.getElementById = id => (out[id] ||= { style: {} });
    renderNearby([{ BusStopCode: '01013', Description: "St. Joseph's Ch", RoadName: "Pearl's Hill Terr", dist: 120 }]);
  `);
  const html = app.run('out.nearbyList.innerHTML');
  const handlers = [...html.matchAll(/onclick="([^"]*)"/g)].map(m => m[1]);
  assert.equal(handlers.length, 2);
  for (const h of handlers) assert.doesNotThrow(() => new vm.Script(h), h);
});

test('text from outside is escaped', () => {
  assert.equal(loadApp().run(`escapeHtml('<img src=x onerror="a">')`), '&lt;img src=x onerror=&quot;a&quot;&gt;');
});

test('service numbers normalise and LTA data is indexed by service and direction', () => {
  const app = loadApp();
  assert.equal(app.run('normalizeServiceNo("10E")'), '10e');
  assert.equal(app.run('indexServices([{ ServiceNo: "10E", Direction: 2 }, { ServiceNo: "382", Direction: 1 }])["10e-2"].ServiceNo'), '10E');
  assert.equal(app.run('"382-1" in indexServices([{ ServiceNo: "382", Direction: 1 }])'), false);
});
