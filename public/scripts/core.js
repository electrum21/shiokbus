// core.js: App state, startup and sun position.
// ── STATE ──
const PROXY_URL = 'https://lta-proxy-worker.shiokbus.workers.dev';
// App Check removed — CORS origin check in worker is sufficient protection
async function getProxyHeaders() {
  return {};
}
let SUN_AZ = 180, SUN_ALT = 45;
let ALL_STOPS = null;
let _stopIdx = null, _stopIdxSrc = null, _stopIdxLen = 0;
function stopByCode(code) {
  if (!ALL_STOPS || code == null) return undefined;
  if (_stopIdxSrc !== ALL_STOPS || _stopIdxLen !== ALL_STOPS.length) {
    _stopIdx = new Map();
    for (const st of ALL_STOPS) if (!_stopIdx.has(st.BusStopCode)) _stopIdx.set(st.BusStopCode, st);
    _stopIdxSrc = ALL_STOPS; _stopIdxLen = ALL_STOPS.length;
  }
  return _stopIdx.get(code);
}
// Interchanges with a code for each berth, which have one page for all of them: { the code of the page: [codes] }
const BERTHS = { 46009: ['46009', '46008'] }; // Woodlands Int
const berthsOf = code => BERTHS[code] || [code];
const pageOf = code => Object.keys(BERTHS).find(main => BERTHS[main].includes(code)) || code;
// A list of stops with one entry for each page
function onePerPage(stops) {
  const pages = new Set();
  return stops.map(s => stopByCode(pageOf(s.BusStopCode)) || s).filter(s => !pages.has(s.BusStopCode) && pages.add(s.BusStopCode));
}
const _stopHay = new WeakMap();
function stopHaystack(st) {
  let h = _stopHay.get(st);
  if (h === undefined) {
    h = (st.Description + ' ' + st.RoadName + ' ' + String(st.BusStopCode ?? '')).toLowerCase();
    _stopHay.set(st, h);
  }
  return h;
}
function takeMatches(arr, pred, limit) {
  const out = [];
  for (let i = 0; i < arr.length && out.length < limit; i++) if (pred(arr[i])) out.push(arr[i]);
  return out;
}
let ALL_SERVICES = null; // cache of BusServices keyed by "ServiceNo-Direction"
let PRIVATE_SERVICES = null;
let PRIVATE_STOP_INDEX = {}; // BusStopCode → [stopEntry, ...]
let userLat = null, userLng = null;

// ── INIT ──
window.addEventListener('DOMContentLoaded', () => {
  // Clear caches on first load of a new tab, but not on refresh
  if (!sessionStorage.getItem('shiokbus_session_started')) {
    sessionStorage.setItem('shiokbus_session_started', '1');
    localStorage.removeItem('shiokbus_services');
    localStorage.removeItem('shiokbus_stops');
  }

  // Restore cached stops from localStorage
  const cachedSvcs = localStorage.getItem('shiokbus_services');
  if (cachedSvcs) { try { ALL_SERVICES = indexServices(JSON.parse(cachedSvcs)); } catch(e) { logError('reading cached services', e); } }
  try {
    const cached = localStorage.getItem('shiokbus_stops');
    if (cached) ALL_STOPS = JSON.parse(cached);
  } catch(e) { logError('reading cached stops', e); }
  // Preload services silently for instant dropdown, then populate the browse list
  if (ALL_SERVICES) renderServiceBrowseList();
  const svcPreload = ALL_SERVICES ? Promise.resolve(ALL_SERVICES) : fetchAllServices().catch(e => logError('loading services', e));
  const stopsPreload = ALL_STOPS ? Promise.resolve(ALL_STOPS) : fetchAllStops().catch(e => logError('loading stops', e));
  Promise.resolve(stopsPreload).then(() => { if (currentTab === 'news') renderNews(); }); // stops in the news link to their pages
  Promise.resolve(svcPreload).then(() => { renderServiceBrowseList(); renderFavourites(); if (currentTab === 'news') renderNews(); renderMyBuses(); }); // all use operator colours
  Promise.resolve(stopsPreload).then(() => { renderInterchanges(); renderServiceBrowseList(); renderMyBuses(); });
  const pbsPreload = fetchPBSServices().then(() => { renderServiceBrowseList(); renderFavourites(); }).catch(e => logError('loading private services', e));
  loadMrtData().then(() => {
    startTrainAlertPolling();
    // Re-render stop title pills if a stop is currently displayed
    const titleEl = document.querySelector('[id^="stop-title-"]');
    if (titleEl) {
      const code = titleEl.id.replace('stop-title-', '');
      const stopInfo = stopByCode(code);
      const name = stopInfo?.Description || '';
      if (name) {
        titleEl.innerHTML = stopLabel(name, true);
        // Inject warning button after title if disrupted
        const alerts = alertsForStopName(name);
        if (alerts.length) {
          const existing = titleEl.parentNode.querySelector('.train-warn-btn');
          if (!existing) {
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
    renderInterchanges(); // with their stations
    // Re-render route stop names with MRT pills if route is displayed
    document.querySelectorAll('[data-stop-name]').forEach(el => {
      const name = el.getAttribute('data-stop-name');
      if (name) el.innerHTML = stopLabel(name, true);
    });
    // Inject warning buttons into route stop rows for disrupted MRT lines
    if (TRAIN_ALERTS.length) {
      document.querySelectorAll('[data-stop-name]').forEach(el => {
        const name = el.getAttribute('data-stop-name');
        const as = alertsForStopName(name);
        if (!as.length) return;
        const row = el.closest('.route-stop-card');
        if (!row || row.querySelector('.route-warn-btn')) return;
        const chevron = row.querySelector('.rs-chevron');
        if (!chevron) return;
        const btn = document.createElement('button');
        btn.className = 'route-warn-btn';
        btn.onclick = e => { e.stopPropagation(); openTrainAlertModal(); };
        btn.title = `Train Disruption on ${as.map(a => a.Line).join(', ')}`;
        btn.style.cssText = 'background:none;border:none;color:#FF3333;cursor:pointer;font-size:14px;padding:0;line-height:1;flex-shrink:0';
        btn.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i>';
        chevron.insertAdjacentElement('beforebegin', btn);
      });
    }
    // Re-render nearby stop names
    document.querySelectorAll('[data-nearby-name]').forEach(el => {
      const name = el.getAttribute('data-nearby-name');
      if (name) el.innerHTML = stopLabel(name);
    });
  }).catch(e => logError('showing MRT data', e));

  // People who have pinned buses see them first, unless they chose another start page
  let defaultTab = localStorage.getItem('shiokbus_default_tab') || (PINS.length ? 'favs' : 'service');
  if (!['service', 'stop', 'plan', 'favs'].includes(defaultTab)) defaultTab = 'service';
  renderSettingsAlerts();
  startView(defaultTab, Promise.allSettled([svcPreload, stopsPreload, pbsPreload]));
  inviteToGuide();
  setInterval(arrivalsTick, 5000);
  startMyBuses();
  fetchRainForecast();
  loadNews();
  setInterval(fetchRainForecast, 5 * 60 * 1000);
  calcSun(); window._sunInterval = setInterval(calcSun, 60000);
  document.addEventListener('visibilitychange', onVisibilityChange); // not earlier: it uses the scripts after this one
});

function onVisibilityChange() {
  if (document.hidden) {
    clearInterval(window._sunInterval);
    window._sunInterval = null;
  } else if (!window._sunInterval) {
    calcSun();
    arrivalsTick();
    pinsTick();
    if (Date.now() - _rainFetchedAt > 5 * 60 * 1000) fetchRainForecast();
    if (trainAlertsPollTimer && Date.now() - _trainAlertsFetchedAt > 2 * 60 * 1000) fetchTrainAlerts();
    loadNews(); // no-op unless the last load is over an hour old
    window._sunInterval = setInterval(calcSun, 60000);
  }
}

// ── SUN POSITION ──
// getSunAtTime: returns {az, alt} for a given Date at Singapore coords.
// Replace this function body with an API call when ready.
// Computes the sun's azimuth (compass bearing, 0–360°) and altitude (degrees above
// horizon) for Singapore at a given moment. Uses the standard solar position
// equations — day-of-year for declination, hour angle for local solar time.
// Singapore's longitude (103.82°E) shifts UTC by ~6.9 hours, not the standard +8,
// so we use the fractional offset rather than assuming the timezone exactly.
// Returns { az, alt } — az=180 means sun is due south, alt<3 means it's effectively
// below the horizon (pre-dawn / post-dusk) and seat recommendations are suppressed.
function getSunAtTime(date) {
  const LAT = 1.3521 * Math.PI / 180, LNG = 103.8198;
  const doy = Math.floor((date - new Date(date.getFullYear(),0,0)) / 86400000);
  const decl = 23.45 * Math.PI/180 * Math.sin(2*Math.PI*(284+doy)/365);
  const utcH = date.getUTCHours() + date.getUTCMinutes()/60 + date.getUTCSeconds()/3600;
  const lst = utcH + (LNG-120)/15 + 8;
  const ha = (lst-12)*15*Math.PI/180;
  const sinAlt = Math.sin(LAT)*Math.sin(decl) + Math.cos(LAT)*Math.cos(decl)*Math.cos(ha);
  const alt = Math.asin(Math.max(-1,Math.min(1,sinAlt))) * 180/Math.PI;
  const cosAz = (Math.sin(decl)-Math.sin(LAT)*sinAlt) / (Math.cos(LAT)*Math.cos(Math.asin(sinAlt)));
  let az = Math.acos(Math.max(-1,Math.min(1,cosAz))) * 180/Math.PI;
  if (Math.sin(ha)>0) az = 360-az;
  return { az: isNaN(az) ? 180 : az, alt };
}

function calcSun() {
  const { az, alt } = getSunAtTime(new Date());
  SUN_AZ = az; SUN_ALT = alt;
  if (tripMap?.getContainer().isConnected) updateSunDirectionOnTripMap(); // keep the trip map's sun marker current
}

function compassName(az) { return ['North','Northeast','East','Southeast','South','Southwest','West','Northwest'][Math.round(az/45)%8]; }
