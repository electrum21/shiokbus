// alerts.js: Train service alerts.
// ── TRAIN SERVICE ALERTS ──
let _trainAlertsSig = null, _trainAlertsFetchedAt = 0;

// LTA sends one status for the whole network: { Status, AffectedSegments: [...], Message: [...] }, where Status 2
// means disrupted. Returns one alert per affected segment, each with the message that names its line (else the first).
function parseTrainAlerts(value) {
  if (!value || Number(value.Status) !== 2) return [];
  const messages = value.Message || [];
  const messageFor = line => messages.find(m => line && m.Content?.includes(line)) || messages[0];
  const segments = value.AffectedSegments || [];
  if (!segments.length) return messages.length ? [{ Line: 'MRT', Message: messages[0] }] : [];
  return segments.map(seg => ({ ...seg, Message: messageFor(seg.Line) }));
}

async function fetchTrainAlerts() {
  if (document.hidden) return;
  try {
    const res = await fetch(`${PROXY_URL}?endpoint=TrainServiceAlerts`, { headers: await getProxyHeaders() });
    if (!res.ok) return;
    const data = await res.json();
    _trainAlertsFetchedAt = Date.now();
    const alerts = parseTrainAlerts(data.value);
    const sig = JSON.stringify(alerts);
    if (sig === _trainAlertsSig) return;
    _trainAlertsSig = sig;
    TRAIN_ALERTS = alerts;
    updateTrainAlertBanner();
    updateAllInlineAlerts();
  } catch(e) { logError('loading train alerts', e); }
}

function startTrainAlertPolling() {
  fetchTrainAlerts();
  if (trainAlertsPollTimer) clearInterval(trainAlertsPollTimer);
  trainAlertsPollTimer = setInterval(fetchTrainAlerts, 2 * 60 * 1000);
}

// Get the set of line abbrs currently visible to the user
function getVisibleMrtLines() {
  const lines = new Set();
  // From MRT pills in the DOM
  document.querySelectorAll('.mrt-line-pill, [data-mrt-line]').forEach(el => {
    const line = el.dataset.mrtLine || mrtLineName(el.textContent.trim()).abbr; // pills show a station code, e.g. NS16
    if (line) lines.add(line);
  });
  // From planStops if plan tab is active
  if (planStops?.length) {
    planStops.forEach(s => {
      const info = planStopMap?.[s.BusStopCode];
      if (info?.Description) {
        const pills = mrtPillsForName(info.Description);
        pills.forEach(l => lines.add(l));
      }
    });
  }
  return lines;
}

// Extract MRT line abbrs from a stop name via MRT_LOOKUP (mirrors mrtPills stripping logic)
// Returns alerts where this stop's station codes are in the affected Stations list
function alertsForStopName(name) {
  if (!TRAIN_ALERTS.length || !name) return [];
  if (!Object.keys(MRT_LOOKUP).length) return [];
  const core = normalizeMrtStopName(name);
  const matches = MRT_LOOKUP[core] || MRT_LOOKUP[Object.keys(MRT_LOOKUP).find(k => k.length >= 5 && core === k)] || [];
  if (!matches.length) return [];
  const stnCodes = matches.map(m => m.stn_code.toUpperCase());
  return TRAIN_ALERTS.filter(a => {
    if (!a.Stations) return false;
    const affected = a.Stations.split(',').map(s => s.trim().toUpperCase());
    return stnCodes.some(c => affected.includes(c));
  });
}

function mrtPillsForName(name) {
  if (!name || !Object.keys(MRT_LOOKUP).length) return [];
  if (!/\b(Stn|Lrt|Int)\b/i.test(name)) return [];
  const core = normalizeMrtStopName(name);
  const matches = MRT_LOOKUP[core] || MRT_LOOKUP[Object.keys(MRT_LOOKUP).find(k => k.length >= 5 && core === k)] || [];
  return [...new Set(matches.map(({ stn_code }) => mrtLineName(stn_code)?.abbr).filter(Boolean))];
}

function alertsForLines(lines) {
  if (!lines?.size) return TRAIN_ALERTS;
  // LTA's line codes differ from ours for some branches (e.g. CGL), so match by the affected station as well
  return TRAIN_ALERTS.filter(a => !a.Stations || lines.has(a.Line) || lines.has(mrtLineName(a.Stations.trim()).abbr));
}

function renderSettingsAlerts() {
  const enabled = alertBannerEnabled;
  const el = document.getElementById('settings-alert-banner');
  if (!el) return;
  el.innerHTML = [
    { id: true,  label: '<i class="fa-solid fa-bell"></i> Enabled' },
    { id: false, label: '<i class="fa-solid fa-bell-slash"></i> Disabled' },
  ].map(t => `<div class="settings-tab-opt ${enabled === t.id ? 'active' : ''}" onclick="setAlertBanner(${t.id})">
    <span>${t.label}</span>
    <span class="check"><i class="fa-solid fa-check"></i></span>
  </div>`).join('');
}

function setAlertBanner(enabled) {
  alertBannerEnabled = enabled;
  try { localStorage.setItem('shiokbus_alert_banner', enabled ? 'on' : 'off'); } catch(e) { logError('saving alert setting', e); }
  if (!enabled) document.getElementById('train-alert-banner')?.classList.remove('visible');
  else updateTrainAlertBanner();
  renderSettingsAlerts();
  toast(enabled ? '<i class="fa-solid fa-bell"></i> Train Alerts Enabled' : '<i class="fa-solid fa-bell-slash"></i> Train Alerts Disabled');
}

function updateTrainAlertBanner() {
  if (!alertBannerEnabled) return;
  const banner = document.getElementById('train-alert-banner');
  const titleEl = document.getElementById('train-alert-banner-title');
  const msgEl = document.getElementById('train-alert-banner-msg');
  if (!banner) return;
  const visible = getVisibleMrtLines();
  const relevant = visible.size ? alertsForLines(visible) : TRAIN_ALERTS;
  if (!relevant.length) {
    banner.classList.remove('visible');
    return;
  }
  const lines = [...new Set(relevant.map(a => a.Line))].join(', ');
  titleEl.textContent = `Train Disruption: ${lines}`;
  const msg = relevant[0]?.Message?.Content || '';
  msgEl.textContent = msg.length > 80 ? msg.slice(0, 80) + '…' : msg;
  banner.classList.add('visible');
}

function updateAllInlineAlerts() {
  // Re-render any existing inline alert containers
  document.querySelectorAll('[data-train-alert-for]').forEach(el => {
    const line = el.dataset.trainAlertFor;
    const alert = TRAIN_ALERTS.find(a => a.Line === line);
    el.innerHTML = alert ? renderInlineAlert(alert) : '';
    el.style.display = alert ? '' : 'none';
  });
}

function renderInlineAlert(alert) {
  if (!alert) return '';
  const lineInfo = mrtLineName(alert.Stations?.split(',')[0]?.trim() || '');
  const color = lineInfo?.color || '#B8000A';
  const stations = alert.Stations || '';
  const direction = escapeHtml(alert.Direction || '');
  const freebus = alert.FreePublicBus || '';
  const shuttle = alert.FreeMRTShuttle || '';
  const msg = escapeHtml(alert.Message?.Content || '');
  const date = alert.Message?.CreatedDate ? new Date(alert.Message.CreatedDate).toLocaleTimeString('en-SG', { hour:'2-digit', minute:'2-digit' }) : '';
  return `<div class="train-alert-inline">
    <div class="tai-icon"><i class="fa-solid fa-triangle-exclamation"></i></div>
    <div class="tai-body">
      <div class="tai-title"><span class="tai-pill" style="background:${color}">${escapeHtml(alert.Line)}</span> Service Disruption</div>
      ${direction ? `<div class="tai-detail"><b>Direction:</b> ${direction}</div>` : ''}
      ${stations ? `<div class="tai-detail"><b>Affected:</b> ${formatStationList(stations)}</div>` : ''}
      ${freebus ? `<div class="tai-detail"><b>Free Bus:</b> ${formatStationList(freebus)}</div>` : ''}
      ${shuttle ? `<div class="tai-detail"><b>Free Shuttle:</b> ${formatStationList(shuttle)}</div>` : ''}
      ${msg ? `<div class="tai-detail" style="margin-top:4px">${msg}${date ? ` <span style="opacity:.6">(${date})</span>` : ''}</div>` : ''}
    </div>
  </div>`;
}

function openTrainAlertModal() {
  const modal = document.getElementById('train-alert-modal');
  const content = document.getElementById('train-alert-modal-content');
  if (!modal || !content) return;
  if (!TRAIN_ALERTS.length) {
    content.innerHTML = '<p style="color:var(--muted);font-size:13px">No active train disruptions.</p>';
  } else {
    content.innerHTML = TRAIN_ALERTS.map(a => {
      const lineInfo = mrtLineName(a.Stations?.split(',')[0]?.trim() || '');
      const color = lineInfo?.color || '#B8000A';
      const msg = escapeHtml(a.Message?.Content || '');
      const date = a.Message?.CreatedDate ? new Date(a.Message.CreatedDate).toLocaleString('en-SG') : '';
      return `<div class="tam-alert">
        <div class="tam-alert-line"><span style="background:${color};padding:2px 8px;border-radius:4px;color:#fff;font-size:12px">${escapeHtml(a.Line)}</span> Service Disruption</div>
        ${a.Direction ? `<div class="tam-alert-row">Direction: <span>${escapeHtml(a.Direction)}</span></div>` : ''}
        ${a.Stations ? `<div class="tam-alert-row">Affected Stations: <span>${formatStationList(a.Stations)}</span></div>` : ''}
        ${a.FreePublicBus ? `<div class="tam-alert-row"><i class="fa-solid fa-bus"></i> Free Bus At: <span>${formatStationList(a.FreePublicBus)}</span></div>` : ''}
        ${a.FreeMRTShuttle ? `<div class="tam-alert-row"><i class="fa-solid fa-train-subway"></i> Free Shuttle At: <span>${formatStationList(a.FreeMRTShuttle)}</span></div>` : ''}
        ${msg ? `<div class="tam-alert-msg">${msg}${date ? `<br><span style="opacity:.5;font-size:10px">${date}</span>` : ''}</div>` : ''}
      </div>`;
    }).join('');
  }
  modal.classList.add('visible');
}

function closeTrainAlertModal() {
  document.getElementById('train-alert-modal')?.classList.remove('visible');
}

function mrtLineName(code) {
  const c = (code || '').toUpperCase();
  if (c.startsWith('NS')) return { name: 'North South Line', abbr: 'NSL', color: '#D42E12' };
  if (c.startsWith('EW') || c.startsWith('CG')) return { name: 'East West Line', abbr: 'EWL', color: '#009645' };
  if (c.startsWith('NE')) return { name: 'North East Line', abbr: 'NEL', color: '#7B2D8B' };
  if (c.startsWith('CC') || c.startsWith('CE')) return { name: 'Circle Line', abbr: 'CCL', color: '#FA9E0D' };
  if (c.startsWith('DT')) return { name: 'Downtown Line', abbr: 'DTL', color: '#005EC4' };
  if (c.startsWith('TE')) return { name: 'Thomson-East Coast Line', abbr: 'TEL', color: '#9D5B25' };
  if (c.startsWith('BP')) return { name: 'Bukit Panjang LRT', abbr: 'BPL', color: '#748477' };
  if (c.startsWith('SE') || c.startsWith('SW') || c.startsWith('STC')) return { name: 'Sengkang LRT', abbr: 'SKL', color: '#748477' };
  if (c.startsWith('PE') || c.startsWith('PW') || c.startsWith('PTC')) return { name: 'Punggol LRT', abbr: 'PGL', color: '#748477' };
  return { name: code, abbr: code, color: '#4A4A4A' };
}
