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
  if (sub) sub.textContent = 'Getting Your Location…';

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
    
    toast('<i class="fa-solid fa-circle-xmark"></i> ' + escapeHtml(e.message));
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
  if (sub) sub.textContent = `${stops.length.toLocaleString()} Stops Searched`;

  renderNearby(top10);
}

function renderNearby(stops) {
  document.getElementById('quickChips').style.display = 'none';
  document.getElementById('nearbySection').style.display = 'block';
  document.getElementById('nearbySubtitle').textContent =
    'The 10 Closest to You';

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
          <div class="nearby-stop-code">${s.BusStopCode} <span>${escapeHtml(s.RoadName)}</span></div>
        </div>
        <div class="nearby-dist">
          <div class="nearby-dist-m">${distLabel}</div>
          <div class="nearby-walk">${walkMins} min Walk</div>
        </div>
        <button class="fav-btn" data-key="stop_${s.BusStopCode}" onclick="event.stopPropagation();addStopFav('${s.BusStopCode}',${jsArg(s.Description)},${jsArg(s.RoadName)})" style="font-size:18px;flex-shrink:0;color:${(window._favs||{})['stop_'+s.BusStopCode]?'var(--yellow)':'var(--muted)'}">${(window._favs||{})['stop_'+s.BusStopCode]?'<i class="fa-solid fa-star"></i>':'<i class="fa-regular fa-star"></i>'}</button>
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

// ── INTERCHANGES AND TERMINALS ──
// Taken from LTA's stop list, so one that opens or closes appears or goes by itself.
// Left out: other stops named after one, terminals in Johor Bahru, and ones that are not for buses.
const NOT_BUS_TERMINALS = new Set(['28239', '64541', '46008', '46239', '47711', '23409', '95049']);
// Bus terminals whose stop has another kind of name
const OTHER_TERMINALS = { '02099': 'Marina Centre', '14519': 'Resorts World Sentosa', '21009': 'Tuas Port', '95129': 'Changi Airport T2' };
const FULL_WORDS = { Bt: 'Bukit', Ctrl: 'Central', Pk: 'Park', Nth: 'North', Upp: 'Upper', Lor: 'Lorong', Pl: 'Place', Stn: 'Station', Temp: 'Temporary' };

function busInterchanges(stops) {
  const list = { Int: [], Ter: [] };
  for (const s of stops) {
    const [, name, kind] = s.Description?.match(/^(?!Bef |Aft |Opp )(.+) (Int|Ter)$/) || [];
    if (!kind || s._isPrivate || NOT_BUS_TERMINALS.has(s.BusStopCode) || / Ferry$/.test(name) || s.BusStopCode in OTHER_TERMINALS) continue;
    list[kind].push({ code: s.BusStopCode, stop: s.Description, name: name.replace(/\w+/g, w => FULL_WORDS[w] || w).replace(/ St$/, ' Street') });
  }
  for (const [code, name] of Object.entries(OTHER_TERMINALS)) {
    const stop = stops.find(s => s.BusStopCode === code)?.Description || UNLISTED_STOPS[code];
    if (stop) list.Ter.push({ code, stop, name });
  }
  Object.values(list).forEach(l => l.sort((a, b) => a.name.localeCompare(b.name)));
  return { interchanges: list.Int, terminals: list.Ter };
}

// The first two digits of a stop's code say where it is, so a new interchange finds its own place
const AREAS = ['North', 'North-East', 'East', 'West', 'Central'];
function stopArea(code) {
  const d = +code.slice(0, 2);
  if (d >= 70 && d !== 80) return 'East';
  if (d >= 60 && d < 70) return 'North-East';
  if ((d >= 46 && d < 50) || (d >= 54 && d < 60)) return 'North';
  if (d >= 17 && d < 46) return 'West';
  return 'Central'; // 80 is Geylang and Kallang
}

// A button with a dot in the colour of each MRT or LRT line at the interchange
function interchangeButton({ code, stop, name, kind }) {
  const lines = stationsAt(stop);
  const dots = lines.map(l => { const c = mrtLineColor(l.mrt_line); return `<i style="background:${c === '#4A4A4A' ? 'var(--lrt)' : c}"></i>`; }).join('');
  const label = [`${name} ${kind === 'Int' ? 'Interchange' : 'Terminal'}`, ...lines.map(l => l.stn_code)].join(', ');
  return `<button class="int-card" onclick="quickLoad('${code}')" aria-label="${escapeHtml(label)}">${dots ? `<span class="int-dots">${dots}</span>` : ''}<span class="int-name">${escapeHtml(name)} <small>${kind}</small></span></button>`;
}

function renderInterchanges() {
  if (!ALL_STOPS) return;
  const { interchanges, terminals } = busInterchanges(ALL_STOPS);
  const all = [...interchanges.map(s => ({ ...s, kind: 'Int' })), ...terminals.map(s => ({ ...s, kind: 'Ter' }))].sort((a, b) => a.name.localeCompare(b.name));
  document.getElementById('interchange-list').innerHTML = AREAS.map(area =>
    `<h3>${area}</h3><div class="int-group">${all.filter(s => stopArea(s.code) === area).map(interchangeButton).join('')}</div>`).join('');
}

// ── BUS CARD ──
// One line per bus: a pill with where it comes from, its number and where it goes from this stop, then the next times. Tapping it opens the actions and seat advice.
// Used for public buses, private timetables and campus shuttles.
//   id       unique on the page        attrs   extra attributes for the card        dir   direction (1 or 2), if known
//   plate    { cls, style, text }      times   [{ mins, icon, tag }], mins as shown by arrivalText()
//   from, to origin and destination in the pill    note   small line next to the times      actions, details   HTML for the open panel
//   hint     HTML for a line below the times
function busCardHtml({ id, attrs = '', svc, stop, dir = null, plate, to = '', from = '', times = [], note = '', hint = '', actions = '', details = '' }) {
  return `
    <div class="bus-card" ${attrs}>
      <div class="card-top">
        <button class="bus-num-col ${plate.cls}" style="${plate.style || ''}" onclick="goToService('${svc}', '${stop}'${dir ? `, ${dir}` : ''})" title="See the Route" aria-label="${escapeHtml(`Bus ${plate.text}${pillAria(to)}`)}, see the route">${pillText(escapeHtml(plate.text), escapeHtml(from), escapeHtml(to))}</button>
        <button class="card-middle" onclick="togglePanel('${id}')" aria-expanded="false" aria-controls="sp${id}">
          <span class="bus-times">${times.length ? times.map(busTimeHtml).join('') : '<span class="bus-time first"><b>—</b></span>'}${note ? `<span class="bus-note">${note}</span>` : ''}</span>
          <i class="fa-solid fa-chevron-down card-chevron"></i>
        </button>
      </div>
      <div data-news-skip="${stop}|${svc}"></div>
      <div data-last-bus="${stop}|${svc}|${dir || ''}"></div>
      ${hint}
      <div class="sun-panel" id="sp${id}"><div class="sun-inner">
        <div class="action-bar">
          ${actionButton('fa-route', 'Route', `goToService('${svc}', '${stop}'${dir ? `, ${dir}` : ''})`)}
          ${actions}
          ${favActionButton('svc_' + favSvcId(svc), 'Save', `addSvcFavSmart('${svc}')`)}
        </div>
        ${details}
      </div></div>
    </div>`;
}
function pillText(number, from, to) {
  return `<span class="bus-num-from">${from}</span><span class="bus-num${number.length > 6 ? ' long' : ''}">${number}</span><span class="bus-num-to">${to}</span>`;
}
const pillAria = to => to ? ` to ${to.replace(/[↻→] /g, '').replace('\n', ' and ')}` : '';
// One time in a row of times. The first one is large.
function busTimeHtml(t, i) {
  return `<span class="bus-time${i ? '' : ' first'}"><b>${t.value}</b><small>${t.unit}</small>${t.icon || ''}${t.tag ? `<small>${escapeHtml(t.tag)}</small>` : ''}</span>`;
}
// The type of a bus from LTA's live times, in the colour of how full it is
const LOAD_COLOURS = { SEA: 'var(--green)', SDA: '#FF8C00', LSD: '#FF3333' };
const LOAD_TEXT = { SEA: 'Seats Available', SDA: 'Standing Available', LSD: 'Limited Standing' };
const TYPE_TEXT = { SD: 'Single Deck', DD: 'Double Deck', BD: 'Bendy' };
function busIcon(bus) { return bus.Type ? busTypeIcon(bus.Type, true, LOAD_COLOURS[bus.Load] || 'var(--muted)') : ''; }

// 0 → "Arr"; 4 → "4 min"
function arrivalText(mins) { return mins <= 0 ? { value: 'Arr', unit: '' } : { value: mins, unit: 'min' }; }

function actionButton(icon, label, onclick, attrs = '') {
  return `<button class="action-btn" onclick="event.stopPropagation();${onclick}" ${attrs}><i class="btn-icon ${icon.includes(' ') ? icon : 'fa-solid ' + icon}"></i><span>${label}</span></button>`;
}
// A star that updateFavButtons() keeps in step with the user's favourites
function favActionButton(key, label, onclick) {
  const on = !!(window._favs || {})[key];
  return `<button class="action-btn fav-btn" data-key="${key}" onclick="event.stopPropagation();${onclick}" style="color:${on ? 'var(--yellow)' : 'var(--muted)'}"><span class="btn-icon"><i class="${on ? 'fa-solid' : 'fa-regular'} fa-star"></i></span><span>${label}</span></button>`;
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
  const dow = sgNow().getDay(); // 0 = Sun, 6 = Sat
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

  const now = sgNow();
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

// Estimated arrivals for private services that publish how often they run instead of a timetable (Sentosa buses, RWS8).
// "07:00" → minutes after midnight; past midnight carries on counting, e.g. "24:10".
function clockMins(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }

const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// A public holiday, or a Saturday or Sunday next to a holiday on the Friday or Monday
function isHolidayOrLongWeekend(d) {
  const holiday = offset => PUBLIC_HOLIDAYS.has(isoDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset)));
  const dow = d.getDay();
  return holiday(0) || (dow === 6 && (holiday(-1) || holiday(2))) || (dow === 0 && (holiday(-2) || holiday(1)));
}

// Departure times from the first stop on one service day (a Date), in minutes after that day's midnight.
// Headways lists how often the bus runs in each part of the day; its last time is the last bus. LastBus holds dates
// (MM-DD) with a later last bus, such as Christmas Eve. HolidayHeadways replaces Headways on holidays. Without Headways, Frequency and OperatingHours are used.
function privateDepartures(privateSvc, dir, day) {
  const headways = (dir.HolidayHeadways && isHolidayOrLongWeekend(day)) ? dir.HolidayHeadways : dir.Headways;
  let bands = headways?.map(b => ({ from: clockMins(b.from), to: clockMins(b.to), every: b.every }));
  if (!bands) {
    const freq = (dir.Frequency || privateSvc.Frequency || '').match(/(\d+)(?:[-–](\d+))?/);
    const h = (dir.OperatingHours || privateSvc.OperatingHours || '').match(/(\d+)(?::(\d+))?\s*(am|pm)\s*[-–]\s*(\d+)(?::(\d+))?\s*(am|pm)/i);
    if (!freq || !h) return [];
    const from = parse12h(h[1], h[2], h[3]);
    let to = parse12h(h[4], h[5], h[6]);
    if (to < from) to += 1440;
    bands = [{ from, to, every: Math.round((+freq[1] + +(freq[2] || freq[1])) / 2) }];
  }
  const final = bands[bands.length - 1];
  const lastBus = dir.LastBus?.[isoDay(day).slice(5)];
  if (lastBus) final.to = clockMins(lastBus);
  const out = [];
  for (const { from, to, every } of bands) for (let t = from; t < to; t += every) out.push(t);
  out.push(final.to);
  return out;
}

// The next arrivals at one stop (up to 3, from 2 min ago to 45 min ahead) as [{ diff, hhmm }], or null. Used by both
// the stop page and the route page. Buses that left yesterday evening still count after midnight.
function synthesisePrivateArrivals(privateSvc, dir, stop = {}) {
  if (stop.AlightOnly) return null; // nobody can board at the end of a one-way shuttle
  const hours = dir.OperatingHours || privateSvc.OperatingHours || '';
  const now = sgNow();
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const upcoming = [];
  for (const back of [1, 0]) {
    if (back ? !/daily/i.test(hours) : !isServiceOperatingNow(hours, true)) continue;
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    for (const departure of privateDepartures(privateSvc, dir, d)) {
      const arrival = departure + (stop.StopOffsetMins ?? 0);
      const diff = arrival - back * 1440 - nowMins;
      if (diff < -2 || diff > 45 || (stop.NotAfter && arrival > clockMins(stop.NotAfter))) continue;
      const t = arrival % 1440;
      upcoming.push({ diff, hhmm: `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` });
    }
  }
  return upcoming.length ? upcoming.slice(0, 3) : null;
}

// Where a private bus comes from and is going at one of its stops, for its pill: { from, to }. A loop is on its way to
// the stop where it turns round, and from there on its way back, as public loops are (getLoopDestLabel).
function privatePlaces(privateSvc, dir, stopCode) {
  const from = dir.OriginDesc || '', back = headTo(dir.DestinationDesc);
  if (!dir.OriginCode || dir.OriginCode !== dir.DestinationCode) return { from, to: back };
  const loopDesc = privateSvc.LoopDesc || dir.LoopDesc || '';
  const turn = dir.Stops.findIndex(s => s.Description === loopDesc);
  const at = dir.Stops.findIndex(s => String(s.BusStopCode) === String(stopCode));
  return turn >= 0 && at >= turn ? { from: loopDesc, to: back } : { from, to: turnTo(loopDesc) };
}

function buildPrivateStopCard(privateSvc, dir, arrivals, stopCode, cardIndex) {
  const svcNo = privateSvc.ServiceNo;
  const opCls = opClass(privateSvc.Operator, false);
  return busCardHtml({
    id: 'p' + cardIndex, svc: svcNo, stop: stopCode, plate: { cls: opCls, text: formatSvcNo(svcNo) },
    ...privatePlaces(privateSvc, dir, stopCode), note: 'Estimated from Schedule', times: arrivals.map(a => arrivalText(a.diff)),
  });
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
  el.textContent = ageText(_arrivalsAt);
}

function ageText(at) {
  const s = Math.round((Date.now() - at) / 1000);
  return s < 10 ? 'Updated Just Now' : s < 90 ? `Updated ${s - s % 5}s Ago` : `Updated ${Math.round(s / 60)} min Ago`;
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
    const open = {}, campus = {}, newsOpen = !!box.querySelector('.news-group[open]'),
      idleOpen = box.querySelector('#not-running details')?.open;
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
      if (was?.sun) togglePanel(card.querySelector('.sun-panel').id.slice(2));
      if (was?.timing) {
        const timing = card.querySelector('.stop-timing-panel');
        timing.style.display = 'block';
        timing.querySelector('.stop-timing-inner').innerHTML = new DOMParser().parseFromString(was.timing, 'text/html').querySelector('.stop-timing-inner').innerHTML;
      }
    });
    if (newsOpen) box.querySelector('.news-group')?.setAttribute('open', '');
    const idle = box.querySelector('#not-running details');
    if (idle && idleOpen !== undefined) idle.open = idleOpen;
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

// Where a bus at a stop comes from and is going, for its pill: { from, to, dir }. `nb` is the bus from LTA's live times,
// or {} when there is none. Loop services get the place where they turn round (getLoopDestLabel).
function busPlaces(serviceNo, code, nb = {}) {
  const svcNormKey = normalizeServiceNo(serviceNo.replace(/^0+/, '').toUpperCase());
  const isDualLoopSvc = svcNormKey in DUAL_LOOP_SVCS;
  const isLoopSvc  = !isDualLoopSvc && !!loopInfo(svcNormKey);
  let originName, destName, dir = null;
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
    let svcInfo;
    if (svcD1 && svcD2) {
      dir = serviceDirection(serviceNo, code, nb);
      svcInfo = dir === 1 ? svcD1 : svcD2;
    } else if (svcD1 && svcD1.OriginCode === svcD1.DestinationCode) {
      // Starts and ends at the same place, and LTA names no turnaround — just show terminal on both
      originName = stopName(svcD1.OriginCode);
      destName   = stopName(svcD1.DestinationCode);
    } else {
      svcInfo = svcD1 || svcD2;
    }
    if (svcInfo) {
      originName = stopName(svcInfo.OriginCode);
      // Some buses run on past the last stop in LTA's timetable, so never name the stop the user is at
      const runsOn = nb.DestinationCode in UNLISTED_STOPS || (svcInfo.DestinationCode === code && nb.DestinationCode !== code);
      destName   = (runsOn && stopName(nb.DestinationCode)) || stopName(svcInfo.DestinationCode);
    } else if (!originName) {
      originName = stopName(nb.OriginCode);
      destName   = stopName(nb.DestinationCode);
    }
  }
  return { from: originName || '', to: headTo(destName), dir };
}

const serviceCount = n => `${n} ${n === 1 ? 'Service' : 'Services'}`;

function render(code, data) {
  _arrivalsAt = Date.now();
  document.getElementById('results-stop').classList.remove('refreshed');
  window._lastRenderCode = code;
  const svcs = (data.Services || []).filter(s => s.NextBus?.EstimatedArrival);
  const stopInfo = stopByCode(code);
  const name = stopName(code) || 'Bus Stop ' + code;
  const road = stopInfo?.RoadName || '';

  if (!svcs.length && !hasNtu(code) && !hasNus(code) && !stopName(code)) {
    document.getElementById('results-stop').innerHTML =
      `<div class="error-card">LTA has no arrival times for stop ${code} right now.</div>`;
    return;
  }

  svcs.sort((a,b) => parseInt(a.ServiceNo) - parseInt(b.ServiceNo) || a.ServiceNo.localeCompare(b.ServiceNo));

  let html = `
    <div class="stop-hero">
      <div style="min-width:0;flex:1">
        <div style="display:flex;align-items:center;gap:8px">
          <div class="stop-title" id="stop-title-${code}" style="flex:1;min-width:0">${stopLabel(name, true)}</div>
          <button class="icon-btn" title="Share a Link to This Stop" aria-label="Share a Link to This Stop" onclick="shareView()"><i class="fa-solid fa-share-nodes"></i></button>
          <button class="icon-btn" title="Show on Map" aria-label="Show on Map" onclick="viewStopOnMap('${code}')"><i class="fa-solid fa-location-dot"></i></button>
          <button class="icon-btn fav-btn" data-key="stop_${code}" title="Save This Stop" aria-label="Save This Stop" onclick="addStopFav('${code}',${jsArg(name)},${jsArg(road)})" style="color:${(window._favs||{})['stop_'+code]?'var(--yellow)':'var(--muted)'}">${(window._favs||{})['stop_'+code]?'<i class="fa-solid fa-star"></i>':'<i class="fa-regular fa-star"></i>'}</button>
        </div>
        <div class="stop-road-block">${/^\d{5}$/.test(code) ? code : ''}${road ? `<span>${escapeHtml(road)}</span>` : ''}</div>
        ${(() => { const si = stopByCode(code); const lat = parseFloat(si?.Latitude), lng = parseFloat(si?.Longitude); const fc = getRainForCoords(lat, lng); return rainBadgeHtml(fc); })()}
      </div>
    </div>
    <div class="news-slot" data-news-stop="${code}"></div>
    <div class="refresh-row">
      <div class="results-label">${serviceCount(svcs.length)}</div>
      <div class="refresh-group"><span id="arrivals-age">Updated Just Now</span>
      <button class="refresh-btn" onclick="refreshArrivals(this)">↻ Refresh</button></div>
    </div>`;

  svcs.forEach((s,i) => {
    const nb=s.NextBus, nb2=s.NextBus2, nb3=s.NextBus3;
    const m1=minsFrom(nb.EstimatedArrival);
    const m2=nb2.EstimatedArrival ? minsFrom(nb2.EstimatedArrival) : null;
    const m3=nb3.EstimatedArrival ? minsFrom(nb3.EstimatedArrival) : null;
    const _isDualForPill = normalizeServiceNo((s?.ServiceNo||'').replace(/^0+/,'').toUpperCase()) in DUAL_LOOP_SVCS;
    const times = [[m1,nb],[m2,nb2],[m3,nb3]].filter(([m]) => m !== null).map(([m, bus]) => ({
      ...arrivalText(m), icon: busIcon(bus),
      tag: _isDualForPill ? dualLoopVisitLabel(s.ServiceNo, bus.VisitNumber) : '',
    }));
    const op = (s.Operator||'').toUpperCase();
    const svcKey1 = normalizeServiceNo(s.ServiceNo.replace(/^0+/,'').toUpperCase()) + '-1';
    const svcKey2 = normalizeServiceNo(s.ServiceNo.replace(/^0+/,'').toUpperCase()) + '-2';
    const info1 = ALL_SERVICES?.[svcKey1] || null;
    const info2 = ALL_SERVICES?.[svcKey2] || null;
    const opCls = opClass(op, !!(info1?._isPrivate||info2?._isPrivate));
    const { from, to, dir } = busPlaces(s.ServiceNo, code, nb);
    html += busCardHtml({
      id: i, attrs: `data-stop-code="${code}" data-svc="${s.ServiceNo}"`, svc: s.ServiceNo, stop: code, dir,
      plate: { cls: opCls, text: formatSvcNo(s.ServiceNo) }, to, from, times,
      hint: m2 === null ? '' : seatsHintHtml([{ mins: m1, bus: nb }, { mins: m2, bus: nb2 }]),
      actions: actionButton('fa-regular fa-bell', 'Alert Me', `openAlertChoice('${code}','${s.ServiceNo}')`)
        + actionButton('fa-thumbtack', 'My Buses', `openPinChoice('${code}','${s.ServiceNo}')`, `data-pin="${code}|${s.ServiceNo}"`)
        + actionButton('fa-regular fa-clock', 'First / Last', `toggleStopTiming(${i},'${s.ServiceNo}','${code}',${dir})`),
      details: `<div class="stop-timing-panel" id="stp${i}" style="display:none"><div class="stop-timing-inner" id="sti${i}"></div></div>
        <div data-seat="${escapeHtml(JSON.stringify({ svc: s.ServiceNo, stop: code, dir, visit: +nb.VisitNumber || 1, dd: nb.Type === 'DD',
          gps: [nb.Latitude, nb.Longitude, nb2?.Latitude, nb2?.Longitude] }))}"></div>`,
    });
  });

  const privateAtStop = getPrivateServicesForStop(code);
  let privateHtml = '';
  let privateCount = 0;
  privateAtStop.forEach(({ privateSvc, dir, stop: matchedStop }) => {
    const arrivals = synthesisePrivateArrivals(privateSvc, dir, matchedStop);
    if (!arrivals) return;
    privateHtml += buildPrivateStopCard(privateSvc, dir, arrivals, code, svcs.length + privateCount);
    privateCount++;
  });
  if (privateCount) {
    html = html.replace(`>${serviceCount(svcs.length)}<`, `>${serviceCount(svcs.length + privateCount)}<`);
    html += privateHtml;
  }
  if (!svcs.length && !privateCount && !hasNtu(code) && !hasNus(code)) html = html.replace(`>${serviceCount(0)}<`, '>No Buses Now<') + '<p class="empty-note">No buses are on their way to this stop right now.</p>';

  document.getElementById('results-stop').innerHTML = html;
  updatePinButtons();
  renderNtuStopCards(code, svcs.length);
  renderNusStopCards(code, svcs.length);
  if (/^\d{5}$/.test(code)) {
    document.getElementById('results-stop').insertAdjacentHTML('beforeend',
      `<div id="not-running" data-stop="${code}" data-live="${svcs.map(s => s.ServiceNo).join(',')}"></div>`);
  }
  loadStopTimes(code);
  fillNewsSlots();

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
        btn.title = `Train Disruption on ${alerts.map(a => a.Line).join(', ')}`;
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

async function goToService(svc, stopCode, dir = null) {
  switchTab('service');
  document.getElementById('serviceInput').value = svc;
  if (!await doServiceSearch()) return;

  if (stopCode && routeData) {
    const paddedCode = String(stopCode).padStart(5, '0');
    const normalize = c => String(c).padStart(5, '0');

    // The direction the bus is going. If that is not known, one where this is not the last stop: buses listed at an
    // interchange are setting off from it.
    const calls = stops => stops.some(s => normalize(s.BusStopCode) === paddedCode);
    const find = test => routeData.directions.findIndex(test);
    let dirIdx = dir ? find(d => String(d.dir) === String(dir) && calls(d.stops)) : -1;
    if (dirIdx === -1) dirIdx = find(d => calls(d.stops.slice(0, -1)));
    if (dirIdx === -1) dirIdx = find(d => calls(d.stops));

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
          const headerHeight = stickyHeader && getComputedStyle(stickyHeader).position === 'sticky' ? stickyHeader.offsetHeight : 0;
          const stopTop = stopEl.getBoundingClientRect().top + window.scrollY;
          window.scrollTo({ top: stopTop - headerHeight - 8, behavior: 'smooth' });
        }, 400);
      }
    }
  }
}

function togglePanel(id) {
  const panel = document.getElementById('sp' + id);
  const open = panel.classList.toggle('open');
  panel.closest('.bus-card')?.querySelector('.card-middle')?.setAttribute('aria-expanded', open);
  const seat = panel.querySelector('[data-seat]');
  if (open && seat) showSeatAdvice(seat);
}

async function toggleStopTiming(i, svcNo, stopCode, dir = null) {
  const panel = document.getElementById(`stp${i}`);
  const inner = document.getElementById(`sti${i}`);
  if (!panel || !inner) return;
  if (panel.style.display === 'block') { panel.style.display = 'none'; return; }
  panel.style.display = 'block';

  const fmtTime = t => (t && t !== '-') ? t.slice(0,2)+':'+t.slice(2) : null;
  try {
    inner.innerHTML = '<div class="rs-arrivals-placeholder">Loading Route Data…</div>';
    const stopData = routeStopFor(await fetchBusRoute(svcNo), stopCode, dir);
    if (!stopData) { inner.innerHTML = '<div class="rs-arrivals-placeholder">No first/last bus timing data for this stop</div>'; return; }

    const wd1 = fmtTime(stopData.WD_FirstBus), wd2 = fmtTime(stopData.WD_LastBus);
    const sa1 = fmtTime(stopData.SAT_FirstBus), sa2 = fmtTime(stopData.SAT_LastBus);
    const su1 = fmtTime(stopData.SUN_FirstBus), su2 = fmtTime(stopData.SUN_LastBus);

    if (!wd1 && !sa1 && !su1) { inner.innerHTML = '<div class="rs-arrivals-placeholder">No Timing Data</div>'; return; }

    inner.innerHTML = `
      <div class="rs-timing-grid">
        <div class="rs-timing-head"></div><div class="rs-timing-head">First</div><div class="rs-timing-head">Last</div>
        ${wd1 ? `<div class="rs-timing-day">Weekday</div><div class="rs-timing-val">${wd1}</div><div class="rs-timing-val">${wd2||'—'}</div>` : ''}
        ${sa1 ? `<div class="rs-timing-day">Saturday</div><div class="rs-timing-val">${sa1}</div><div class="rs-timing-val">${sa2||'—'}</div>` : ''}
        ${su1 ? `<div class="rs-timing-day">Sunday</div><div class="rs-timing-val">${su1}</div><div class="rs-timing-val">${su2||'—'}</div>` : ''}
      </div>`;
  } catch(e) {
    inner.innerHTML = `<div class="rs-arrivals-placeholder" style="color:#FF9999"><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(e.message)}</div>`;
  }
}

// ── ROUTE STOP EXPAND ──
function toggleRouteTiming(id, btn) {
  const panel = document.getElementById(id);
  if (!panel) return;
  const isOpen = panel.style.display === 'block';
  panel.style.display = isOpen ? 'none' : 'block';
  btn.setAttribute('aria-expanded', !isOpen);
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
    <div class="rs-time-meta"><span style="font-size:9px;color:var(--muted);font-family:'Encode Sans Semi Condensed',sans-serif;white-space:nowrap">${hhmm} Scheduled</span></div>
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

  if (isFreqBased) {
    const upcoming = dirMeta && synthesisePrivateArrivals(pbsSvcMeta, dirMeta, stopEntry._pbsStop || stopEntry);
    if (!upcoming) return '';

    const svcNo = stopEntry.ServiceNo;
    const to = privatePlaces(pbsSvcMeta, dirMeta, code).to || headTo(dirMeta.DestinationDesc);

    const cells = [0, 1, 2].map(i =>
      upcoming[i]
        ? _privateTimeCell(upcoming[i].diff, upcoming[i].hhmm)
        : '<div class="rs-time-cell"><span class="rs-time-next">—</span></div>'
    ).join('');

    const destLabel = to
      ? `<div class="rs-dest-label">${escapeHtml(to)}</div>`
      : '';

    return `<div class="rs-arrival-row">
      <div class="rs-svc-col ${opClass(stopEntry.Operator, true)}" onclick="goToService('${svcNo}', '${code}')">${formatSvcNo(svcNo)}${destLabel}</div>
      ${cells}
    </div>`;
  }
  // Timetabled services: only the day matters here, the times below take care of the rest
  if (!isServiceOperatingNow(dirMeta?.OperatingHours || pbsSvcMeta?.OperatingHours || '', true)) return '';
  const pbsStop = stopEntry._pbsStop;
  const timings = pbsStop.Timings; // { "07:00": "07:03", "07:30": "07:33", ... }
  if (!timings || !Object.keys(timings).length) return '';

  // Compute upcoming scheduled arrivals (next 3) relative to now
  const now = sgNow();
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
    ? `<div class="rs-dest-label">${headTo(destDesc)}</div>`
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
    containers.forEach(c => c.innerHTML = h || '<div class="rs-arrivals-placeholder">No Live Data</div>');
    return;
  }
  if (isNusCode(code)) { // NUS-only stop: no LTA data to fetch
    const h = await nusRowsHtml(code);
    containers.forEach(c => c.innerHTML = h || '<div class="rs-arrivals-placeholder">No Live Data</div>');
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
    containers.forEach(c => c.innerHTML = pbsHtml || '<div class="rs-arrivals-placeholder">No Live Data</div>');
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
      const destLabel = `<div class="rs-dest-label" data-pill="${s.ServiceNo}|${code}">${escapeHtml(busPlaces(s.ServiceNo, code, nb).to)}</div>`; // as on the stop's own page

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
    containers.forEach(c => c.innerHTML = combined || '<div class="rs-arrivals-placeholder">No Live Data</div>');
  } catch(e) {
    // If LTA fetch fails but we have PBS static data, still show it
    const extra = pbsHtml + await ntuP + await nusP;
    if (extra) {
      containers.forEach(c => c.innerHTML = extra);
    } else {
      containers.forEach(c => c.innerHTML = `<div class="rs-arrivals-placeholder" style="color:#FF9999"><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(e.message)}</div>`);
    }
  }
}

// ── SEAT REC ──
const SEAT_STOPS_AHEAD = 10; // how much of the ride the advice on a stop page is for

// The stops a bus calls at from here on: [this stop, next stop, …]. A stop that a loop visits twice is told apart by
// LTA's visit number.
function stopsAhead(rows, stop, dir, visit = 1) {
  const here = routeStopFor(rows, stop, dir);
  if (!here) return [];
  const line = rows.filter(r => r.Direction === here.Direction).sort((a, b) => a.StopSequence - b.StopSequence);
  const calls = line.slice(0, -1).filter(r => r.BusStopCode === stop);
  const from = line.indexOf(calls[visit - 1] || calls[0] || here);
  return line.slice(from, from + SEAT_STOPS_AHEAD + 1);
}

// Which side is shaded over the next stops, as { side, sunSide, bear, intensity }, or null if they are not known.
// It needs no position, so it also works for buses still waiting at an interchange.
function seatRecAhead(stops) {
  const ride = computeRouteSeating(stops, Object.fromEntries(stops.map(s => [padCode(s.BusStopCode), stopByCode(s.BusStopCode)])));
  if (!ride) return null;
  const { recSide, sunSide, leftPct, rightPct, avoidPct, segResults } = ride;
  const a = segResults[0], z = segResults[segResults.length - 1], bear = bearingBetween(a.lat1, a.lng1, z.lat2, z.lng2);
  if (avoidPct < 10) return { side: 'any', bear, intensity: 'none' };
  if (Math.abs(leftPct - rightPct) < 10) return { side: 'any', bear, intensity: 'both' };
  return { side: recSide, sunSide, bear, intensity: avoidPct > 50 ? 'high' : 'medium', stops: segResults.length };
}

// Fills the seat advice of a bus row when it is opened
async function showSeatAdvice(el) {
  const { svc, stop, dir, visit, dd, gps } = JSON.parse(el.dataset.seat);
  if (SUN_ALT < 5) { el.innerHTML = buildPanel(seatRec(...gps), dd); return; }
  let rec = null;
  try {
    const [rows] = await Promise.all([fetchBusRoute(svc), fetchAllStops()]);
    rec = seatRecAhead(stopsAhead(rows, stop, dir, visit));
  } catch(e) { logError('loading the route for seat advice', e); }
  if (el.isConnected) el.innerHTML = buildPanel(rec || seatRec(...gps), dd);
}

// Fallback without the route: the heading is taken from the bus behind it on the same service, as travel runs from the
// bus behind towards the one ahead. Without two usable positions the heading is unknown.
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
  const busDir = rec.bear === null ? '–' : compassName(rec.bear), sunDir = compassName(SUN_AZ);
  let bannerClass='good', emoji='', msg='';
  if(rec.side==='any') {
    bannerClass='any'; emoji='<i class="fa-solid fa-glasses"></i>';
    msg = rec.intensity === 'both' ? `The bus turns along the way, so both sides get about the same sun. <span class="rec-strong">Any seat is fine</span>.`
      : rec.intensity === 'unknown' ? `Can't tell which way this bus is heading yet, so there's no seat advice for it.`
      : SUN_ALT >= 5 ? `The sun is hardly on the windows, so <span class="rec-strong">any seat is comfortable</span>.`
      : `The sun is low, so <span class="rec-strong">any seat is comfortable</span>.`;
  } else {
    emoji=rec.side==='left'?'<i class="fa-solid fa-arrow-left"></i>':'<i class="fa-solid fa-arrow-right"></i>';
    const oppSide = rec.side === 'left' ? 'right' : 'left';
    const howMuch = rec.intensity==='high' ? 'directly' : 'partially';
    msg=`Sit on the <span class="rec-strong">${rec.side} side</span> for shade${rec.stops ? ` over the next ${rec.stops === 1 ? 'stop' : rec.stops + ' stops'}` : ''}. The sun is ${howMuch} on the ${oppSide} windows.`;
    bannerClass=rec.intensity==='high'?'hot':'good';
  }
  return `
    <div class="rec-banner ${bannerClass}">
      <div class="rec-emoji">${emoji}</div>
      <div>${msg}</div>
    </div>
    ${rec.side === 'any' ? '' : `<details class="seat-details"><summary>Show Seats</summary><div class="diagram-wrap">
      <div class="bus-map"><div class="bus-shell">
        <div class="bus-windshield">
          <div class="ws-light"></div>
          <div style="font-size:9px;color:var(--muted);letter-spacing:1px">▲ ${busDir}</div>
          <div class="ws-light"></div>
        </div>
        ${seats}
      </div></div>
      <div class="diagram-legend">
        <div class="leg-row"><div class="leg-swatch" style="background:var(--green)"></div>Shaded Side</div>
        <div class="leg-row"><div class="leg-swatch" style="background:#FF222730;border:1px solid #FF222270"></div>Sunny Side</div>
        <div style="margin-top:10px;font-size:11px;color:var(--muted);line-height:1.8">
          <i class="fa-solid fa-bus"></i> Bus Going<br><strong style="color:var(--white)">${busDir}</strong><br><br>
          <i class="fa-solid fa-sun"></i> Sun Is in the<br><strong style="color:var(--yellow)">${sunDir}</strong><br>
          <span style="color:var(--muted)">${SUN_ALT.toFixed(0)}° above horizon</span>
        </div>
      </div>
    </div></details>`}`;
}
