// mrt-names.js: Stop names, MRT pills, saved theme.
// ── HELPERS ──
// Stops that buses run to but LTA's stop list does not have (yet). LTA's own name is used once it does.
const UNLISTED_STOPS = { '02099': 'Marina Ctr Ter' };

function stopName(stopCode) {
  if (!stopCode || !ALL_STOPS) return null;
  const padded = String(stopCode).padStart(5, '0');
  return (stopByCode(padded) || stopByCode(String(stopCode)))?.Description || UNLISTED_STOPS[padded] || null;
}
// ── MRT STATION PILLS ──
let MRT_LOOKUP = {};
let MRT_CODE_LOOKUP = {}; // stn_code -> { name, codes: [all codes for this station] }

// Bus interchanges and terminals whose own name does not say which stations they are at, by LTA's name for the stop.
// Checked against the rail connections on landtransportguru.net in December 2026.
const STATIONS_BY_STOP = {
  'Compassvale Int': ['sengkang'], // not Compassvale LRT station
  'Jurong Town Hall Int': ['jurong east'],
  'Tampines Concourse Int': ['tampines'],
  'Woodlands Temp Int': ['woodlands'],
  'Buona Vista Ter': ['buona vista'],
  'Changi Airport Ter 2': ['changi airport'],
  'Ghim Moh Ter': ['buona vista'],
  'Lor 1 Geylang Ter': ['kallang'],
  'Marina Ctr Ter': ['promenade'],
  'Queen St Ter': ['bugis', 'jalan besar'],
  'Shenton Way Ter': ['tanjong pagar', 'prince edward road'],
  'Sims Pl Ter': ['aljunied'],
  'Tuas Ter': ['tuas link'],
};
// The stations at a bus stop, as keys of MRT_LOOKUP, and their codes. The one place that decides this for the whole app.
function stationKeys(name) { return STATIONS_BY_STOP[name] || [normalizeMrtStopName(name || '')]; }
function stationsAt(name) { return stationKeys(name).flatMap(k => MRT_LOOKUP[k] || []); }

async function loadMrtData() {
  try {
    const res = await fetch(`${PROXY_URL}?endpoint=static&file=mrt-stations.json`, { headers: await getProxyHeaders() });
    if (!res.ok) return;
    const data = await res.json();
    data.forEach(({ stn_code, mrt_station, mrt_line }) => {
      const key = mrt_station.toLowerCase();
      if (!MRT_LOOKUP[key]) MRT_LOOKUP[key] = [];
      MRT_LOOKUP[key].push({ stn_code, mrt_line });
      // Build reverse lookup
      MRT_CODE_LOOKUP[stn_code] = { name: mrt_station, nameKey: key };
    });
    // Now attach all codes for each station
    Object.entries(MRT_LOOKUP).forEach(([key, entries]) => {
      entries.forEach(({ stn_code }) => {
        if (MRT_CODE_LOOKUP[stn_code]) MRT_CODE_LOOKUP[stn_code].codes = entries.map(e => e.stn_code);
      });
    });
  } catch(e) { logError('loading MRT stations', e); }
}

// Format a station code or "CODE1|CODE2" group into "Name (CODE1 | CODE2)"
function stationLabel(codeOrGroup) {
  const codes = codeOrGroup.split('|').map(c => c.trim());
  const info = MRT_CODE_LOOKUP[codes[0]];
  const name = info ? info.name : null;
  const codeStr = codes.join(' | ');
  return name ? `${name} (${codeStr})` : codeStr;
}

// Format a comma-separated list of station codes into labelled names
function formatStationList(raw) {
  if (!raw) return '';
  return raw.split(',').map(s => escapeHtml(stationLabel(s.trim()))).join(', ');
}

function mrtLineColor(line) {
  if (line === 'East West Line' || line === 'Changi Airport Branch Line') return '#009645';
  if (line === 'North South Line') return '#D42E12';
  if (line === 'North East Line') return '#7B2D8B';
  if (line === 'Circle Line' || line === 'Circle Line Extension') return '#FA9E0D';
  if (line === 'Downtown Line') return '#005EC4';
  if (line === 'Thomson-East Coast Line') return '#9D5B25';
  return '#4A4A4A'; // all LRT lines
}

function mrtPills(name, small = false) {
  if (!name || !Object.keys(MRT_LOOKUP).length) return '';
  // Only attempt MRT lookup if the stop name explicitly references a station
  if (!STATIONS_BY_STOP[name] && !/\b(Stn|Lrt|Int)\b/i.test(name)) return '';
  const core = normalizeMrtStopName(name);

  const matches = stationsAt(name);
  if (matches.length) {
    return matches.map(({ stn_code, mrt_line }) => {
      const c = mrtLineColor(mrt_line);
      const s = small
        ? `display:inline-block;vertical-align:middle;background:${c};color:#fff;font-family:'Encode Sans Semi Condensed',sans-serif;font-weight:700;font-size:11px;letter-spacing:.3px;padding:1px 5px;border-radius:3px;line-height:1.4;flex-shrink:0`
        : `display:inline-block;vertical-align:middle;margin-left:5px;background:${c};color:#fff;font-family:'Encode Sans Semi Condensed',sans-serif;font-weight:700;font-size:14px;letter-spacing:.5px;padding:3px 8px;border-radius:4px;line-height:1.4;flex-shrink:0`;
      return `<span style="${s}">${escapeHtml(stn_code)}</span>`;
    }).join('');
  }

  // LRT fallback: if the stop name explicitly says "Lrt", show a line pill based on known LRT stations
  if (/\bLrt\b/i.test(name)) {
    const lrtMap = {
      'punggol': { abbr: 'PGL', color: '#748477' },
      'sengkang': { abbr: 'SKL', color: '#748477' },
    };
    const lrtLine = lrtMap[core];
    if (lrtLine) {
      const s = small
        ? `display:inline-block;vertical-align:middle;background:${lrtLine.color};color:#fff;font-family:'Encode Sans Semi Condensed',sans-serif;font-weight:700;font-size:11px;letter-spacing:.3px;padding:1px 5px;border-radius:3px;line-height:1.4;flex-shrink:0`
        : `display:inline-block;vertical-align:middle;margin-left:5px;background:${lrtLine.color};color:#fff;font-family:'Encode Sans Semi Condensed',sans-serif;font-weight:700;font-size:14px;letter-spacing:.5px;padding:3px 8px;border-radius:4px;line-height:1.4;flex-shrink:0`;
      return `<span style="${s}">${lrtLine.abbr}</span>`;
    }
  }
  return '';
}
function stopLabel(name, showPills = false) {
  if (!name) return name;
  let label = escapeHtml(name);
  const pills = mrtPills(name);
  if (/\bInt\b/.test(name)) label += ' <i class="fa-solid fa-bus" style="margin-left:3px;opacity:.85;font-size:11px"></i>';
  else if ((/\bStn\b/.test(name) || /\bLrt\b/.test(name)) && pills) label += ' <i class="fa-solid fa-train-subway" style="margin-left:3px;opacity:.85;font-size:11px"></i>';
  if (showPills) label += pills;
  return label;
}
// Restore saved theme
try { if (localStorage.getItem('shiokbus_theme') === 'light') { document.body.classList.add('light'); } } catch(e) { logError('restoring theme', e); }
// Restore alert banner setting
try { if (localStorage.getItem('shiokbus_alert_banner') === 'off') alertBannerEnabled = false; } catch(e) { logError('restoring alert setting', e); }
