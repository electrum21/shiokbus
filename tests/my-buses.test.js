const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, PUBLIC } = require('./load-app');

const NOW = '2026-12-24T12:00:00+08:00';
const at = min => new Date(Date.parse(NOW) + min * 60000).toISOString();
const bus = (...mins) => ({ ServiceNo: '14', NextBus: { EstimatedArrival: at(mins[0]) }, NextBus2: { EstimatedArrival: mins[1] ? at(mins[1]) : '' }, NextBus3: { EstimatedArrival: '' } });

function appWith(answers) {
  const app = loadApp({ now: NOW });
  app.run(`
    var els = {}, fired = [], toasts = [];
    document.getElementById = id => (els[id] ||= { style: {}, value: '', textContent: '', innerHTML: '' });
    toast = m => toasts.push(m);
    var answers = ${JSON.stringify(answers)};
    fetchArrivalsFor = async () => { const a = answers.length > 1 ? answers.shift() : answers[0]; if (!a) throw new Error('offline'); return { '09048': [a] }; };
  `);
  return app;
}

test('an alert follows one bus as its time changes, and does not jump to the next one', async () => {
  // Followed bus is 10 min away. It speeds up, then passes out of the list; the other bus is 20 min behind.
  const app = appWith([bus(9, 30), bus(8, 30), bus(6, 30)]);
  app.run(`startAlert('09048', '14', 5, ${Date.parse(at(10))})`);
  const step = async min => { app.setNow(at(min)); await app.run('alertTick()'); };
  await step(1); await step(1.5);
  assert.equal(app.run('minsFrom(_alert.eta)'), 6);
  await step(2);
  assert.equal(app.run('_alert'), null, '6 min from the start is 4 min away: fired');
  assert.match(app.run('toasts.at(-1)'), /Bus 14 is 4 min away/);
});

test('an alert still goes off if the connection drops, and only once', async () => {
  const app = appWith([null]);
  app.run(`startAlert('09048', '14', 2, ${Date.parse(at(6))})`);
  for (const min of [1, 3, 3.9, 4.1, 5]) { app.setNow(at(min)); await app.run('alertTick()'); }
  assert.equal(app.run(`toasts.filter(t => /Bus 14 is/.test(t)).length`), 1);
});

test('choices skip buses that are already too close', async () => {
  const app = appWith([bus(4, 14)]);
  await app.run(`openAlertChoice('09048', '14')`);
  const html = app.run(`els['alert-options'].innerHTML`);
  assert.match(html, /2 min Before<\/b><span>Bus Arriving in 4 min/);
  assert.match(html, /5 min Before<\/b><span>Bus Arriving in 14 min/);
});

test('pins toggle, stop at the limit and ignore damaged storage', () => {
  const app = appWith([bus(4)]);
  assert.equal(app.run('PINS.length'), 0);
  app.run(`togglePin('09048', '14')`);
  assert.equal(app.run(`isPinned('09048', '14')`), true);
  app.run(`togglePin('09048', '14')`);
  assert.equal(app.run('PINS.length'), 0);
  app.run(`for (let i = 0; i < 12; i++) togglePin('0904' + (i % 10), String(100 + i))`);
  assert.equal(app.run('PINS.length'), 10);
});

test('a pinned bus that skips its stop today carries a warning', () => {
  const app = appWith([bus(4)]);
  app.run(`NEWS = [{ id: 'x', kind: 'diversion', title: 't', dates: ['2026-12-24'], time: '6pm to Last Bus', services: ['14', '36'], source: 's',
    stops: [{ code: '09048', change: 'skipped', services: ['14'] }] }]`);
  assert.match(app.run(`pinRowHtml({ stop: '09048', svc: '14' })`), /Skips This Stop: Today, 6pm to Last Bus/);
  assert.doesNotMatch(app.run(`pinRowHtml({ stop: '09047', svc: '14' })`), /bus-skip/);
});

test('files needed to install the site exist', () => {
  const m = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'manifest.json'), 'utf8'));
  for (const i of [...m.icons, ...m.shortcuts.flatMap(s => s.icons)]) assert.ok(fs.existsSync(path.join(PUBLIC, i.src.split('?')[0])), i.src);
  for (const f of ['sw.js', 'offline.html', 'assets/icon-apple-180.png']) assert.ok(fs.existsSync(path.join(PUBLIC, f)), f);
});

test('messages say what was saved or removed', () => {
  const app = appWith([bus(4)]);
  app.run(`ALL_STOPS = [{ BusStopCode: '27231', Description: "Prince George's Pk" }]`);
  assert.equal(app.run(`favTitle({ type: 'service', id: '14', name: '14' })`), '<b>Bus 14</b>');
  assert.equal(app.run(`favTitle({ type: 'service', id: 'Sentosa Bus A', name: 'Sentosa Bus A' })`).includes('Bus Sentosa'), false);
  assert.match(app.run(`favTitle({ type: 'stop', id: '27231', name: 'Prince Georges Pk' })`), /George.*s Pk \(27231\)/);
  assert.equal(app.run(`favTitle({ type: 'stop', id: '1', name: '<i>x' })`), '<b>&lt;i&gt;x (1)</b>');
  assert.equal(app.run(`favTitle({ type: 'plan', name: 'Hall 11 → Novena Stn' })`), '<b>Hall 11 → Novena Stn</b>');
  app.run(`renderMyBuses = showMyBuses = updatePinButtons = () => {}; togglePin('27231', '14'); togglePin('27231', '14')`);
  assert.match(app.run('toasts[0]'), /Added <b>Bus 14 at Prince George/);
  assert.match(app.run('toasts[1]'), /Removed <b>Bus 14 at Prince George/);
});

test('pinned buses show their type and how full they are, also when restored from the last visit', () => {
  const app = loadApp({ now: NOW });
  app.run(`
    localStorage = { getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; }, removeItem() {} }; var kept = {};
    PINS = [{ stop: '09048', svc: '14' }]; _pinStopAt['09048'] = Date.now();
    _pinArrivals = { '09048': [{ ServiceNo: '14', NextBus: { EstimatedArrival: '${at(3)}', Type: 'DD', Load: 'LSD' }, NextBus2: { EstimatedArrival: '${at(9)}', Type: 'SD', Load: 'SEA' }, NextBus3: { EstimatedArrival: '' } }] };`);
  const row = () => app.run('pinRowHtml(PINS[0])');
  const before = row();
  assert.match(before, /in 3 min, Double Deck, Limited Standing/);
  assert.equal(before.match(/<svg/g).length, 2);
  assert.ok(before.includes('#FF3333') && before.includes('var(--green)'));
  app.run('savePinTimes(); _pinArrivals = {}; restorePinTimes()');
  assert.equal(row(), before);
});

test('the pill of a pinned bus names where it comes from and goes, also without live times', () => {
  const app = loadApp({ now: NOW });
  app.run(`
    ALL_STOPS = [['10009', 'Bt Merah Int'], ['77009', 'Pasir Ris Int'], ['20001', 'Midway']].map(([BusStopCode, Description]) => ({ BusStopCode, Description }));
    ALL_SERVICES = indexServices([1, 2].map(Direction => ({ ServiceNo: '5', Direction, Operator: 'SBST', OriginCode: Direction === 1 ? '77009' : '10009', DestinationCode: Direction === 1 ? '10009' : '77009' })));`);
  const pill = (stop, dest) => {
    app.run(`_pinArrivals = ${JSON.stringify(dest === undefined ? {} : { [stop]: [{ ServiceNo: '5', NextBus: { EstimatedArrival: at(3), DestinationCode: dest } }] })}`);
    return app.run(`pinRowHtml({ stop: '${stop}', svc: '5' })`).match(/bus-num-from">(.*?)<.*bus-num-to">(.*?)</).slice(1).join(' > ');
  };
  assert.equal(pill('20001', '10009'), 'Pasir Ris Int > → Bt Merah Int');
  assert.equal(pill('20001', '77009'), 'Bt Merah Int > → Pasir Ris Int');
  assert.equal(pill('10009'), 'Bt Merah Int > → Pasir Ris Int', 'no live times: at an interchange buses set off');
  assert.equal(pill('10009', '10009'), 'Bt Merah Int > → Pasir Ris Int', 'never the stop you are at');
});

test('going out and going home are two lists, and the one used last opens', () => {
  const app = appWith([bus(4)]);
  app.run(`showMyBuses = () => {}; PINS = validPins([{ stop: '09048', svc: '14' }, { stop: '75009', svc: '8', home: true, x: 1 }, { stop: '75009', svc: '3', home: 'yes' }])`);
  assert.equal(app.run('JSON.stringify(PINS)'), '[{"stop":"09048","svc":"14"},{"stop":"75009","svc":"8","home":true},{"stop":"75009","svc":"3"}]', 'older pins are for going out');
  const opens = when => { app.setNow(when); return app.run('showsHome()'); };
  assert.deepEqual(['2026-12-24T07:30:00+08:00', '2026-12-24T18:00:00+08:00', '2026-12-25T00:30:00+08:00'].map(opens), [false, false, false], 'at any time of day');
  app.run(`choosePinList(true)`);
  assert.equal(opens('2026-12-26T07:30:00+08:00'), true, 'still the one used last, days later');
  app.run(`choosePinList(false)`);
  assert.equal(app.run('showsHome()'), false, 'a tap decides');
  app.run(`choosePinList(true)`);
  app.run(`movePin('75009', '8', true)`);
  assert.deepEqual([app.run(`isPinned('75009', '8', true)`), app.run(`isPinned('75009', '8', false)`)], [false, true]);
  assert.equal(opens('2026-12-28T18:00:00+08:00'), false, 'an empty list gives way to the other');
  app.run(`togglePin('09048', '14', true)`);
  assert.deepEqual([app.run(`isPinned('09048', '14', false)`), app.run(`isPinned('09048', '14', true)`)], [true, true], 'a bus can be in both');
  app.run(`togglePin('09048', '14', false)`);
  assert.equal(app.run(`isPinned('09048', '14')`), true);
  app.run(`for (let i = 0; i < 12; i++) { togglePin('1000' + (i % 10), String(100 + i)); togglePin('1000' + (i % 10), String(100 + i), true); }`);
  assert.equal(app.run('PINS.length'), 20);
});

test('only the list on screen is loaded, the other one when it is opened', async () => {
  const app = appWith([bus(4)]);
  app.run(`var asked = []; fetchArrivalsFor = async codes => { asked.push(codes.join()); return Object.fromEntries(codes.map(c => [c, [answers[0]]])); };
    loadStopTimes = renderMyBuses = savePinTimes = () => {}; ARRIVALS_REFRESH_MS;
    document.getElementById('my-buses').offsetParent = {}; document.getElementById('my-buses').querySelectorAll = () => [];
    PINS = [{ stop: '09048', svc: '14' }, { stop: '75009', svc: '14', home: true }]; _pinList = { home: false, at: Date.now() };`);
  const settle = () => new Promise(r => setImmediate(r));
  await app.run('pinsTick()');
  assert.equal(app.run(`asked.join(' ')`), '09048');
  app.run('choosePinList(true)'); await settle();
  assert.equal(app.run(`asked.join(' ')`), '09048 75009', 'at once');
  app.run('choosePinList(false)'); await settle();
  assert.equal(app.run(`asked.join(' ')`), '09048 75009', 'not again within half a minute');
  app.setNow(at(1)); await app.run('pinsTick()');
  assert.equal(app.run(`asked.join(' ')`), '09048 75009 09048');
  app.setNow(at(6));
  assert.equal(app.run(`pinTimes(PINS[1])`), null, 'old times that have run out are not shown as "no buses"');
});
