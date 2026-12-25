// nav.js: Addresses for the current view, so Back, refresh, bookmarks and shared links work.
// ── NAVIGATION ──
// ?stop=09048, ?service=14 or ?tab=plan; nothing for the start page. The rest of the app only sets _shownStop and
// _shownSvc and calls syncUrl(); going Back reads the address and shows that view again.
let _shownStop = null, _shownSvc = null; // the stop / service whose results are on the Stop / Service tab
let _homeTab = 'service';                // tab the app opens on without an address
let _viewUrl = '';                       // address of the view on screen
let _syncQueued = false, _syncReplace = false;
const NAV_TABS = ['service', 'stop', 'plan', 'news', 'favs', 'guide'];

function currentView() {
  if (currentTab === 'stop' && _shownStop) return { stop: _shownStop };
  if (currentTab === 'service' && _shownSvc) return { service: _shownSvc };
  return { tab: currentTab };
}
function viewUrl(view) {
  if (view.tab === _homeTab) return '';
  const [key, value] = Object.entries(view)[0];
  return `?${key}=${encodeURIComponent(value)}`;
}
// The address can come from anyone's link, so only plausible codes and tab names are accepted.
function parseView(search) {
  const q = new URLSearchParams(search);
  const stop = q.get('stop'), service = q.get('service'), tab = q.get('tab');
  if (stop && /^(\d{5}|N[TU][US]-[\w -]{1,40})$/.test(stop)) return { stop };
  if (service && /^[A-Za-z0-9 ]{1,20}$/.test(service)) return { service };
  return { tab: NAV_TABS.includes(tab) ? tab : _homeTab };
}

// One tap can switch tab and start a search, so the address is updated once, after both.
function syncUrl() {
  if (_syncQueued) return;
  _syncQueued = true;
  queueMicrotask(() => {
    _syncQueued = false;
    const view = currentView(), url = viewUrl(view);
    showMyBuses();
    const invite = document.getElementById('guide-invite');
    if (invite && (view.stop || view.service)) invite.hidden = true; // found their way
    document.getElementById('mode-stop')?.classList.toggle('stop-shown', !!_shownStop); // hides Near Me next to results
    document.title = view.stop ? `${stopByCode(view.stop)?.Description || 'Stop ' + view.stop} · shiokbus`
      : view.service ? `Service ${formatSvcNo(view.service)} · shiokbus` : 'shiokbus';
    if (url !== _viewUrl) {
      history[_syncReplace ? 'replaceState' : 'pushState'](null, '', url || location.pathname);
      _viewUrl = url;
    }
    _syncReplace = false;
  });
}

function showView(view) {
  _syncReplace = true; // the browser is already on this entry
  if (view.stop) {
    if (_shownStop === view.stop) switchTab('stop'); // its results are still there
    else quickLoad(view.stop);
  } else if (view.service) {
    switchTab('service');
    if (_shownSvc !== view.service) {
      document.getElementById('serviceInput').value = view.service;
      doServiceSearch();
    }
  } else {
    if (view.tab === 'stop') clearStopSearch();
    if (view.tab === 'service') clearServiceSearch();
    switchTab(view.tab);
  }
}

window.addEventListener('popstate', () => {
  const view = parseView(location.search);
  _viewUrl = viewUrl(view);
  showView(view);
});

// First view. A linked stop or service waits for the lists that give names and campus routes.
function startView(defaultTab, dataReady) {
  _homeTab = defaultTab;
  const view = parseView(location.search);
  _viewUrl = viewUrl(view);
  _syncReplace = true;
  if (view.tab) { switchTab(view.tab); _openedFrom = null; return; }
  const tab = view.stop ? 'stop' : 'service', code = view.stop || view.service;
  if (view.stop) _shownStop = code; else _shownSvc = code;
  document.getElementById('results-' + tab).innerHTML =
    `<div class="loading-state"><div class="bus-loader"><i class="fa-solid fa-bus"></i></div><div class="loading-txt">Loading…</div></div>`;
  switchTab(tab);
  if (view.stop) document.getElementById('quickChips').style.display = 'none';
  dataReady.then(() => {
    if ((view.stop ? _shownStop : _shownSvc) !== code || currentTab !== tab) return; // already moved on
    if (view.stop) _shownStop = null; else _shownSvc = null; // so that it is loaded now
    showView(view);
  });
}

async function shareView() {
  const url = location.origin + location.pathname + viewUrl(currentView());
  try {
    if (navigator.share) { await navigator.share({ title: document.title, url }); return; }
    await navigator.clipboard.writeText(url);
    toast('<i class="fa-solid fa-check"></i> Link Copied');
  } catch(e) {
    if (e.name !== 'AbortError') { logError('sharing link', e); toast('Could not share. Copy the address from your browser instead.'); }
  }
}
