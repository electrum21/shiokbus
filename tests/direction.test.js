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
