// ── SHARED UTILITIES (utils.js) ──
// Small helpers with no app state. Loaded first, so every other script can use them.

// For failures the app recovers from: the user sees a fallback, but the cause stays visible in the console.
function logError(where, err) {
  console.warn(`[shiokbus] ${where}:`, err);
}

// The address of a data file in assets/. Browsers keep these files, so it has the version that index.html names.
function assetUrl(file) {
  const v = document.documentElement?.dataset.assets;
  return `./assets/${file}${v ? '?v=' + v : ''}`;
}

// "7:05 pm" as (7, 5, 'pm') → minutes since midnight. mm may be missing ("7pm").
function parse12h(hh, mm, ampm) {
  let hrs = parseInt(hh);
  if (ampm.toLowerCase() === 'pm' && hrs !== 12) hrs += 12;
  if (ampm.toLowerCase() === 'am' && hrs === 12) hrs = 0;
  return hrs * 60 + parseInt(mm || 0);
}

// Haversine distance between two lat/lng coordinates, in metres.
// Accurate enough for the short inter-stop distances we're dealing with.
function distMetres(lat1,lng1,lat2,lng2) {
  const R=6371000, φ1=lat1*Math.PI/180, φ2=lat2*Math.PI/180;
  const dφ=(lat2-lat1)*Math.PI/180, dλ=(lng2-lng1)*Math.PI/180;
  const a=Math.sin(dφ/2)**2+Math.cos(φ1)*Math.cos(φ2)*Math.sin(dλ/2)**2;
  return R*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
}

// ── HTML ESCAPING ──
// Sanitise any external-origin string before injecting into innerHTML.
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
// A text as an argument in an inline handler: onclick="open(${jsArg(name)})"
function jsArg(str) {
  return escapeHtml(JSON.stringify(String(str ?? '')));
}

// ── MAP CREDITS ──
// OneMap's terms ask for its logo and this text on every map, OSRM's for a credit wherever its road lines are drawn
const ONEMAP_CREDIT = '<img src="https://www.onemap.gov.sg/web-assets/images/logo/om_logo.png" alt=""> <a href="https://www.onemap.gov.sg/" target="_blank" rel="noopener">OneMap</a> © contributors | <a href="https://www.sla.gov.sg/" target="_blank" rel="noopener">Singapore Land Authority</a>';
const ROADS_CREDIT = 'Roads: <a href="https://project-osrm.org/" target="_blank" rel="noopener">OSRM</a>, © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>';
// Shows the credits of a map that was made with attributionControl: false
function addMapCredits(map, ...credits) {
  const control = L.control.attribution({ prefix: false }).addTo(map);
  credits.forEach(c => control.addAttribution(c));
}

// The time in Singapore, for getHours(), getDay() and so on, whatever time zone the phone is set to.
// `ms` moves it, e.g. -3600000 for an hour ago. Not for comparing with real times: use Date.now() for that.
function sgNow(ms = 0) {
  const now = Date.now() + ms;
  return new Date(now + (480 + new Date(now).getTimezoneOffset()) * 60000);
}
function minsFrom(iso) {
  const d = Math.floor((new Date(iso) - Date.now()) / 60000);
  return d < -1 ? -1 : d; // -1 = already departed, 0 = arriving/just arrived, >0 = minutes away
}
function toast(msg, duration=2800) {
  const t=document.createElement('div');
  t.className='toast'; t.innerHTML=msg;
  document.body.appendChild(t);
  setTimeout(()=>t.remove(),duration);
}
