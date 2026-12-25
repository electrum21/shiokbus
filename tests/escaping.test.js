// Text from outside (LTA, OneMap, the weather service, Google, saved data) must never become part of the page's code.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { loadApp } = require('./load-app');

const BAD = `<img src=x onerror=alert(1)>"'`;
const page = () => {
  const app = loadApp();
  app.run(`var out = {}; var BAD = ${JSON.stringify(BAD)}; document.getElementById = id => (out[id] ||= { style: {}, classList: { add() {}, remove() {} }, value: '', querySelectorAll: () => [] });`);
  return app;
};
const safe = (html, what) => {
  assert.ok(html.includes('&lt;img'), `${what}: the text is shown`);
  assert.ok(!html.includes('<img'), `${what}: not as an element`);
  assert.ok(!html.includes('"\''), `${what}: and it cannot end an attribute`);
};
const decode = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('a name reaches an inline handler unchanged, whatever is in it', () => {
  const app = page();
  for (const name of ["St. Joseph's Ch", BAD, 'a\\', 'line\nbreak', "');alert(1);('"]) {
    let got;
    vm.runInNewContext(decode(app.run(`\`open(\${jsArg(${JSON.stringify(name)})})\``)), { open: v => { got = v; }, alert: () => assert.fail('ran') });
    assert.equal(got, name);
  }
});

test('stop names, forecasts and buses on a card are escaped', () => {
  const app = page();
  safe(app.run('stopLabel(BAD, true)'), 'stop name');
  safe(app.run('rainBadgeHtml("Showers " + BAD)'), 'forecast');
  safe(app.run(`busCardHtml({ id: 1, svc: '14', stop: '01012', plate: { cls: '', text: '14' }, from: BAD, to: BAD, times: [] })`), 'bus card');
  safe(app.run(`campusPopupRow(BAD, '#000', '#fff', 'Arr', '', null, null)`), 'map popup');
  app.run(`renderNearby([{ BusStopCode: '01013', Description: BAD, RoadName: BAD, dist: 120 }])`);
  safe(app.run('out.nearbyList.innerHTML'), 'nearby stop');
});

test('the Google profile and saved favourites are escaped', () => {
  const app = page();
  app.run('window._currentUser = { photoURL: BAD, displayName: BAD, email: BAD }; renderSettingsAccount()');
  const account = app.run(`out['settings-account-content'].innerHTML`);
  assert.equal(account.match(/<img/g).length, 1, 'only the profile picture');
  assert.equal(account.match(/&lt;img/g).length, 3);
  app.run(`window._favs = { ['stop_' + BAD]: { type: 'stop', id: '01012', name: BAD, sub: BAD } }; renderFavourites()`);
  safe(app.run(`out['fav-grid-stops'].innerHTML`), 'favourite');
});

test('station codes and lines in a planned trip are escaped', () => {
  const app = page();
  app.run(`renderPlanResults([{ duration: 600, legs: [{ mode: 'SUBWAY', route: BAD, duration: 600, from: { name: BAD, stopCode: 'NS1' + BAD }, to: { name: BAD, stopCode: 'NS2' } }] }]).catch(() => {})`);
  safe(app.run(`out['plan-results'].innerHTML`), 'trip');
});
