// planner.js: Journey planner search.
// ── JOURNEY PLANNER ──
let planFromCode = null, planToCode = null;
let planFromHighlight = -1, planToHighlight = -1;

function showPlanNearMe(which) {
  const resultsId = which === 'from' ? 'planFromResults' : 'planToResults';
  const el = document.getElementById(resultsId);
  el.innerHTML = `<div class="plan-near-me-item" id="plan-near-me-${which}"><i class="fa-solid fa-location-dot"></i> Near Me</div>`;
  el.style.display = 'block';
  document.getElementById(`plan-near-me-${which}`)?.addEventListener('mousedown', e => {
    e.preventDefault();
    selectGlobalNearestStop(which);
  });
}

function onPlanFocus(which) {
  const inputId = which === 'from' ? 'planFromInput' : 'planToInput';
  const val = document.getElementById(inputId).value.trim();
  if (!val) showPlanNearMe(which);
}

function onPlanBlur(which) {
  const resultsId = which === 'from' ? 'planFromResults' : 'planToResults';
  setTimeout(() => { document.getElementById(resultsId).style.display = 'none'; }, 200);
}

function selectGlobalNearestStop(which) {
  const resultsId = which === 'from' ? 'planFromResults' : 'planToResults';
  const nearEl = document.getElementById(`plan-near-me-${which}`);
  if (nearEl) nearEl.innerHTML = '<i class="fa-solid fa-location-dot"></i> Locating…';

  const resolve = (lat, lng) => {
    if (!ALL_STOPS) { toast('Stop data not loaded yet'); return; }
    let nearest = null, minDist = Infinity;
    ALL_STOPS.forEach(s => {
      const d = distMetres(lat, lng, parseFloat(s.Latitude), parseFloat(s.Longitude));
      if (d < minDist) { minDist = d; nearest = s; }
    });
    if (!nearest) return;
    selectGlobalPlanStop(which, nearest.BusStopCode, nearest.Description || nearest.BusStopCode);
    document.getElementById(resultsId).style.display = 'none';
  };

  if (userLat && userLng) {
    resolve(userLat, userLng);
  } else {
    navigator.geolocation.getCurrentPosition(
      pos => { userLat = pos.coords.latitude; userLng = pos.coords.longitude; resolve(userLat, userLng); },
      () => toast('Could not get your location'),
      { timeout: 8000 }
    );
  }
}

function onPlanInput(which) {
  const inputId = which === 'from' ? 'planFromInput' : 'planToInput';
  const resultsId = which === 'from' ? 'planFromResults' : 'planToResults';
  const val = document.getElementById(inputId).value.trim();
  if (which === 'from') { planFromCode = null; planFromHighlight = -1; }
  else { planToCode = null; planToHighlight = -1; }
  if (!val || !ALL_STOPS) {
    if (!val) showPlanNearMe(which);
    else document.getElementById(resultsId).style.display = 'none';
    return;
  }
  const isCode = /^\d+$/.test(val);
  let matches;
  if (isCode) {
    matches = takeMatches(ALL_STOPS, s => s.BusStopCode.startsWith(val), 8);
  } else {
    const q = val.toLowerCase();
    matches = takeMatches(ALL_STOPS, s =>
      s.Description?.toLowerCase().includes(q) || s.RoadName?.toLowerCase().includes(q), 8);
  }
  if (!matches.length) { document.getElementById(resultsId).style.display = 'none'; return; }
  document.getElementById(resultsId).innerHTML = matches.map((s, i) =>
    `<div class="unified-item" data-idx="${i}" onmousedown="selectGlobalPlanStop('${which}','${s.BusStopCode}','${s.Description?.replace(/'/g,"\\'")||''}')">
      <span class="unified-code">${s.BusStopCode}</span>
      <div><div class="unified-name">${s.Description || ''}</div><div class="unified-road">${s.RoadName || ''}</div></div>
    </div>`
  ).join('');
  document.getElementById(resultsId).style.display = 'block';
}

function onPlanKey(e, which) {
  const resultsId = which === 'from' ? 'planFromResults' : 'planToResults';
  const items = document.getElementById(resultsId).querySelectorAll('.unified-item');
  let hi = which === 'from' ? planFromHighlight : planToHighlight;
  if (e.key === 'ArrowDown') hi = Math.min(hi+1, items.length-1);
  else if (e.key === 'ArrowUp') hi = Math.max(hi-1, -1);
  else if (e.key === 'Enter' && hi >= 0) { items[hi]?.dispatchEvent(new MouseEvent('mousedown')); return; }
  else if (e.key === 'Escape') { document.getElementById(resultsId).style.display = 'none'; return; }
  else return;
  if (which === 'from') planFromHighlight = hi; else planToHighlight = hi;
  items.forEach((el, i) => el.classList.toggle('highlighted', i === hi));
}

function selectGlobalPlanStop(which, code, name) {
  const inputId = which === 'from' ? 'planFromInput' : 'planToInput';
  const resultsId = which === 'from' ? 'planFromResults' : 'planToResults';
  document.getElementById(inputId).value = name || code;
  document.getElementById(resultsId).style.display = 'none';
  if (which === 'from') planFromCode = code;
  else planToCode = code;
}

function clearPlanInput(which) {
  const inputId = which === 'from' ? 'planFromInput' : 'planToInput';
  const resultsId = which === 'from' ? 'planFromResults' : 'planToResults';
  document.getElementById(inputId).value = '';
  document.getElementById(resultsId).style.display = 'none';
  if (which === 'from') planFromCode = null;
  else planToCode = null;
}

// Calls the OneMap routing API (via proxy) to get up to 3 transit itineraries
// between two stops. OneMap handles transfers, MRT legs, and walking segments.
// We pass today's date and current time so the results reflect live timetables.
// Each bus leg in the result also gets a sun seat pill computed client-side
// from the leg's geometry and the sun's position at the estimated travel time.
let _planReq = 0;
async function doPlanSearch() {
  if (!planFromCode || !planToCode) { toast('<i class="fa-solid fa-triangle-exclamation"></i> Please select both a From and To stop'); return; }
  if (planFromCode === planToCode) { toast('<i class="fa-solid fa-triangle-exclamation"></i> From and To stops are the same'); return; }
  const fromStop = stopByCode(planFromCode);
  const toStop = stopByCode(planToCode);
  if (!fromStop || !toStop) { toast('<i class="fa-solid fa-triangle-exclamation"></i> Stop coordinates not found. Try again shortly.'); return; }
  const req = ++_planReq;
  const resultsEl = document.getElementById('plan-results');
  resultsEl.innerHTML = `<div class="loading-state"><div class="bus-loader"><i class="fa-solid fa-bus"></i></div><div class="loading-txt">Finding Routes…</div></div>`;
  try {
    const onemapParams = `start=${fromStop.Latitude},${fromStop.Longitude}&end=${toStop.Latitude},${toStop.Longitude}&routeType=pt&date=${getTodayStr()}&time=${getTimeStr()}&mode=TRANSIT&maxWalkDistance=500&numItineraries=3`;
    const url = `${PROXY_URL}?endpoint=onemap&${onemapParams}`;
    const res = await fetch(url, { headers: await getProxyHeaders() });
    if (!res.ok) throw new Error('OneMap API error ' + res.status);
    const data = await res.json();
    if (req !== _planReq) return;
    const itineraries = data.plan?.itineraries;
    if (!itineraries?.length) { resultsEl.innerHTML = `<div class="error-card">No routes found between these stops.</div>`; return; }
    window._lastPlanItineraries = itineraries;
    renderPlanResults(itineraries);
  } catch(e) {
    if (req !== _planReq) return;
    resultsEl.innerHTML = `<div class="error-card"><i class="fa-solid fa-triangle-exclamation"></i> ${e.message}</div>`;
  }
}

function getTodayStr() {
  const d = new Date();
  return `${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}-${d.getFullYear()}`;
}

function getTimeStr() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}:00`;
}
