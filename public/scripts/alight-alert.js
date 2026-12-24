// alight-alert.js: Tells people on a bus when to get off, two stops before the stop they chose on a route page.
// It follows the phone along the stops of the route. Phones pause web pages in the background, so ShiokBus has to stay
// open; the screen is kept on where the browser allows it (holdScreen).
const ALIGHT_STOPS_BEFORE = 2;
const AT_STOP_M = 120;    // this close counts as being at a stop
const JOIN_ROUTE_M = 300; // the first position may be a bit away from the stop
const LOST_M = 800;       // further than this from the next few stops: some were missed, so look further ahead
const ALIGHT_WINDOW = 4;  // stops ahead that are looked at, so the way back of a loop is not mistaken for progress
let _alight = null;       // { stops: [[lat, lng] or null], target, at, before, found, name, svc, url, watch }

function stopPosition(s, stopMap) {
  const info = stopMap[padCode(s.BusStopCode)];
  const lat = parseFloat(info?.Latitude || s._pbsStop?.Latitude), lng = parseFloat(info?.Longitude || s._pbsStop?.Longitude);
  return lat && lng ? [lat, lng] : null;
}
function canAlightAt(stops, stopMap, i) {
  return i > 0 && !!navigator.geolocation && !!stopPosition(stops[i], stopMap);
}

// The stop reached, as an index into `stops`: `at` is the last known one (-1 before the first position). It only moves
// forward, up to the target. Taking the earliest stop nearby keeps the two sides of a road on a loop apart.
function alightProgress(stops, target, at, lat, lng) {
  const first = (from, to, metres) => {
    for (let i = from; i <= Math.min(to, target); i++) if (stops[i] && distMetres(lat, lng, ...stops[i]) <= metres) return i;
    return -1;
  };
  if (at < 0) {
    const join = first(0, target, AT_STOP_M);
    return join >= 0 ? join : first(0, target, JOIN_ROUTE_M);
  }
  const step = first(at, at + ALIGHT_WINDOW, AT_STOP_M);
  if (step >= 0) return step;
  if (first(at, at + ALIGHT_WINDOW, LOST_M) >= 0) return at;
  return Math.max(at, first(at + 1, target, AT_STOP_M));
}

function startAlightAlert(i) {
  const s = planStops[i], svc = routeData.svc;
  cancelAlert();
  const a = _alight = { stops: planStops.map(x => stopPosition(x, planStopMap)), target: i, at: -1, svc, url: '/?service=' + encodeURIComponent(svc),
    name: planStopMap[padCode(s.BusStopCode)]?.Description || s._pbsStop?.Description || 'Your Stop' };
  a.watch = navigator.geolocation.watchPosition(p => { if (_alight === a) alightMoved(p.coords); }, e => {
    if (_alight !== a) return;
    logError('following the position', e);
    if (e.code !== 1) return; // no position for a moment: carry on
    cancelAlert();
    toast('ShiokBus needs your location for this alert. Allow it in your browser, then try again.', 6000);
  }, { enableHighAccuracy: true, maximumAge: 5000 });
  prepareAlert();
}

function stopAlightAlert() {
  if (_alight) navigator.geolocation.clearWatch(_alight.watch);
  _alight = null;
}

function alightMoved({ latitude, longitude, accuracy }) {
  if (accuracy > JOIN_ROUTE_M) return; // too vague to tell stops apart
  const a = _alight, was = a.at;
  a.at = alightProgress(a.stops, a.target, was, latitude, longitude);
  a.found = true;
  // Set only a few stops before: warn one stop before, or on arrival
  if (was < 0 && a.at >= 0) a.before = Math.max(0, Math.min(ALIGHT_STOPS_BEFORE, a.target - a.at - 1));
  const left = a.target - a.at;
  if (a.at < 0 || left > a.before) { renderAlertBar(); return; }
  cancelAlert();
  soundAlert(left ? `Get Off in ${left} ${left === 1 ? 'Stop' : 'Stops'}` : 'Get Off Here', `${a.name}, Bus ${formatSvcNo(a.svc)}`, a.url);
}

function alightText() {
  const a = _alight, left = a.target - a.at;
  const where = a.at >= 0 ? `${left} ${left === 1 ? 'Stop' : 'Stops'} to Go` : a.found ? 'Starts When You Reach the Route' : 'Finding Where You Are';
  return `Alight at ${a.name} · ${where}. Keep ShiokBus open.`;
}
