// public-live.js: the "Live" button on a public service's route page.
// Uses the same map window, markers and status line as the campus buses (campus.js). LTA has no list of buses on a
// route, only the next three for each stop with their positions, so stops along the route are asked together and
// the buses they report are put into one list.
const PUBLIC_LIVE_POLL_MS = 20000;
const PUBLIC_LIVE_MAX_STOPS = 25;  // the Worker's limit for one request
const PUBLIC_LIVE_SAME_BUS_M = 450; // stops can report the same bus up to half a minute apart, while it moves
const PUBLIC_LIVE_MATCH_M = 700;    // further than a bus moves between two updates
let _publicLive = null; // { svc, stops, codes, loop, color, layer, markers, poll, tick, updatedAt, failed, busy }

function publicLiveButton(svc) { return campusLiveButton('publicLiveOpen', svc); }
function publicLiveStop() { campusLiveClear(_publicLive); _publicLive = null; }

function _liveMetres(a, b) {
  const k = Math.PI / 180 * 6371000;
  return Math.hypot((a.lat - b.lat) * k, (a.lng - b.lng) * k * Math.cos(a.lat * Math.PI / 180));
}

// Evenly spaced stops. The first is left out, as its buses have not set off yet, and so is the last one unless the
// route is a loop, as the buses listed there are going back the other way.
function publicLiveStops(codes) {
  const loop = codes[0] === codes.at(-1);
  const rest = [...new Set(codes.slice(1, loop || codes.length < 3 ? undefined : -1))].filter(c => /^\d{5}$/.test(c));
  if (rest.length <= PUBLIC_LIVE_MAX_STOPS) return rest;
  const step = (rest.length - 1) / (PUBLIC_LIVE_MAX_STOPS - 1);
  return Array.from({ length: PUBLIC_LIVE_MAX_STOPS }, (_, i) => rest[Math.round(i * step)]);
}

// { stop code: Services } → the buses of one service, each once, with the stop it reaches first among those asked.
//   skipDest: last stop of the other direction, whose buses are left out (shared interchanges list both)
function publicLiveBuses(arrivals, svc, skipDest = null, now = Date.now()) {
  const seen = [];
  for (const [stop, services] of Object.entries(arrivals)) {
    for (const s of services) {
      if (_svcNoKey(s.ServiceNo) !== _svcNoKey(svc)) continue;
      for (const nb of [s.NextBus, s.NextBus2, s.NextBus3]) {
        const lat = parseFloat(nb?.Latitude), lng = parseFloat(nb?.Longitude);
        if (!nb?.EstimatedArrival || !lat || !lng || (skipDest && nb.DestinationCode === skipDest)) continue;
        seen.push({ lat, lng, stop, crowd: nb.Load, type: nb.Type, dest: nb.DestinationCode, visit: nb.VisitNumber,
          mins: Math.max(0, Math.round((new Date(nb.EstimatedArrival) - now) / 60000)) });
      }
    }
  }
  // Join the closest reports first, so two buses near each other are not mixed up. Reports from one stop are different
  // buses, however close, unless it is one bus calling there twice (loops).
  const pairs = [];
  seen.forEach((a, i) => seen.slice(i + 1).forEach(b => {
    const d = a.type === b.type && a.dest === b.dest ? _liveMetres(a, b) : Infinity;
    if (d <= PUBLIC_LIVE_SAME_BUS_M) pairs.push({ a, b, d });
  }));
  pairs.sort((x, y) => x.d - y.d);
  const group = new Map(seen.map(x => [x, [x]]));
  for (const { a, b } of pairs) {
    const ga = group.get(a), gb = group.get(b);
    if (ga === gb || ga.some(x => gb.some(y => x.stop === y.stop && x.visit === y.visit))) continue;
    ga.push(...gb);
    gb.forEach(x => group.set(x, ga));
  }
  return [...new Set(group.values())].map(g => g.reduce((a, b) => b.mins < a.mins ? b : a)).sort((a, b) => a.mins - b.mins);
}

function _publicLiveTip(live, bus) {
  const type = { SD: 'Single Deck', DD: 'Double Deck', BD: 'Bendy' }[bus.type];
  const stop = stopByCode(bus.stop)?.Description || bus.stop;
  return campusBusTip({ Color: live.color }, escapeHtml(formatSvcNo(live.svc)), bus.crowd,
    `${type ? `<br>${type}` : ''}<br>${bus.mins ? `${bus.mins} min to` : 'Arriving at'} ${escapeHtml(stop)}`);
}

// Long routes fill the map, so labels open towards the middle instead of being cut off at the edge
function _publicLiveMarker(live, bus) {
  const m = campusBusMarker(live.layer, bus, live.color, '');
  return m.unbindTooltip().bindTooltip(_publicLiveTip(live, bus), { direction: 'auto', offset: [20, 0] });
}

// Moves each marker to the nearest reported bus, so buses glide; adds and removes the rest.
function _publicLiveSync(live, buses) {
  const pairs = [];
  buses.forEach((b, bi) => live.markers.forEach((m, mi) => pairs.push({ bi, mi, d: _liveMetres(b, m.getLatLng()) })));
  pairs.sort((a, b) => a.d - b.d);
  const usedB = new Set(), usedM = new Set(), next = [];
  for (const { bi, mi, d } of pairs) {
    if (d > PUBLIC_LIVE_MATCH_M || usedB.has(bi) || usedM.has(mi)) continue;
    usedB.add(bi); usedM.add(mi);
    campusBusUpdate(live.markers[mi], buses[bi]);
    live.markers[mi].setTooltipContent(_publicLiveTip(live, buses[bi]));
    next.push(live.markers[mi]);
  }
  buses.forEach((b, bi) => { if (!usedB.has(bi)) next.push(_publicLiveMarker(live, b)); });
  live.markers.forEach((m, mi) => { if (!usedM.has(mi)) live.layer.removeLayer(m); });
  live.markers = next;
}

async function _publicLivePoll(live) {
  if (_publicLive !== live || document.hidden || live.busy) return;
  live.busy = true;
  try {
    const arrivals = await fetchArrivalsFor(live.codes);
    if (_publicLive !== live) return;
    live.failed = !Object.keys(arrivals).length;
    if (live.failed) return; // the last positions stay, marked as old
    _publicLiveSync(live, publicLiveBuses(arrivals, live.svc, live.skipDest));
    live.updatedAt = Date.now();
  } catch (e) {
    logError('loading live buses', e);
    live.failed = true;
  } finally {
    live.busy = false;
    if (_publicLive === live) campusLiveStatus(live, live.markers.length);
  }
}

// Road-following lines from the Worker: { direction: [[lat, lng], …] }, or {} if there are none
async function _publicRouteLines(svc) {
  try {
    const res = await fetch(`${PROXY_URL}?endpoint=RouteLine&service=${encodeURIComponent(_svcNoKey(svc))}`, { headers: await getProxyHeaders() });
    if (!res.ok) return {};
    return Object.fromEntries(((await res.json()).dirs || []).filter(d => d.coords?.length > 1)
      .map(d => [d.dir, d.coords.map(([lng, lat]) => [lat, lng])]));
  } catch (e) { logError('loading route line', e); return {}; }
}

// Shows the direction that is open on the route page
function publicLiveOpen(svc) {
  const dir = routeData?.directions[routeData.currentDir];
  if (!dir || typeof L === 'undefined') return;
  const codes = dir.stops.map(s => padCode(s.BusStopCode));
  const stops = codes.map(c => stopByCode(c)).filter(Boolean);
  if (stops.length < 2) { toast('No map location for this service yet.'); return; }
  ntuLiveStop(); nusLiveStop(); _stopLiveStop(); publicLiveStop();
  const loop = codes[0] === codes.at(-1);
  const color = _stopLiveColor(dir.stops[0].Operator);
  const shown = { Color: color, _isLoop: false, Directions: { 1: { Stops: stops } } };
  const { map, line } = campusLiveMapOpen(shown, {
    label: escapeHtml(formatSvcNo(svc)), nameKey: 'Description', defaultColor: color, defaultCentre: [1.3521, 103.8198],
    popupFn: (m, stop) => campusStopPopup(m, stop, async () => ({ rows: '' })),
  });
  const live = _publicLive = { svc, codes: publicLiveStops(codes), skipDest: loop ? null : codes[0], color,
    layer: L.layerGroup().addTo(map), markers: [], updatedAt: null, failed: false, busy: false };
  _publicRouteLines(svc).then(lines => { if (_publicLive === live) campusDrawRoute(map, shown, dir.dir, line, color, lines); });
  live.poll = setInterval(() => _publicLivePoll(live), PUBLIC_LIVE_POLL_MS);
  live.tick = setInterval(() => campusLiveStatus(live, live.markers.length), 1000);
  campusLiveStatus(live, 0);
  _publicLivePoll(live);
}

// Coming back to the page: refresh straight away instead of waiting for the next update.
document.addEventListener('visibilitychange', () => { if (!document.hidden && _publicLive) _publicLivePoll(_publicLive); });
