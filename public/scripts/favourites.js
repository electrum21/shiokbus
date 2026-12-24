// favourites.js: Favourites, stop location map and live buses at a stop.
// ── FAVOURITES ──
window._favs = {};
window._currentUser = null;

// Fav order storage (per section)
let FAV_ORDER = { service: [], stop: [], plan: [] };

function saveFavOrder() {
  if (!window._currentUser || !window._fbDb || !window._fbDoc || !window._fbSetDoc) return;
  try {
    const ref = window._fbDoc(window._fbDb, 'users', window._currentUser.uid, 'preferences', 'favOrder');
    window._fbSetDoc(ref, FAV_ORDER, { merge: false }).catch(e => logError('saving favourites order', e));
  } catch(e) { logError('saving favourites order', e); }
}

async function loadFavOrder() {
  if (!window._currentUser || !window._fbDb || !window._fbDoc || !window._fbGetDoc) return;
  try {
    const ref = window._fbDoc(window._fbDb, 'users', window._currentUser.uid, 'preferences', 'favOrder');
    const snap = await window._fbGetDoc(ref);
    if (snap.exists()) FAV_ORDER = { service: [], stop: [], plan: [], ...snap.data() };
  } catch(e) { logError('loading favourites order', e); }
}

function applyFavOrder(keys, type) {
  const order = FAV_ORDER[type] || [];
  const ordered = order.filter(k => keys.includes(k));
  const rest = keys.filter(k => !ordered.includes(k));
  return [...ordered, ...rest];
}

function renderFavourites() {
  const svcGrid = document.getElementById('fav-grid-services');
  const stopGrid = document.getElementById('fav-grid-stops');
  if (!svcGrid || !stopGrid) return;
  const signedIn = !!window._currentUser;
  document.getElementById('favs-signed-in').style.display = signedIn ? '' : 'none';
  document.getElementById('favs-sign-in').style.display = signedIn ? 'none' : '';
  const favs = window._favs || {};

  // Older saves may be spelled differently (e.g. "NTU Blue" vs "NTU BLUE"); hide the stale copy when the canonical one exists
  const services = applyFavOrder(Object.keys(favs).filter(k => favs[k].type === 'service' &&
    !(favSvcId(favs[k].id) !== favs[k].id && favs['svc_' + favSvcId(favs[k].id)])), 'service');
  const stops = applyFavOrder(Object.keys(favs).filter(k => favs[k].type === 'stop'), 'stop');
  const plans = applyFavOrder(Object.keys(favs).filter(k => favs[k].type === 'plan'), 'plan');

  const renderCard = key => {
    const f = favs[key];
    let sub = f.sub || '';
    if (f.type === 'service' && ALL_SERVICES) {
      const svc = favSvcId(f.id);
      const svcNorm = normalizeServiceNo(svc);
      const info1 = ALL_SERVICES[svcNorm + '-1'] || null;
      const info2 = ALL_SERVICES[svcNorm + '-2'] || null;
      if (info1) {
        const sn = c => stopByCode(c)?.Description || c || '';
        const orig = sn(info1.OriginCode), dest = sn(info1.DestinationCode);
        const loopD = info1.LoopDesc || '';
        const isLoop = info1 && !info2 && (info1.OriginCode === info1.DestinationCode || !!info1.LoopDesc);
        if (isLoop) sub = loopD ? orig + ' ↻ via ' + loopD : orig + ' ↻';
        else if (info2) sub = orig + ' ↔ ' + dest;
        else sub = orig + ' → ' + dest;
      }
    }
    const news = newsFavLine(f);
    const info = f.type === 'service' && (ALL_SERVICES?.[normalizeServiceNo(f.id) + '-1'] || ALL_SERVICES?.[normalizeServiceNo(f.id) + '-2']);
    const plate = f.type === 'service' ? `<span class="svc-drop-num ${opClass(info?.Operator || '', !!info?._isPrivate)}">${escapeHtml(formatSvcNo(f.name))}</span>` : '';
    return `<div class="fav-card" data-key="${key}" draggable="true">
      ${plate}
      <div class="fav-card-text">
        ${plate ? '' : `<div class="fav-card-name">${escapeHtml(f.name)}</div>`}
        ${sub ? `<div class="fav-card-sub">${escapeHtml(sub)}</div>` : ''}
        ${news ? `<div class="fav-card-news">${escapeHtml(news)}</div>` : ''}
      </div>
      <button class="icon-btn fav-remove" data-remove="${key}" title="Remove" aria-label="Remove ${escapeHtml(f.name)}"><i class="fa-solid fa-xmark"></i></button>
    </div>`;
  };

  svcGrid.innerHTML = services.length ? services.map(renderCard).join('') : '<div class="fav-empty">Open a bus and tap its star to keep it here.</div>';
  const planGrid = document.getElementById('fav-grid-plans');
  if (planGrid) planGrid.innerHTML = plans.length ? plans.map(renderCard).join('') : '<div class="fav-empty">Plan a trip and tap Save Route to keep it here.</div>';
  stopGrid.innerHTML = stops.length ? stops.map(renderCard).join('') : '<div class="fav-empty">Open a stop and tap its star to keep it here.</div>';

  // Wire up clicks and drag-reorder for each grid
  [
    { el: svcGrid, type: 'service', keys: services },
    { el: stopGrid, type: 'stop', keys: stops },
    { el: planGrid, type: 'plan', keys: plans },
  ].forEach(({ el, type, keys }) => {
    if (!el) return;
    attachFavGridHandlers(el, type, keys);
  });
}

function attachFavGridHandlers(grid, type, keys) {
  let dragSrc = null;
  let longPressTimer = null;
  let isDragging = false;
  let touchDragEl = null;
  let touchClone = null;
  let touchOver = null;

  grid.querySelectorAll('.fav-card').forEach(card => {
    // Remove button
    const removeBtn = card.querySelector('[data-remove]');
    if (removeBtn) {
      removeBtn.addEventListener('click', e => {
        e.stopPropagation();
        promptRemoveFav(removeBtn.dataset.remove);
      });
    }

    // ── DESKTOP DRAG ──
    card.addEventListener('dragstart', e => {
      dragSrc = card;
      isDragging = true;
      setTimeout(() => card.classList.add('dragging'), 0);
      e.dataTransfer.effectAllowed = 'move';
    });
    card.addEventListener('dragend', () => {
      card.classList.remove('dragging');
      grid.querySelectorAll('.fav-card').forEach(c => c.classList.remove('drag-over'));
      isDragging = false;
      dragSrc = null;
    });
    card.addEventListener('dragover', e => {
      e.preventDefault();
      if (card !== dragSrc) {
        grid.querySelectorAll('.fav-card').forEach(c => c.classList.remove('drag-over'));
        card.classList.add('drag-over');
      }
    });
    card.addEventListener('drop', e => {
      e.preventDefault();
      if (dragSrc && dragSrc !== card) {
        reorderFavs(grid, type, dragSrc.dataset.key, card.dataset.key);
      }
    });

    // ── TOUCH LONG-PRESS + DRAG ──
    card.addEventListener('touchstart', e => {
      isDragging = false;
      longPressTimer = setTimeout(() => {
        isDragging = true;
        touchDragEl = card;
        card.classList.add('long-press-ready');
        navigator.vibrate?.(40);
        // Create floating clone
        const rect = card.getBoundingClientRect();
        touchClone = card.cloneNode(true);
        touchClone.style.cssText = `position:fixed;top:${rect.top}px;left:${rect.left}px;width:${rect.width}px;opacity:.85;z-index:9999;pointer-events:none;border-radius:12px;transform:scale(1.05);transition:none;box-shadow:0 8px 24px #0008`;
        document.body.appendChild(touchClone);
        card.style.opacity = '.3';
      }, 400);
    }, { passive: true });

    card.addEventListener('touchmove', e => {
      if (!isDragging || !touchClone) {
        clearTimeout(longPressTimer);
        return;
      }
      e.preventDefault();
      const t = e.touches[0];
      const rect = touchClone.getBoundingClientRect();
      touchClone.style.top = (t.clientY - rect.height / 2) + 'px';
      touchClone.style.left = (t.clientX - rect.width / 2) + 'px';
      // Find card under finger
      touchClone.style.display = 'none';
      const el = document.elementFromPoint(t.clientX, t.clientY);
      touchClone.style.display = '';
      const overCard = el?.closest('.fav-card');
      grid.querySelectorAll('.fav-card').forEach(c => c.classList.remove('drag-over'));
      if (overCard && overCard !== touchDragEl) {
        overCard.classList.add('drag-over');
        touchOver = overCard;
      } else {
        touchOver = null;
      }
    }, { passive: false });

    card.addEventListener('touchend', e => {
      clearTimeout(longPressTimer);
      card.classList.remove('long-press-ready');
      if (touchClone) { touchClone.remove(); touchClone = null; }
      if (touchDragEl) touchDragEl.style.opacity = '';
      grid.querySelectorAll('.fav-card').forEach(c => c.classList.remove('drag-over', 'long-press-ready'));
      if (isDragging && touchOver && touchOver !== touchDragEl) {
        reorderFavs(grid, type, touchDragEl.dataset.key, touchOver.dataset.key);
      } else if (!isDragging) {
        // Normal tap → card click
        const key = card.dataset.key;
        if (key) favCardClick(key);
      }
      isDragging = false;
      touchDragEl = null;
      touchOver = null;
    });

    card.addEventListener('touchcancel', () => {
      clearTimeout(longPressTimer);
      card.classList.remove('long-press-ready');
      if (touchClone) { touchClone.remove(); touchClone = null; }
      if (touchDragEl) touchDragEl.style.opacity = '';
      grid.querySelectorAll('.fav-card').forEach(c => c.classList.remove('drag-over', 'long-press-ready'));
      isDragging = false; touchDragEl = null; touchOver = null;
    });

    // Desktop click (only if not a drag)
    card.addEventListener('click', e => {
      if (e.target.closest('[data-remove]')) return;
      if (!isDragging) favCardClick(card.dataset.key);
    });
  });
}

function reorderFavs(grid, type, srcKey, targetKey) {
  const order = [...grid.querySelectorAll('.fav-card')].map(c => c.dataset.key);
  const srcIdx = order.indexOf(srcKey);
  const tgtIdx = order.indexOf(targetKey);
  if (srcIdx === -1 || tgtIdx === -1) return;
  order.splice(srcIdx, 1);
  order.splice(tgtIdx, 0, srcKey);
  FAV_ORDER[type] = order;
  saveFavOrder();
  renderFavourites();
}

function planStopClick(name) {
  if (!name || !ALL_STOPS) return;
  const norm = s => (s||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const match = ALL_STOPS.find(s => norm(s.Description) === norm(name));
  if (match) {
    quickLoad(match.BusStopCode);
  } else {
    switchTab('stop');
    document.getElementById('stopInput').value = name;
    doSearch();
  }
}

// Delegated click for plan stop links
document.addEventListener('click', e => {
  const link = e.target.closest('.plan-stop-link');
  if (link) {
    e.stopPropagation();
    planStopClick(link.dataset.stopName);
  }
});

// "Bus 14" for a numbered service; names such as "NTU Blue" and "Sentosa Bus A" stand on their own
function svcTitle(svc) {
  const name = formatSvcNo(normalizeServiceNo(svc));
  return name.includes(' ') ? name : `Bus ${name}`;
}
// What a favourite is, for messages (HTML): "Bus 14", "Hall 11 (27231)" or "Hall 11 → Novena Stn"
function favTitle(f) {
  const text = f?.type === 'service' ? svcTitle(f.id)
    : f?.type === 'stop' ? `${stopByCode(f.id)?.Description || f.name} (${f.id})`
    : f?.name || 'Favourite';
  return `<b>${escapeHtml(text)}</b>`;
}

function addPlanFav() {
  if (!window._currentUser) { toast('Sign in to save favourite plans'); return; }
  const fromName = document.getElementById('planFromInput').value.trim();
  const toName = document.getElementById('planToInput').value.trim();
  if (!fromName || !toName) return;
  const key = 'plan_' + (planFromCode||'') + '_' + (planToCode||'');
  const data = {
    type: 'plan',
    name: fromName + ' → ' + toName,
    sub: fromName + ' → ' + toName,
    fromName, toName,
    fromCode: planFromCode,
    toCode: planToCode,
  };
  const isSaved = !!(window._favs && window._favs[key]);
  window.toggleFav(key, data).then(ok => {
    if (!ok) return;
    const btn = document.getElementById('plan-fav-btn');
    if (!btn) return;
    const nowSaved = !isSaved;
    btn.style.color = nowSaved ? 'var(--yellow)' : 'var(--muted)';
    btn.innerHTML = nowSaved ? '<i class="fa-solid fa-star"></i> Saved' : '<i class="fa-regular fa-star"></i> Save Route';
  });
}

function favCardClick(key) {
  const f = (window._favs || {})[key];
  if (!f) return;
  if (f.type === 'stop') {
    quickLoad(f.id);
  } else if (f.type === 'plan') {
    switchTab('plan');
    document.getElementById('planFromInput').value = f.fromName;
    document.getElementById('planToInput').value = f.toName;
    planFromCode = f.fromCode;
    planToCode = f.toCode;
    doPlanSearch();
  } else {
    switchTab('service');
    document.getElementById('serviceInput').value = f.id;
    doServiceSearch();
  }
}

function updateFavButtons() {
  document.querySelectorAll('.fav-btn').forEach(btn => {
    const key = btn.dataset.key;
    const isFav = !!(window._favs && window._favs[key]);
    (btn.querySelector('.btn-icon') || btn).innerHTML = isFav ? '<i class="fa-solid fa-star"></i>' : '<i class="fa-regular fa-star"></i>';
    btn.style.setProperty('color', isFav ? 'var(--yellow)' : 'var(--muted)', 'important');
  });
  document.querySelectorAll('[id^="svc-fav-btn-"]').forEach(btn => {
    const svc = btn.id.replace('svc-fav-btn-', '');
    const isFav = !!(window._favs && window._favs['svc_' + favSvcId(svc)]);
    (btn.querySelector('.btn-icon') || btn).innerHTML = isFav ? '<i class="fa-solid fa-star"></i>' : '<i class="fa-regular fa-star"></i>';
    btn.style.setProperty('color', isFav ? 'var(--yellow)' : 'var(--muted)', 'important');
  });
}

// ── FAV HELPER ──
function addSvcFavSmart(svc) {
  // Use ALL_SERVICES to determine route type, ALL_STOPS for stop names
  svc = favSvcId(svc);
  const svcNorm = normalizeServiceNo(svc);
  const info1 = ALL_SERVICES && (ALL_SERVICES[svcNorm + '-1'] || null);
  const info2 = ALL_SERVICES && (ALL_SERVICES[svcNorm + '-2'] || null);

  if (!info1) { addSvcFav(svc, ''); return; }

  const stopName = c => stopByCode(c)?.Description || c || '';
  const orig = stopName(info1.OriginCode);
  const dest = stopName(info1.DestinationCode);
  const loopD = info1.LoopDesc || '';
  const isLoop = info1 && !info2 && (info1.OriginCode === info1.DestinationCode || !!info1.LoopDesc);
  const isBidir = !!info2;

  let sub = '';
  if (isLoop) sub = loopD ? orig + ' ↻ via ' + loopD : orig + ' ↻';
  else if (isBidir) sub = orig + ' ↔ ' + dest;
  else sub = orig + ' → ' + dest;

  addSvcFav(svc, sub);
}

function addSvcFavFromRoute(svc) {
  if (!_currentRouteData) { addSvcFav(svc, ''); return; }
  const { rd, stopMap, isLoop, loopDesc } = _currentRouteData;
  const dirs = rd.directions;
  const firstName = c => stopMap[c]?.Description || '';
  const first0 = firstName(dirs[0]?.stops[0]?.BusStopCode);
  const last0  = firstName(dirs[0]?.stops[dirs[0].stops.length - 1]?.BusStopCode);
  const isActualLoop = isLoop || first0 === last0;
  let sub = '';
  if (isActualLoop) {
    sub = loopDesc ? first0 + ' ↻ via ' + loopDesc : first0 + ' ↻';
  } else if (dirs.length >= 2) {
    sub = first0 + ' ↔ ' + last0;
  } else {
    sub = first0 + ' → ' + last0;
  }
  addSvcFav(svc, sub);
}

// One canonical spelling for a service in favourites. Matches what the service search produces
// (uppercase, trailing E lowercase), so "NTU Blue" from the stop view and "NTU BLUE" from the
// service view are the same favourite. Public bus numbers are unchanged by this.
function favSvcId(svc) {
  return String(svc).trim().toUpperCase().replace(/^(\d+)E$/, '$1e');
}

function addSvcFav(svc, sub) {
  svc = favSvcId(svc);
  const key = 'svc_' + svc;
  if (window._favs && window._favs[key]) {
    promptRemoveFav(key);
  } else {
    toggleFav(key, {type:'service', id:svc, name:svc, sub: sub || ''});
  }
}

function addStopFav(code, name, road) {
  if (window._favs && window._favs['stop_'+code]) {
    promptRemoveFav('stop_'+code);
  } else {
    toggleFav('stop_'+code, {type:'stop', id:code, name:name, sub:road||''});
  }
}

function viewStopOnMap(code, _name, _road, svcFilter) {
  const stop = stopByCode(code);
  if (!stop) return;

  const lat = parseFloat(stop.Latitude);
  const lng = parseFloat(stop.Longitude);
  const name = stop.Description || code;
  const road = stop.RoadName || '';
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (!lat && !lng)) {
    toast('<i class="fa-solid fa-circle-info"></i> No map location for this stop yet.');
    return;
  }

  ntuLiveStop(); // shared modal: reset the live-bus title/status
  nusLiveStop();
  publicLiveStop();
  _stopLiveStop();
  document.getElementById('stop-map-modal').style.display = 'flex';

  if (window._stopMap) {
    window._stopMap.remove();
    window._stopMap = null;
  }

  const isLight = document.body.classList.contains('light');
  const tileUrl = isLight ? 'https://www.onemap.gov.sg/maps/tiles/Default/{z}/{x}/{y}.png':'https://www.onemap.gov.sg/maps/tiles/Night/{z}/{x}/{y}.png';

  window._stopMap = L.map('stop-map-container', { zoomControl: true, attributionControl: false });
  L.tileLayer(tileUrl, { maxZoom: 19 }).addTo(window._stopMap);
  window._stopMap.setView([lat, lng], 17);

  const markerIcon = L.divIcon({
    html: `<div style="background:var(--cyan);width:14px;height:14px;border-radius:50%;border:2.5px solid #fff;box-shadow:0 2px 8px #0008"></div>`,
    className: '',
    iconAnchor: [7, 7]
  });

  L.marker([lat, lng], { icon: markerIcon })
    .addTo(window._stopMap)
    .bindPopup(`<strong>${name}</strong><br>${road}`)
    .openPopup();

  // Normal (public) stops also show where the next bus currently is, using the Latitude/Longitude
  // LTA already includes in BusArrival (NTU/NUS codes have no such feed). When opened from a specific
  // service's route view, only that service's bus is shown; from a plain stop search, all of them are.
  if (!isNtuCode(code) && !isNusCode(code)) _stopLiveStart(code, svcFilter);
}

function closeStopMapModal() {
  ntuLiveStop(); // stop polling
  nusLiveStop();
  publicLiveStop();
  _stopLiveStop();
  document.getElementById('stop-map-modal').style.display = 'none';
  if (window._stopMap) {
    window._stopMap.remove();
    window._stopMap = null;
  }
}

// ── Live bus positions at a public stop (reuses the shared live-map status line / stale handling from
// campus.js, but keys markers by ServiceNo since each service's BusArrival entry already names its own
// bus — unlike NTU/NUS's anonymous per-route feed, which has to match buses between polls by distance). ──
let _stopLive = null; // { code, svcFilter, layer, markers: Map<ServiceNo, marker>, poll, tick, updatedAt, failed, busy }

function _stopLiveColor(operator) { return CAMPUS_OP_COLORS[(operator || '').toUpperCase()] || '#3a3f52'; }

// Loose match so "61" / "061" / "61e" / "61E" from a route view all line up with BusArrival's ServiceNo.
const _svcNoKey = s => String(s || '').toUpperCase().replace(/^0+(?=\d)/, '');

function _stopBusTip(svcNo, operator, mins, crowd) {
  const bg = _stopLiveColor(operator);
  const crowdLabel = CAMPUS_CROWD_LABEL[crowd] ? ` · ${CAMPUS_CROWD_LABEL[crowd]}` : '';
  return `<span style="background:${bg};color:#fff;border-radius:4px;padding:1px 6px;font-size:11px;font-weight:700">${svcNo}</span> · ${mins}${crowdLabel}`;
}

async function _stopLivePoll(live) {
  if (_stopLive !== live || document.hidden || live.busy) return;
  live.busy = true;
  try {
    const data = await fetchLTA(live.code);
    if (_stopLive !== live) return;
    live.failed = false;
    const seen = new Set();
    const wanted = live.svcFilter ? _svcNoKey(live.svcFilter) : null;
    (data.Services || []).forEach(s => {
      if (wanted && _svcNoKey(s.ServiceNo) !== wanted) return;
      const nb = s.NextBus;
      const lat = parseFloat(nb?.Latitude), lng = parseFloat(nb?.Longitude);
      if (!nb || !Number.isFinite(lat) || !Number.isFinite(lng) || (!lat && !lng)) return;
      seen.add(s.ServiceNo);
      const mins = nb.EstimatedArrival ? campusMins(Math.round((new Date(nb.EstimatedArrival) - Date.now()) / 60000)) : '—';
      const tip = _stopBusTip(s.ServiceNo, s.Operator, mins, nb.Load);
      const existing = live.markers.get(s.ServiceNo);
      if (existing) {
        campusBusUpdate(existing, { lat, lng, crowd: nb.Load });
        existing.setTooltipContent(tip);
      } else {
        live.markers.set(s.ServiceNo, campusBusMarker(live.layer, { lat, lng, crowd: nb.Load }, _stopLiveColor(s.Operator), tip));
      }
    });
    for (const [svcNo, m] of live.markers) {
      if (!seen.has(svcNo)) { live.layer.removeLayer(m); live.markers.delete(svcNo); }
    }
    live.updatedAt = Date.now();
  } catch (e) {
    if (_stopLive === live) live.failed = true;
  } finally {
    live.busy = false;
    if (_stopLive === live) campusLiveStatus(live, live.markers.size);
  }
}

function _stopLiveStart(code, svcFilter) {
  const live = _stopLive = {
    code, svcFilter, layer: L.layerGroup().addTo(window._stopMap), markers: new Map(),
    updatedAt: null, failed: false, busy: false,
  };
  live.poll = setInterval(() => _stopLivePoll(live), CAMPUS_LIVE_POLL_MS);
  live.tick = setInterval(() => { if (_stopLive === live) campusLiveStatus(live, live.markers.size); }, 1000);
  campusLiveStatus(live, 0);
  _stopLivePoll(live);
}

function _stopLiveStop() {
  if (_stopLive) {
    clearInterval(_stopLive.poll);
    clearInterval(_stopLive.tick);
    if (window._stopMap && window._stopMap.hasLayer(_stopLive.layer)) window._stopMap.removeLayer(_stopLive.layer);
  }
  _stopLive = null;
}

// Coming back to the tab: refresh straight away instead of waiting for the next tick.
document.addEventListener('visibilitychange', () => { if (!document.hidden && _stopLive) _stopLivePoll(_stopLive); });

// ── REMOVE FAV MODAL ──
let _pendingRemoveKey = null;

function promptRemoveFav(key) {
  const f = (window._favs || {})[key];
  if (!f) return;
  _pendingRemoveKey = key;
  document.getElementById('fav-modal-name').textContent = f.name;
  document.getElementById('fav-remove-modal').style.display = 'flex';
}

function closeSignOutModal() {
  document.getElementById('signout-modal').style.display = 'none';
}
async function confirmSignOut() {
  closeSignOutModal();
  await window._fbSignOut(window._fbAuth);
  toast('Signed Out');
}

function closeFavModal() {
  document.getElementById('fav-remove-modal').style.display = 'none';
  _pendingRemoveKey = null;
}

async function confirmRemoveFav() {
  if (!_pendingRemoveKey) return;
  await toggleFav(_pendingRemoveKey, null);
  closeFavModal();
}
