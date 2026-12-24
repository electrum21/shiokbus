// search.js: Tabs, search history, service list, stop and service search.
// ── SEARCH MODE ──
let currentTab = 'service';
let lastStopCode = null; // tracks the actual stop code regardless of input display text
const HISTORY_KEY_SERVICES  = 'shiokbus_history_services';
const HISTORY_KEY_STOPS     = 'shiokbus_history_stops';
const HISTORY_STORE_MAX     = 10; // max items kept in localStorage per type
const HISTORY_DISPLAY_MAX   = 5;  // max items shown in dropdown
const _LEGACY_HISTORY_KEY   = 'shiokbus_commute_history';

// One-time migration: move legacy unified history into separate stores
(function _migrateHistory() {
  try {
    const raw = localStorage.getItem(_LEGACY_HISTORY_KEY);
    if (!raw) return;
    const old = JSON.parse(raw);
    if (!Array.isArray(old) || !old.length) { localStorage.removeItem(_LEGACY_HISTORY_KEY); return; }
    const svcs  = old.filter(h => h.type === 'service').slice(0, HISTORY_STORE_MAX);
    const stops = old.filter(h => h.type === 'stop').slice(0, HISTORY_STORE_MAX);
    if (svcs.length)  localStorage.setItem(HISTORY_KEY_SERVICES, JSON.stringify(svcs));
    if (stops.length) localStorage.setItem(HISTORY_KEY_STOPS,    JSON.stringify(stops));
    localStorage.removeItem(_LEGACY_HISTORY_KEY);
  } catch(e) { logError('migrating search history', e); }
})();

function _loadHistory(key) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch(e) {
    return [];
  }
}

function _saveHistory(key, items) {
  // Enforce storage cap and purge excess
  const capped = items.slice(0, HISTORY_STORE_MAX);
  try { localStorage.setItem(key, JSON.stringify(capped)); } catch(e) { logError('saving search history', e); }
}

function _historyKey(item) {
  return item?.type === 'service' ? HISTORY_KEY_SERVICES : HISTORY_KEY_STOPS;
}

function addCommuteHistory(item) {
  if (!item?.type || !item?.key) return;
  const key = _historyKey(item);
  const current = _loadHistory(key);
  // Deduplicate by item key, newest first, then cap at HISTORY_STORE_MAX
  const next = [
    { ...item, ts: Date.now() },
    ...current.filter(h => h.key !== item.key)
  ].slice(0, HISTORY_STORE_MAX);
  _saveHistory(key, next);
}

function removeCommuteHistory(itemKey) {
  // Remove from whichever store contains the key
  [HISTORY_KEY_SERVICES, HISTORY_KEY_STOPS].forEach(storeKey => {
    const items = _loadHistory(storeKey);
    const filtered = items.filter(h => h.key !== itemKey);
    if (filtered.length !== items.length) _saveHistory(storeKey, filtered);
  });
}

function serviceHistorySub(svc) {
  const svcNorm = normalizeServiceNo(svc);
  const info1 = ALL_SERVICES?.[svcNorm + '-1'] || null;
  const info2 = ALL_SERVICES?.[svcNorm + '-2'] || null;
  if (!info1) return '';
  const orig = info1.OriginCode ? (stopName(info1.OriginCode) || info1.OriginCode) : '';
  const dest = info1.DestinationCode ? (stopName(info1.DestinationCode) || info1.DestinationCode) : '';
  const isLoop = info1 && !info2 && (info1.OriginCode === info1.DestinationCode || !!info1.LoopDesc);
  const isBidi = !!info2;
  const isDualLoop = (svc in DUAL_LOOP_SVCS) || (isBidi && info1 && info2
    && info1.OriginCode && info1.OriginCode === info1.DestinationCode
    && info2.OriginCode && info2.OriginCode === info2.DestinationCode
    && info1.OriginCode === info2.OriginCode);
  const midpoint = LOOP_SVC_MIDPOINTS[svc];
  const loopDesc = midpoint
    ? (/int|stn|hub|ter|ctr|zoo|wetland reserve/i.test(midpoint.Description) ? midpoint.Description : midpoint.RoadName)
    : (info1?.LoopDesc || '');
  const isPrivate = !!(info1?._isPrivate || info2?._isPrivate);
  if (info1?._isNtu) return ntuLoopLabel(info1, orig);
  if (info1?._isNus) return nusLoopLabel(info1, orig);
  if (isPrivate) {
    const origDesc = info1?.OriginDesc || orig;
    const destDesc = info1?.DestinationDesc || dest;
    return isBidi ? `${origDesc} ↔ ${destDesc}` : `${origDesc} → ${destDesc}`;
  }
  if (!orig) return '';
  if (isDualLoop) {
    const dualData = DUAL_LOOP_SVCS[svc] || {};
    const loop1 = dualData.dir1 || info1.LoopDesc || '';
    const loop2 = dualData.dir2 || info2?.LoopDesc || '';
    const loops = [loop1, loop2].filter(Boolean).join(' / ');
    return loops ? `${orig} ↻ via ${loops}` : `${orig} ↻`;
  }
  if (isBidi) return `${orig} ↔ ${dest}`;
  if (isLoop) return loopDesc ? `${orig} ↻ via ${loopDesc}` : `${orig} ↻`;
  return `${orig} → ${dest}`;
}

function rememberStopHistory(code) {
  const stop = stopByCode(code);
  addCommuteHistory({
    type: 'stop',
    key: 'stop_' + code,
    id: code,
    name: stop?.Description || 'Bus Stop ' + code,
    sub: [stop?.RoadName].filter(Boolean).join(' · ')
  });
}

function rememberServiceHistory(svc) {
  addCommuteHistory({
    type: 'service',
    key: 'svc_' + svc,
    id: svc,
    name: 'Service ' + formatSvcNo(svc),
    sub: serviceHistorySub(svc)
  });
}

function recentHistory(type) {
  const key = type === 'service' ? HISTORY_KEY_SERVICES : HISTORY_KEY_STOPS;
  return _loadHistory(key).slice(0, HISTORY_DISPLAY_MAX);
}

function showRecentServices() {
  const input = document.getElementById('serviceInput');
  const dd = document.getElementById('svc-dropdown');
  if (!input || !dd || input.value.trim()) return;
  const recent = recentHistory('service');
  if (!recent.length) { dd.className = 'stop-name-results'; return; }
  dd.innerHTML = `<div class="recent-drop-header">Recently searched</div>` + recent.map(h => {
    const { opCls = '', pillStyle = '' } = ALL_SERVICES ? buildServiceRowInner(h.id) : {};
    return `
    <div class="svc-drop-item recent-drop-item" style="display:flex;align-items:center" onclick="selectService('${String(h.id).replace(/'/g, "\\'")}')">
      <span class="svc-drop-num ${opCls}" ${pillStyle}>${formatSvcNo(h.id)}</span>
      <span class="svc-drop-cat" style="flex:1">${escapeHtml(h.sub || serviceHistorySub(h.id) || 'Service ' + formatSvcNo(h.id))}</span>
      <button class="recent-remove-btn" onclick="event.stopPropagation();removeCommuteHistory('${String(h.key).replace(/'/g, "\\'")}');showRecentServices()" title="Remove"><i class="fa-solid fa-xmark"></i></button>
    </div>`
    }).join('');
  dd.className = 'stop-name-results open';
}

function showRecentStops() {
  const input = document.getElementById('stopInput');
  const box = document.getElementById('unifiedResults');
  if (!input || !box || input.value.trim()) return;
  const recent = recentHistory('stop');
  if (!recent.length) { closeUnified(); return; }
  box.className = 'stop-name-results open';
  box.innerHTML = `<div class="recent-drop-header">Recently searched</div>` + recent.map(h => `
  <div class="sn-item recent-drop-item" style="display:flex;align-items:center" onclick="selectRecentStop('${String(h.id).replace(/'/g, "\\'")}','${String(h.name || '').replace(/'/g, "\\'")}')">
    <div class="sn-code">${escapeHtml(h.id || '')}</div>
    <div class="sn-info" style="flex:1">
      <div class="sn-name">${escapeHtml(h.name || 'Bus Stop ' + h.id)}</div>
      ${h.sub ? `<div class="sn-road">${escapeHtml(h.sub)}</div>` : ''}
    </div>
    <button class="recent-remove-btn" onclick="event.stopPropagation();removeCommuteHistory('${String(h.key).replace(/'/g, "\\'")}');showRecentStops()" title="Remove"><i class="fa-solid fa-xmark"></i></button>
  </div>`).join('');
}

function selectRecentStop(code, name) {
  const input = document.getElementById('stopInput');
  if (input) input.value = name || code;
  lastStopCode = code;
  closeUnified();
  document.getElementById('quickChips').style.display = 'none';
  document.getElementById('nearbySection').style.display = 'none';
  doSearch();
}

function switchTab(tab) {
  currentTab = tab;
  ['stop','service','plan','map','news'].forEach(t => {
    const mode = document.getElementById('mode-'+t);
    const tabBtn = document.getElementById('tab-'+t);
    if (mode) mode.style.display = t===tab ? 'block' : 'none';
    if (tabBtn) tabBtn.classList.toggle('active', t===tab);
  });
  if (tab === 'service' && ALL_SERVICES) {
    const browseList = document.getElementById('svc-browse-list');
    if (browseList && !browseList.children.length) renderServiceBrowseList();
  }
  const resultsService = document.getElementById('results-service');
  const resultsStop = document.getElementById('results-stop');
  if (resultsService) resultsService.style.display = tab==='service' ? 'block' : 'none';
  if (resultsStop) resultsStop.style.display = tab==='stop' ? 'block' : 'none';
  if (tab === 'service') {
    setServiceBrowseVisible(!resultsService || !resultsService.innerHTML.trim());
  }
  updateTrainAlertBanner();
  const favMode = document.getElementById('mode-favs');
  const favTab = document.getElementById('tab-favs');
  if (favMode) favMode.style.display = tab==='favs' ? 'block' : 'none';
  if (favTab) favTab.classList.toggle('active', tab==='favs');
  document.getElementById('news-btn')?.classList.toggle('active', tab==='news');
  if (tab === 'news') { loadNews(); renderNews(); }
  closeUnified();
  if (window.map3d) window.map3d.onTab(tab);
  else if (tab === 'map') loadMap3d();
  syncUrl();
}

// map3d.js is only needed on the Map tab, so it is fetched the first time that tab is opened.
let _map3dLoading = false;
function loadMap3d() {
  if (_map3dLoading) return;
  _map3dLoading = true;
  const hud = document.getElementById('map3d-hud');
  if (hud) hud.textContent = 'Loading map…';
  const js = document.createElement('script');
  js.src = document.getElementById('mode-map').dataset.script;
  js.onload = () => window.map3d?.onTab(currentTab); // the user may have switched tabs meanwhile
  js.onerror = () => {
    _map3dLoading = false; // opening the tab again retries
    js.remove();
    if (hud) hud.textContent = 'Map could not be loaded. Open the Map tab again to retry.';
  };
  document.head.appendChild(js);
}

// ── STOP CODE SEARCH ──
function quickLoad(code) { switchTab('stop'); document.getElementById('stopInput').value = code; lastStopCode = code; document.getElementById('nearbySection').style.display = 'none'; closeUnified(); doSearch(); }

// Builds the inner markup (badge + route description) for a single service row.
// Shared by the live search dropdown and the persistent "All Services" browse list.
function buildServiceRowInner(svc) {
  const info1 = ALL_SERVICES[svc + '-1'] || null;
  const info2 = ALL_SERVICES[svc + '-2'] || null;
  const op = (info1?.Operator || info2?.Operator || '').toUpperCase();
  const opCls = opClass(op, !!(info1?._isPrivate||info2?._isPrivate));
  const orig = info1?.OriginCode ? (stopName(info1.OriginCode) || info1.OriginCode) : '';
  const dest = info1?.DestinationCode ? (stopName(info1.DestinationCode) || info1.DestinationCode) : '';
  const isLoop = info1 && !info2 && (info1.OriginCode === info1.DestinationCode || !!info1.LoopDesc);
  const isBidi = !!info2;
  // Dual-loop: two directions both starting and ending at the same terminal
  // Prefer build-time set; fall back to runtime detection
  const isDualLoop = (svc in DUAL_LOOP_SVCS) || (isBidi && info1 && info2
    && info1.OriginCode && info1.OriginCode === info1.DestinationCode
    && info2.OriginCode && info2.OriginCode === info2.DestinationCode
    && info1.OriginCode === info2.OriginCode);
  const midpoint = LOOP_SVC_MIDPOINTS[svc];
  const loopDesc = midpoint ? (/int|stn|hub|ter|ctr|zoo|wetland reserve/i.test(midpoint.Description) ? midpoint.Description : midpoint.RoadName)
: (info1?.LoopDesc || '');
  const isPrivate = !!(info1?._isPrivate || info2?._isPrivate);
  let route = '';
  if (info1?._isNtu) {
    route = ntuLoopLabel(info1, orig);
  } else if (info1?._isNus) {
    route = nusLoopLabel(info1, orig);
  } else if (isPrivate) {
    const origDesc = info1?.OriginDesc || orig;
    const destDesc = info1?.DestinationDesc || dest;
    route = isBidi ? `${origDesc} ↔ ${destDesc}` : `${origDesc} → ${destDesc}`;
  } else if (orig) {
    if (isDualLoop) {
      const dualData = DUAL_LOOP_SVCS[svc] || {};
      const loop1 = dualData.dir1 || info1.LoopDesc || '';
      const loop2 = dualData.dir2 || info2?.LoopDesc || '';
      const loops = [loop1, loop2].filter(Boolean).join(' / ');
      route = loops ? `${orig} ↻ via ${loops}` : `${orig} ↻`;
    } else if (isBidi) route = `${orig} ↔ ${dest}`;
    else if (isLoop) route = loopDesc ? `${orig} ↻ via ${loopDesc}` : `${orig} ↻`;
    else route = `${orig} → ${dest}`;
  }
  const ntuColor = (info1?._isNtu && info1.Color) || (info2?._isNtu && info2.Color)
    || (info1?._isNus && info1.Color) || (info2?._isNus && info2.Color) || ''; // NTU / NUS route colour
  const nusFg = (info1?._isNus && info1.TextColor) || (info2?._isNus && info2.TextColor) || '';
  const pillStyle = ntuColor ? `style="background:${ntuColor}${nusFg ? `;color:${nusFg}` : ''}"` : '';
  return { opCls, route, pillStyle };
}

function allServiceNumbersSorted() {
  if (!ALL_SERVICES) return [];
  const seen = new Set();
  const list = [];
  Object.keys(ALL_SERVICES).forEach(k => {
    const svcNo = k.split('-')[0];
    if (!seen.has(svcNo) && !EXCLUDED_SERVICES.has(svcNo.replace(/^0+/, '').toUpperCase())) {
      seen.add(svcNo);
      list.push(svcNo);
    }
  });
  list.sort((a, b) => {
    const aNum = parseInt(a), bNum = parseInt(b);
    if (!isNaN(aNum) && !isNaN(bNum)) {
      if (aNum !== bNum) return aNum - bNum;
      return a.localeCompare(b); // e.g. "950" before "950e"
    }
    return a.localeCompare(b);
  });
  return list;
}

// Renders the always-visible, ascending-order, colour-coded list of every
// bus service below the service search bar. Pass a filter string to narrow
// the list down to services whose number starts with it (used while typing
// in the search bar); omit it (or pass '') to show every service.
// Startup calls this once per data source, so an unchanged list is not rebuilt.
let _browseKey = null;
let _privateInjects = 0; // bumped when injectPrivateIntoServices() edits ALL_SERVICES in place
function renderServiceBrowseList(filter) {
  const box = document.getElementById('svc-browse-list');
  if (!box) return;
  if (!ALL_SERVICES) {
    box.innerHTML = `<div class="svc-browse-empty"><i class="fa-solid fa-spinner fa-spin"></i> Loading services…</div>`;
    return;
  }
  const val = (filter || '').trim().toUpperCase();
  const key = [ALL_SERVICES, ALL_STOPS, LOOP_SVC_MIDPOINTS, DUAL_LOOP_SVCS, _privateInjects, val];
  if (_browseKey && key.every((v, i) => v === _browseKey[i])) return;
  _browseKey = key;
  let svcNos = allServiceNumbersSorted();
  if (val) svcNos = svcNos.filter(svcNo => svcNo.toUpperCase().startsWith(val));

  const header = document.querySelector('.svc-browse-title');
  if (header) header.textContent = val ? `${svcNos.length} service${svcNos.length === 1 ? '' : 's'} found` : 'All Services';

  if (!svcNos.length) {
    box.innerHTML = `<div class="svc-browse-empty">No services found.</div>`;
    return;
  }
  box.innerHTML = svcNos.map(svc => {
    const { opCls, route, pillStyle } = buildServiceRowInner(svc);
    return `<div class="svc-browse-item" onclick="selectService('${svc}')">
      <span class="svc-drop-num ${opCls}" ${pillStyle}>${formatSvcNo(svc)}</span>
      <span class="svc-drop-cat" style="display:flex;align-items:center;gap:0">${route}</span>
    </div>`;
  }).join('');
}

function onServiceInput() {
  const val = document.getElementById('serviceInput').value.trim().toUpperCase().replace(/^(\d+)E$/, '$1e');
  closeServiceDropdown();
  // Editing the number after a search starts a new one: put away the old route, which was covering the list
  const results = document.getElementById('results-service');
  if (results.innerHTML) {
    _svcReq++;
    _shownSvc = null; // the address keeps the old service until a new one is chosen, so Back returns to it
    results.innerHTML = '';
    setServiceBrowseVisible(true);
  }
  renderServiceBrowseList(val);
  showMyBuses(); // makes way while a number is typed
}

function selectService(svc) {
  document.getElementById('serviceInput').value = svc;
  closeServiceDropdown();
  renderServiceBrowseList();
  doServiceSearch();
}

function closeServiceDropdown() {
  document.getElementById('svc-dropdown').className = 'stop-name-results';
}

document.addEventListener('click', e => {
  if (!e.target.closest('#mode-service')) closeServiceDropdown();
});

let _stopReq = 0, _svcReq = 0; // latest request per tab: a slower, older response must not replace a newer one

async function doSearch() {
  const raw = document.getElementById('stopInput').value.trim();
  // Use lastStopCode if input matches the display name we set (i.e. not a raw code typed by user)
  const digits = raw.replace(/\D/g,'');
  const code = (lastStopCode && raw !== digits) ? lastStopCode : digits;
  if (!code) return;
  const req = ++_stopReq;
  lastStopCode = _shownStop = code;
  syncUrl();
  closeUnified();
  document.getElementById('quickChips').style.display = 'none';
  document.getElementById('results-stop').style.display = 'block';
  document.getElementById('results-stop').innerHTML =
    `<div class="loading-state"><div class="bus-loader"><i class="fa-solid fa-bus"></i></div><div class="loading-txt">Fetching arrivals…</div></div>`;
  try {
    const data = await fetchLTA(code);
    if (req !== _stopReq) return;
    const privateAtStop = getPrivateServicesForStop(code);
    if (privateAtStop.length && (!data.Services || !data.Services.length)) {
      data.Services = [];
    }
    render(code, data);
    rememberStopHistory(code);
    updateFavButtons();
    if (!stopByCode(code)) {
      fetchAllStops().then(() => {
        const desc = stopByCode(code)?.Description;
        if (desc) {
          const el = document.getElementById('stop-title-' + code);
          if (el) el.textContent = desc;
        }
      }).catch(e => logError('loading stops', e));
    }
  } catch(e) {
    if (req !== _stopReq) return;
    document.getElementById('results-stop').innerHTML = `<div class="error-card"><i class="fa-solid fa-triangle-exclamation"></i> ${e.message}</div>`;
  }
}

// ── BUS SERVICE SEARCH ──
let routeData = null; // { directions: [{dir, stops}], currentDir: 0 }
let _currentRouteData = null; // stored for addSvcFavFromRoute
let tripMap = null;        // Leaflet map for plan trip tab
let planStops = [];        // stops array for current route/dir
let planStopMap = {};      // stopMap for current route/dir
let planSunAnalysis = null;// sun analysis for current route/dir
let planBoardIdx = -1;
let planAlightIdx = -1;
let planCircular = false;  // true for NTU campus loops: the bus keeps circling, so any other stop is a valid alight
let planLastSegResults = []; // sun segments of the trip currently drawn (needed to redraw the map on theme change)

const EXCLUDED_SERVICES = new Set(['382']); // ServiceNo values normalized to uppercase
const SVC_DISPLAY_UPPER_E = new Set(['850e', '868e', '951e', '982e']);
function padCode(c) { return String(c).padStart(5, '0'); }

function formatSvcNo(svc) {
  return SVC_DISPLAY_UPPER_E.has((svc||'').toLowerCase()) ? svc.slice(0,-1) + 'E' : svc;
}
// Resolve operator CSS class, respecting private services' actual operator
function opClass(op, isPrivate) {
  const u = (op||'').toUpperCase();
  if (u === 'TTS') return 'op-tts';
  if (u === 'SBST' || u === 'SBS' || u.includes('SBS')) return 'op-sbs';
  if (u === 'GAS') return 'op-gas';
  if (u === 'SMRT') return 'op-smrt';
  if (u.includes('TONG TAR')) return 'op-tts';
  if (u === 'NTU') return 'op-ntu';
  if (u === 'NUS') return 'op-nus';
  return isPrivate ? 'op-private' : 'op-smrt';
}

function setServiceBrowseVisible(visible) {
  const header = document.querySelector('.svc-browse-header');
  const list = document.getElementById('svc-browse-list');
  if (header) header.style.display = visible ? '' : 'none';
  if (list) list.style.display = visible ? '' : 'none';
}

// Resolves true once the route is on screen (false if it failed or a newer search replaced it).
async function doServiceSearch() {
  closeServiceDropdown();
  const svc = document.getElementById('serviceInput').value.trim().toUpperCase().replace(/^(\d+)E$/, '$1e');
  if (!svc) return false;
  const req = ++_svcReq;
  _shownSvc = svc;
  syncUrl();
  if (EXCLUDED_SERVICES.has(svc.replace(/^0+/, '').toUpperCase())) {
    setServiceBrowseVisible(false);
    document.getElementById('results-service').style.display = 'block';
    document.getElementById('results-service').innerHTML = `<div class="error-card" style="text-align:center"><i class="fa-solid fa-triangle-exclamation"></i> No route found for service <strong>${escapeHtml(svc)}</strong>.</div>`;
    return false;
  }

  setServiceBrowseVisible(false);
  document.getElementById('results-service').style.display = 'block';
  document.getElementById('results-service').innerHTML =
    `<div class="loading-state"><div class="bus-loader"><i class="fa-solid fa-bus"></i></div><div class="loading-txt">Fetching route for ${escapeHtml(svc)}…</div></div>`;

  try {
    // Fetch route, stop names, and service metadata all in parallel
    const [routes, stops, svcMap] = await Promise.all([
      fetchBusRoute(svc),
      fetchAllStops().catch(() => ALL_STOPS || null),
      fetchAllServices().catch(() => ALL_SERVICES || null)
    ]);
    if (req !== _svcReq) return false;

    if (!routes || routes.length === 0) {
      document.getElementById('results-service').innerHTML = `<div class="error-card" style="text-align:center"><i class="fa-solid fa-triangle-exclamation"></i> No route found for service <strong>${escapeHtml(svc)}</strong>.</div>`;
      return false;
    }

    // Group by Direction
    const byDir = {};
    routes.forEach(r => {
      if (!byDir[r.Direction]) byDir[r.Direction] = [];
      byDir[r.Direction].push(r);
    });
    const directions = Object.keys(byDir).map(d => ({
      dir: d,
      stops: byDir[d].sort((a,b) => a.StopSequence - b.StopSequence)
    }));

    // Ensure private services are injected into svcMap before rendering
    // (race condition: fetchAllServices may resolve before fetchPrivateServices)
    if (PRIVATE_SERVICES && svcMap) injectPrivateIntoServices();
    routeData = { svc, directions, currentDir: 0, svcMap };
    renderRoute(routeData, stops);
    rememberServiceHistory(svc);
    updateFavButtons();
    return true;
  } catch(e) {
    if (req !== _svcReq) return false;
    document.getElementById('results-service').innerHTML = `<div class="error-card"><i class="fa-solid fa-triangle-exclamation"></i> ${e.message}</div>`;
    return false;
  }
}

const _routeCache = new Map(); // public service number → promise of its stops
let TRAIN_ALERTS = []; // cached train service alerts from LTA
let trainAlertsPollTimer = null;
let alertBannerEnabled = true; // in-memory only, resets each session

// Fetches the full stop sequence for a service from the Cloudflare Worker,
// which in turn reads from R2 (pre-synced from LTA daily). For private services
// the route is assembled directly from PRIVATE_SERVICES without a network call.
async function fetchBusRoute(svc) {
  const svcNorm = svc.replace(/^0+/, '').toUpperCase();

  // Check if this is a private service — serve from local PRIVATE_SERVICES instead of worker
  if (PRIVATE_SERVICES) {
    const pbsKey = Object.keys(PRIVATE_SERVICES).find(k =>
      k.toUpperCase() === svcNorm ||
      PRIVATE_SERVICES[k].ServiceNo.toUpperCase().replace(/\s+/g,'') === svcNorm ||
      PRIVATE_SERVICES[k].ServiceNo.toUpperCase().replace(/[^A-Z0-9]/g,'') === svcNorm.replace(/[^A-Z0-9]/g,'')
    );
    if (pbsKey) {
      const pbsSvc = PRIVATE_SERVICES[pbsKey];
      const stops = [];
      for (const [dirKey, dir] of Object.entries(pbsSvc.Directions)) {
        for (const stop of dir.Stops) {
          stops.push({
            ServiceNo: pbsSvc.ServiceNo,
            Operator: pbsSvc.Operator,
            Direction: parseInt(dirKey),
            StopSequence: stop.StopSequence,
            BusStopCode: stop.BusStopCode || '',
            Distance: 0,
            WD_FirstBus: (() => { const t = Object.values(stop.Timings||{}); return t.length ? t[0].replace(':','') : '-'; })(),
            WD_LastBus: (() => { const t = Object.values(stop.Timings||{}); return t.length ? t[t.length-1].replace(':','') : '-'; })(),
            SAT_FirstBus: '-', SAT_LastBus: '-',
            SUN_FirstBus: '-', SUN_LastBus: '-',
            ...(pbsSvc._isNtu ? ntuRouteTimes(pbsSvc) : {}), // NTU first/last bus (ntu.js)
            ...(pbsSvc._isNus ? nusRouteTimes(pbsSvc) : {}), // NUS first/last bus (nus.js)
            _pbsStop: stop,
          });
        }
      }
      return stops;
    }
  }

  // Fetch only this service's stops from the worker — no full file download. Routes change at most nightly,
  // so each one is requested once per visit; a failed request is dropped so the next call retries.
  let pending = _routeCache.get(svcNorm);
  if (!pending) {
    pending = (async () => {
      const res = await fetch(`${PROXY_URL}?endpoint=route&service=${encodeURIComponent(svcNorm)}`, { headers: await getProxyHeaders() });
      if (!res.ok) throw new Error('Failed to load route. Check your Worker URL.');
      return res.json();
    })();
    _routeCache.set(svcNorm, pending);
    pending.catch(() => _routeCache.delete(svcNorm));
  }
  return pending;
}
