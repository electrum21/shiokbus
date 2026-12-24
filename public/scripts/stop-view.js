// stop-view.js: Near Me, stop arrivals, private timetables, holidays and seat advice.
// ── NEAR ME ──
// Uses the browser Geolocation API to find the user's position, then sorts
// ALL_STOPS by haversine distance and renders the nearest ones. We request
// high accuracy and keep a generous 10-second timeout — GPS can be slow
// indoors or when the device has just woken up. Walking time is estimated
// at 80m/min (a comfortable walking pace on Singapore footpaths).
async function findNearby() {
  const btn = document.getElementById('nearMeBtn');
  const sub = document.getElementById('nearMeSub');

  // Get GPS
  if (!navigator.geolocation) {
    toast('<i class="fa-solid fa-circle-xmark"></i> Geolocation not supported by your browser');
    return;
  }

  btn.classList.add('loading');
  if (sub) sub.textContent = 'Getting your location…';

  let pos;
  try {
    pos = await new Promise((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 10000 })
    );
  } catch(e) {
    btn.classList.remove('loading');
    
    toast('<i class="fa-solid fa-circle-xmark"></i> Location access denied. Allow location in your browser settings.');
    return;
  }

  userLat = pos.coords.latitude;
  userLng = pos.coords.longitude;
  if (sub) sub.innerHTML = `<i class="fa-solid fa-location-dot"></i> ${userLat.toFixed(4)}, ${userLng.toFixed(4)}`;

  // Fetch/use cached stop list
  let stops;
  try {
    stops = await fetchAllStops();
  } catch(e) {
    btn.classList.remove('loading');
    
    toast('<i class="fa-solid fa-circle-xmark"></i> ' + e.message);
    return;
  }

  // Compute distances and sort
  const withDist = stops.filter(s => Number.isFinite(parseFloat(s.Latitude)) && parseFloat(s.Latitude) !== 0).map(s => ({
    ...s,
    dist: distMetres(userLat, userLng, parseFloat(s.Latitude), parseFloat(s.Longitude))
  }));
  withDist.sort((a,b) => a.dist - b.dist);
  const top10 = withDist.slice(0, 10);

  btn.classList.remove('loading');
  if (sub) sub.textContent = `${stops.length.toLocaleString()} stops searched`;

  renderNearby(top10);
}

function renderNearby(stops) {
  document.getElementById('quickChips').style.display = 'none';
  document.getElementById('nearbySection').style.display = 'block';
  document.getElementById('nearbySubtitle').textContent =
    `10 closest stops · your location updated now`;

  let html = '';
  stops.forEach((s, i) => {
    const dist = Math.round(s.dist);
    const walkMins = Math.ceil(dist / 80); // ~80m per min walking
    const distLabel = dist >= 1000 ? (dist/1000).toFixed(1)+'km' : dist+'m';
    html += `
      <div class="nearby-stop" style="animation-delay:${i*0.05}s" onclick="quickLoad('${s.BusStopCode}')">
        <div class="nearby-rank">${i+1}</div>
        <div class="nearby-stop-info">
          <div class="nearby-stop-name">${stopLabel(s.Description)}</div>
          <div class="nearby-stop-code">${s.BusStopCode} · ${s.RoadName}</div>
        </div>
        <div class="nearby-dist">
          <div class="nearby-dist-m">${distLabel}</div>
          <div class="nearby-dist-lbl">away</div>
          <div class="nearby-walk">~${walkMins} min walk</div>
        </div>
        <button class="fav-btn" data-key="stop_${s.BusStopCode}" onclick="event.stopPropagation();addStopFav('${s.BusStopCode}','${s.Description.replace(/'/g,'')}','${s.RoadName.replace(/'/g,'')}')" style="font-size:18px;flex-shrink:0;color:${(window._favs||{})['stop_'+s.BusStopCode]?'var(--yellow)':'var(--muted)'}">${(window._favs||{})['stop_'+s.BusStopCode]?'<i class="fa-solid fa-star"></i>':'<i class="fa-regular fa-star"></i>'}</button>
      </div>`;
  });

  document.getElementById('nearbyList').innerHTML = html;
}

function clearNearby() {
  document.getElementById('nearbySection').style.display = 'none';
  // Only show interchanges if no stop has been searched yet
  const results = document.getElementById('results-stop');
  if (!results.innerHTML.trim()) {
    document.getElementById('quickChips').style.display = 'block';
  }
  
}

// ── PRIVATE STOP VIEW HELPERS ──
function getPrivateServicesForStop(code) {
  if (!PRIVATE_SERVICES) return [];
  const results = [];
  for (const [svcKey, privateSvc] of Object.entries(PRIVATE_SERVICES)) {
    if (privateSvc._isNtu) continue; // NTU is handled by renderNtuStopCards / ntuRowsHtml
    if (privateSvc._isNus) continue; // NUS is handled by renderNusStopCards / nusRowsHtml
    if (!isServiceOperatingToday(privateSvc.ServiceNo)) continue;
    for (const [dirKey, dir] of Object.entries(privateSvc.Directions)) {
      const match = dir.Stops.find(s => s.BusStopCode && String(s.BusStopCode) === String(code));
      if (match) results.push({ svcKey, privateSvc, dirKey, dir, stop: match });
    }
  }
  return results;
}

// ── PUBLIC HOLIDAY & WEEKEND SERVICE EXCLUSIONS ──────────────────────────────
// PBS services and certain LTA-operated services (LCS1, LCS2) do not run on
// weekends or public holidays. PUBLIC_HOLIDAYS lists all Singapore public
// holidays for 2026 and 2027 — add each new year's dates when MOM gazettes them.
const PUBLIC_HOLIDAYS = new Set([
  '2026-01-01', '2026-02-17', '2026-02-18',
  '2026-03-21', '2026-04-03', '2026-05-01',
  '2026-05-27', '2026-05-31', '2026-06-01',
  '2026-08-09', '2026-08-10', '2026-11-08',
  '2026-11-09', '2026-12-25',
  // 2027: Government Gazette No. 3467 (8 Feb is in lieu of Sunday 7 Feb)
  '2027-01-01', '2027-02-06', '2027-02-07', '2027-02-08',
  '2027-03-10', '2027-03-26', '2027-05-01',
  '2027-05-17', '2027-05-20', '2027-08-09',
  '2027-10-28', '2027-12-25'
]);

// LTA-operated services that follow the same weekday-only rule as PBS.
const WEEKDAY_ONLY_SERVICES = new Set(['LCS1', 'LCS2']);

function isTodayPublicHoliday() {
  // Singapore date as "YYYY-MM-DD": toISOString() is UTC, which is still yesterday until 8am here
  const today = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return PUBLIC_HOLIDAYS.has(today);
}

function isTodayWeekend() {
  const dow = new Date().getDay(); // 0 = Sun, 6 = Sat
  return dow === 0 || dow === 6;
}

// Returns false if the service should not operate today (weekend or public holiday).
// Applies to all PBS (PRIVATE_SERVICES) entries and explicitly listed LTA services.
function isServiceOperatingToday(serviceNo) {
  if (!serviceNo) return true;
  const svc = serviceNo.toUpperCase().replace(/\s+/g, '');
  const match = PRIVATE_SERVICES && (
    PRIVATE_SERVICES[svc] ||
    Object.values(PRIVATE_SERVICES).find(p =>
      p.ServiceNo.toUpperCase().replace(/\s+/g, '') === svc
    )
  );
  const isPBS = !!match && !match._isSentosa && !match._isNtu && !match._isNus;
  const isWeekdayOnly = WEEKDAY_ONLY_SERVICES.has(svc);
  if (isPBS || isWeekdayOnly) {
    if (isTodayWeekend() || isTodayPublicHoliday()) return false;
  }
  return true;
}

// ── OPERATING HOURS CHECKER ──────────────────────────────────────────────────
// Returns true if the service is currently operating based on its OperatingHours string.
// Handles day-of-week restrictions and time windows.
// Parses a human-readable operating hours string like "Daily 7:00am – 12:10am"
// or "Fri/Sat/Sun & PH, 6:00pm – 9:00pm" and checks whether the service is
// currently running. Handles day-of-week restrictions, time windows that cross
// midnight, and one-off single-trip services. The dayOnly flag is used when
// the caller wants to gate on day-of-week only (e.g. PBS timetable rendering)
// and handles the time filtering itself via the Timings data.
function isServiceOperatingNow(operatingHours, dayOnly = false) {
  if (!operatingHours) return true; // no restriction — assume always on

  const now = new Date();
  const dow = now.getDay(); // 0=Sun,1=Mon,...,6=Sat
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const h = operatingHours;

  // ── Day-of-week detection ────────────────────────────────────────────────
  const isWeekday  = dow >= 1 && dow <= 5; // Mon–Fri
  const isSat      = dow === 6;
  const isSun      = dow === 0;
  const isWeekend  = isSat || isSun;

  const runsOnHolidays = /\bPH\b/.test(h) && !/excl\.? PH/i.test(h); // e.g. "Fri/Sat/Sun & PH"
  if (runsOnHolidays && isTodayPublicHoliday()) {
    // day restriction lifted
  } else if (/fri.*sat.*sun/i.test(h)) {
    if (dow !== 5 && dow !== 6 && dow !== 0) return false;
  } else if (/mon.*fri|weekday/i.test(h)) {
    if (!isWeekday) return false;
  } else if (/sat.*sun|weekend/i.test(h)) {
    if (!isWeekend) return false;
  }

  // If dayOnly, skip time window check — caller handles timing via Timings filter
  if (dayOnly) return true;

  // ── Time window detection ────────────────────────────────────────────────
  const timeRange = h.match(/(\d+)(?::(\d+))?\s*(am|pm)\s*[-–to]+\s*(\d+)(?::(\d+))?\s*(am|pm)/i);
  if (timeRange) {
    const startMins = parse12h(timeRange[1], timeRange[2], timeRange[3]);
    let   endMins   = parse12h(timeRange[4], timeRange[5], timeRange[6]);
    if (endMins < startMins) endMins += 24 * 60; // past-midnight end
    const nowAdj = nowMins < startMins ? nowMins + 24 * 60 : nowMins;
    // Allow showing 45 min before service starts so commuters can plan ahead
    if (nowAdj < startMins - 45 || nowAdj > endMins) return false;
  }

  // "One trip at X.XXam/pm" — only show within 30 min before departure
  const oneTrip = h.match(/one trip at (\d+)(?:[.:](\d+))?\s*(am|pm)/i);
  if (oneTrip) {
    const tripMins = parse12h(oneTrip[1], oneTrip[2], oneTrip[3]);
    // Show only 45 min before until 10 min after trip time
    if (nowMins < tripMins - 45 || nowMins > tripMins + 10) return false;
  }

  return true;
}

// Computes estimated arrival times for frequency-based private services
// (Sentosa buses, etc.) that don't have fixed timetables. Treats the service
// as running at perfectly even headways from the start of its operating day,
// then finds all buses that are currently en route or about to depart within
// the next 45 minutes. Walks backward from the current cycle position far
// enough to catch buses that left the origin several intervals ago but haven't
// reached this stop yet — important for stops with high StopOffsetMins.
// Computes estimated arrival times for frequency-based private services
// (Sentosa buses, etc.) that don't have fixed timetables. Treats the service
// as running at perfectly even headways from the start of its operating day,
// then finds all buses that are currently en route or about to depart within
// the next 45 minutes. Walks backward from the current cycle position far
// enough to catch buses that left the origin several intervals ago but haven't
// reached this stop yet — important for stops with high StopOffsetMins.
function synthesisePrivateArrivals(privateSvc, dir, stopOffset = 0) {

  const freq = dir.Frequency || privateSvc.Frequency || '';
  const hours = dir.OperatingHours || privateSvc.OperatingHours || '';
  // Check day-of-week and time window before doing anything else
  if (!isServiceOperatingNow(hours)) return null;
  const freqMatch = freq.match(/(\d+)(?:[-–](\d+))?/);
  if (!freqMatch) return null;
  const freqMin = parseInt(freqMatch[1]);
  const freqMax = freqMatch[2] ? parseInt(freqMatch[2]) : freqMin;
  const interval = Math.round((freqMin + freqMax) / 2);
  const hoursMatch = hours.match(/(\d+)(?::(\d+))?\s*(am|pm)\s*[-–]\s*(\d+)(?::(\d+))?\s*(am|pm)/i);
  let startMins = 7 * 60, endMins = 24 * 60 + 10;
  if (hoursMatch) {
    startMins = parse12h(hoursMatch[1], hoursMatch[2], hoursMatch[3]);
    endMins   = parse12h(hoursMatch[4], hoursMatch[5], hoursMatch[6]);
    if (endMins < startMins) endMins += 24 * 60;
  }
  const now = new Date();
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const nowAdj = nowMins < startMins ? nowMins + 24 * 60 : nowMins;
  if (nowAdj > endMins) return null;
  // Allow showing up to 45 min before service starts
  if (nowAdj < startMins - 45) return null;
  const elapsed = (nowAdj - startMins) % interval;
  // Walk back far enough to catch buses already en route to this stop.
  // Uses the same logic as buildSinglePrivateRow so both views show identical times.
  const upcoming = [];
  let originDiff = -elapsed;
  while ((originDiff - interval) + stopOffset >= -2) originDiff -= interval;
  while (upcoming.length < 3) {
    const diffMins = originDiff + stopOffset;
    if (diffMins > 45) break;
    if (diffMins >= -2) {
      const arrMins = (nowMins + diffMins + 24 * 60) % (24 * 60);
      const hhmm = String(Math.floor(arrMins / 60)).padStart(2,'0') + ':' + String(arrMins % 60).padStart(2,'0');
      upcoming.push({ diff: diffMins, hhmm });
    }
    originDiff += interval;
  }
  return upcoming.length ? upcoming : null;
}

function buildPrivateStopCard(privateSvc, dir, arrivals, stopCode, cardIndex) {
  const svcNo = privateSvc.ServiceNo;
  const opCls = opClass(privateSvc.Operator, false);
  // Detect loop: origin === destination
  const isLoop = dir.OriginCode && dir.OriginCode === dir.DestinationCode;
  const loopDesc = privateSvc.LoopDesc || dir.LoopDesc || '';
  // Top label: origin name; bottom label: loopDesc (for loops) or destination name
  const originName = dir.OriginDesc || '';
  const bottomName = isLoop ? loopDesc : (dir.DestinationDesc || '');
  const [first, ...rest] = arrivals;
  const label = first.diff <= 0 ? 'ARR' : String(first.diff);
  const unit  = first.diff <= 0 ? '' : 'min';
  const nextPills = rest.map(a =>
    `<div class="next-pill"><span>${a.diff <= 0 ? 'ARR' : a.diff + ' min'}</span></div>`
  ).join('');
  return `
  <div class="bus-card" style="animation-delay:${cardIndex * 0.09}s">
    <div class="card-top">
      <div class="bus-num-col ${opCls}" onclick="goToService('${svcNo}', '${stopCode}')" style="position:relative">
        ${originName ? `<div class="bus-num-from">${originName}</div>` : ''}
        <div class="bus-num">${formatSvcNo(svcNo)}</div>
        ${bottomName ? `<div class="bus-num-to">${bottomName}</div>` : ''}
      </div>
      <div class="card-middle">
        <div class="arrival-row">
          <div class="first-timing">
            <div class="mins-big">${label}</div>
            <div class="mins-unit">${unit}</div>
          </div>
          ${nextPills}
        </div>
        <div style="font-size:11px;color:var(--muted);margin-top:4px"><i class="fa-solid fa-triangle-exclamation"></i> Arrival timings are estimated from schedule</div>
      </div>
      <div class="card-right">
        <div style="display:flex;flex-direction:column;gap:6px;align-items:stretch">
          <button class="sun-toggle-btn fav-btn" data-key="svc_${favSvcId(svcNo)}" onclick="event.stopPropagation();addSvcFavSmart('${svcNo}')" style="background:none;justify-content:center;font-size:16px;color:${(window._favs||{})['svc_'+favSvcId(svcNo)]?'var(--yellow)':'var(--muted)'}">${(window._favs||{})['svc_'+favSvcId(svcNo)]?'<i class="fa-solid fa-star"></i>':'<i class="fa-regular fa-star"></i>'}</button>
        </div>
      </div>
    </div>
  </div>`;
}

function dualLoopVisitLabel(serviceNo, visitNumber) {
  // Returns a short label like "Dr 10" or "Dr 4" for dual-loop buses based on VisitNumber
  // VisitNumber "1" = first loop (west/dir1), "2" = second loop (east/dir2)
  const dualData = DUAL_LOOP_SVCS[normalizeServiceNo(serviceNo.replace(/^0+/,'').toUpperCase())];
  if (!dualData) return null;
  const loopDesc = visitNumber === '2' ? dualData.dir2 : dualData.dir1;
  if (!loopDesc) return null;
  // Extract last 2 words for a compact label e.g. "Pasir Ris Dr 10" → "Dr 10"
  const words = loopDesc.trim().split(/\s+/);
  return words.slice(-2).join(' ');
}

// Renders the full stop arrivals view for a given bus stop code. Takes the
// raw LTA BusArrival API response and builds the bus cards — one per service,
// showing the next three arrival times with load indicators and bus type icons.
// Also prepends any private service cards (PBS, Sentosa) and injects inline
// MRT disruption alerts for services on affected lines. This is the heaviest
// render function in the app; it runs every time the user searches a stop or
// hits Refresh.
// Arrival times on screen are fetched again every 30 s while they can be seen.
const ARRIVALS_REFRESH_MS = 30000;
let _arrivalsAt = 0, _arrivalsTried = 0;

function arrivalsTick() {
  const el = document.getElementById('arrivals-age');
  if (!el || document.hidden || !el.offsetParent) return;
  if (Date.now() - Math.max(_arrivalsAt, _arrivalsTried) >= ARRIVALS_REFRESH_MS) refreshArrivals();
  const s = Math.round((Date.now() - _arrivalsAt) / 1000);
  el.textContent = s < 10 ? 'Updated just now' : s < 90 ? `Updated ${s - s % 5}s ago` : `Updated ${Math.round(s / 60)} min ago`;
}

// Updates the times in place: open panels, focus and scroll position stay, and nothing animates.
// If it fails, the old times stay and their age keeps counting; only a tap on Refresh reports the problem.
async function refreshArrivals(btn) {
  const code = window._lastRenderCode, req = _stopReq;
  _arrivalsTried = Date.now();
  if (btn) { btn.disabled = true; btn.textContent = '↻ Refreshing…'; }
  try {
    const data = await fetchLTA(code);
    if (req !== _stopReq || code !== window._lastRenderCode) return;
    const box = document.getElementById('results-stop');
    const open = {}, campus = {};
    box.querySelectorAll('.bus-card[data-svc]').forEach(card => {
      const timing = card.querySelector('.stop-timing-panel');
      open[card.dataset.svc] = { sun: card.querySelector('.sun-panel').classList.contains('open'),
        timing: timing.style.display === 'block' ? timing.innerHTML : null };
    });
    ['ntu-cards', 'nus-cards'].forEach(id => { campus[id] = document.getElementById(id)?.innerHTML; });
    const focusable = () => [...box.querySelectorAll('button, [tabindex]')];
    const focused = focusable().indexOf(document.activeElement);

    render(code, data);
    box.classList.add('refreshed');
    box.querySelectorAll('.bus-card[data-svc]').forEach(card => {
      const was = open[card.dataset.svc];
      if (was?.sun) card.querySelector('.sun-panel').classList.add('open');
      if (was?.timing) {
        const timing = card.querySelector('.stop-timing-panel');
        timing.style.display = 'block';
        timing.querySelector('.stop-timing-inner').innerHTML = new DOMParser().parseFromString(was.timing, 'text/html').querySelector('.stop-timing-inner').innerHTML;
      }
    });
    // Campus times arrive a moment later: show the previous ones until then
    for (const id in campus) { const el = document.getElementById(id); if (el && campus[id]) el.innerHTML = campus[id]; }
    updateFavButtons();
    if (focused >= 0) focusable()[focused]?.focus({ preventScroll: true });
  } catch(e) {
    logError('refreshing arrivals', e);
    if (btn) toast('<i class="fa-solid fa-triangle-exclamation"></i> ' + escapeHtml(e.message));
  } finally {
    if (btn?.isConnected) { btn.disabled = false; btn.textContent = '↻ Refresh'; }
  }
}

function render(code, data) {
  _arrivalsAt = Date.now();
  document.getElementById('results-stop').classList.remove('refreshed');
  window._lastRenderCode = code;
  const svcs = data.Services || [];
  const stopInfo = stopByCode(code);
  const name = stopInfo?.Description || 'Bus Stop ' + code;
  const road = stopInfo?.RoadName || '';

  if (!svcs.length && !hasNtu(code) && !hasNus(code)) {
    document.getElementById('results-stop').innerHTML =
      `<div class="error-card">No bus services found for stop ${code}.</div>`;
    return;
  }

  svcs.sort((a,b) => parseInt(a.ServiceNo) - parseInt(b.ServiceNo) || a.ServiceNo.localeCompare(b.ServiceNo));

  let html = `
    <div class="stop-hero">
      <div style="min-width:0;flex:1">
        <div style="display:flex;align-items:center;gap:8px">
          <div class="stop-title" id="stop-title-${code}" style="flex:1;min-width:0">${stopLabel(name, true)}</div>
          <button class="view-btn" title="Share a link to this stop" aria-label="Share a link to this stop" onclick="shareView()" style="font-size:16px;color:var(--muted)"><i class="fa-solid fa-share-nodes"></i></button>
          <button class="view-btn" title="View on map" onclick="viewStopOnMap('${code}')" style="font-size:18px;color:var(--muted)"><i class="fa-solid fa-location-dot"></i></button>
          <button class="fav-btn" data-key="stop_${code}" title="Favourite this stop" onclick="addStopFav('${code}','${name.replace(/'/g,'')}','${(road||'').replace(/'/g,'')}')\" style="font-size:20px;color:${(window._favs||{})['stop_'+code]?'var(--yellow)':'var(--muted)'}\">${(window._favs||{})['stop_'+code]?'<i class="fa-solid fa-star"></i>':'<i class="fa-regular fa-star"></i>'}</button>
        </div>
        ${road ? `<div class="stop-road-block">(${road})</div>` : ''}
        ${(() => { const si = stopByCode(code); const lat = parseFloat(si?.Latitude), lng = parseFloat(si?.Longitude); const fc = getRainForCoords(lat, lng); return rainBadgeHtml(fc); })()}
      </div>
    </div>
    <div class="news-slot" data-news-stop="${code}"></div>
    <div class="refresh-row">
      <div class="results-label">${svcs.length} services</div>
      <div class="refresh-group"><span id="arrivals-age">Updated just now</span>
      <button class="refresh-btn" onclick="refreshArrivals(this)">↻ Refresh</button></div>
    </div>`;

  svcs.forEach((s,i) => {
    const nb=s.NextBus, nb2=s.NextBus2, nb3=s.NextBus3;
    if (!nb.EstimatedArrival) return; // no bus data at all — skip card
    const m1=minsFrom(nb.EstimatedArrival);
    const m2=nb2.EstimatedArrival ? minsFrom(nb2.EstimatedArrival) : null;
    const m3=nb3.EstimatedArrival ? minsFrom(nb3.EstimatedArrival) : null;
    const arrCls = '';
    const label = m1<=0?'ARR':`${m1}`, unit = m1<=0?'':'min';
    const rec = seatRec(nb.Latitude,nb.Longitude,nb2?.Latitude,nb2?.Longitude);
    const loadColor = {SEA:'var(--green)', SDA:'#FF8C00', LSD:'#FF3333'};
    const _isDualForPill = normalizeServiceNo((s?.ServiceNo||'').replace(/^0+/,'').toUpperCase()) in DUAL_LOOP_SVCS;
    const nextPills = [[m2,nb2],[m3,nb3]].filter(([m])=>m!==null).map(([m,nb]) => {
      const visitLbl = _isDualForPill ? dualLoopVisitLabel(s.ServiceNo, nb.VisitNumber) : null;
      return `<div class="next-pill"><span>${m<=0?'ARR':m+' min'}</span>${busTypeIcon(nb.Type,true,loadColor[nb.Load]||'var(--muted)')}${visitLbl ? `<span style="font-size:8px;color:var(--white);font-weight:700;letter-spacing:.3px">${visitLbl}</span>` : ''}</div>`;
    }).join('');
    const op = (s.Operator||'').toUpperCase();
    const svcKey1 = normalizeServiceNo(s.ServiceNo.replace(/^0+/,'').toUpperCase()) + '-1';
    const svcKey2 = normalizeServiceNo(s.ServiceNo.replace(/^0+/,'').toUpperCase()) + '-2';
    const info1 = ALL_SERVICES?.[svcKey1] || null;
    const info2 = ALL_SERVICES?.[svcKey2] || null;
    const opCls = opClass(op, !!(info1?._isPrivate||info2?._isPrivate));
    // Use origin/destination directly from the live arrival data (per-bus, correct direction)
    // For loop services, getLoopDestLabel returns { from, to } labels.
    // For normal services, use live arrival origin/destination.
    const svcNormKey = normalizeServiceNo(s.ServiceNo.replace(/^0+/, '').toUpperCase());
    const isDualLoopSvc = svcNormKey in DUAL_LOOP_SVCS;
    const isLoopSvc  = !isDualLoopSvc && (svcNormKey in LOOP_SVC_MIDPOINTS);
    let originName, destName;
    if (isDualLoopSvc) {
      const loopLabels = getDualLoopDestLabel(svcNormKey, code);
      originName = loopLabels.from;
      destName   = loopLabels.to;
    } else if (isLoopSvc) {
      const loopLabels = getLoopDestLabel(svcNormKey, code);
      originName = loopLabels.from;
      destName   = loopLabels.to;
    } else {
      // Use scheduled terminals from ALL_SERVICES to avoid confusing short-working origins
      const svcD1 = ALL_SERVICES?.[svcNormKey + '-1'];
      const svcD2 = ALL_SERVICES?.[svcNormKey + '-2'];
      const liveDestCode = nb.DestinationCode;
      let svcInfo;
      if (svcD1 && svcD2) {
        svcInfo = (svcD1.DestinationCode === liveDestCode) ? svcD1 : svcD2;
      } else if (svcD1 && svcD1.OriginCode === svcD1.DestinationCode) {
        // Loop service missing from LOOP_SVC_MIDPOINTS — just show terminal on both
        originName = stopName(svcD1.OriginCode);
        destName   = stopName(svcD1.DestinationCode);
      } else {
        svcInfo = svcD1 || svcD2;
      }
      if (svcInfo) {
        originName = stopName(svcInfo.OriginCode);
        destName   = stopName(svcInfo.DestinationCode);
      } else if (!originName) {
        originName = stopName(nb.OriginCode);
        destName   = stopName(nb.DestinationCode);
      }
    }
    html += `
    <div class="bus-card" data-stop-code="${code}" data-svc="${s.ServiceNo}" style="animation-delay:${i*.09}s">
      <div class="card-top">
        <div class="bus-num-col ${opCls}" onclick="goToService('${s.ServiceNo}', '${code}')" style="position:relative">

          ${originName ? `<div class="bus-num-from">${originName}</div>` : ''}
          <div class="bus-num">${formatSvcNo(s.ServiceNo)}</div>
          ${destName ? `<div class="bus-num-to">${destName}</div>` : ''}
        </div>
        <div class="card-middle" onclick="togglePanel(${i})">
          <div class="arrival-row">
            <div class="first-timing">
              <div class="mins-big ${arrCls}">${label}</div>
              <div class="mins-unit">${unit}</div>
            </div>
            ${nextPills}
          </div>
          ${!_isDualForPill ? `
            <div class="bus-type-tag">${busTypeIcon(nb.Type, false, loadColor[nb.Load]||'var(--muted)')}</div>
          ` : `
            <div style="display:flex;flex-direction:column;align-items:flex-start;gap:2px;margin-top:3px;opacity:.8">
              <div>${busTypeIcon(nb.Type, false, loadColor[nb.Load]||'var(--muted)')}</div>
              ${dualLoopVisitLabel(s.ServiceNo, nb.VisitNumber) ? `<span style="font-size:8px;color:var(--white);font-weight:700;letter-spacing:.3px">${dualLoopVisitLabel(s.ServiceNo, nb.VisitNumber)}</span>` : ''}
            </div>
          `}
        </div>
        <div class="card-right">
          <div style="display:flex;flex-direction:column;gap:6px;align-items:stretch">
            <button class="sun-toggle-btn fav-btn" data-key="svc_${favSvcId(s.ServiceNo)}" onclick="event.stopPropagation();addSvcFavSmart('${s.ServiceNo}')" style="justify-content:center;font-size:16px;color:${(window._favs||{})['svc_'+favSvcId(s.ServiceNo)]?'var(--yellow)':'var(--muted)'}">${(window._favs||{})['svc_'+favSvcId(s.ServiceNo)]?'<i class="fa-solid fa-star"></i>':'<i class="fa-regular fa-star"></i>'}</button>
            <div class="sun-toggle-btn" style="color:var(--cyan);background:none;border-color:transparent;justify-content:center" onclick="toggleStopTiming(${i},'${s.ServiceNo}','${code}')"><i class="fa-regular fa-clock"></i></div>
          </div>
        </div>
      </div>
      <div class="sun-panel" id="sp${i}">
        <div class="sun-inner">${buildPanel(rec, nb.Type==='DD')}</div>
      </div>
      <div class="stop-timing-panel" id="stp${i}" style="display:none">
        <div class="stop-timing-inner" id="sti${i}">
          <div class="rs-arrivals-placeholder">Loading…</div>
        </div>
      </div>
    </div>`;
  });

  const privateAtStop = getPrivateServicesForStop(code);
  let privateHtml = '';
  let privateCount = 0;
  privateAtStop.forEach(({ privateSvc, dir, stop: matchedStop }) => {
    const arrivals = synthesisePrivateArrivals(privateSvc, dir, matchedStop?.StopOffsetMins ?? 0);
    if (!arrivals) return;
    privateHtml += buildPrivateStopCard(privateSvc, dir, arrivals, code, svcs.length + privateCount);
    privateCount++;
  });
  if (privateCount) {
    html = html.replace(`${svcs.length} services`, `${svcs.length + privateCount} services`);
    html += privateHtml;
  }

  document.getElementById('results-stop').innerHTML = html;
  fillNewsSlots();
  renderNtuStopCards(code, svcs.length);
  renderNusStopCards(code, svcs.length);

  // Inject train alert warning button if this stop's MRT lines are disrupted
  // (only needed when MRT_LOOKUP is already populated; else loadMrtData().then() handles it)
  if (Object.keys(MRT_LOOKUP).length && TRAIN_ALERTS.length) {
    const titleEl = document.querySelector('[id^="stop-title-"]');
    if (titleEl) {
      const alerts = alertsForStopName(name);
      if (alerts.length && !titleEl.parentNode.querySelector('.train-warn-btn')) {
        const btn = document.createElement('button');
        btn.className = 'train-warn-btn';
        btn.onclick = openTrainAlertModal;
        btn.title = `Train disruption on ${alerts.map(a => a.Line).join(', ')}`;
        btn.style.cssText = 'background:none;border:none;color:#FF3333;cursor:pointer;font-size:20px;padding:0;line-height:1;flex-shrink:0';
        btn.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i>';
        titleEl.insertAdjacentElement('afterend', btn);
      }
    }
  }
}

function busTypeIcon(type, small=false, color='var(--muted)') {
  const c = color;
  if (type === 'DD') {
    const [w,h] = small ? [26,14] : [38,20];
    return `<svg width="${w}" height="${h}" viewBox="0 0 38 20" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="1" y="1" width="34" height="17" rx="2" fill="none" stroke="${c}" stroke-width="1.2"/>
    <line x1="1" y1="9" x2="35" y2="9" stroke="${c}" stroke-width="1"/>
    <rect x="4" y="2.5" width="5" height="5" rx="1" fill="${c}" opacity=".4"/>
    <rect x="11" y="2.5" width="5" height="5" rx="1" fill="${c}" opacity=".4"/>
    <rect x="18" y="2.5" width="5" height="5" rx="1" fill="${c}" opacity=".4"/>
    <rect x="25" y="2.5" width="5" height="5" rx="1" fill="${c}" opacity=".4"/>
    <rect x="4" y="10.5" width="5" height="4.5" rx="1" fill="${c}" opacity=".4"/>
    <rect x="11" y="10.5" width="5" height="4.5" rx="1" fill="${c}" opacity=".4"/>
    <rect x="18" y="10.5" width="5" height="4.5" rx="1" fill="${c}" opacity=".4"/>
    <rect x="26" y="10.5" width="4" height="4.5" rx="1" fill="none" stroke="${c}" stroke-width=".8" opacity=".6"/>
    <circle cx="8" cy="19" r="2" fill="${c}" opacity=".7"/>
    <circle cx="28" cy="19" r="2" fill="${c}" opacity=".7"/>
  </svg>`;
  }
  if (type === 'BD') {
    const [w,h] = small ? [36,12] : [52,18];
    return `<svg width="${w}" height="${h}" viewBox="0 0 52 18" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="1" y="2" width="22" height="13" rx="2" fill="none" stroke="${c}" stroke-width="1.2"/>
    <rect x="27" y="2" width="22" height="13" rx="2" fill="none" stroke="${c}" stroke-width="1.2"/>
    <rect x="22" y="4" width="6" height="9" rx="1" fill="none" stroke="${c}" stroke-width=".9" stroke-dasharray="2 1.5" opacity=".7"/>
    <rect x="3.5" y="4" width="5" height="7" rx="1" fill="${c}" opacity=".4"/>
    <rect x="10" y="4" width="5" height="7" rx="1" fill="${c}" opacity=".4"/>
    <rect x="16.5" y="4" width="4" height="7" rx="1" fill="${c}" opacity=".4"/>
    <rect x="29" y="4" width="5" height="7" rx="1" fill="${c}" opacity=".4"/>
    <rect x="36" y="4" width="5" height="7" rx="1" fill="${c}" opacity=".4"/>
    <rect x="43" y="4" width="4" height="7" rx="1" fill="${c}" opacity=".4"/>
    <circle cx="7" cy="17" r="2" fill="${c}" opacity=".7"/>
    <circle cx="19" cy="17" r="2" fill="${c}" opacity=".7"/>
    <circle cx="33" cy="17" r="2" fill="${c}" opacity=".7"/>
    <circle cx="45" cy="17" r="2" fill="${c}" opacity=".7"/>
  </svg>`;
  }
  // SD
  const [w,h] = small ? [24,12] : [36,18];
  return `<svg width="${w}" height="${h}" viewBox="0 0 36 18" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="1" y="2" width="33" height="13" rx="2" fill="none" stroke="${c}" stroke-width="1.2"/>
    <rect x="3.5" y="4" width="5" height="7" rx="1" fill="${c}" opacity=".4"/>
    <rect x="10.5" y="4" width="5" height="7" rx="1" fill="${c}" opacity=".4"/>
    <rect x="17.5" y="4" width="5" height="7" rx="1" fill="${c}" opacity=".4"/>
    <rect x="25" y="4" width="4" height="7" rx="1" fill="none" stroke="${c}" stroke-width=".8" opacity=".6"/>
    <circle cx="8" cy="17" r="2" fill="${c}" opacity=".7"/>
    <circle cx="27" cy="17" r="2" fill="${c}" opacity=".7"/>
  </svg>`;
}

async function goToService(svc, stopCode) {
  switchTab('service');
  document.getElementById('serviceInput').value = svc;
  if (!await doServiceSearch()) return;

  if (stopCode && routeData) {
    const paddedCode = String(stopCode).padStart(5, '0');
    const normalize = c => String(c).padStart(5, '0');

    // Find which direction contains this stop
    const dirIdx = routeData.directions.findIndex(d =>
      d.stops.some(s => normalize(s.BusStopCode) === paddedCode)
    );

    // If stop is in a different direction, switch to it and wait for re-render
    if (dirIdx !== -1 && dirIdx !== routeData.currentDir) {
      await switchDir(dirIdx);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }

    // Now find and open the stop
    const stopItems = document.querySelectorAll(`[id^="rs-${paddedCode}-"]`).length
      ? document.querySelectorAll(`[id^="rs-${paddedCode}-"]`)
      : document.querySelectorAll(`[id^="rs-${stopCode}-"]`);

    if (stopItems.length) {
      const panel = stopItems[0];
      const card = panel.closest('.route-stop-item')?.querySelector('.route-stop-card');
      if (!panel.classList.contains('open')) {
        panel.classList.add('open');
        card?.querySelector('.rs-chevron')?.classList.add('rotated');
        loadArrivalsInRoute(paddedCode || stopCode);
      }
      const stopEl = panel.closest('.route-stop-item');
      if (stopEl) {
        setTimeout(() => {
          const stickyHeader = document.querySelector('.route-sticky-header');
          const headerHeight = stickyHeader ? stickyHeader.offsetHeight : 0;
          const stopTop = stopEl.getBoundingClientRect().top + window.scrollY;
          window.scrollTo({ top: stopTop - headerHeight - 8, behavior: 'smooth' });
        }, 400);
      }
    }
  }
}

function togglePanel(i) {
  document.getElementById(`sp${i}`).classList.toggle('open');
  // Close timing panel if open
  const tp = document.getElementById(`stp${i}`);
  if (tp) tp.style.display = 'none';
}

async function toggleStopTiming(i, svcNo, stopCode) {
  // Close sun panel if open
  document.getElementById(`sp${i}`)?.classList.remove('open');
  const panel = document.getElementById(`stp${i}`);
  const inner = document.getElementById(`sti${i}`);
  if (!panel || !inner) return;
  if (panel.style.display === 'block') { panel.style.display = 'none'; return; }
  panel.style.display = 'block';

  const fmtTime = t => (t && t !== '-') ? t.slice(0,2)+':'+t.slice(2) : null;
  try {
    inner.innerHTML = '<div class="rs-arrivals-placeholder">Loading route data…</div>';
    const stopData = (await fetchBusRoute(svcNo)).find(s => s.BusStopCode === stopCode);
    if (!stopData) { inner.innerHTML = '<div class="rs-arrivals-placeholder">No first/last bus timing data for this stop</div>'; return; }

    const wd1 = fmtTime(stopData.WD_FirstBus), wd2 = fmtTime(stopData.WD_LastBus);
    const sa1 = fmtTime(stopData.SAT_FirstBus), sa2 = fmtTime(stopData.SAT_LastBus);
    const su1 = fmtTime(stopData.SUN_FirstBus), su2 = fmtTime(stopData.SUN_LastBus);

    if (!wd1 && !sa1 && !su1) { inner.innerHTML = '<div class="rs-arrivals-placeholder">No timing data</div>'; return; }

    inner.innerHTML = `
      <div class="rs-timing-grid">
        <div class="rs-timing-head"></div><div class="rs-timing-head">First</div><div class="rs-timing-head">Last</div>
        ${wd1 ? `<div class="rs-timing-day">Weekday</div><div class="rs-timing-val">${wd1}</div><div class="rs-timing-val">${wd2||'—'}</div>` : ''}
        ${sa1 ? `<div class="rs-timing-day">Saturday</div><div class="rs-timing-val">${sa1}</div><div class="rs-timing-val">${sa2||'—'}</div>` : ''}
        ${su1 ? `<div class="rs-timing-day">Sunday</div><div class="rs-timing-val">${su1}</div><div class="rs-timing-val">${su2||'—'}</div>` : ''}
      </div>`;
  } catch(e) {
    inner.innerHTML = `<div class="rs-arrivals-placeholder" style="color:#FF9999"><i class="fa-solid fa-triangle-exclamation"></i> ${e.message}</div>`;
  }
}

// ── ROUTE STOP EXPAND ──
function toggleRouteTiming(id, btn) {
  const panel = document.getElementById(id);
  if (!panel) return;
  const isOpen = panel.style.display === 'block';
  panel.style.display = isOpen ? 'none' : 'block';
  btn.style.background = isOpen ? '#00C8E015' : '#00C8E030';
  btn.style.borderColor = isOpen ? '#00C8E030' : '#00C8E060';
}

function toggleRouteStop(id, code, cardEl) {
  const panel = document.getElementById(id);
  if (!panel) return;
  const isOpen = panel.classList.contains('open');
  if (isOpen) {
    panel.classList.remove('open');
    cardEl.querySelector('.rs-chevron')?.classList.remove('rotated');
  } else {
    panel.classList.add('open');
    cardEl.querySelector('.rs-chevron')?.classList.add('rotated');
    // Extract stop sequence from synthetic key for null-code PBS stops
    const seq = code?.startsWith('pbs-seq-') ? parseInt(code.split('-')[2]) : undefined;
    loadArrivalsInRoute(code, seq);
  }
}

// Build PBS static arrival rows for a given stop code in the current route direction.
// Returns an HTML string of rs-arrival-row(s), or '' if not applicable.
function buildPBSArrivalRows(code, stopSeq) {
  if (!PRIVATE_SERVICES) return '';

  // Collect ALL private service stop entries that match this stop code
  // (not just the current route — a stop may be served by multiple private services)
  const matchingEntries = [];

  // First: check current route for null-code stop matching by sequence
  if (routeData) {
    const dir = routeData.directions[routeData.currentDir];
    if (dir) {
      const nullEntry = dir.stops.find(s => s._pbsStop &&
        !s.BusStopCode && stopSeq != null && s.StopSequence === stopSeq);
      if (nullEntry && isServiceOperatingToday(nullEntry.ServiceNo)) matchingEntries.push(nullEntry);
    }
  }

  // O(1) lookup via precomputed index for stops with this bus stop code
  if (code && !code.startsWith('pbs-seq-')) {
    for (const stop of (PRIVATE_STOP_INDEX[code] || [])) {
      if (!isServiceOperatingToday(stop.ServiceNo)) continue;
      const alreadyAdded = matchingEntries.some(e =>
        e.ServiceNo === stop.ServiceNo && e.Direction === stop.Direction
      );
      if (!alreadyAdded) matchingEntries.push(stop);
    }
  }

  if (!matchingEntries.length) return '';

  // Build a row for each matching service and concatenate
  return matchingEntries.map(stopEntry => buildSinglePrivateRow(code, stopEntry)).join('');
}

function _privateTimeCell(diff, hhmm) {
  const label = diff <= 0 ? 'Arr' : `${diff} min`;
  const arriving = diff <= 1;
  return `<div class="rs-time-cell">
    <span class="rs-time-main${arriving ? ' arriving' : ''}">${label}</span>
    <div class="rs-time-meta"><span style="font-size:9px;color:var(--muted);font-family:'LTAIdentity',sans-serif;white-space:nowrap">${hhmm} Scheduled</span></div>
  </div>`;
}

function buildSinglePrivateRow(code, stopEntry) {

  // Frequency-based service (no DepartureTimes) — show info card instead of arrival rows
  const pbsKey = Object.keys(PRIVATE_SERVICES).find(k =>
    PRIVATE_SERVICES[k].ServiceNo === stopEntry.ServiceNo ||
    PRIVATE_SERVICES[k].ServiceNo.toUpperCase().replace(/\s+/g,'') === stopEntry.ServiceNo.toUpperCase().replace(/\s+/g,'')
  );
  const pbsSvcMeta = pbsKey ? PRIVATE_SERVICES[pbsKey] : null;
  const dirMeta = pbsSvcMeta?.Directions?.[String(stopEntry.Direction || 1)];
  const isFreqBased = !dirMeta?.DepartureTimes?.length;

  // Check operating hours before rendering anything
  // For scheduled (DepartureTimes) services, only check day-of-week — Timings filter handles the 45-min window
  const hours = dirMeta?.OperatingHours || pbsSvcMeta?.OperatingHours || '';
  if (!isServiceOperatingNow(hours, !isFreqBased)) return '';

  if (isFreqBased) {
    const freq = dirMeta?.Frequency || pbsSvcMeta?.Frequency || '';
    const hours = dirMeta?.OperatingHours || pbsSvcMeta?.OperatingHours || '';

    // Parse frequency: use the average (or max) of the range as spacing
    const freqMatch = freq.match(/(\d+)(?:[-–](\d+))?/);
    if (!freqMatch) return '';
    const freqMin = parseInt(freqMatch[1]);
    const freqMax = freqMatch[2] ? parseInt(freqMatch[2]) : freqMin;
    const interval = Math.round((freqMin + freqMax) / 2); // average interval in minutes

    // Parse operating hours to get start/end window: e.g. "Daily 7:00am – 12:10am"
    const hoursMatch = hours.match(/(\d+)(?::(\d+))?\s*(am|pm)\s*[-–]\s*(\d+)(?::(\d+))?\s*(am|pm)/i);
    let startMins = 7 * 60, endMins = 24 * 60 + 10; // fallback: 7am–12:10am
    if (hoursMatch) {
      startMins = parse12h(hoursMatch[1], hoursMatch[2], hoursMatch[3]);
      endMins   = parse12h(hoursMatch[4], hoursMatch[5], hoursMatch[6]);
      // Handle past-midnight end (e.g. 12:10am = 10 mins past midnight = 1450 mins from day start if > start)
      if (endMins < startMins) endMins += 24 * 60;
    }

    const now = new Date();
    const nowMins = now.getHours() * 60 + now.getMinutes();

    // Check if currently within operating hours
    const nowAdj = nowMins < startMins ? nowMins + 24 * 60 : nowMins;
    if (nowAdj > endMins) return ''; // outside operating hours — show nothing

    // Stop travel offset — how many minutes after origin departure this stop is reached
    const stopOffset = stopEntry._pbsStop?.StopOffsetMins ?? 0;

    // Phase buses evenly from the origin: find how far into the current interval cycle we are
    // Then subtract stop offset so we see when the bus *arrives here*, not when it left origin
    const elapsed = (nowAdj - startMins) % interval;
    // Walk back far enough to catch all buses already en route to this stop
    // A bus that left k intervals ago can still be within the -2 min window if:
    //   -elapsed - (k-1)*interval + stopOffset >= -2
    const upcoming = [];
    let originDiff = -elapsed;
    while ((originDiff - interval) + stopOffset >= -2) originDiff -= interval;
    while (upcoming.length < 3) {
      const diffMins = originDiff + stopOffset;
      if (diffMins > 45) break;
      if (diffMins >= -2) {
        const arrMins = (nowMins + diffMins + 24 * 60) % (24 * 60);
        const hhmm = `${String(Math.floor(arrMins / 60)).padStart(2,'0')}:${String(arrMins % 60).padStart(2,'0')}`;
        upcoming.push({ diff: diffMins, t: hhmm });
      }
      originDiff += interval;
    }

    if (!upcoming.length) return '';

    const svcNo = stopEntry.ServiceNo;
    const destDesc = (() => {
      if (!pbsKey) return '';
      const dirKey = String(stopEntry.Direction || 1);
      return PRIVATE_SERVICES[pbsKey]?.Directions?.[dirKey]?.DestinationDesc || '';
    })();

    const cells = [0, 1, 2].map(i =>
      upcoming[i]
        ? _privateTimeCell(upcoming[i].diff, upcoming[i].t)
        : '<div class="rs-time-cell"><span class="rs-time-next">—</span></div>'
    ).join('');

    const destLabel = destDesc
      ? `<div class="rs-dest-label">${destDesc}</div>`
      : '';

    return `<div class="rs-arrival-row">
      <div class="rs-svc-col ${opClass(stopEntry.Operator, true)}" onclick="goToService('${svcNo}', '${code}')">${formatSvcNo(svcNo)}${destLabel}</div>
      ${cells}
    </div>`;
  }
  const pbsStop = stopEntry._pbsStop;
  const timings = pbsStop.Timings; // { "07:00": "07:03", "07:30": "07:33", ... }
  if (!timings || !Object.keys(timings).length) return '';

  // Compute upcoming scheduled arrivals (next 3) relative to now
  const now = new Date();
  const todayMins = now.getHours() * 60 + now.getMinutes();

  function hhmmmToMins(hhmm) {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  }
  function minsUntil(hhmm) {
    return hhmmmToMins(hhmm) - todayMins;
  }

  // Get all scheduled arrival times for this stop, sorted
  const upcoming = Object.values(timings)
    .map(t => ({ t, diff: minsUntil(t) }))
    .filter(x => x.diff > -2 && x.diff <= 45) // match LTA convention: -2 min to 45 min window
    .sort((a, b) => a.diff - b.diff)
    .slice(0, 3);

  if (!upcoming.length) return '';

  const svcNo = stopEntry.ServiceNo;
  const destDesc = (() => {
    // Find destination description from PRIVATE_SERVICES
    const pbsKey = Object.keys(PRIVATE_SERVICES).find(k =>
      PRIVATE_SERVICES[k].ServiceNo === svcNo ||
      PRIVATE_SERVICES[k].ServiceNo.toUpperCase().replace(/\s+/g,'') === svcNo.toUpperCase().replace(/\s+/g,'')
    );
    if (!pbsKey) return '';
    const pbsSvc = PRIVATE_SERVICES[pbsKey];
    const dirKey = String(stopEntry.Direction || 1);
    return pbsSvc.Directions?.[dirKey]?.DestinationDesc || '';
  })();

  // Pad to 3 cells
  const cells = [0, 1, 2].map(i =>
    upcoming[i]
      ? _privateTimeCell(upcoming[i].diff, upcoming[i].t)
      : '<div class="rs-time-cell"><span class="rs-time-next">—</span></div>'
  ).join('');

  const destLabel = destDesc
    ? `<div class="rs-dest-label">${destDesc}</div>`
    : '';

  return `<div class="rs-arrival-row">
    <div class="rs-svc-col ${opClass(stopEntry.Operator, true)}" onclick="goToService('${svcNo}', '${code}')">${formatSvcNo(svcNo)}${destLabel}</div>
    ${cells}
  </div>`;
}

async function loadArrivalsInRoute(code, stopSeq) {
  // Find all arrival containers for this stop code
  const containers = document.querySelectorAll(`[id^="ra-${code}-"]`);
  containers.forEach(c => c.innerHTML = '<div class="rs-arrivals-placeholder">Loading…</div>');
  if (isNtuCode(code)) { // NTU-only stop: no LTA data to fetch
    const h = await ntuRowsHtml(code);
    containers.forEach(c => c.innerHTML = h || '<div class="rs-arrivals-placeholder">No live data</div>');
    return;
  }
  if (isNusCode(code)) { // NUS-only stop: no LTA data to fetch
    const h = await nusRowsHtml(code);
    containers.forEach(c => c.innerHTML = h || '<div class="rs-arrivals-placeholder">No live data</div>');
    return;
  }
  // Stop shared with NTU (real LTA code): fetch NTU ETAs in parallel and append below LTA/PBS rows
  const ntuP = hasNtu(code) ? ntuRowsHtml(code) : Promise.resolve('');
  const nusP = hasNus(code) ? nusRowsHtml(code) : Promise.resolve(''); // NUS stops that are also public stops use the real LTA code, so their stop page shows both

  // Check if this stop belongs to a PBS route — if so, build static rows immediately
  const pbsHtml = buildPBSArrivalRows(code, stopSeq);

  // If no real bus stop code, skip LTA fetch — only PBS static data available
  const isNullCode = !code || code.startsWith('pbs-seq-');
  if (isNullCode) {
    containers.forEach(c => c.innerHTML = pbsHtml || '<div class="rs-arrivals-placeholder">No live data</div>');
    return;
  }

  try {
    const data = await fetchLTA(code);
    const svcs = data.Services || [];
    svcs.sort((a,b) => parseInt(a.ServiceNo)-parseInt(b.ServiceNo)||a.ServiceNo.localeCompare(b.ServiceNo));
    const loadColors = {SEA:'var(--green)',SDA:'#FF8C00',LSD:'#FF3333'};

    function fmtMin(m) { return m <= 0 ? 'Arr' : m + ' min'; }
    function timeCell(m, nb, loopLabel) {
      if (m === null || !nb?.EstimatedArrival) return '<div class="rs-time-cell"><span class="rs-time-next">—</span></div>';
      const lc = loadColors[nb.Load] || 'var(--muted)';
      const icon = busTypeIcon(nb.Type, true, lc);
      const loopTag = loopLabel ? `<div class="rs-loop-label">↻ ${loopLabel}</div>` : '';
      return `<div class="rs-time-cell">
        <span class="rs-time-main${m<=1?' arriving':''}">${fmtMin(m)}</span>
        <div class="rs-time-meta">${icon}</div>
        ${loopTag}
      </div>`;
    }

    // Collect all private service numbers already rendered, to avoid duplicates in live rows
    const renderedPrivateSvcNos = new Set(
      pbsHtml && code && !code.startsWith('pbs-seq-')
        ? (PRIVATE_STOP_INDEX[code] || []).map(s => s.ServiceNo)
        : []
    );

    let liveHtml = '';
    svcs.forEach(s => {
      // Skip if this service is already rendered via private static rows
      if (renderedPrivateSvcNos.has(s.ServiceNo)) return;
      const nb = s.NextBus, nb2 = s.NextBus2, nb3 = s.NextBus3;
      if (!nb?.EstimatedArrival) return;
      const m1 = minsFrom(nb.EstimatedArrival);
      const m2 = nb2?.EstimatedArrival ? minsFrom(nb2.EstimatedArrival) : null;
      const m3 = nb3?.EstimatedArrival ? minsFrom(nb3.EstimatedArrival) : null;
      const op = (s.Operator||'').toUpperCase();
      const info1 = ALL_SERVICES?.[normalizeServiceNo(s.ServiceNo.replace(/^0+/,'').toUpperCase()) + '-1'] || null;
      const info2 = ALL_SERVICES?.[normalizeServiceNo(s.ServiceNo.replace(/^0+/,'').toUpperCase()) + '-2'] || null;
      const opCls = opClass(op, !!(info1?._isPrivate||info2?._isPrivate));
      const liveDestCode = nb.DestinationCode;
      let destName = stopName(liveDestCode);
      if (!destName && (info1 || info2)) {
        if (info2 && info2.OriginCode && info2.OriginCode === liveDestCode) {
          destName = stopName(info2.DestinationCode);
        } else if (info1 && info1.OriginCode && info1.OriginCode === liveDestCode) {
          destName = stopName(info1.DestinationCode);
        } else {
          destName = stopName(info1?.DestinationCode) || stopName(info2?.DestinationCode);
        }
      }
      const destLabel = destName ? `<div class="rs-dest-label">${destName}</div>` : '';

      const svcNorm = normalizeServiceNo(s.ServiceNo.replace(/^0+/, '').toUpperCase());
      const isDoubleLoop = svcNorm in DUAL_LOOP_SVCS;
      const isOverlappedStop = (() => {
        if (!routeData) return false;
        const dir = routeData.directions?.[routeData.currentDir];
        if (!dir || !code) return false;
        const target = padCode(code);
        let seen = 0;
        for (const st of dir.stops || []) {
          if (!st?.BusStopCode) continue;
          if (padCode(st.BusStopCode) === target) seen++;
          if (seen > 1) return true;
        }
        return false;
      })();
      function getLoopLabel(busNb) {
        if (!isDoubleLoop || !isOverlappedStop || !busNb) return null;
        return dualLoopVisitLabel(s.ServiceNo, String(busNb.VisitNumber || '1'));
      }
      liveHtml += `<div class="rs-arrival-row">
        <div class="rs-svc-col ${opCls}" onclick="goToService('${s.ServiceNo}', '${code}')">${formatSvcNo(s.ServiceNo)}${destLabel}</div>
        ${timeCell(m1, nb, getLoopLabel(nb))}
        ${timeCell(m2, nb2, getLoopLabel(nb2))}
        ${timeCell(m3, nb3, getLoopLabel(nb3))}
      </div>`;
    });

    const combined = pbsHtml + liveHtml + await ntuP + await nusP;
    containers.forEach(c => c.innerHTML = combined || '<div class="rs-arrivals-placeholder">No live data</div>');
  } catch(e) {
    // If LTA fetch fails but we have PBS static data, still show it
    const extra = pbsHtml + await ntuP + await nusP;
    if (extra) {
      containers.forEach(c => c.innerHTML = extra);
    } else {
      containers.forEach(c => c.innerHTML = `<div class="rs-arrivals-placeholder" style="color:#FF9999"><i class="fa-solid fa-triangle-exclamation"></i> ${e.message}</div>`);
    }
  }
}

// ── SEAT REC ──
// Which side is shaded on the next bus. Its heading is taken from the bus behind it on the same service:
// travel runs from the bus behind towards the one ahead. Without two usable positions the heading is unknown.
function seatRec(busLat, busLng, behindLat, behindLng) {
  if (SUN_ALT < 5) return { side: 'any', bear: null, intensity: 'none' };
  const [lat, lng, lat0, lng0] = [busLat, busLng, behindLat, behindLng].map(parseFloat);
  if (!lat || !lng || !lat0 || !lng0 || distMetres(lat0, lng0, lat, lng) < 50) return { side: 'any', bear: null, intensity: 'unknown' };
  const bear = bearingBetween(lat0, lng0, lat, lng);
  const rel=(SUN_AZ-bear+360)%360;
  const goodSide=rel<180?'left':'right', sunSide=rel<180?'right':'left';
  const perp=Math.abs(Math.sin(rel*Math.PI/180));
  const altF=Math.sin(Math.abs(SUN_ALT)*Math.PI/180);
  const score=perp*altF;
  const intensity=score>.65?'high':score>.3?'medium':'low';
  return {side:goodSide,sunSide,bear,intensity,rel,score};
}

// ── BUS DIAGRAM ──
function buildPanel(rec, isDD) {
  const rows = isDD ? 7 : 4;
  let seats = '';
  for(let r=0;r<rows;r++) {
    const lc=(rec.side==='left'||rec.side==='any')?'rec':(rec.intensity==='high'?'very-hot':'hot');
    const rc=(rec.side==='right'||rec.side==='any')?'rec':(rec.intensity==='high'?'very-hot':'hot');
    seats += `<div class="seat-row-d">
      <div class="seat-pair"><div class="s ${lc}"></div><div class="s ${lc}"></div></div>
      <div class="bus-aisle"></div>
      <div class="seat-pair"><div class="s ${rc}"></div><div class="s ${rc}"></div></div>
    </div>`;
  }
  const busDir = rec.bear === null ? '–' : card(rec.bear), sunDir = card(SUN_AZ);
  let bannerClass='good', emoji='', msg='';
  if(rec.side==='any') {
    bannerClass='any'; emoji='<i class="fa-solid fa-glasses"></i>';
    msg = rec.intensity === 'unknown'
      ? `Can't tell which way this bus is heading yet, so there's no seat advice for it.`
      : `Sun is low on the horizon — <span class="rec-strong">any seat is comfortable</span> right now.`;
  } else {
    emoji=rec.side==='left'?'<i class="fa-solid fa-arrow-left"></i>':'<i class="fa-solid fa-arrow-right"></i>';
    const oppSide = rec.side === 'left' ? 'right' : 'left';
    const howMuch = rec.intensity==='high' ? 'directly' : 'partially';
    msg=`Sit on the <span class="rec-strong">${rec.side} side</span> — the sun is ${howMuch} shining through the <span class="rec-dir">${oppSide} windows</span> right now.`;
    bannerClass=rec.intensity==='high'?'hot':'good';
  }
  return `
    <div class="panel-title"><i class="fa-solid fa-sun"></i> Sun-Smart Seating</div>
    <div class="diagram-wrap">
      <div class="bus-map"><div class="bus-shell">
        <div class="bus-windshield">
          <div class="ws-light"></div>
          <div style="font-size:9px;color:var(--muted);letter-spacing:1px">▲ ${busDir}</div>
          <div class="ws-light"></div>
        </div>
        ${seats}
      </div></div>
      <div class="diagram-legend">
        <div class="leg-row"><div class="leg-swatch" style="background:var(--green)"></div>Shaded side</div>
        <div class="leg-row"><div class="leg-swatch" style="background:#FF222730;border:1px solid #FF222270"></div>Sunny side</div>
        <div style="margin-top:10px;font-size:11px;color:var(--muted);line-height:1.8">
          <i class="fa-solid fa-bus"></i> Bus going<br><strong style="color:var(--white)">${busDir}</strong><br><br>
          <i class="fa-solid fa-sun"></i> Sun is in the<br><strong style="color:var(--yellow)">${sunDir}</strong><br>
          <span style="color:var(--muted)">${SUN_ALT.toFixed(0)}° above horizon</span>
        </div>
      </div>
    </div>
    <div class="rec-banner ${bannerClass}">
      <div class="rec-emoji">${emoji}</div>
      <div>${msg}</div>
    </div>`;
}
