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
  // As a browser reads it: entities in an attribute are decoded before the handler runs
  const handlers = [...html.matchAll(/onclick="([^"]*)"/g)].map(m => m[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'));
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

test('My Buses: the stop name opens the stop, the pill opens the bus at that stop', () => {
  const app = loadApp();
  app.run(`
    var box = { innerHTML: '' }, went = [];
    document.getElementById = id => id === 'my-buses' ? box : null;
    showsHome = () => false; updatePinsAge = () => {};
    busPlaces = () => ({ from: 'A', to: 'B', dir: 2 });
    quickLoad = code => went.push('stop ' + code); goToService = (...a) => went.push('bus ' + a.join(' '));
    PINS = [newPin('01012', '14', false), newPin('01012', 'NTU BLUE', false)];
    renderMyBuses();
  `);
  const html = app.run('box.innerHTML');
  const tap = cls => [...html.matchAll(new RegExp('<button class="' + cls + '[^"]*"[^>]*?onclick="([^"]+)"', 'g'))].map(m => app.run('went = []; ' + m[1].replace(/&quot;/g, '"') + '; went.join()'));
  assert.deepEqual([...tap('pin-stop-name')], ['stop 01012']);
  assert.deepEqual([...tap('bus-num-col')], ['bus 14 01012 2', 'bus NTU BLUE 01012 2']);
  assert.deepEqual([...tap('pin-times')], ['stop 01012', 'stop 01012']);
});

test('My Buses: with no bus on its way, the pill shows the direction in the timetable', () => {
  const app = loadApp();
  app.run(`
    ALL_SERVICES = { '14-1': { OriginCode: '84009', DestinationCode: '17009' }, '14-2': { OriginCode: '17009', DestinationCode: '84009' } };
    stopName = c => ({ '84009': 'Bedok Int', '17009': 'Clementi Int' })[c] || ''; stopByCode = () => null;
    _stopTimes['09048'] = [{ s: '14', d: 2, wd: ['0600', '2300'], sat: ['0600', '2300'], sun: ['0600', '2300'] }];
    var row = pinRowHtml(newPin('09048', '14', false)), other = pinRowHtml(newPin('09047', '14', false));
  `);
  assert.match(app.run('row'), /goToService\(&quot;14&quot;, '09048', 2\)/);
  assert.match(app.run('row'), /→ Bedok Int/);
  assert.match(app.run('other'), /→ Clementi Int/, 'as before while the timetable is not known');
});

test('My Buses opens on the list chosen in Settings', () => {
  const app = loadApp();
  app.run(`
    var store = {}, sent = [];
    localStorage.setItem = (k, v) => { store[k] = v; }; document.getElementById = () => null; toast = () => {};
    saveUiPreferences = p => sent.push(p);
    PINS = [newPin('01012', '14', false), newPin('09048', '14', true)];
  `);
  const opens = () => app.run("showsHome() ? 'home' : 'out'");
  assert.equal(opens(), 'out', 'nothing chosen or opened yet');
  app.run(`choosePinsOpenOn('home')`);
  assert.equal(opens(), 'home');
  app.run('choosePinList(false)');
  assert.equal(opens(), 'out', 'the other list can still be opened');
  app.run('_pinList = null');
  assert.equal(opens(), 'home');
  app.run(`choosePinsOpenOn('last')`);
  assert.equal(opens(), 'out', 'the list opened last');
  app.run('choosePinList(true); _pinList = null;');
  assert.equal(opens(), 'home');
  app.run(`choosePinsOpenOn('out')`);
  assert.equal(opens(), 'out');
  app.run(`PINS = [newPin('09048', '14', true)];`);
  assert.equal(opens(), 'home', 'never an empty list');
  assert.equal(app.run('JSON.stringify([store.shiokbus_pins_open, store.shiokbus_pins_last, sent.map(p => p.pinsOpenOn)])'), '["out","home",["home","last","out"]]');
  app.run(`PINS.push(newPin('01012', '14', false)); _pinsOpenOn = 'auto';`);
  assert.equal(opens(), 'home', 'an unknown choice is Last Used');
});

test('seat advice names the directions in full', () => {
  const app = loadApp();
  assert.equal(app.run('[0, 45, 90, 135, 180, 225, 270, 315, 359].map(compassName).join()'), 'North,Northeast,East,Southeast,South,Southwest,West,Northwest,North');
  app.run('SUN_AZ = 135; SUN_ALT = 50;');
  const panel = app.run(`buildPanel({ side: 'right', bear: 225, intensity: 'high' }, true)`);
  assert.match(panel, /▲ Southwest</);
  assert.match(panel, /Bus Going<br><strong[^>]*>Southwest</);
  assert.match(panel, /Sun Is in the<br><strong[^>]*>Southeast</);
});
