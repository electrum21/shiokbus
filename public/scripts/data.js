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
  if (isCode && raw.length === 5 && unifiedMatches.length === 1 && unifiedMatches[0].BusStopCode === raw) {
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
  fetchLTA(s.BusStopCode).then(data => {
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

function getDualLoopDestLabel(serviceNo, currentStopCode) {
  // Dual-loop: Terminal → West Loop turnaround → Terminal → East Loop turnaround → Terminal
  // Segments:
  //   1: Terminal → West turnaround  (outbound west)
  //   2: West turnaround → Terminal  (inbound west / same road as outbound east start)
  //   3: Terminal → East turnaround  (outbound east)
  //   4: East turnaround → Terminal  (inbound east)
  const dualData = DUAL_LOOP_SVCS[serviceNo];
  if (!dualData) return { from: null, to: null };

  const svcData = ALL_SERVICES?.[normalizeServiceNo(serviceNo) + '-1'];
  const homeCode = svcData?.OriginCode;
  const homeName = homeCode ? stopName(homeCode) : serviceNo;
  const loop1Label = dualData.dir1 || '';
  const loop2Label = dualData.dir2 || '';

  // At the terminal stop itself — show both loop labels on separate lines
  if (homeCode && currentStopCode === homeCode) {
    const bothLoops = [loop1Label, loop2Label].filter(Boolean).map(turnTo).join('\n');
    return { from: homeName, to: bothLoops };
  }

  const cacheKey = 'dual_' + serviceNo;
  const cached = _loopSeqCache[cacheKey];

  function labelFromSeq(seq, seqMap) {
    // seqMap has special keys: _term1 (first terminal seq=1), _term2 (mid terminal return), _term3 (last)
    // _loop1 = turnaround stop seq for west loop
    // _loop2 = turnaround stop seq for east loop
    const term2 = seqMap._term2; // sequence where bus returns to terminal between loops
    const loop1 = seqMap._loop1;
    const loop2 = seqMap._loop2;
    if (!term2) return { from: homeName, to: turnTo(loop1Label || loop2Label) };
    if (seq <= loop1)       return { from: homeName,    to: turnTo(loop1Label) }; // outbound west
    if (seq <= term2)       return { from: loop1Label,  to: homeName   }; // inbound west
    if (seq <= loop2)       return { from: homeName,    to: turnTo(loop2Label) }; // outbound east
    return                         { from: loop2Label,  to: homeName   }; // inbound east
  }

  if (cached) {
    const seq = cached[currentStopCode];
    if (seq != null) return labelFromSeq(seq, cached);
    return { from: homeName, to: turnTo(loop1Label) };
  }

  // Fetch route once to map stop codes to sequences
  if (!_loopSeqCache[cacheKey + '_pending']) {
    _loopSeqCache[cacheKey + '_pending'] = true;
    fetchBusRoute(serviceNo).then(stops => {
      const map = {};
      // Build sequence map: for stops appearing multiple times, use MAX seq
      // (except terminal — use MIN so stop #1 shows as outbound)
      stops.forEach(s => {
        const prev = map[s.BusStopCode];
        if (s.BusStopCode === homeCode) {
          if (prev == null || s.StopSequence < prev) map[s.BusStopCode] = s.StopSequence;
        } else {
          if (prev == null || s.StopSequence > prev) map[s.BusStopCode] = s.StopSequence;
        }
      });

      // Find the terminal's appearances (sorted ascending)
      const termSeqs = stops
        .filter(s => s.BusStopCode === homeCode)
        .map(s => s.StopSequence)
        .sort((a, b) => a - b);
      // termSeqs[0]=1 (start), termSeqs[1]=mid-return, termSeqs[2]=end
      map._term2 = termSeqs[1] || null;

      // West loop turnaround: use loop-midpoints.json StopSequence if available
      // (more accurate than max-seq, as it points to the actual road midpoint)
      const midpointInfo = LOOP_SVC_MIDPOINTS[serviceNo + 'West'];
      if (midpointInfo?.StopSequence) {
        map._loop1 = midpointInfo.StopSequence;
      } else {
        // Fallback: midpoint of west loop stop range
        const westStops = stops.filter(s =>
          s.StopSequence > (termSeqs[0] || 0) &&
          s.StopSequence < (termSeqs[1] || Infinity) &&
          s.BusStopCode !== homeCode
        );
        const wMid = Math.floor(westStops.length / 2);
        map._loop1 = westStops[wMid]?.StopSequence ?? null;
      }

      // East loop turnaround: use loop-midpoints.json "358E" entry if available
      const eastMidpointInfo = LOOP_SVC_MIDPOINTS[serviceNo + 'East'];
      if (eastMidpointInfo?.StopSequence) {
        map._loop2 = eastMidpointInfo.StopSequence;
        // Also use the stored _term2 from the east loop entry for accuracy
        if (eastMidpointInfo._term2) map._term2 = eastMidpointInfo._term2;
      } else {
        // Fallback: midpoint of east loop stop range
        const eastStops = stops.filter(s =>
          s.StopSequence > (termSeqs[1] || 0) &&
          s.StopSequence < (termSeqs[2] || Infinity) &&
          s.BusStopCode !== homeCode
        );
        const eMid = Math.floor(eastStops.length / 2);
        map._loop2 = eastStops[eMid]?.StopSequence ?? null;
      }

      _loopSeqCache[cacheKey] = map;
      delete _loopSeqCache[cacheKey + '_pending'];

      // Re-render all visible pills for this service
      document.querySelectorAll('.bus-card').forEach(col => {
        const numEl = col.querySelector('.bus-num');
        if (!numEl) return;
        const norm = t => t.trim().replace(/^0+/, '').toUpperCase();
        if (norm(numEl.textContent) !== norm(serviceNo)) return;
        // Get the stop code this card is for
        const card = col.closest('.bus-card');
        if (!card) return;
        const stopCode = card.dataset.stopCode;
        if (!stopCode) return;
        const seq = map[stopCode];
        const labels = seq != null ? labelFromSeq(seq, map) : { from: homeName, to: turnTo(loop1Label) };
        const fromEl = col.querySelector('.bus-num-from');
        const toEl   = col.querySelector('.bus-num-to');
        if (fromEl) fromEl.textContent = labels.from || '';
        if (toEl)   toEl.textContent   = headTo(labels.to);
      });
      refreshRoutePills(serviceNo);
      if (PINS.some(p => normalizeServiceNo(p.svc) === serviceNo)) renderMyBuses();
    }).catch(() => { delete _loopSeqCache[cacheKey + '_pending']; });
  }

  return { from: homeName, to: [loop1Label, loop2Label].filter(Boolean).map(turnTo).join('\n') }; // best guess while fetch is in-flight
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
