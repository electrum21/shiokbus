// bus-hints.js: One-line hints under a bus: whether the one behind it has seats, and when to set off for the stop.

// ── SEATS ON THE NEXT BUS ──
// Shown when the first bus is standing room only and the second has seats and comes soon. How long that is worth
// waiting depends on how full the first one is.
const SEATS_WAIT_MINS = { SDA: 5, LSD: 10 };

// `times` are the next buses as { mins, bus }. The minutes between the first two, or null if there is nothing to say
function seatsBehind([a, b] = []) {
  if (!a || !b || b.bus.Load !== 'SEA') return null;
  // Not the other loop of services such as 291, nor one that stops short
  if (a.bus.DestinationCode !== b.bus.DestinationCode || a.bus.VisitNumber !== b.bus.VisitNumber) return null;
  // LTA reports seats on buses that have not set off yet. Only a bus with a position is known to have them
  if (!parseFloat(b.bus.Latitude) || b.bus.Monitored === 0) return null;
  const wait = b.mins - Math.max(0, a.mins);
  return wait >= 0 && wait <= SEATS_WAIT_MINS[a.bus.Load] ? wait : null;
}
const hintHtml = (icon, text, cls = '') => `<div class="bus-hint${cls}"><i class="fa-solid ${icon}"></i> ${text}</div>`;
function seatsHintHtml(times) {
  const wait = seatsBehind(times);
  return wait === null ? '' : hintHtml('fa-chair', `Next Bus Has Seats, ${wait ? `${wait} min Later` : 'Right Behind'}`);
}

// ── TIME TO LEAVE ──
// In My Buses, for people who turn it on. The position stays in this page: it is not stored or sent anywhere.
const LEAVE_KEY = 'shiokbus_leave';
const HERE_AGAIN_MS = 60000, HERE_KEEP_MS = 5 * 60000; // looked up again after, and no longer used after
const AT_THE_STOP_M = 60, MAX_WALK_MINS = 30;
const WALK_M_PER_MIN = 80, WALK_DETOUR = 1.3; // paths are longer than the straight line
let _leaveOn = storedPinSetting(LEAVE_KEY); // 'on', 'off' (also when the offer was dismissed), or null before choosing
let _leaveAllowed;  // whether the browser gives the position without asking; undefined until that is known
let _here = null;   // { lat, lng, at }
let _hereTried = 0, _hereBusy = false;

// 0 at the stop, null if not known or too far to walk
function walkMins(code) {
  const s = stopByCode(code), lat = parseFloat(s?.Latitude), lng = parseFloat(s?.Longitude);
  if (_leaveOn !== 'on' || !_here || !lat || !lng || Date.now() - _here.at > HERE_KEEP_MS) return null;
  const metres = distMetres(_here.lat, _here.lng, lat, lng);
  if (metres <= AT_THE_STOP_M) return 0;
  const mins = Math.ceil(metres * WALK_DETOUR / WALK_M_PER_MIN);
  return mins <= MAX_WALK_MINS ? mins : null;
}
// For the first bus that can still be caught: { bus: 0, 1 or 2, mins }, or null
function timeToLeave(code, times) {
  const walk = walkMins(code), bus = walk ? times.findIndex(t => t.mins >= walk) : -1;
  return bus < 0 ? null : { bus, mins: times[bus].mins - walk };
}

// The hints of a bus in My Buses
function pinHintsHtml(p, times) {
  const leave = timeToLeave(p.stop, times);
  return (leave ? hintHtml('fa-person-walking', (leave.mins ? `Leave in ${leave.mins} min` : 'Leave Now') + ['', ' for the 2nd Bus', ' for the 3rd Bus'][leave.bus], leave.mins ? '' : ' now') : '')
    + (leave?.bus ? '' : seatsHintHtml(times)); // the first bus is out of reach, so how full it is does not matter
}
function walkHtml(code) {
  const walk = walkMins(code);
  return walk ? ` <span>${walk} min Walk</span>` : '';
}

// Offered below My Buses until it is turned on or dismissed. Also when the browser wants to ask again, as Safari does:
// that should follow a tap, not opening the site.
function leaveOfferHtml() {
  if (!navigator.geolocation || _leaveOn === 'off' || _hereBusy || (_leaveOn === 'on' && _leaveAllowed !== false)) return '';
  return `<div class="leave-offer"><button onclick="setLeaveOn(true)"><i class="fa-solid fa-person-walking"></i> Show Time to Leave</button>
    <button class="leave-hide" onclick="setLeaveOn(false)" title="Hide" aria-label="Hide Time to Leave"><i class="fa-solid fa-xmark"></i></button></div>`;
}

function setLeaveOn(on) {
  if (on) { findHere(true); return; }
  storeLeave('off');
  _here = null;
  renderMyBuses();
}
function storeLeave(value) {
  _leaveOn = value;
  storePinSetting(LEAVE_KEY, value);
  renderSettingsLeave();
}

// Looks up the position, at most once a minute. `asked`: after a tap, so the browser may ask for permission
async function findHere(asked = false) {
  if (_hereBusy || !navigator.geolocation || (!asked && (_leaveOn !== 'on' || Date.now() - _hereTried < HERE_AGAIN_MS))) return;
  const had = _here, allowed = _leaveAllowed;
  _hereBusy = true;
  _hereTried = Date.now();
  try {
    if (!asked && !_leaveAllowed) {
      _leaveAllowed = (await navigator.permissions?.query({ name: 'geolocation' }).catch(() => null))?.state === 'granted';
      if (!_leaveAllowed) return;
    }
    const { coords } = await new Promise((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 10000, maximumAge: HERE_AGAIN_MS }));
    _leaveAllowed = true;
    if (coords.accuracy > 500) { // too vague to tell how far the stop is
      if (asked) toast('Could not tell exactly where you are. Try again in a moment.');
      else return;
    } else _here = { lat: coords.latitude, lng: coords.longitude, at: Date.now() };
    if (asked) storeLeave('on');
  } catch(e) {
    if (e.code === 1) { _leaveAllowed = false; _here = null; }
    if (asked) toast(e.code === 1 ? 'ShiokBus needs your location for this. Allow it in your browser, then try again.' : 'Could not find where you are. Try again in a moment.', 6000);
    else logError('finding the position', e);
  } finally {
    _hereBusy = false;
    if (asked || !had !== !_here || allowed !== _leaveAllowed) renderMyBuses(); // otherwise with the next times
  }
}

function renderSettingsLeave() {
  const el = document.getElementById('settings-leave');
  if (el) el.innerHTML = [[true, 'On'], [false, 'Off']].map(([on, label]) => {
    const active = on === (_leaveOn === 'on');
    return `<button class="settings-tab-opt ${active ? 'active' : ''}" aria-pressed="${active}" onclick="setLeaveOn(${on})">${label}</button>`;
  }).join('');
}
