// my-buses.js: Pinned buses on the start page, arrival alerts, and installing the site.
// ── PINS ──
// A pin is one service at one stop, for one of two lists: Going Out, or Going Home (`home: true`). Kept on this device, so it works without signing in, and in the Google account of
// people who are signed in (see PIN SYNC).
const PINS_KEY = 'shiokbus_pins', MAX_PINS = 10;
const isHome = p => p.home === true;
const samePin = (a, b) => a.stop === b.stop && a.svc === b.svc && isHome(a) === isHome(b);
const newPin = (stop, svc, home) => home ? { stop, svc, home: true } : { stop, svc };
// At most MAX_PINS in each list
const capPins = list => { const n = [0, 0]; return list.filter(p => ++n[+isHome(p)] <= MAX_PINS); };
const validPins = list => Array.isArray(list)
  ? capPins(list.filter(p => /^\d{5}$/.test(p?.stop) && /^[A-Za-z0-9]{1,6}$/.test(p?.svc)).map(p => newPin(p.stop, p.svc, isHome(p)))) : [];
let PINS = (() => {
  try { return validPins(JSON.parse(localStorage.getItem(PINS_KEY))); } catch(e) { return []; }
})();
let _pinArrivals = {}; // stop code → its Services, from the last successful request
const _pinStopAt = {};  // stop code → when that was
let _pinsTried = 0, _pinsBusy = false, _pinsEditing = false, _pinsFailed = false;

// The last times are kept on the device, for when the site is opened again with a weak signal and for offline.html,
// which reads this too: { at, stops: { code: { at, name, buses: { svc: [time, …] }, kinds: { svc: [[type, load, origin, destination, visit], …] } } } }
const PIN_TIMES_KEY = 'shiokbus_pin_times', PIN_TIMES_KEEP_MS = 60 * 60000;
function savePinTimes() {
  const stops = {};
  for (const { stop, svc } of PINS) {
    const s = _pinArrivals[stop]?.find(x => x.ServiceNo === svc);
    if (!s) continue;
    stops[stop] ||= { at: _pinStopAt[stop], name: stopName(stop) || 'Stop ' + stop, buses: {}, kinds: {} };
    stops[stop].buses[svc] = busEtas(s);
    stops[stop].kinds[svc] = nextBuses(s).map(b => [b.Type, b.Load, b.OriginCode, b.DestinationCode, b.VisitNumber]);
  }
  try { localStorage.setItem(PIN_TIMES_KEY, JSON.stringify({ at: Math.max(...Object.values(stops).map(s => s.at)), stops })); } catch(e) { logError('saving times', e); }
}
function restorePinTimes() {
  try {
    const saved = JSON.parse(localStorage.getItem(PIN_TIMES_KEY));
    if (!saved || !(Date.now() - saved.at < PIN_TIMES_KEEP_MS)) return;
    for (const [code, { at = saved.at, buses, kinds }] of Object.entries(saved.stops)) {
      if (Date.now() - at >= PIN_TIMES_KEEP_MS) continue;
      _pinStopAt[code] = at;
      _pinArrivals[code] = Object.entries(buses).map(([ServiceNo, times]) => {
        const [NextBus, NextBus2, NextBus3] = times.map((EstimatedArrival, i) => {
          const [Type, Load, OriginCode, DestinationCode, VisitNumber] = kinds?.[ServiceNo]?.[i] || [];
          return { EstimatedArrival, Type, Load, OriginCode, DestinationCode, VisitNumber };
        });
        return { ServiceNo, NextBus, NextBus2, NextBus3 };
      });
    }
  } catch(e) { logError('reading saved times', e); }
}

// In the list `home` (true or false), or in either one if that is left out
const isPinned = (stop, svc, home) => PINS.some(p => p.stop === stop && p.svc === svc && (home === undefined || isHome(p) === home));
const pinListName = home => home ? 'Going Home' : 'Going Out';

// The list My Buses opens on, chosen in Settings. Automatic: Going Out until noon and Going Home after it (buses after
// midnight are still on the way home).
const PINS_OPEN_KEY = 'shiokbus_pins_open', PINS_LAST_KEY = 'shiokbus_pins_last';
const PINS_OPEN_ON = { auto: 'Automatic', last: 'Last Used', out: 'Going Out', home: 'Going Home' };
const storedPinSetting = key => { try { return localStorage.getItem(key); } catch(e) { logError('reading the My Buses setting', e); return null; } };
const storePinSetting = (key, value) => { try { localStorage.setItem(key, value); } catch(e) { logError('saving the My Buses setting', e); } };
let _pinsOpenOn = storedPinSetting(PINS_OPEN_KEY); // a key of PINS_OPEN_ON; anything else is Automatic
let _pinsLast = storedPinSetting(PINS_LAST_KEY);   // 'out' or 'home': the list chosen last on this device
function pinsOpenHome() {
  const on = _pinsOpenOn === 'last' ? _pinsLast : _pinsOpenOn;
  if (on === 'out' || on === 'home') return on === 'home';
  const hour = sgNow().getHours();
  return hour >= 12 || hour < 4;
}

// The list on screen: the one chosen in the last hour, else the one it opens on. A list without buses gives way to the
// other one.
const PIN_LIST_KEEP_MS = 3600000;
let _pinList = null; // { home, at }
function showsHome() {
  if (_pinList && Date.now() - _pinList.at < PIN_LIST_KEEP_MS) return _pinList.home;
  const home = pinsOpenHome();
  return PINS.some(p => isHome(p) === home) || !PINS.length ? home : !home;
}
// The stops of the list on screen. Only these are loaded; the other list is loaded when it is opened.
const shownPinStops = (home = showsHome()) => [...new Set(PINS.filter(p => isHome(p) === home).map(p => p.stop))];
const shownPinsAt = () => { const stops = shownPinStops(); return stops.length ? Math.min(...stops.map(code => _pinStopAt[code] || 0)) : 0; };
function choosePinList(home) {
  _pinList = { home, at: Date.now() };
  _pinsLast = home ? 'home' : 'out';
  storePinSetting(PINS_LAST_KEY, _pinsLast);
  _pinsEditing = false;
  showPinList();
}
function showPinList() {
  _pinsTried = shownPinsAt(); // load them now, unless they were loaded less than half a minute ago
  renderMyBuses();
  pinsTick();
}
// From Settings, or from the account when signing in
function setPinsOpenOn(on) {
  _pinsOpenOn = on;
  storePinSetting(PINS_OPEN_KEY, on);
  showPinList();
}

function openPinChoice(stop, svc) {
  document.getElementById('pin-title').textContent = `Bus ${formatSvcNo(normalizeServiceNo(svc))} in My Buses`;
  document.getElementById('pin-stop').textContent = stopByCode(stop)?.Description || 'Stop ' + stop;
  document.getElementById('pin-options').innerHTML = [false, true].map(home => {
    const on = isPinned(stop, svc, home);
    return `<button class="alert-option${on ? ' on' : ''}" aria-pressed="${on}" onclick="closePinChoice();togglePin('${stop}','${svc}',${home})">
      <b><i class="fa-solid ${home ? 'fa-house' : 'fa-person-walking'}"></i> ${pinListName(home)}</b><span>${on ? 'Added. Tap to Remove' : 'Tap to Add'}</span></button>`;
  }).join('');
  document.getElementById('pin-modal').style.display = 'flex';
}
function closePinChoice() { document.getElementById('pin-modal').style.display = 'none'; }

function togglePin(stop, svc, home = false) {
  const what = `<b>${escapeHtml(`${svcTitle(svc)} at ${stopByCode(stop)?.Description || 'Stop ' + stop}`)}</b>`;
  const pin = newPin(stop, svc, home);
  if (isPinned(stop, svc, home)) {
    PINS = PINS.filter(p => !samePin(p, pin));
    toast(`Removed ${what} from ${pinListName(home)}`);
  } else if (PINS.filter(p => isHome(p) === home).length >= MAX_PINS) {
    toast(`${pinListName(home)} is full (${MAX_PINS} buses). Remove one first.`);
    return;
  } else {
    PINS.push(pin);
    _pinList = { home, at: Date.now() }; // show it when My Buses is opened next
    toast(`<i class="fa-solid fa-thumbtack"></i> Added ${what} to ${pinListName(home)}`);
  }
  setPins(PINS);
  pushPins();
}

// From one list to the other
function movePin(stop, svc, home) {
  const from = newPin(stop, svc, home), to = newPin(stop, svc, !home);
  const there = PINS.some(p => samePin(p, to));
  if (!there && PINS.filter(p => isHome(p) !== home).length >= MAX_PINS) {
    toast(`${pinListName(!home)} is full (${MAX_PINS} buses). Remove one first.`);
    return;
  }
  PINS = PINS.filter(p => !samePin(p, from));
  if (!there) PINS.push(to);
  _pinList = { home, at: Date.now() }; // stay on this list, to move the next one
  toast(`Moved <b>${escapeHtml(svcTitle(svc))}</b> to ${pinListName(!home)}`);
  setPins(PINS);
  pushPins();
}

function setPins(list) {
  PINS = list;
  try { localStorage.setItem(PINS_KEY, JSON.stringify(PINS)); } catch(e) { logError('saving pins', e); }
  _pinsTried = 0; // fetch new stops now rather than at the next refresh
  updatePinButtons();
  showMyBuses();
}

// ── PIN SYNC ──
// Signed-in people have the same pins on every device: field `pins` of users/{uid}/preferences/ui.
// The first time an account is used on a device, the pins of both are joined. After that the account decides, except
// for changes made here that have not reached it yet. Signing out takes the account's pins off the device.
const PINS_OWNER_KEY = 'shiokbus_pins_owner';   // uid whose pins these are; none for pins made without an account
const PINS_UNSENT_KEY = 'shiokbus_pins_unsent'; // set while a change has not been saved to the account
let _pinSync = null;                            // { ref, stop, ready, sending }

function pinFlag(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
  } catch(e) { logError('saving pins', e); }
  return null;
}

function pushPins() {
  if (!pinFlag(PINS_OWNER_KEY)) return; // no account, or its pins have not arrived yet: joined when they do
  pinFlag(PINS_UNSENT_KEY, '1');
  if (!_pinSync?.ready) return;         // sent when the account's pins arrive
  const sync = _pinSync, sent = JSON.stringify(PINS);
  sync.sending = (sync.sending || 0) + 1;
  window._fbSetDoc(sync.ref, { pins: PINS }, { merge: true })
    .then(() => { if (JSON.stringify(PINS) === sent) pinFlag(PINS_UNSENT_KEY, null); })
    .catch(e => logError('saving pins to the account', e)) // tried again when the site is next opened
    .finally(() => { sync.sending--; });
}

function startPinSync(uid) {
  stopPinSync();
  const sync = _pinSync = { ready: false, ref: window._fbDoc(window._fbDb, 'users', uid, 'preferences', 'ui') };
  sync.stop = window._fbOnSnapshot(sync.ref, snap => {
    if (_pinSync !== sync || snap.metadata?.hasPendingWrites) return; // our own change on its way
    const stored = snap.data()?.pins, theirs = validPins(stored);
    sync.ready = true;
    const owner = pinFlag(PINS_OWNER_KEY);
    if (owner === uid) {
      if (stored && JSON.stringify(theirs) === JSON.stringify(PINS)) pinFlag(PINS_UNSENT_KEY, null); // it has arrived
      else if (sync.sending) return; // about to be replaced by the change on its way
      else if (pinFlag(PINS_UNSENT_KEY) || (!stored && PINS.length)) pushPins();
      else setPins(theirs);
      return;
    }
    const all = owner ? theirs : theirs.concat(PINS.filter(p => !theirs.some(t => samePin(t, p))));
    pinFlag(PINS_OWNER_KEY, uid);
    pinFlag(PINS_UNSENT_KEY, null);
    const kept = capPins(all);
    if (kept.length < all.length) toast(`Each list of My Buses holds ${MAX_PINS} buses, so not all from this device were added.`);
    setPins(kept);
    if (PINS.length > theirs.length) pushPins();
  }, e => logError('syncing pins', e)); // the pins on this device keep working
}

function stopPinSync() {
  _pinSync?.stop?.();
  _pinSync = null;
}

// The account is being deleted, and its pins with it
function forgetPins() {
  stopPinSync();
  pinFlag(PINS_UNSENT_KEY, null);
  setPins([]);
}

// Nobody is signed in: pins that belong to an account leave with it, unless they never got there
function pinsSignedOut() {
  stopPinSync();
  if (!pinFlag(PINS_OWNER_KEY)) return;
  const unsent = pinFlag(PINS_UNSENT_KEY);
  pinFlag(PINS_OWNER_KEY, null);
  pinFlag(PINS_UNSENT_KEY, null);
  if (!unsent) {
    setPins([]);
    try { localStorage.removeItem(PIN_TIMES_KEY); } catch(e) { logError('removing saved times', e); }
  }
}

function updatePinButtons() {
  document.querySelectorAll('[data-pin]').forEach(btn => {
    const [stop, svc] = btn.dataset.pin.split('|');
    const on = isPinned(stop, svc), label = on ? 'Change in My Buses' : 'Add to My Buses';
    btn.classList.toggle('on', on);
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', on);
  });
}

// ── MY BUSES PANEL ──
// At the top of the Saved tab.
function showMyBuses() {
  if (currentTab !== 'favs') return;
  if (!PINS.some(p => isHome(p) === showsHome())) _pinsEditing = false;
  renderMyBuses();
  pinsTick();
}

// The next buses of a pin as { mins, bus }, or null if its times have not been loaded
function pinTimes(p) {
  const services = _pinArrivals[p.stop];
  if (!services) return null;
  const s = services.find(x => x.ServiceNo === p.svc);
  const times = s ? nextBuses(s).filter(b => Date.now() - new Date(b.EstimatedArrival) < 90000) // not those that have left
    .map(bus => ({ mins: Math.max(0, minsFrom(bus.EstimatedArrival)), bus })) : [];
  // Nothing left of older times says nothing about now: new ones are on their way
  return !times.length && !_pinsFailed && Date.now() - _pinStopAt[p.stop] > 2 * ARRIVALS_REFRESH_MS ? null : times;
}

// Instead of times: why there are none
function pinStatus(p) {
  if (_pinsFailed) return 'No Connection';
  const t = stopTimesOf(p.stop, p.svc);
  return t ? notRunningText(t) : 'No Times Now';
}

// Where a pin's buses go by the timetable, for when none is on its way to tell. Undefined if that is not known.
function pinTimetabled(p) {
  const t = stopTimesOf(p.stop, p.svc);
  return (t && ALL_SERVICES?.[`${normalizeServiceNo(p.svc)}-${t.d}`]) || undefined;
}

function pinRowHtml(p) {
  const times = pinTimes(p), skip = newsSkipHere(p.svc, p.stop);
  const info = ALL_SERVICES?.[normalizeServiceNo(p.svc) + '-1'] || ALL_SERVICES?.[normalizeServiceNo(p.svc) + '-2'];
  const { from, to, dir } = busPlaces(p.svc, p.stop, times?.[0]?.bus || pinTimetabled(p)), twoLoops = normalizeServiceNo(p.svc) in DUAL_LOOP_SVCS;
  const times_ = !times ? '<span class="pin-none">…</span>' : !times.length ? `<span class="pin-none">${pinStatus(p)}</span>`
    : `<span class="bus-times">${times.map(({ mins, bus }, i) => busTimeHtml({ ...arrivalText(mins), icon: busIcon(bus), tag: twoLoops ? dualLoopVisitLabel(p.svc, bus.VisitNumber) : '' }, i)).join('')}</span>`;
  const next = times?.[0], nextText = next ? `, ${[next.mins ? `in ${next.mins} min` : 'arriving', TYPE_TEXT[next.bus.Type], LOAD_TEXT[next.bus.Load]].filter(Boolean).join(', ')}` : '';
  return `<div class="pin-row${_pinsEditing ? ' editing' : ''}" data-svc="${escapeHtml(p.svc)}">
    <div class="pin-main">
      <button class="bus-num-col ${opClass(info?.Operator || '', false)}" onclick="goToService(${jsArg(p.svc)}, '${p.stop}'${dir ? `, ${dir}` : ''})" title="See the Route" aria-label="Bus ${escapeHtml(p.svc)}${escapeHtml(pillAria(to))}, see the route">${pillText(escapeHtml(formatSvcNo(normalizeServiceNo(p.svc))), escapeHtml(from), escapeHtml(to))}</button>
      ${_pinsEditing ? '' : `<button class="pin-times" onclick="quickLoad('${p.stop}')" aria-label="Bus ${escapeHtml(p.svc)}${nextText}, open stop">${times_}</button>`}
    </div>
    ${_pinsEditing
      ? `<button class="secondary-btn pin-move" onclick="movePin('${p.stop}','${p.svc}',${isHome(p)})" aria-label="Move bus ${escapeHtml(p.svc)} to ${pinListName(!isHome(p))}"><i class="fa-solid ${isHome(p) ? 'fa-person-walking' : 'fa-house'}"></i> Move to ${pinListName(!isHome(p))}</button>
        <button class="pin-btn" onclick="togglePin('${p.stop}','${p.svc}',${isHome(p)})" title="Remove" aria-label="Remove bus ${escapeHtml(p.svc)}"><i class="fa-solid fa-xmark"></i></button>`
      : `<button class="pin-btn" onclick="openAlertChoice('${p.stop}','${p.svc}')" title="Alert Me" aria-label="Alert Me Before Bus ${escapeHtml(p.svc)} arrives"><i class="fa-regular fa-bell"></i></button>`}
    ${skip ? `<div class="bus-skip"><i class="fa-solid fa-triangle-exclamation"></i> Skips This Stop: ${escapeHtml(newsWhen(skip))}</div>` : ''}
    ${times?.length ? lastBusHtml(p.stop, p.svc, dir) : ''}
  </div>`;
}

function renderMyBuses() {
  const box = document.getElementById('my-buses');
  if (!box || _pinDrag?.on) return; // drawn again when it is dropped
  if (!PINS.length) {
    box.innerHTML = `<h2>My Buses</h2><p class="empty-note">Live times for the buses you take most. Open a stop, tap a bus, then tap My Buses. Keep one list for Going Out and one for Going Home.</p>
      <button class="secondary-btn" onclick="switchTab('stop')">Find a Stop</button>`;
    return;
  }
  const home = showsHome(), pins = PINS.filter(p => isHome(p) === home), stops = [...new Set(pins.map(p => p.stop))];
  box.innerHTML = `<div class="pins-head"><h2>My Buses</h2>
      <span id="pins-age"></span>
      ${pins.length ? `<button class="pins-edit" onclick="_pinsEditing=!_pinsEditing;renderMyBuses()">${_pinsEditing ? 'Done' : 'Edit'}</button>` : ''}</div>
    <div class="dir-toggle pin-lists">${[false, true].map(h => `<button class="dir-btn${h === home ? ' active' : ''}" aria-pressed="${h === home}" onclick="choosePinList(${h})">${pinListName(h)}</button>`).join('')}</div>
    ${_pinsEditing && pins.length > 1 ? '<p class="page-hint">Press and hold a stop or bus, then drag it to change the order.</p>' : ''}
    ${pins.length ? '' : `<p class="empty-note">No buses for ${pinListName(home)} yet. Open a stop, tap a bus, tap My Buses, then choose ${pinListName(home)}.</p>
      <button class="secondary-btn" onclick="switchTab('stop')">Find a Stop</button>`}
    ${stops.map(code => `<div class="pin-stop" data-stop="${code}"><button class="pin-stop-name" onclick="quickLoad('${code}')" title="Open Stop">${escapeHtml(stopByCode(code)?.Description || 'Stop ' + code)} <span>${code}</span></button>
      ${pins.filter(p => p.stop === code).map(pinRowHtml).join('')}</div>`).join('')}`;
  updatePinsAge();
}

// ── CHANGING THE ORDER ──
// Press and hold, then drag: a stop with its buses, or one bus among several at the same stop. Moving before the hold is
// over is scrolling, and letting go before it is a tap.
const PIN_HOLD_MS = 400, PIN_HOLD_SLOP = 8, PIN_EDGE = 90;
let _pinDrag = null; // { el, items, x, y, pageY, timer, on }
let _pinDropAt = 0;

function pinDragStart(e) {
  if (_pinDrag || e.button > 0 || e.isPrimary === false || e.target.closest('.pin-btn, .pin-move')) return;
  const card = e.target.closest('.pin-stop'), row = e.target.closest('.pin-row');
  if (!card) return;
  const el = row && card.querySelectorAll('.pin-row').length > 1 ? row : card;
  if (el === card && document.querySelectorAll('#my-buses .pin-stop').length < 2) return;
  _pinDrag = { el, items: el === row ? '.pin-row' : '.pin-stop', x: e.clientX, y: e.clientY, timer: setTimeout(pinLift, PIN_HOLD_MS) };
}
function pinLift() {
  const d = _pinDrag;
  if (!d?.el.isConnected) { _pinDrag = null; return; } // drawn again meanwhile
  d.on = true;
  d.pageY = d.y + window.scrollY;
  d.el.classList.add('lifted');
  try { navigator.vibrate?.(15); } catch(e) { logError('vibrating', e); }
  requestAnimationFrame(pinDragFrame);
}
function pinDragMove(e) {
  const d = _pinDrag;
  if (!d || e.isPrimary === false) return;
  if (!d.on && Math.hypot(e.clientX - d.x, e.clientY - d.y) > PIN_HOLD_SLOP) { pinDragEnd(); return; }
  d.y = e.clientY;
  if (d.on) pinPlace();
}
// Keeps the lifted item under the finger, and moves its neighbours out of the way. The lifted element itself never
// changes place in the document, as that would end the touch.
function pinPlace() {
  const d = _pinDrag, y = () => d.y + window.scrollY - d.pageY;
  const swap = (other, before) => {
    const top = d.el.offsetTop;
    if (before) d.el.after(other); else d.el.before(other);
    d.pageY += d.el.offsetTop - top;
  };
  const beside = way => { let n = d.el; do n = n[way]; while (n && !n.matches(d.items)); return n; };
  for (let n; (n = beside('previousElementSibling')) && y() < -(n.offsetHeight / 2);) swap(n, true);
  for (let n; (n = beside('nextElementSibling')) && y() > n.offsetHeight / 2;) swap(n, false);
  d.el.style.transform = `translateY(${y()}px)`;
}
// Scrolls the page while the item is held near its top or bottom
function pinDragFrame() {
  const d = _pinDrag;
  if (!d?.on) return;
  const low = window.innerHeight - PIN_EDGE - 60; // above the bar with the tabs
  const by = d.y < PIN_EDGE ? d.y - PIN_EDGE : d.y > low ? d.y - low : 0;
  if (by) { window.scrollBy(0, Math.max(-12, Math.min(12, by / 5))); pinPlace(); }
  requestAnimationFrame(pinDragFrame);
}
function pinDragEnd() {
  const d = _pinDrag;
  if (!d) return;
  clearTimeout(d.timer);
  _pinDrag = null;
  if (!d.on) return;
  _pinDropAt = Date.now();
  const home = showsHome();
  const order = [...document.querySelectorAll('#my-buses .pin-stop')].flatMap(card =>
    [...card.querySelectorAll('.pin-row')].map(row => newPin(card.dataset.stop, row.dataset.svc, home)));
  const next = PINS.filter(p => isHome(p) !== home).concat(order);
  // Only a new order of the same buses is saved: the account may have changed them meanwhile
  const same = next.length === PINS.length && next.every(p => PINS.some(q => samePin(p, q)));
  const before = PINS.filter(p => isHome(p) === home);
  if (same && JSON.stringify(order) !== JSON.stringify(before)) {
    PINS = next;
    try { localStorage.setItem(PINS_KEY, JSON.stringify(PINS)); } catch(e) { logError('saving pins', e); }
    pushPins();
  }
  renderMyBuses();
}
function startPinDragging() {
  const box = document.getElementById('my-buses');
  if (!box) return;
  box.addEventListener('pointerdown', pinDragStart);
  window.addEventListener('pointermove', pinDragMove);
  window.addEventListener('pointerup', pinDragEnd);
  window.addEventListener('pointercancel', pinDragEnd); // the browser took the touch for scrolling
  box.addEventListener('touchmove', e => { if (_pinDrag?.on) e.preventDefault(); }, { passive: false }); // no scrolling
  box.addEventListener('contextmenu', e => { if (_pinDrag) e.preventDefault(); });
  box.addEventListener('click', e => { // letting go after a hold is not a tap
    if (_pinDrag?.on || Date.now() - _pinDropAt < 400) { e.preventDefault(); e.stopPropagation(); }
  }, true);
}

function updatePinsAge() {
  const el = document.getElementById('pins-age');
  const at = shownPinsAt();
  if (el) el.textContent = (_pinsFailed ? 'No Connection. ' : '') + (at ? ageText(at) : '');
}

// Arrivals for several stops in one request: { code: Services }. Stops that failed are left out.
async function fetchArrivalsFor(codes) {
  const res = await fetch(`${PROXY_URL}?endpoint=BusArrivals&stops=${codes.join(',')}`, { headers: await getProxyHeaders() });
  if (!res.ok) throw new Error('arrivals ' + res.status);
  const got = (await res.json()).stops || {};
  return Object.fromEntries(codes.filter(c => got[c]?.Services).map(c => [c, got[c].Services]));
}

// Runs every 5 s: refreshes the panel while it is on screen
async function pinsTick() {
  const box = document.getElementById('my-buses');
  const stops = shownPinStops();
  if (!stops.length || !box?.offsetParent || document.hidden) return;
  updatePinsAge();
  if (_pinsBusy || Date.now() - _pinsTried < ARRIVALS_REFRESH_MS) return;
  _pinsBusy = true;
  _pinsTried = Date.now();
  try {
    const got = await fetchArrivalsFor(stops);
    _pinsFailed = false;
    if (Object.keys(got).length) {
      _pinArrivals = { ..._pinArrivals, ...got };
      for (const code of Object.keys(got)) _pinStopAt[code] = Date.now();
      savePinTimes();
    }
    stops.forEach(loadStopTimes);
    const focus = [...box.querySelectorAll('button')].indexOf(document.activeElement);
    renderMyBuses();
    if (focus >= 0) box.querySelectorAll('button')[focus]?.focus({ preventScroll: true });
  } catch(e) {
    logError('loading My Buses', e); // the old times stay, with their age
    _pinsFailed = true;
    renderMyBuses();
  } finally {
    _pinsBusy = false;
    if (!_pinsTried) pinsTick(); // the other list was opened, or a bus was added, meanwhile
  }
}

// ── ARRIVAL ALERT ──
// One alert at a time, of this kind or an alight alert (alight-alert.js). It follows a particular bus: LTA only sends
// arrival times, so between requests the bus is
// recognised as the one whose new time is closest to its last one.
const ALERT_POLL_MS = 20000, ALERT_MATCH_MS = 6 * 60000, ALERT_CHOICES = [2, 5, 10];
let _alert = null; // { stop, svc, mins, eta, name, polledAt }
let _alertAudio = null, _wakeLock = null;

function nextBuses(service) {
  return [service.NextBus, service.NextBus2, service.NextBus3].filter(b => b?.EstimatedArrival);
}
function busEtas(service) {
  return nextBuses(service).map(b => b.EstimatedArrival);
}
// The time of the followed bus in a new list, or null if it is no longer there (passed, or dropped by LTA)
function matchBus(etas, last) {
  const best = etas.map(t => new Date(t).getTime()).sort((a, b) => Math.abs(a - last) - Math.abs(b - last))[0];
  return best !== undefined && Math.abs(best - last) <= ALERT_MATCH_MS ? best : null;
}

async function openAlertChoice(stop, svc) {
  let service;
  try { service = (await fetchArrivalsFor([stop]))[stop]?.find(s => s.ServiceNo === svc); } catch(e) { logError('loading times for an alert', e); }
  const etas = service ? busEtas(service) : [];
  if (!etas.length) { toast(`No arrival times for bus ${escapeHtml(svc)} right now`); return; }
  // For each choice, the first bus that is still further away than that
  const options = ALERT_CHOICES.map(mins => ({ mins, eta: etas.find(t => minsFrom(t) > mins) })).filter(o => o.eta);
  if (!options.length) { toast('The buses listed are already very close'); return; }
  const name = formatSvcNo(normalizeServiceNo(svc));
  document.getElementById('alert-title').textContent = `Alert Me Before Bus ${name}`;
  document.getElementById('alert-stop').textContent = stopByCode(stop)?.Description || 'Stop ' + stop;
  document.getElementById('alert-options').innerHTML = options.map(o =>
    `<button class="alert-option" onclick="startAlert('${stop}','${svc}',${o.mins},${new Date(o.eta).getTime()})"><b>${o.mins} min Before</b><span>Bus Arriving in ${minsFrom(o.eta)} min</span></button>`).join('');
  document.getElementById('alert-modal').style.display = 'flex';
}
function closeAlertChoice() { document.getElementById('alert-modal').style.display = 'none'; }

// What every alert needs. Sound and notifications have to be set up during a tap to be allowed.
function prepareAlert() {
  try { _alertAudio ||= new (window.AudioContext || window.webkitAudioContext)(); _alertAudio.resume(); } catch(e) { logError('preparing alert sound', e); }
  if (window.Notification?.permission === 'default') Notification.requestPermission().catch(() => {});
  holdScreen();
  renderAlertBar();
}

function startAlert(stop, svc, mins, eta) {
  closeAlertChoice();
  cancelAlert();
  _alert = { stop, svc, mins, eta, name: formatSvcNo(normalizeServiceNo(svc)), polledAt: Date.now() };
  prepareAlert();
}
function cancelAlert() {
  _alert = null;
  stopAlightAlert();
  _wakeLock?.release().catch(() => {});
  _wakeLock = null;
  renderAlertBar();
}

// A locked phone pauses web pages, so the screen is kept on while an alert is waiting (where the browser allows it)
async function holdScreen() {
  if (!(_alert || _alight) || document.hidden || !navigator.wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (_alert || _alight) _wakeLock = lock; else lock.release();
  } catch(e) { logError('keeping the screen on', e); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { holdScreen(); alertTick(); } });

function renderAlertBar() {
  const bar = document.getElementById('alert-bar');
  if (!bar) return;
  bar.style.display = _alert || _alight ? 'flex' : 'none';
  if (!_alert && !_alight) return;
  document.getElementById('alert-bar-text').textContent = _alight ? alightText() :
    `Bus ${_alert.name} in ${Math.max(0, minsFrom(_alert.eta))} min · Alert at ${_alert.mins} min. Keep ShiokBus open.`;
}

// Runs every 5 s while an alert is set
async function alertTick() {
  const a = _alert;
  if (!a) return;
  if (Date.now() - a.polledAt >= ALERT_POLL_MS) {
    a.polledAt = Date.now();
    try {
      const service = (await fetchArrivalsFor([a.stop]))[a.stop]?.find(s => s.ServiceNo === a.svc);
      const eta = service && matchBus(busEtas(service), a.eta);
      if (eta) a.eta = eta;
    } catch(e) { logError('updating the alert', e); } // carries on counting down from the last known time
  }
  if (_alert !== a) return; // cancelled or replaced meanwhile
  if (minsFrom(a.eta) <= a.mins) fireAlert(); else renderAlertBar();
}

function fireAlert() {
  const a = _alert, mins = Math.max(0, minsFrom(a.eta));
  const title = mins ? `Bus ${a.name} is ${mins} min away` : `Bus ${a.name} is arriving`;
  cancelAlert();
  soundAlert(title, stopByCode(a.stop)?.Description || 'Stop ' + a.stop, '/?stop=' + a.stop);
}

function soundAlert(title, body, url) {
  toast(`<i class="fa-solid fa-bell"></i> ${escapeHtml(title)}<br>${escapeHtml(body)}`, 15000);
  navigator.vibrate?.([300, 150, 300, 150, 300]);
  try {
    for (const at of [0, .35, .7]) {
      const o = _alertAudio.createOscillator(), g = _alertAudio.createGain(), t = _alertAudio.currentTime + at;
      o.frequency.value = 880; g.gain.setValueAtTime(.25, t); g.gain.exponentialRampToValueAtTime(.001, t + .3);
      o.connect(g).connect(_alertAudio.destination); o.start(t); o.stop(t + .3);
    }
  } catch(e) { logError('playing alert sound', e); }
  if (window.Notification?.permission === 'granted') {
    // Android only allows notifications through the service worker
    navigator.serviceWorker?.ready.then(reg => reg.showNotification(title, {
      body, icon: '/assets/icon-192.png', tag: 'arrival', data: { url } })).catch(e => logError('showing notification', e));
  }
}

// ── INSTALLING ──
let _installPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); _installPrompt = e; renderInstallRow(); });
window.addEventListener('appinstalled', () => { _installPrompt = null; renderInstallRow(); });

// Settings row: a button where the browser offers installing, instructions on iPhone, nothing otherwise
function renderInstallRow() {
  const el = document.getElementById('settings-install');
  if (!el) return;
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;
  const iPhone = /iPhone|iPad/.test(navigator.userAgent || '');
  el.innerHTML = installed ? '' : _installPrompt
    ? '<button class="settings-signin-btn" onclick="installApp()"><i class="fa-solid fa-mobile-screen"></i> Add ShiokBus to Home Screen</button>'
    : iPhone ? '<div class="settings-tip">To add ShiokBus to your home screen, tap Share in Safari, then Add to Home Screen.</div>' : '';
}
async function installApp() {
  const prompt = _installPrompt;
  _installPrompt = null; // it can only be used once
  if (prompt) await prompt.prompt();
  renderInstallRow();
}

function startMyBuses() {
  restorePinTimes();
  startPinDragging();
  setInterval(pinsTick, 5000);
  setInterval(alertTick, 5000);
  renderInstallRow();
  navigator.serviceWorker?.register('/sw.js').catch(e => logError('registering service worker', e));
}
