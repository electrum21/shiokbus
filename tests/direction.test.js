const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

const app = loadApp({ now: Date.parse('2026-12-24T11:00:00+08:00') });
app.run(`
  var both = (no, a, b, c = b, d = a) => { ALL_SERVICES[no + '-1'] = { ServiceNo: no, OriginCode: a, DestinationCode: b }; ALL_SERVICES[no + '-2'] = { ServiceNo: no, OriginCode: c, DestinationCode: d }; };
  ALL_SERVICES = {};
  both('14', '84009', '17009');
  both('106', '43009', '03239');
  both('960', '46009', '02089', '02101');
  ALL_SERVICES['61A-1'] = { ServiceNo: '61A', OriginCode: '43009', DestinationCode: '82009' };
  ALL_STOPS = [['43009', 1.3496, 103.7492], ['03239', 1.2739, 103.8468], ['03218', 1.2772, 103.8480], ['46009', 1.4370, 103.7865], ['02089', 1.2936, 103.8582], ['02099', 1.2915, 103.8571]]
    .map(([BusStopCode, Latitude, Longitude]) => ({ BusStopCode, Latitude, Longitude, Description: BusStopCode }));
`);
const dir = (svc, stop, OriginCode, DestinationCode) => app.run(`serviceDirection('${svc}', '${stop}', ${JSON.stringify({ OriginCode, DestinationCode })})`);

test('buses listed at an interchange are setting off from it', () => {
  assert.equal(dir('14', '17009', '17009', '84009'), 2);
  assert.equal(dir('14', '84009', '84009', '17009'), 1);
  assert.equal(dir('106', '43009', '43009', '03218'), 1); // LTA's live destination is not the one in its timetable
  assert.equal(dir('106', '03239', '', ''), 2);
});

test('the direction is right between interchanges too, when the live destination is not in the timetable', () => {
  assert.equal(dir('106', '09048', '43009', '03218'), 1);
  assert.equal(dir('106', '09048', '', '03218'), 1);
  assert.equal(dir('960', '44069', '46009', '02099'), 1);
  assert.equal(dir('960', '44069', '02101', '46009'), 2);
  assert.equal(dir('61A', '43009', '43009', '82009'), 1);
});

test('first and last bus at an interchange are for the bus setting off', () => {
  const rows = [[1, 1, '84009'], [1, 2, '10001'], [1, 3, '17009'], [2, 1, '17009'], [2, 2, '10002'], [2, 3, '84009']]
    .map(([Direction, StopSequence, BusStopCode]) => ({ Direction, StopSequence, BusStopCode }));
  const at = (stop, d) => { const r = app.run(`routeStopFor(${JSON.stringify(rows)}, '${stop}', ${d})`); return r && `${r.Direction}/${r.StopSequence}`; };
  assert.equal(at('17009', 2), '2/1');
  assert.equal(at('17009', null), '2/1');
  assert.equal(at('84009', null), '1/1');
  assert.equal(at('10002', null), '2/2');
  assert.equal(at('99999', null), undefined);
});

test('a stop missing from LTA\'s list has a name, until LTA gives it one', () => {
  assert.equal(app.run(`stopName('02099')`), '02099'); // in the list above, under its code
  app.run(`ALL_STOPS = ALL_STOPS.filter(s => s.BusStopCode !== '02099')`);
  assert.equal(app.run(`stopName('02099')`), 'Marina Ctr Ter');
  assert.equal(app.run(`stopName('99999')`), null);
});

test('loops not in the turnaround list go out to the road LTA names, then home', async () => {
  const route = ['46009', '1', '2', '3', '4', '5', '46008'].map((BusStopCode, i) => ({ BusStopCode, StopSequence: i + 1, Direction: 1 }));
  app.run(`
    document.querySelectorAll = () => [];
    ALL_SERVICES['912A-1'] = { ServiceNo: '912A', OriginCode: '46009', DestinationCode: '46008', LoopDesc: 'Woodlands Ave 7' };
    ALL_STOPS = [['46009', 'Woodlands Int', 'Woodlands Sq'], ['46008', 'Woodlands Int', 'Woodlands Sq'], ['2', 'B', 'Woodlands Ave 7'], ['3', 'C', 'Woodlands Ave 7']]
      .map(([BusStopCode, Description, RoadName]) => ({ BusStopCode, Description, RoadName }));
    fetchBusRoute = async () => ${JSON.stringify(route)};
  `);
  const label = stop => { const l = app.run(`getLoopDestLabel('912A', '${stop}')`); return `${l.from} > ${l.to}`; };
  label('1'); // loads the route
  await new Promise(r => setImmediate(r));
  assert.equal(label('46009'), 'Woodlands Int > ↻ Woodlands Ave 7');
  assert.equal(label('46008'), 'Woodlands Int > ↻ Woodlands Ave 7');
  assert.equal(label('1'), 'Woodlands Int > ↻ Woodlands Ave 7');
  assert.equal(label('5'), 'Woodlands Ave 7 > Woodlands Int');
  assert.equal(app.run(`loopInfo('14')`), null);
});

test('a loop that ends at a stop near its start goes home to that stop', async () => {
  app.run(`
    ALL_SERVICES['18M-1'] = { ServiceNo: '18M', OriginCode: '1', DestinationCode: '9', LoopDesc: 'Tampines St 96' };
    ALL_STOPS = [['1', 'Opp Depot'], ['9', 'Depot'], ['4', 'D'], ['6', 'F']].map(([BusStopCode, Description]) => ({ BusStopCode, Description, RoadName: '' }));
    fetchBusRoute = async () => ['1', '2', '3', '4', '5', '6', '9'].map((BusStopCode, i) => ({ BusStopCode, StopSequence: i + 1, Direction: 1 }));
    getLoopDestLabel('18M', '4');
  `);
  await new Promise(r => setImmediate(r));
  const label = stop => { const l = app.run(`getLoopDestLabel('18M', '${stop}')`); return `${l.from} > ${l.to}`; };
  assert.equal(label('1'), 'Opp Depot > ↻ Tampines St 96');
  assert.equal(label('6'), 'Tampines St 96 > Depot');
});

test("LTA's nightly data decides what is a loop, not the file of turnarounds", () => {
  app.run(`
    ALL_STOPS = [['65009', 'Punggol Int'], ['69009', 'Punggol Coast Int'], ['84009', 'Bedok Int'], ['95129', 'Changi Airport Ter 2'], ['7', 'X']].map(([BusStopCode, Description]) => ({ BusStopCode, Description, RoadName: '' }));
    LOOP_SVC_MIDPOINTS = {
      381: { BusStopCode: '7', RoadName: 'Punggol East', Description: 'Blk 659A', StopSequence: 14 },
      24: { BusStopCode: '95129', RoadName: 'PTB2 Basement', Description: 'Changi Airport Ter 2', StopSequence: 30 },
      248: { BusStopCode: '7', RoadName: 'Tuas Sth Way', Description: 'X', StopSequence: 3 },
      162: { BusStopCode: '7', RoadName: 'Sin Ming Dr', Description: 'X', StopSequence: 3 } };
    var loop = (no, LoopDesc, to = '84009') => { ALL_SERVICES[no + '-1'] = { ServiceNo: no, OriginCode: '84009', DestinationCode: to, LoopDesc }; delete ALL_SERVICES[no + '-2']; };
    both('381', '65009', '69009');
    loop('24', 'PTB2 Basement'); loop('248', 'Tuas South Ave 5'); loop('162', '');
    loop('307', 'Choa Chu Kang St 62'); ALL_SERVICES['307-2'] = { ServiceNo: '307', OriginCode: '', DestinationCode: '', LoopDesc: 'Choa Chu Kang St 62' };
  `);
  const route = svc => app.run(`serviceRouteText('${svc}')`);
  assert.equal(app.run(`loopInfo('381')`), null);
  assert.equal(route('381'), 'Punggol Int ↔ Punggol Coast Int');
  assert.equal(route('24'), 'Bedok Int ↻ via Changi Airport Ter 2', 'a better known name for the same road');
  assert.equal(route('248'), 'Bedok Int ↻ via Tuas South Ave 5', 'extended: the file is out of date');
  assert.equal(route('162'), 'Bedok Int ↻ via Sin Ming Dr', 'LTA names no road');
  assert.equal(route('307'), 'Bedok Int ↻ via Choa Chu Kang St 62', 'an entry without stops is not a direction');
  app.run(`loop('162', '', '69009')`);
  assert.equal(route('162'), 'Bedok Int → Punggol Coast Int', 'no longer ends where it starts');
});

test('the turnaround follows the route when stops are added', () => {
  const stops = app.run(`['84009', 'a', 'b', 'c', '95129', 'd', '84009'].map((BusStopCode, i) => ({ BusStopCode, StopSequence: i + 1 }))`);
  assert.equal(app.run(`loopMidSeq(${JSON.stringify(stops)}, { stop: '95129', road: 'x', seq: 30 })`), 5);
  assert.equal(app.run(`loopMidSeq(${JSON.stringify(stops)}, { stop: 'gone', road: 'x', seq: 30 })`), 4);
});

test('campus shuttles say where they go wherever their route is named', () => {
  const app = loadApp();
  app.run(`
    var svc = (ServiceNo, flags, ...names) => ({ ServiceNo, Operator: 'X', ...flags, Directions: { 1: { OriginCode: 'a', DestinationCode: 'a', OriginDesc: names[0], Stops: names.map((Description, i) => ({ BusStopCode: 'S' + i, Description })) } } });
    PRIVATE_SERVICES = { r: svc('NTU RED', { _isNtu: true }, 'Hall 11 Blk 55', 'LWN Library', 'Hall 11'), n: svc('NUS R1', { _isNus: true, _isLoop: false }, 'Kent Ridge', 'UTown') };
    ALL_STOPS = [{ BusStopCode: 'a', Description: 'Hall 11 Blk 55' }]; ALL_SERVICES = {};
    for (const s of Object.values(PRIVATE_SERVICES)) ALL_SERVICES[normalizeServiceNo(s.ServiceNo) + '-1'] = { ...s, OriginCode: 'a', DestinationCode: 'a' };
    var saved; toggleFav = (key, f) => { saved = f.sub; };
    var stop = n => ({ BusStopCode: n }), stopMap = { x: { Description: 'Hall 11 Blk 55' }, y: { Description: 'Hall 11' } };
    _currentRouteData = { rd: { directions: [{ stops: [stop('x'), stop('y')] }] }, stopMap, isLoop: true, loopDesc: null };
  `);
  assert.equal(app.run(`serviceRouteText(normalizeServiceNo('NTU RED'))`), 'Hall 11 Blk 55 ↻ Hall 11');
  assert.equal(app.run(`serviceRouteText(normalizeServiceNo('NUS R1'))`), 'Kent Ridge → UTown');
  assert.equal(app.run(`addSvcFavFromRoute('NTU RED'); saved`), 'Hall 11 Blk 55 ↻ Hall 11', 'the star on the route page');
  assert.equal(app.run(`addSvcFavSmart('NTU RED'); saved`), 'Hall 11 Blk 55 ↻ Hall 11', 'Save on a stop page');
});
