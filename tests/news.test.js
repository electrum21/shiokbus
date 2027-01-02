const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, PUBLIC } = require('./load-app');

// Sample notices for the tests of how notices behave (the real assets/news.json only gives stops)
const written = JSON.parse(fs.readFileSync(path.join(__dirname, 'news-notices.json'), 'utf8'));
const stopsFile = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'assets', 'news.json'), 'utf8'));
const load = (now, news = written) => {
  const app = loadApp({ now });
  app.run(`NEWS = ${JSON.stringify(news)}`);
  return app;
};

test('news.json only gives stops, and the sample notices are well formed', () => {
  for (const o of stopsFile) {
    assert.deepEqual(Object.keys(o).sort(), ['poster', 'stops'], 'only stops are written by hand');
    assert.match(o.poster, /\.pdf$/);
    for (const st of o.stops) {
      assert.match(st.code, /^\d{5}$/, o.poster);
      assert.ok(['skipped', 'removed', 'added', 'moved'].includes(st.change), o.poster);
      if (st.change === 'moved') assert.ok(st.to, `${o.poster}: a moved stop needs "to"`);
    }
  }
  const kinds = loadApp().run('Object.keys(NEWS_KINDS)');
  const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d).toISOString().startsWith(d);
  assert.equal(new Set(written.map(n => n.id)).size, written.length, 'ids must be unique');
  for (const n of written) {
    assert.ok(kinds.includes(n.kind), `${n.id}: unknown kind`);
    assert.ok(n.title && n.source && n.services.length, `${n.id}: title, source and services are required`);
    assert.ok(!!n.dates !== !!n.from, `${n.id}: needs either dates or from`);
    for (const d of n.dates || [n.from, n.to].filter(Boolean)) assert.ok(isDate(d), `${n.id}: bad date ${d}`);
  }
});

test('stops given by hand fill in a poster the Worker could not read, and never replace the Worker\'s own', () => {
  const app = loadApp({ now: '2026-12-31T12:00:00+08:00' });
  const base = 'https://www.lta.gov.sg/content/dam/ltagov/Interactive_map/pdf/';
  const items = [
    { id: 'a', kind: 'diversion', title: 'Countdown', dates: ['2026-12-31'], url: base + 'count.pdf', services: ['97'], stops: [], detail: 'Buses skip stops at Marina Bay.' },
    { id: 'b', kind: 'diversion', title: 'Party', dates: ['2026-12-31'], url: base + 'party.pdf', services: ['14'], stops: [{ code: '09048', change: 'skipped' }] }];
  const given = [{ poster: 'count.pdf', stops: [{ code: '03501', change: 'skipped', from: '6pm', services: ['97'] }] }, { poster: 'party.pdf', stops: [{ code: '99999', change: 'skipped' }] }];
  app.run(`var out = noticesFromLta(${JSON.stringify(items)}, ${JSON.stringify(given)})`);
  assert.equal(app.run('out.length'), 2);
  assert.equal(app.run('out[0].title'), 'Countdown', 'the title is the Worker\'s');
  assert.equal(app.run('out[0].detail'), 'Buses skip stops at Marina Bay.', 'so is the description');
  assert.equal(app.run('out[0].stops[0].code'), '03501');
  assert.equal(app.run('out[1].stops[0].code'), '09048');
});

test('a notice appears two weeks before a change and leaves a week after a permanent one', () => {
  const news = [{ id: 'p', kind: 'route', title: 't', services: ['10E'], from: '2027-03-15', source: 's' }];
  const count = day => load(`${day}T12:00:00+08:00`, news).run('newsForService("10e").length');
  assert.deepEqual(['2027-02-28', '2027-03-01', '2027-03-15', '2027-03-22', '2027-03-23'].map(count), [0, 1, 1, 1, 0]);
});

test('single days, ranges and open-ended diversions start and stop on time', () => {
  const app = loadApp();
  const phase = (n, day) => app.run(`newsPhase(${JSON.stringify(n)}, '${day}').phase`);
  const eves = { dates: ['2026-12-24', '2026-12-31'] };
  assert.deepEqual(['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01'].map(d => phase(eves, d)), ['soon', 'now', 'soon', 'now', 'past']);
  const range = { from: '2027-01-02', to: '2027-01-04' };
  assert.deepEqual(['2027-01-01', '2027-01-02', '2027-01-04', '2027-01-05'].map(d => phase(range, d)), ['soon', 'now', 'now', 'past']);
  assert.equal(phase({ from: '2027-01-24', ongoing: true }, '2027-06-01'), 'now');
});

test('buses after midnight still count as the evening before', () => {
  assert.equal(load('2026-12-25T01:30:00+08:00').run('newsToday()'), '2026-12-24');
  assert.equal(load('2026-12-25T04:00:00+08:00').run('newsToday()'), '2026-12-25');
});

test('service and stop notices mention only what affects them', () => {
  const news = [{ id: 'd', kind: 'diversion', title: 't', dates: ['2026-12-24'], services: ['14', '36'], source: 's', stops: [
    { code: '09047', name: 'Tang Plaza', change: 'skipped', services: ['36'] }, { code: '09048', name: 'Lucky Plaza', change: 'skipped', services: ['14'] }] }];
  const app = load('2026-12-24T12:00:00+08:00', news);
  assert.equal(app.run('newsStopSummary(newsStopsFor(NEWS[0], "14"))'), 'Skips Lucky Plaza (09048).');
  assert.equal(app.run('newsStopHere(NEWS[0], "09047")'), 'Service 36 does not stop here.');
  assert.equal(app.run('newsForStop("09049").length'), 0);
});

test('nightly route changes are grouped, and left out when a written notice explains them', () => {
  const app = loadApp();
  const out = (changes, hand) => app.run(`noticesFromChanges(${JSON.stringify(changes)}, ${JSON.stringify(hand)})`);
  const route = service => ({ date: '2026-12-27', service, kind: 'route', added: ['27111'], removed: [] });
  const grouped = out([route('179'), route('179A'), { date: '2026-12-27', service: '900', kind: 'new' }], []);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].title, 'Services 179, 179A: Route Changed');
  assert.equal(out([route('179'), route('179A')], written).length, 0);
  assert.equal(out([{ ...route('14'), date: '2026-12-24' }], written).length, 1, 'a one-day event does not hide a permanent change');
  assert.equal(out([{ ...route('<b>') }], []).length, 0);
});

test('favourites affected by a change are named', () => {
  const app = load('2026-12-24T12:00:00+08:00');
  app.run(`window._favs = { svc_14: { type: 'service', id: '14', name: '14' }, stop_09047: { type: 'stop', id: '09047', name: 'Tang Plaza' }, svc_2: { type: 'service', id: '2', name: '2' } }`);
  assert.equal(app.run('newsFavourites(NEWS[0]).join()'), '14,Tang Plaza');
  assert.equal(app.run('newsFavLine({ type: "service", id: "14" })'), 'Diversion: Today, 6pm to Last Bus');
  assert.equal(app.run('newsFavLine({ type: "service", id: "2" })'), '');
});

test('the News page, its count and its notices are open to everyone', () => {
  const app = load('2026-12-24T12:00:00+08:00');
  app.run(`var out = {}; document.getElementById = id => (out[id] ||= { style: {} }); updateNewsBadge();`);
  assert.equal(app.run('out["news-badge"].textContent'), 5);
  app.run('renderNews()');
  assert.match(app.run('out["news-list"].innerHTML'), /news-card/);
  assert.equal(app.run('newsForService("14").length'), 2);
  assert.match(app.run('newsNoticeHtml(NEWS[0], "")'), /onclick="switchTab/);
});

test('announcements read by the Worker are shown with their poster', () => {
  const app = loadApp({ now: '2026-12-24T12:00:00+08:00' });
  const base = 'https://www.lta.gov.sg/content/dam/ltagov/Interactive_map/pdf/';
  const items = [
    { id: 'a', kind: 'diversion', title: 'Party', dates: ['2026-12-24'], url: base + 'party.pdf', services: ['14'], source: 'LTA' },
    { id: 'b', kind: 'route', title: 'Route Extension of Service 5', from: '2026-12-27', url: base + 'five.pdf', services: ['5'], source: 'LTA' },
    { id: 'c', kind: 'stop', title: '<b>x</b>', from: '2026-12-27', url: 'javascript:alert(1)', services: [] },
    { id: 'd', kind: 'unknown', title: 'x', from: '2026-12-27' }];
  app.run(`var out = noticesFromLta(${JSON.stringify(items)}, [])`);
  assert.equal(app.run('out.map(n => n.id).join()'), 'a,b,c');
  assert.match(app.run('newsNoticeHtml(out[1], "")'), /href="https:\/\/www\.lta\.gov\.sg[^"]+five\.pdf"/);
  assert.doesNotMatch(app.run('newsCardHtml(out[2])'), /javascript|<b>x/);
  const change = [{ date: '2026-12-28', service: '5', kind: 'route', added: ['1'], removed: [] }];
  assert.equal(app.run(`noticesFromChanges(${JSON.stringify(change)}, out).length`), 0, 'the announcement already covers it');
});

test('service pills use the operator colour, and stay plain for services LTA does not list yet', () => {
  const app = loadApp();
  app.run("ALL_SERVICES = indexServices([{ ServiceNo: '14E', Direction: 1, Operator: 'SBST' }, { ServiceNo: '858', Direction: 2, Operator: 'TTS' }])");
  assert.match(app.run("newsChipHtml('14E')"), /svc-drop-num op-sbs/);
  assert.match(app.run("newsChipHtml('858')"), /svc-drop-num op-tts/);
  assert.match(app.run("newsChipHtml('875')"), /^<span class="news-chip news-chip-static">875<\/span>$/, 'a service that is not listed cannot be opened');
  assert.match(app.run("newsChipHtml('875', 'SMRT')"), /^<span class="news-chip news-chip-static svc-drop-num/, 'it keeps the operator colour');
  assert.match(app.run("newsChipHtml('14E')"), /^<button /, 'a listed service opens its page');
});

test('an announcement whose poster could not be read refers to the poster', () => {
  const app = load('2026-12-24T12:00:00+08:00');
  const missing = (kind, services, stops) => app.run(`newsMissing(noticesFromLta(${JSON.stringify([{ id: 'x', kind, title: 't', from: '2026-12-30', services, stops, url: null }])}, [])[0])`);
  assert.equal(missing('diversion', ['858'], undefined), 'See LTA Poster for the Stops Affected');
  assert.equal(missing('stop', [], []), 'See LTA Poster for the Buses and Stops Affected');
  assert.equal(missing('hours', ['6'], []), '');
  assert.equal(app.run('newsMissing(NEWS.find(n => n.id.includes("early-trips")))'), '', 'written notices are left as they are');
});

test('news cards link to posters on LTA’s website, and only there', () => {
  const app = loadApp({ now: '2026-12-24T12:00:00+08:00' });
  const card = url => app.run(`newsCardHtml(${JSON.stringify({ id: 'x', kind: 'route', title: 'A "quoted" <title>', from: '2026-12-27', services: ['5'], source: 'LTA', url })})`);
  const html = card('https://www.lta.gov.sg/content/dam/x/five%26six.pdf');
  assert.match(html, /href="https:\/\/www\.lta\.gov\.sg\/content\/dam\/x\/five%26six\.pdf" target="_blank"/);
  assert.match(html, /See Poster on LTA’s Website/);
  assert.doesNotMatch(html, /<title>/);
  for (const url of [undefined, 'https://evil.test/a.pdf', 'https://www.lta.gov.sg/content/dam/x/page.html']) assert.doesNotMatch(card(url), /See Poster/);
});

test('descriptions from the Worker are shown, escaped and marked as written by AI', () => {
  const app = load('2027-01-20T12:00:00+08:00');
  const card = detail => app.run(`newsCardHtml(noticesFromLta(${JSON.stringify([{ id: 'x', kind: 'new', title: 'New Service 968', from: '2027-01-31', services: ['968'], stops: [], url: null, detail }])}, [])[0])`);
  assert.match(card('Runs from <b>Woodlands</b> every 10 minutes.'), /<p>Runs from &lt;b&gt;Woodlands[^]*Summary by AI/);
  assert.doesNotMatch(card(undefined), /Summary by AI|<p>/);
  assert.doesNotMatch(app.run('newsCardHtml(NEWS.find(n => n.id.includes("856")))'), /Summary by AI/);
});

test('a new service shows its operator, from the poster until LTA lists it', () => {
  const app = load('2027-01-20T12:00:00+08:00');
  const card = (kind, operator) => app.run(`newsCardHtml(noticesFromLta(${JSON.stringify([{ id: 'x', kind, title: 't', from: '2027-01-31', services: ['968'], stops: [], url: null, operator }])}, [])[0])`);
  assert.match(card('new', 'SMRT'), /Operated by SMRT Buses[^]*svc-drop-num op-smrt/);
  assert.match(card('new', 'TTS'), /Operated by Tower Transit[^]*op-tts/);
  assert.doesNotMatch(card('new', undefined), /Operated by|svc-drop-num/);
  assert.doesNotMatch(card('new', '<b>x'), /Operated by|<b>x/);
  assert.doesNotMatch(card('route', 'SMRT'), /Operated by/);
  app.run("ALL_SERVICES = indexServices([{ ServiceNo: '968', Direction: 1, Operator: 'TTS' }])");
  assert.match(card('new', 'SMRT'), /Operated by Tower Transit[^]*op-tts/, 'the list is newer than the poster');
});

test('every operator has its own name on the route page', () => {
  assert.equal(loadApp().run("['SBST', 'SMRT', 'TTS', 'GAS', 'NTU', 'NUS', 'Other', undefined].map(operatorName).join('|')"),
    'SBS Transit|SMRT Buses|Tower Transit|Go-Ahead|NTU (CDG)|NUS|Other|');
});

test('a stop that is skipped from its own time shows that time', () => {
  const app = load('2026-12-31T12:00:00+08:00');
  const n = 'NEWS.find(n => n.id.includes("countdown"))';
  assert.equal(app.run("newsSkipHere('97', '03501')"), 'Today, From 6pm');
  assert.equal(app.run("newsSkipHere('130', '02111')"), 'Today, From 9pm');
  assert.equal(app.run("newsSkipHere('97', '03529')"), 'Today, From 10pm');
  assert.equal(app.run("newsSkipHere('106', '03529')"), 'Today, From 6pm');
  assert.equal(app.run("newsSkipHere('56', '02119')"), '', 'not skipped by this service');
  assert.match(app.run(`newsStopHere(${n}, '01611')`), /Services 57, 100 do not stop here from 9pm\. Service 56 does not stop here from 10pm\./);
  assert.match(app.run(`newsStopSummary(newsStopsFor(${n}, '961'))`), /^Skips [^]*\(01619, from 11pm\), [^]*\(01629, from 11pm\)\.$/);
  assert.match(app.run(`newsStopSummary(${n}.stops)`), /and 27 more\.$/, 'each stop is counted once');
  const listed = new Set(written.find(x => x.id.includes('countdown')).services);
  assert.ok(written.find(x => x.id.includes('countdown')).stops.every(s => s.services.every(x => listed.has(x))));
});

test('a new service shows when it runs', () => {
  const app = load('2027-01-20T12:00:00+08:00');
  const card = hours => app.run(`newsCardHtml(noticesFromLta(${JSON.stringify([{ id: 'x', kind: 'new', title: 't', from: '2027-01-31', services: ['968'], stops: [], url: null, hours }])}, [])[0])`);
  assert.match(card('5.00am to 12.30am daily, every 10 minutes'), /<p>Runs 5\.00am to 12\.30am daily, every 10 minutes<\/p>/);
  assert.doesNotMatch(card(undefined), /<p>Runs/);
});

test('in a news card, a stop that exists today links to its page, and other stops stay plain text', () => {
  const app = loadApp();
  app.run(`ALL_STOPS = [{ BusStopCode: '46481', Description: "Aft W'lands Ind Pk E6" }]`);
  const html = app.run(`newsStopSummary([
    { code: '46481', change: 'skipped' }, { code: '99999', name: 'Gone <b>Stop</b>', change: 'skipped' },
    { code: '46481', change: 'moved', to: 'Blk 783 <car park>' }], true)`);
  assert.match(html, /<a class="news-stop" href="\?stop=46481"[^>]*quickLoad\('46481'\)[^>]*>Aft W&#39;lands Ind Pk E6 \(46481\)<\/a>/);
  assert.match(html, /Gone &lt;b&gt;Stop&lt;\/b&gt; \(99999\)/, 'a stop that does not exist is not a link');
  assert.equal(html.match(/<a /g).length, 2);
  assert.match(html, /to Blk 783 &lt;car park&gt;\./);
  assert.doesNotMatch(app.run(`newsStopSummary([{ code: '46481', change: 'skipped' }])`), /<a /, 'plain text elsewhere');
});
