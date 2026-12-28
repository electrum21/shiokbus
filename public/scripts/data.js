// data.js: Stop search box, live arrivals, stops/services data and loop labels.
// ── UNIFIED STOP SEARCH ──
let unifiedTimer = null;
let unifiedMatches = [];
let unifiedHighlight = -1;

function onUnifiedInput() {
  clearTimeout(unifiedTimer);
  unifiedTimer = setTimeout(runUnifiedSearch, 150);
}

function runUnifiedSearch() {
  const raw = document.getElementById('stopInput').value.trim();
  const box = document.getElementById('unifiedResults');
  if (!raw) { showRecentStops(); return; }

  // Pure digits → code search
  const isCode = /^\d+$/.test(raw);

  if (!ALL_STOPS) {
    // Load stops in background, show loading state
    box.className = 'stop-name-results open';
    box.innerHTML = '<div class="sn-empty">Loading Stop Database…</div>';
    fetchAllStops().then(() => runUnifiedSearch()).catch(e => logError('loading stops for search', e));
    return;
  }

  const q = raw.toLowerCase();
  const words = q.split(/\s+/);
  unifiedMatches = isCode
    ? takeMatches(ALL_STOPS, s => s.BusStopCode.startsWith(raw), 10)
    : takeMatches(ALL_STOPS, s => { const h = stopHaystack(s); return words.every(w => h.includes(w)); }, 10);

  unifiedMatches = onePerPage(unifiedMatches);
  if (!unifiedMatches.length) {
    box.className = 'stop-name-results open';
    box.innerHTML = `<div class="sn-empty">No stops found for "<strong>${escapeHtml(raw)}</strong>"</div>`;
    unifiedHighlight = -1;
    return;
  }

  unifiedHighlight = -1;
  box.className = 'stop-name-results open';
  renderUnifiedResults();

  // If exact 5-digit code match, auto-load immediately
  if (isCode && raw.length === 5 && unifiedMatches.length === 1 && unifiedMatches[0].BusStopCode === pageOf(raw)) {
    selectUnifiedStop(0);
  }
}

function renderUnifiedResults() {
  const box = document.getElementById('unifiedResults');
  box.innerHTML = unifiedMatches.map((s, i) => `
    <div class="sn-item${i===unifiedHighlight?' highlighted':''}" onclick="selectUnifiedStop(${i})">
      <div class="sn-code">${s._isNtu ? 'NTU' : String(s.BusStopCode).startsWith('NUS-') ? 'NUS' : s.BusStopCode}</div>
      <div class="sn-info">
        <div class="sn-name">${stopLabel(s.Description, true)}</div>
        <div class="sn-road">${escapeHtml(s.RoadName)}</div>
      </div>
    </div>`).join('');
}

function selectUnifiedStop(i) {
  const s = unifiedMatches[i];
  if (!s) return;
  const req = ++_stopReq;
  document.getElementById('stopInput').value = s.Description;
  lastStopCode = _shownStop = s.BusStopCode;
  syncUrl();
  closeUnified();
  document.getElementById('quickChips').style.display = 'none';
  document.getElementById('nearbySection').style.display = 'none';
  document.getElementById('results-stop').innerHTML =
    `<div class="loading-state"><div class="bus-loader"><i class="fa-solid fa-bus"></i></div><div class="loading-txt">Fetching Arrivals…</div></div>`;
  fetchPageArrivals(s.BusStopCode).then(data => {
    if (req !== _stopReq) return;
    render(s.BusStopCode, data);
    rememberStopHistory(s.BusStopCode);
    updateFavButtons();
  }).catch(e => {
    if (req !== _stopReq) return;
    document.getElementById('results-stop').innerHTML = `<div class="error-card"><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(e.message)}</div>`;
  });
}

function moveUnified(dir) {
  unifiedHighlight = Math.max(-1, Math.min(unifiedMatches.length-1, unifiedHighlight + dir));
  renderUnifiedResults();
}

function closeUnified() {
  const box = document.getElementById('unifiedResults');
  if (box) { box.className = 'stop-name-results'; box.innerHTML = ''; }
  unifiedHighlight = -1;
}

function clearStopSearch() {
  _stopReq++;
  document.getElementById('stopInput').value = '';
  lastStopCode = _shownStop = null;
  syncUrl();
  closeUnified();
  document.getElementById('results-stop').innerHTML = '';
  document.getElementById('quickChips').style.display = 'block';
  document.getElementById('nearbySection').style.display = 'none';
}

function clearServiceSearch() {
  _svcReq++;
  _shownSvc = null;
  syncUrl();
  document.getElementById('serviceInput').value = '';
  document.getElementById('results-service').innerHTML = '';
  setServiceBrowseVisible(true);
  renderServiceBrowseList(); // drop the filter that typing left behind
}


// ── LTA FETCH ──
// Fetches live bus arrival times from LTA DataMall v3 via the Cloudflare Worker
// proxy (which holds the API key so it never touches the browser). The proxy
// also handles CORS. We pass an empty headers object — App Check was removed
// since the worker's CORS origin check is sufficient for our threat model.
async function fetchLTA(code) {
  if (isNtuCode(code) || isNusCode(code)) return { Services: [] };
  const url = PROXY_URL + '?endpoint=BusArrival&BusStopCode=' + code;
  let res;
  try { res = await fetch(url, { headers: await getProxyHeaders() }); } catch(e) {
    throw new Error('LTA DataMall for bus arrivals is currently unavailable. Please try again shortly.');
  }
  if (!res.ok) throw new Error('LTA DataMall for bus arrivals is currently unavailable. Please try again shortly.');
  let json;
  try { json = await res.json(); } catch(e) {
    throw new Error('LTA DataMall for bus arrivals is currently unavailable. Please try again shortly.');
  }
  if (json.error) throw new Error('LTA DataMall for bus arrivals is currently unavailable. Please try again shortly.');
  if (!json.Services) throw new Error('LTA DataMall for bus arrivals is currently unavailable. Please try again shortly.');
  return { Services: json.Services };
}

// The live times for a stop's page. At an interchange with several berths each service has its own, as `berth`.
async function fetchPageArrivals(code) {
  const berths = berthsOf(code);
  if (berths.length === 1) return fetchLTA(code);
  let got = {};
  try { got = await fetchArrivalsFor(berths); } catch(e) { logError('loading arrivals', e); }
  if (berths.some(b => !got[b])) throw new Error('LTA DataMall for bus arrivals is currently unavailable. Please try again shortly.');
  return { Services: berths.flatMap(berth => got[berth].map(s => ({ ...s, berth }))) };
}

// ── FETCH ALL BUS STOPS (paginated, cached) ──
function setNearMeSub(text) {
  const el = document.getElementById('nearMeSub');
  if (el) el.textContent = text;
}

// Callers that arrive while a download is running share it instead of starting another.
let _stopsLoading = null, _servicesLoading = null;
async function fetchAllStops() {
  if (ALL_STOPS) return ALL_STOPS;
  return _stopsLoading ||= _loadAllStops().finally(() => { _stopsLoading = null; });
}
async function _loadAllStops() {
  try {
    const cached = localStorage.getItem('shiokbus_stops');
    if (cached) { ALL_STOPS = JSON.parse(cached); return ALL_STOPS; }
  } catch(e) { logError('reading cached stops', e); }
  setNearMeSub('Loading Stop Database…');
  const res = await fetch(`${PROXY_URL}?endpoint=static&file=stops.json`, { headers: await getProxyHeaders() });
  if (!res.ok) throw new Error('Failed to load stops.');
  const text = await res.text();
  ALL_STOPS = JSON.parse(text);
  try { localStorage.setItem('shiokbus_stops', text); } catch(e) { logError('caching stops', e); }
  if (PRIVATE_SERVICES) injectPrivateIntoStops();
  setNearMeSub(`${ALL_STOPS.length.toLocaleString()} Stops Loaded`);
  return ALL_STOPS;
}

// ── LOOP SERVICE DESTINATION LABELS ──
// For loop services (same origin + destination), the bus pill shows:
//   - outbound leg (seq <= mid): from=terminal,  to=loopDesc
//   - inbound leg  (seq >  mid): from=loopDesc,  to=terminal
// mid = max StopSequence of stops sharing the prefix of the middle stop in route.

let LOOP_SVC_MIDPOINTS= {};

// Fetch the external JSON file
fetch(assetUrl('loop-midpoints.json'))
  .then(response => response.json())
  .then(data => {
    LOOP_SVC_MIDPOINTS = data;
  })
  .catch(err => {
    console.error("Failed to load loop midpoints:", err);
    toast('<i class="fa-solid fa-triangle-exclamation"></i> Loop route data failed to load — some service labels may be incorrect.');
  });

let LOOPDESC_CLEAR = new Set();

fetch(assetUrl('loop-desc-clear.json'))
  .then(r => r.json())
  .then(data => { LOOPDESC_CLEAR = new Set(data); })
  .catch(err => {
    console.error('Failed to load loop-desc-clear:', err);
    toast('<i class="fa-solid fa-triangle-exclamation"></i> Loop descriptor data failed to load — some service labels may be incorrect.');
  });

// Dual-loop services (e.g. 358): two directions both looping from the same terminal,
// each with its own LoopDesc. Loaded from build-time generated dual-loops.json.
// Format: { "291": { dir1: "Tampines St 81", dir2: "Tampines St 32" }, ... }
let DUAL_LOOP_SVCS = {};

fetch(assetUrl('dual-loops.json'))
  .then(r => r.json())
  .then(data => { DUAL_LOOP_SVCS = data; })
  .catch(() => {}); // non-critical — falls back to runtime detection

// Which direction (1 or 2) the buses LTA lists at a stop are going. `nb` is a bus from BusArrival.
// At an interchange these are always buses setting off, never ones ending there. LTA's live destination can differ
// from its own timetable (106 ends at 03218 live, 03239 in the timetable), so it is not enough on its own.
function serviceDirection(serviceNo, stopCode, nb) {
  const key = normalizeServiceNo(serviceNo);
  const d1 = ALL_SERVICES?.[key + '-1'], d2 = ALL_SERVICES?.[key + '-2'];
  if (!d1 || !d2) return d1 ? 1 : d2 ? 2 : null;
  const only = (code, field) => !code || d1[field] === d2[field] ? null : d1[field] === code ? 1 : d2[field] === code ? 2 : null;
  const known = (nb?.DestinationCode !== stopCode && only(nb?.DestinationCode, 'DestinationCode')) || only(stopCode, 'OriginCode') || only(nb?.OriginCode, 'OriginCode');
  if (known) return known;
  // Otherwise the direction that ends closer to where the bus is going
  const at = code => { const s = stopByCode(code); return s && [parseFloat(s.Latitude), parseFloat(s.Longitude)]; };
  const to = at(nb?.DestinationCode), e1 = at(d1.DestinationCode), e2 = at(d2.DestinationCode);
  if (!to || !e1 || !e2) return 1;
  const far = e => Math.hypot(e[0] - to[0], e[1] - to[1]);
  return far(e1) <= far(e2) ? 1 : 2;
}

// The route entry for a stop: in direction `dir` if given, and never as the last stop when buses also start there
function routeStopFor(rows, stopCode, dir) {
  const here = rows.filter(r => r.BusStopCode === stopCode);
  const last = {};
  rows.forEach(r => { last[r.Direction] = Math.max(last[r.Direction] || 0, r.StopSequence); });
  return here.find(r => String(r.Direction) === String(dir) && r.StopSequence < last[r.Direction])
    || here.find(r => r.StopSequence < last[r.Direction]) || here[0];
}

// Cache: serviceNo -> { stopCode: StopSequence, _midSeq: number }
const _loopSeqCache = {};

// For loop services (same origin and destination, e.g. 972 Bt Panjang ↻),
// the bus pill needs to show whether this particular bus is heading outbound
// (toward the loop turnaround) or inbound (back to the terminal).
// We determine this by comparing the current stop's sequence number against
// the midpoint sequence stored in loop-midpoints.json. If the route hasn't
// been fetched yet, we kick off a background fetch and return an outbound
// guess in the meantime — the DOM is patched once the fetch resolves.
// A loop's turnaround as a destination: the bus goes there and comes back
function turnTo(place) { return place ? `↻ ${place}` : ''; }
// "→ Clementi Int": where a pill says the bus is going. Places where a loop turns round keep their ↻.
function headTo(place) { return place && !place.startsWith('↻') ? `→ ${place}` : place || ''; }
// Pills in the route view of a loop service, once it is known which half of the loop their stop is on
function refreshRoutePills(serviceNo) {
  document.querySelectorAll('[data-pill]').forEach(el => {
    const [svc, code] = el.dataset.pill.split('|');
    if (normalizeServiceNo(svc) === serviceNo) el.textContent = busPlaces(svc, code).to;
  });
}

// The direction 2 entry of a service, or null. LTA has entries without any stops (307), which do not count.
function secondDirection(serviceNo) {
  const d2 = ALL_SERVICES?.[serviceNo + '-2'];
  return d2 && (d2.OriginCode || d2._isPrivate) ? d2 : null;
}

// Where a loop service turns around: { place, road, stop, seq }, or null if it is not a loop.
// LTA's nightly data decides, so a loop that becomes a two-way service (381 in September 2026) or turns around on
// another road is right the next day. loop-midpoints.json only adds what LTA leaves out: a better known name for the
// same road ("Changi Airport Ter 2" for "PTB2 Basement"), the stop, and loops without a road in LTA's data.
function loopInfo(serviceNo) {
  const svc = ALL_SERVICES?.[serviceNo + '-1'];
  if (!svc || svc._isPrivate || svc._isNtu || svc._isNus || secondDirection(serviceNo)) return null;
  const file = LOOP_SVC_MIDPOINTS[serviceNo];
  if (file && (svc.LoopDesc ? svc.LoopDesc === file.RoadName : endsAtStart(svc))) {
    const landmark = /int|stn|hub|ter|ctr|zoo|wetland reserve/i.test(file.Description) ? file.Description : '';
    return { place: file.loopDesc || landmark || file.RoadName, road: file.RoadName, stop: file.BusStopCode, seq: file.StopSequence };
  }
  return svc.LoopDesc ? { place: svc.LoopDesc, road: svc.LoopDesc } : null;
}

// "Punggol Int ↔ Punggol Coast Int", "Punggol Int ↻ via Sumang Walk": the route of a service in one line
function serviceRouteText(svc) {
  const info1 = ALL_SERVICES?.[svc + '-1'];
  if (!info1) return '';
  if (info1._isNtu) return ntuLoopLabel(info1); // "Hall 11 Blk 55 ↻ Hall 11"
  if (info1._isNus) return nusLoopLabel(info1);
  const name = code => stopName(code) || code || '';
  const from = name(info1.OriginCode), to = name(info1.DestinationCode), dual = DUAL_LOOP_SVCS[svc];
  const two = secondDirection(svc), place = loopInfo(svc)?.place || (!two && info1.LoopDesc); // private loops name theirs
  if (!from) return '';
  if (dual) return `${from} ↻ via ${[dual.dir1, dual.dir2].filter(Boolean).join(' / ')}`;
  if (place) return `${from} ↻ via ${place}`;
  if (two) return `${from} ↔ ${to}`;
  return endsAtStart(info1) ? `${from} ↻` : `${from} → ${to}`;
}

// Whether it ends where it starts. Woodlands Int has two codes, so names are compared as well. Some loops end at a stop
// nearby instead, such as 18M: "Opp SBST Bedok Nth Depot" to "SBST Bedok Nth Depot".
function endsAtStart(svc) {
  return svc.OriginCode === svc.DestinationCode || stopName(svc.OriginCode) === stopName(svc.DestinationCode);
}
// Sequence number of the turnaround on today's route: at the known stop if the bus still calls there, else the middle
// of the stops on that road, else the middle of the route
function loopMidSeq(stops, info) {
  const middle = list => list.sort((a, b) => a - b)[Math.floor((list.length - 1) / 2)];
  const at = stops.filter(s => s.BusStopCode === info.stop).map(s => s.StopSequence);
  if (at.length) return at.sort((a, b) => Math.abs(a - info.seq) - Math.abs(b - info.seq))[0];
  const road = stops.filter(s => stopByCode(s.BusStopCode)?.RoadName === info.road).map(s => s.StopSequence);
  return middle(road.length ? road : stops.map(s => s.StopSequence));
}

function getLoopDestLabel(serviceNo, currentStopCode) {
  const info = loopInfo(serviceNo);
  if (!info) return { from: null, to: null };

  const loopLabel = info.place;
  // homeName = the scheduled terminal from ALL_SERVICES (e.g. "Bt Panjang Int" for 972)
  const svcData = ALL_SERVICES?.[normalizeServiceNo(serviceNo) + '-1'];
  const homeCode = svcData?.OriginCode;
  const homeName = (homeCode ? stopName(homeCode) : null) || loopLabel;
  const outbound = { from: homeName,  to: turnTo(loopLabel) };
  const inbound  = { from: loopLabel, to: (svcData && !endsAtStart(svcData) && stopName(svcData.DestinationCode)) || homeName };

  const loopStopCode = info.stop;

  // If the current stop IS the midpoint, always show it on top
  if (currentStopCode === loopStopCode) {
    return { from: loopLabel, to: homeName };
  }

  // At the interchange the buses listed are setting off, whichever of its codes the route starts or ends at
  if (homeCode && (currentStopCode === homeCode || (endsAtStart(svcData) && currentStopCode === svcData.DestinationCode))) return outbound;

  const cached = _loopSeqCache[serviceNo];
  if (cached) {
    const seq = cached[currentStopCode];
    return (seq != null && seq > cached._mid) ? inbound : outbound;
  }

  // Fetch route once to get stop sequences, then re-render
  if (!_loopSeqCache[serviceNo + '_pending']) {
    _loopSeqCache[serviceNo + '_pending'] = true;
    fetchBusRoute(serviceNo).then(stops => {
    const map = {};
    stops.forEach(s => {
      const prev = map[s.BusStopCode];
      // For the terminal stop, use MIN sequence (it's stop 1 on outbound, not inbound)
      // For all other stops, use MAX sequence (inbound leg takes priority)
      if (s.BusStopCode === homeCode) {
        if (prev == null || s.StopSequence < prev) map[s.BusStopCode] = s.StopSequence;
      } else {
        if (prev == null || s.StopSequence > prev) map[s.BusStopCode] = s.StopSequence;
      }
    });
      map._mid = loopMidSeq(stops, info);
      _loopSeqCache[serviceNo] = map;
      delete _loopSeqCache[serviceNo + '_pending'];
      const seq = map[currentStopCode];
      const labels = (seq != null && seq > map._mid) ? inbound : outbound;

      document.querySelectorAll('.bus-card').forEach(col => {
        const numEl = col.querySelector('.bus-num');
        if (!numEl) return;
        const norm = t => t.trim().replace(/^0+/, '').toUpperCase();
        if (norm(numEl.textContent) !== norm(serviceNo)) return;
        const fromEl = col.querySelector('.bus-num-from');
        const toEl   = col.querySelector('.bus-num-to');
        if (fromEl) fromEl.textContent = labels.from || '';
        if (toEl)   toEl.textContent   = headTo(labels.to);
      });
      refreshRoutePills(serviceNo);
      if (PINS.some(p => normalizeServiceNo(p.svc) === serviceNo)) renderMyBuses();
    }).catch(() => { delete _loopSeqCache[serviceNo + '_pending']; });
  }

  return outbound; // best guess while fetch is in-flight
}

// A dual loop service leaves its interchange for one loop, comes back, and leaves again for the other. Where each loop starts:
// the same stop, except at Woodlands Int, which has a code for each berth, and for 811, which does not call at Yishun Int
// in between. LTA's route of 265 starts at the far end of its second loop.
const SECOND_LOOP_FROM = { 811: null, 911: '46008', 912: '46008', 913: '46008' };
const FIRST_LOOP_FROM = { 265: '54009' };
function dualLoopStarts(svc) {
  const first = FIRST_LOOP_FROM[svc] || ALL_SERVICES?.[svc + '-1']?.OriginCode;
  return { first, second: svc in SECOND_LOOP_FROM ? SECOND_LOOP_FROM[svc] : first };
}

// Which loop a bus takes from a stop where both start, as "St 81", by LTA's visit number. Empty at every other stop: the
// pill says it there.
function dualLoopTag(serviceNo, code, visit) {
  const svc = normalizeServiceNo((serviceNo || '').replace(/^0+/, '').toUpperCase()), loops = DUAL_LOOP_SVCS[svc];
  if (!loops) return '';
  const { first, second } = dualLoopStarts(svc);
  if (code !== first || code !== second) return '';
  return ((String(visit) === '2' ? loops.dir2 : loops.dir1) || '').trim().split(/\s+/).slice(-2).join(' ');
}

// Where the buses of a dual loop service come from and go to at each stop on the way: { code: { from, to } }
function dualLoopPlaces(svc, route) {
  const { dir1, dir2 } = DUAL_LOOP_SVCS[svc], { first, second } = dualLoopStarts(svc), home = stopName(first), places = {};
  const start = Math.max(0, route.findIndex(s => s.BusStopCode === first));
  const line = [...route.slice(start), ...route.slice(0, start)];
  const mid = second ? line.findIndex((s, i) => i && s.BusStopCode === second) : -1;
  // Where a loop turns round: the stop in loop-midpoints.json, the only one on the road it is named after, or the middle
  const turn = (from, to, road, known) => {
    const at = line.findIndex((s, i) => i > from && i < to && s.BusStopCode === known);
    if (at > 0) return at;
    const on = line.map((s, i) => i).filter(i => i > from && i < to && stopByCode(line[i].BusStopCode)?.RoadName === road);
    return on.length === 1 ? on[0] : from + 1 + Math.floor((to - from - 1) / 2);
  };
  const turn1 = turn(0, mid > 0 ? mid : line.length, dir1, LOOP_SVC_MIDPOINTS[svc + 'West']?.BusStopCode);
  const turn2 = turn(mid > 0 ? mid : turn1, line.length, dir2, LOOP_SVC_MIDPOINTS[svc + 'East']?.BusStopCode);
  line.forEach((s, i) => {
    places[s.BusStopCode] = i <= turn1 ? { from: home, to: turnTo(dir1) }
      : i <= mid ? { from: dir1, to: home }
      : i <= turn2 ? { from: mid > 0 ? home : dir1, to: turnTo(dir2) }
      : { from: dir2, to: home };
  });
  return places;
}

function getDualLoopDestLabel(serviceNo, code) {
  const loops = DUAL_LOOP_SVCS[serviceNo];
  if (!loops) return { from: null, to: null };
  const { first, second } = dualLoopStarts(serviceNo), home = first ? stopName(first) : serviceNo;
  if (code === first) return { from: home, to: (second && second !== first ? [loops.dir1] : [loops.dir1, loops.dir2]).filter(Boolean).map(turnTo).join('\n') };
  if (code === second) return { from: home, to: turnTo(loops.dir2) };

  const key = 'dual_' + serviceNo, known = _loopSeqCache[key];
  if (!known && !_loopSeqCache[key + '_pending']) {
    _loopSeqCache[key + '_pending'] = true;
    fetchBusRoute(serviceNo).then(route => {
      _loopSeqCache[key] = dualLoopPlaces(serviceNo, route);
      // Pills that are on the page already
      document.querySelectorAll('.bus-card[data-stop-code]').forEach(card => {
        if (normalizeServiceNo((card.dataset.svc || '').replace(/^0+/, '').toUpperCase()) !== serviceNo) return;
        const { from, to } = getDualLoopDestLabel(serviceNo, card.dataset.stopCode);
        const fromEl = card.querySelector('.bus-num-from'), toEl = card.querySelector('.bus-num-to');
        if (fromEl) fromEl.textContent = from || '';
        if (toEl) toEl.textContent = headTo(to);
      });
      refreshRoutePills(serviceNo);
      if (PINS.some(p => normalizeServiceNo(p.svc) === serviceNo)) renderMyBuses();
    }).catch(() => {}).finally(() => { delete _loopSeqCache[key + '_pending']; });
  }
  return known?.[code] || { from: home, to: turnTo(loops.dir1 || loops.dir2) }; // the best guess until the route is here
}

// LTA stores services like "NR1", "518e", "10e" inconsistently across datasets.
// This normalises the trailing E suffix to lowercase so lookups match regardless
// of whether the user typed "10E" or "10e" or "10e" came from the API.
function normalizeServiceNo(svc) {
  // Normalize trailing E to lowercase to match user input normalization
  return String(svc).replace(/^(\d+)E$/, '$1e');
}

// Transforms the flat LTA bus services array into a lookup map keyed by
// "ServiceNo-Direction" (e.g. "123-1", "123-2"). This avoids an O(n) scan
// every time we need to look up a service's metadata during rendering.
// Also applies manual LoopDesc overrides for services where LTA's data is
// wrong or missing, and clears LoopDesc for services that LTA incorrectly
// marks as loops.
function indexServices(raw) {
  if (!Array.isArray(raw)) return raw; // already indexed
  const map = {};
  raw.forEach(s => {
    if (s.ServiceNo != null && s.Direction != null && !EXCLUDED_SERVICES.has(String(s.ServiceNo).toUpperCase()))
      map[normalizeServiceNo(s.ServiceNo) + '-' + s.Direction] = s;
  });

  // Turnaround roads for loops where LTA leaves them out. If LTA fills one in later, LTA's is used.
  const LOOPDESC_OVERRIDES = {
    '146-1':  "Hougang St 21",
    '230M-1': 'Kim Keat Ave',
    '456-1':  'Thomson Rd',
    '805-1':  'Yishun Ave 1',
  };
  for (const [key, loopDesc] of Object.entries(LOOPDESC_OVERRIDES)) {
    if (map[key] && !map[key].LoopDesc) map[key] = { ...map[key], LoopDesc: loopDesc };
  }

  // Clear LoopDesc for services which have a LoopDesc but are actually not a loop
  for (const key of [...LOOPDESC_CLEAR].map(s => s + '-1')) {
    if (map[key]) map[key] = { ...map[key], LoopDesc: '' };
  }

  return map;
}

// Loads private bus service data from local JSON assets — PBS timetables
// (hand-curated from operator PDFs) and Sentosa island bus schedules.
// Both datasets are merged into a single PRIVATE_SERVICES object and then
// injected into ALL_SERVICES and ALL_STOPS so the rest of the app can treat
// them identically to LTA public services. If either file is missing the app
// degrades gracefully and just shows public services only.
async function fetchPBSServices() {
  if (PRIVATE_SERVICES) return PRIVATE_SERVICES;
  try {
    const [resPBS, resSentosa, resNtu, resNus] = await Promise.all([
      fetch(assetUrl('pbs-services.json')),
      fetch(assetUrl('sentosa-services.json')).catch(() => null),
      loadNtuServices(),
      loadNusServices()
    ]);
    if (!resPBS.ok) return null;
    PRIVATE_SERVICES = await resPBS.json();
    // Merge Sentosa services into PRIVATE_SERVICES so they go through the same pipeline
    if (resSentosa?.ok) {
      const sentosaData = await resSentosa.json();
      Object.values(sentosaData).forEach(svc => { svc._isSentosa = true; });
      Object.assign(PRIVATE_SERVICES, sentosaData);
    }
    // NTU campus shuttles (ntu.js): routes/stops from ntu-shuttle.json, live ETAs via the Worker
    Object.assign(PRIVATE_SERVICES, resNtu);
    // NUS internal shuttles (nus.js): routes/stops from nus-shuttle.json, live ETAs via the Worker
    Object.assign(PRIVATE_SERVICES, resNus);
    if (ALL_SERVICES) injectPrivateIntoServices();
    if (ALL_STOPS) injectPrivateIntoStops();
    return PRIVATE_SERVICES;
  } catch(e) {
    console.error('Failed to load private services:', e);
    return null;
  }
}

// Merges private services into ALL_SERVICES so they appear in search results
// and route lookups alongside LTA public services. Also rebuilds PRIVATE_STOP_INDEX
// — a map from BusStopCode to every private service stop entry at that code.
// This index is what makes expanding a shared stop like Beach Station (14539)
// show *all* services calling there in O(1) rather than scanning every service.
// TTS and Tong Tar Transport get their own operator colour; everything else
// gets the generic "private" navy treatment.
function injectPrivateIntoServices() {
  if (!PRIVATE_SERVICES || !ALL_SERVICES) return;
  _privateInjects++;
  PRIVATE_STOP_INDEX = {}; ntuResetIndex(); nusResetIndex(); // rebuild indexes on each injection
  for (const svc of Object.values(PRIVATE_SERVICES)) {
    for (const [dirKey, dir] of Object.entries(svc.Directions)) {
      const serviceKey = normalizeServiceNo(svc.ServiceNo.toUpperCase()) + '-' + dirKey;
      ALL_SERVICES[serviceKey] = {
        ServiceNo: svc.ServiceNo,
        Operator: svc.Operator,
        Direction: parseInt(dirKey),
        Category: svc.Category || 'SHUTTLE',
        OriginCode: dir.OriginCode || '',
        OriginDesc: dir.OriginDesc || '',
        DestinationCode: dir.DestinationCode || '',
        DestinationDesc: dir.DestinationDesc || '',
        AM_Peak_Freq: '-', AM_Offpeak_Freq: '-', PM_Peak_Freq: '-', PM_Offpeak_Freq: '-',
        LoopDesc: svc.LoopDesc || dir.LoopDesc || '',
        Fare: svc.Fare,
        OperatingHours: dir.OperatingHours,
        Headways: dir.Headways,
        HolidayHeadways: dir.HolidayHeadways,
        _isPrivate: !['TTS','TONG TAR TRANSPORT'].includes((svc.Operator||'').toUpperCase()),
        _isScheduled: !svc._isNtu && !svc._isNus, // NTU/NUS ETAs come live from the Worker, not from a timetable
        _isNtu: !!svc._isNtu,
        _isNus: !!svc._isNus,
        _isLoop: svc._isLoop,
        Color: svc.Color || '',
        TextColor: svc.TextColor || '',
      };
      // Index stops by BusStopCode for O(1) lookup in buildPBSArrivalRows
      for (const stop of dir.Stops) {
        // Attach _pbsStop so buildSinglePrivateRow can access Timings/StopOffsetMins
        if (!stop._pbsStop) stop._pbsStop = stop;
        // Attach service metadata needed for row rendering
        if (!stop.ServiceNo) stop.ServiceNo = svc.ServiceNo;
        if (!stop.Operator) stop.Operator = svc.Operator;
        if (!stop.Direction) stop.Direction = parseInt(dirKey);
        if (stop.BusStopCode && svc._isNtu) {
          ntuIndexStop(svc, stop); // NTU has its own index (see ntu.js), kept out of buildPBSArrivalRows
          continue;
        }
        if (stop.BusStopCode && svc._isNus) {
          nusIndexStop(svc, stop); // NUS has its own index (see nus.js), kept out of buildPBSArrivalRows
          continue;
        }
        if (stop.BusStopCode) {
          if (!PRIVATE_STOP_INDEX[stop.BusStopCode]) PRIVATE_STOP_INDEX[stop.BusStopCode] = [];
          const already = PRIVATE_STOP_INDEX[stop.BusStopCode].some(
            e => e.ServiceNo === stop.ServiceNo && e.Direction === stop.Direction
          );
          if (!already) PRIVATE_STOP_INDEX[stop.BusStopCode].push(stop);
        }
      }
    }
  }
}

// Adds private service stops that aren't in LTA's stop database into ALL_STOPS.
// This lets stop search, nearby, and the plan-trip dropdown find them without
// any private-specific code paths — they just look like regular stops with a
// _isPrivate flag. Stops that already exist in ALL_STOPS (shared with public
// services, like Beach Station 14539) are skipped to avoid duplicates.
function injectPrivateIntoStops() {
  if (!PRIVATE_SERVICES || !ALL_STOPS) return;
  const existingCodes = new Set(ALL_STOPS.map(s => String(s.BusStopCode)));
  const toAdd = [];
  for (const svc of Object.values(PRIVATE_SERVICES)) {
    for (const dir of Object.values(svc.Directions)) {
      for (const stop of dir.Stops) {
        if (!stop.BusStopCode) continue;
        const code = String(stop.BusStopCode);
        if (existingCodes.has(code)) continue;
        existingCodes.add(code);
        toAdd.push({
          BusStopCode: code,
          RoadName: stop.RoadName || '',
          Description: stop.Description || '',
          Latitude: stop.Latitude ?? ((svc._isNtu || svc._isNus) ? null : 0),
          Longitude: stop.Longitude ?? ((svc._isNtu || svc._isNus) ? null : 0),
          _isPrivate: true,
          _isNtu: !!svc._isNtu,
          _isNus: !!svc._isNus,
        });
      }
    }
  }
  if (toAdd.length) ALL_STOPS = ALL_STOPS.concat(toAdd);
}

async function fetchAllServices() {
  if (ALL_SERVICES) return ALL_SERVICES;
  return _servicesLoading ||= _loadAllServices().finally(() => { _servicesLoading = null; });
}
async function _loadAllServices() {
  try {
    const cached = localStorage.getItem('shiokbus_services');
    if (cached) { ALL_SERVICES = indexServices(JSON.parse(cached)); return ALL_SERVICES; }
  } catch(e) { logError('reading cached services', e); }
  const res = await fetch(`${PROXY_URL}?endpoint=static&file=bus-services.json`, { headers: await getProxyHeaders() });
  if (!res.ok) throw new Error('Failed to load services.');
  const text = await res.text();
  const raw = JSON.parse(text);
  try { localStorage.setItem('shiokbus_services', text); } catch(e) { logError('caching services', e); }
  ALL_SERVICES = indexServices(raw);
  if (PRIVATE_SERVICES) injectPrivateIntoServices();
  return ALL_SERVICES;
}
