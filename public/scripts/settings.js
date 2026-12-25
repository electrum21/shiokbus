// settings.js: Settings drawer, theme and preferences.
// ── SETTINGS DRAWER ──
function openSettings() {
  renderSettingsAccount();
  renderSettingsDefaultTab();
  renderSettingsPinList();
  renderSettingsTheme();
  renderSettingsAlerts();
  document.getElementById('settings-overlay').style.display = 'block';
  requestAnimationFrame(() => {
    document.getElementById('settings-drawer').style.transform = 'translateX(0)';
  });
}

function closeSettings() {
  document.getElementById('settings-drawer').style.transform = 'translateX(100%)';
  setTimeout(() => {
    document.getElementById('settings-overlay').style.display = 'none';
  }, 300);
}

function renderSettingsAccount() {
  const el = document.getElementById('settings-account-content');
  if (!el) return;
  if (window._currentUser) {
    const u = window._currentUser;
    el.innerHTML = `
      <div class="settings-account-row">
        <img src="${escapeHtml(u.photoURL)}" style="width:42px;height:42px;border-radius:50%;flex-shrink:0" onerror="this.style.display='none'">
        <div>
          <div style="font-size:14px;font-weight:600;color:var(--white)">${escapeHtml(u.displayName||'User')}</div>
          <div style="font-size:12px;color:var(--muted);margin-top:2px">${escapeHtml(u.email)}</div>
        </div>
      </div>
      <button class="settings-signout-btn" onclick="settingsSignOut()">Sign Out</button>
      <button class="settings-delete-btn" onclick="openDeleteData()">Delete My Data</button>`;
  } else {
    el.innerHTML = `
      <div style="font-size:13px;color:var(--muted);margin-bottom:12px;padding-top:4px">Sign in to save favourites and routes across devices. <a href="/privacy.html" class="settings-link">Privacy</a></div>
      <button class="settings-signin-btn" onclick="settingsSignIn()"><i class="fa-solid fa-user"></i> Sign In with Google</button>`;
  }
}

function renderSettingsDefaultTab() {
  const saved = localStorage.getItem('shiokbus_default_tab') || (PINS.length ? 'favs' : 'service');
  const tabs = [
    { id: 'service', label: 'Buses' },
    { id: 'stop',    label: 'Stops' },
    { id: 'plan',    label: 'Plan' },
    { id: 'favs',    label: 'Saved' },
  ];
  const el = document.getElementById('settings-default-tab');
  if (!el) return;
  el.innerHTML = tabs
    .map(t => `<div class="settings-tab-opt ${saved === t.id ? 'active' : ''}" onclick="setDefaultTab('${t.id}')">
      <span>${t.label}</span>
      <span class="check"><i class="fa-solid fa-check"></i></span>
    </div>`).join('');
}

function renderSettingsPinList() {
  const el = document.getElementById('settings-pin-list');
  if (!el) return;
  const on = _pinsOpenOn in PINS_OPEN_ON ? _pinsOpenOn : 'last';
  el.innerHTML = Object.entries(PINS_OPEN_ON).map(([id, label]) =>
    `<button class="settings-tab-opt ${on === id ? 'active' : ''}" aria-pressed="${on === id}" onclick="choosePinsOpenOn('${id}')">${label}</button>`).join('');
}
function choosePinsOpenOn(on) {
  _pinList = null; // a list that was opened by hand gives way to the new choice
  setPinsOpenOn(on);
  saveUiPreferences({ pinsOpenOn: on });
  renderSettingsPinList();
  toast('<i class="fa-solid fa-check"></i> My Buses Setting Saved');
}

function renderSettingsTheme() {
  const isLight = document.body.classList.contains('light');
  const el = document.getElementById('settings-theme-opts');
  if (!el) return;
  el.innerHTML = [
    { id: 'dark',  label: '<i class="fa-solid fa-moon"></i> Dark' },
    { id: 'light', label: '<i class="fa-solid fa-sun"></i> Light' },
  ].map(t => `<div class="settings-tab-opt ${(!isLight && t.id==='dark') || (isLight && t.id==='light') ? 'active' : ''}" onclick="setTheme('${t.id}')">
    <span>${t.label}</span>
    <span class="check"><i class="fa-solid fa-check"></i></span>
  </div>`).join('');
}

function saveUiPreferences(partial) {
  if (!window._currentUser || !window._fbDb || !window._fbDoc || !window._fbSetDoc) return;
  try {
    const ref = window._fbDoc(window._fbDb, 'users', window._currentUser.uid, 'preferences', 'ui');
    window._fbSetDoc(ref, partial, { merge: true }).catch(e => logError('saving preferences', e));
  } catch(e) { logError('saving preferences', e); }
}

function applyThemeOnly(theme) {
  const isLight = document.body.classList.contains('light');
  if (theme === 'light' && !isLight) {
    document.body.classList.add('light');
    updateMapTiles();
  } else if (theme === 'dark' && isLight) {
    document.body.classList.remove('light');
    updateMapTiles();
  }
}

function setTheme(theme, opts = {}) {
  const { saveRemote = true, showToast = true } = opts;
  const wasLight = document.body.classList.contains('light');
  applyThemeOnly(theme);
  const isLightNow = document.body.classList.contains('light');
  const changed = wasLight !== isLightNow;
  try { localStorage.setItem('shiokbus_theme', theme); } catch(e) { logError('saving theme', e); }
  if (saveRemote) saveUiPreferences({ theme });
  renderSettingsTheme();
  if (showToast && changed) {
    toast(theme === 'light' ? '<i class="fa-solid fa-sun"></i> Light Mode Enabled' : '<i class="fa-solid fa-moon"></i> Dark Mode Enabled');
  }
}

function setDefaultTab(tab) {
  try { localStorage.setItem('shiokbus_default_tab', tab); } catch(e) { logError('saving default tab', e); }
  saveUiPreferences({ defaultTab: tab });
  renderSettingsDefaultTab();
  toast('<i class="fa-solid fa-check"></i> Default Tab Saved');
}

async function loadUiPreferences() {
  if (!window._currentUser || !window._fbDb || !window._fbDoc || !window._fbGetDoc) return;
  try {
    const ref = window._fbDoc(window._fbDb, 'users', window._currentUser.uid, 'preferences', 'ui');
    const snap = await window._fbGetDoc(ref);
    if (!snap.exists()) return;

    const data = snap.data() || {};

    if (data.theme === 'light' || data.theme === 'dark') {
      setTheme(data.theme, { saveRemote: false, showToast: false });
    }

    if (typeof data.pinsOpenOn === 'string' && Object.hasOwn(PINS_OPEN_ON, data.pinsOpenOn) && data.pinsOpenOn !== _pinsOpenOn) setPinsOpenOn(data.pinsOpenOn);

    const allowedTabs = new Set(window._currentUser ? ['service', 'stop', 'plan', 'favs'] : ['service', 'stop', 'plan']);
    if (typeof data.defaultTab === 'string' && allowedTabs.has(data.defaultTab)) {
      try { localStorage.setItem('shiokbus_default_tab', data.defaultTab); } catch(e) { logError('saving default tab', e); }
      // Signing in finishes a moment after the page opens: only move someone who is still on the start page
      if (_viewUrl === '') { _homeTab = data.defaultTab; _syncReplace = true; switchTab(data.defaultTab); }
    }

    renderSettingsDefaultTab();
    renderSettingsPinList();
  } catch(e) { logError('loading preferences', e); }
}

window.loadUiPreferences = loadUiPreferences;

async function settingsSignIn() {
  closeSettings();
  await authAction();
}

async function settingsSignOut() {
  closeSettings();
  document.getElementById('signout-modal').style.display = 'flex';
}

// ── DELETE MY DATA ──
let _deleting = false;
function showDeleteStep(step, error = '') {
  document.querySelectorAll('#delete-modal [data-step]').forEach(el => { el.hidden = el.dataset.step !== step; });
  document.getElementById('delete-error').textContent = error;
  document.getElementById('delete-modal').style.display = 'flex';
}
function openDeleteData() {
  closeSettings();
  showDeleteStep('ask');
}
function closeDeleteData() {
  if (!_deleting) document.getElementById('delete-modal').style.display = 'none';
}
async function confirmDeleteData() {
  if (_deleting) return;
  _deleting = true;
  showDeleteStep('busy');
  try {
    await window.deleteAccount();
    try { Object.keys(localStorage).filter(k => k.startsWith('shiokbus_')).forEach(k => localStorage.removeItem(k)); }
    catch(e) { logError('clearing this device', e); }
    showDeleteStep('done');
  } catch(e) {
    logError('deleting data', e);
    _deleting = false;
    showDeleteStep('ask', !e.nothingDeleted ? 'Not everything could be deleted. Please try again.' : {
      'auth/popup-closed-by-user': 'Nothing was deleted, because the Google window was closed.',
      'auth/cancelled-popup-request': 'Nothing was deleted, because the Google window was closed.',
      'auth/popup-blocked': 'Nothing was deleted. Please allow pop-ups for this site, then try again.',
      'auth/user-mismatch': 'Nothing was deleted, because that is a different Google account.',
      'auth/network-request-failed': 'Nothing was deleted, because there is no connection.',
    }[e.code] || 'Nothing was deleted, because Google could not confirm that it is you. Please try again.');
  }
}
// Starts afresh, as on a first visit
function finishDeleteData() { location.replace('/'); }

function updateMapTiles() {
  const isLight = document.body.classList.contains('light');
  const tileUrl = isLight
    ? 'https://www.onemap.gov.sg/maps/tiles/Default/{z}/{x}/{y}.png'
    : 'https://www.onemap.gov.sg/maps/tiles/Night/{z}/{x}/{y}.png';
  [tripMap].forEach(map => {
    if (!map) return;
    map.eachLayer(l => { if (l._url) map.removeLayer(l); });
    L.tileLayer(tileUrl, { maxZoom: 19 }).addTo(map);
  });
  // Redraw polylines so no-sun color updates immediately
  if (tripMap && planBoardIdx >= 0 && planAlightIdx >= 0) {
    const sliced = planTripStops(planBoardIdx, planAlightIdx);
    initTripMap(sliced, planBoardIdx, planAlightIdx, planCircular ? planLastSegResults : undefined);
  }
}
