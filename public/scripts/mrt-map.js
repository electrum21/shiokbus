// mrt-map.js: The map of MRT and LRT stations, and matching bus stops to stations by name.
// ── MAP ──
// Our own drawing on OneMap: stations at their real positions, joined along the tracks in the order of their codes. The
// stations come from mrt-stations.json (MRT_CODE_LOOKUP), their positions from assets/mrt-positions.json: the middle of
// the exits in LTA's open data on data.gov.sg, moved onto the track. A station without a position there is left out.
// assets/mrt-lines.json has the track between two stations ("NS1-NS2"), from URA's Master Plan 2025 rail lines. Where it
// has none, as for a new station, the line is straight.
const MRT_POSITIONS_FILE = assetUrl('mrt-positions.json');
const MRT_LINES_FILE = assetUrl('mrt-lines.json');
const MRT_TAP_PX = 24;        // a tap this close to a station counts as a tap on it
const MRT_NAMES_ZOOM = 13;    // names are shown from here on; further out they would cover each other
let _mrtOpen = false, _mrtMap = null, _mrtPositions = null, _mrtTracks = {};

// The lines to draw, as lists of station codes. `codes` are all station codes there are.
function mrtLines(codes) {
  const have = new Set(codes);
  const run = prefix => codes.filter(c => c.replace(/\d+$/, '') === prefix && c !== prefix).sort((a, b) => a.slice(prefix.length) - b.slice(prefix.length));
  const lines = [...['NS', 'EW', 'NE', 'DT', 'TE'].map(run),
    ['EW4', ...run('CG')],
    [...run('CC'), ...run('CE').reverse(), 'CC4'],                  // on through Marina Bay and Bayfront, closing the circle
    [...run('BP'), 'BP6'],                                          // the LRT lines come back to where their loop starts
    ...['SE', 'SW'].map(p => ['STC', ...run(p), 'STC']), ...['PE', 'PW'].map(p => ['PTC', ...run(p), 'PTC'])];
  return lines.map(l => l.filter(c => have.has(c))).filter(l => new Set(l).size > 1);
}

// The points of a line through these stations. `at`: their positions, `tracks`: the shapes in mrt-lines.json
function mrtLinePoints(line, at, tracks) {
  const stops = line.filter(c => at[c]);
  return stops.slice(1).flatMap((c, i) => {
    const track = tracks[`${stops[i]}-${c}`];
    return track ? campusDecodePolyline(track) : [at[stops[i]], at[c]];
  });
}

// One entry for each station with a position: { key, name, codes, colours, at }
function mrtStations(positions) {
  return Object.entries(MRT_LOOKUP).filter(([key]) => positions[key]).map(([key, entries]) => ({
    key, name: MRT_CODE_LOOKUP[entries[0].stn_code].name, codes: entries.map(e => e.stn_code), at: positions[key],
    colours: [...new Set(entries.map(e => mrtLineColor(e.mrt_line)))],
  }));
}

async function drawMrtMap() {
  const box = document.getElementById('mrt-map');
  try {
    if (!Object.keys(MRT_LOOKUP).length) await loadMrtData();
    if (!_mrtPositions) {
      const [res, tracks] = await Promise.all([fetch(MRT_POSITIONS_FILE), fetch(MRT_LINES_FILE).then(r => r.ok ? r.json() : {}).catch(() => ({}))]);
      if (!res.ok) throw new Error('positions ' + res.status);
      _mrtTracks = tracks;
      _mrtPositions = await res.json();
    }
    if (!Object.keys(MRT_LOOKUP).length) throw new Error('no stations');
  } catch(e) {
    logError('loading the MRT map', e);
    if (_mrtOpen) box.innerHTML = '<p class="empty-note">The map could not be loaded. Close it and try again.</p>';
    return;
  }
  if (!_mrtOpen || _mrtMap) return; // closed or opened again meanwhile
  box.innerHTML = '';
  const stations = mrtStations(_mrtPositions), at = {};
  stations.forEach(s => s.codes.forEach(c => { at[c] = s.at; }));
  const map = _mrtMap = L.map(box, { attributionControl: false, minZoom: 10, maxZoom: 17, zoomSnap: 0.25, maxBounds: [[1.1, 103.5], [1.6, 104.2]] });
  addMapCredits(map, ONEMAP_CREDIT);
  // The one style without train lines of its own; design.css turns it dark for the dark theme
  L.tileLayer('https://www.onemap.gov.sg/maps/tiles/GreyLite/{z}/{x}/{y}.png', { minNativeZoom: 11, maxZoom: 19, opacity: .5, className: 'mrt-tiles' }).addTo(map);
  for (const line of mrtLines(Object.keys(MRT_CODE_LOOKUP))) {
    const own = Object.values(MRT_LOOKUP).flat().find(e => e.stn_code === line[1]); // line[0] can be on another line
    L.polyline(mrtLinePoints(line, at, _mrtTracks), { color: mrtLineColor(own.mrt_line), weight: 4, opacity: 1, interactive: false }).addTo(map);
  }
  for (const s of stations) {
    const label = `${s.name}, ${s.codes.join(', ')}`;
    const marker = L.marker(s.at, { title: label, alt: label, icon: L.divIcon({ className: 'mrt-stn', iconSize: [18, 18],
      html: `<i class="${s.codes.length > 1 ? 'change' : ''}" style="border-color:${s.colours[0]}"></i><span>${escapeHtml(s.name)}</span>` }) }).addTo(map);
    marker.on('click', e => { if (e.originalEvent?.type === 'click') pick(e.originalEvent); else _mrtStationTap(s.name); }); // or the Enter key
    marker.getElement()?.setAttribute('aria-label', label);
  }
  // The station nearest to a tap, as a finger rarely hits a dot exactly. Where several are that close, zoom in first.
  function pick(event) {
    const point = map.mouseEventToContainerPoint(event), far = s => map.latLngToContainerPoint(s.at).distanceTo(point);
    const near = stations.filter(s => far(s) <= MRT_TAP_PX).sort((a, b) => far(a) - far(b));
    if (near.length > 2 && map.getZoom() < MRT_NAMES_ZOOM) map.setView(map.containerPointToLatLng(point), MRT_NAMES_ZOOM);
    else if (near.length) _mrtStationTap(near[0].name);
  }
  map.on('click', e => pick(e.originalEvent));
  const names = () => {
    box.classList.toggle('names', map.getZoom() >= MRT_NAMES_ZOOM);
    box.classList.toggle('overview', map.getZoom() < 12);
  };
  map.on('zoomend', names);
  map.fitBounds(stations.map(s => s.at), { padding: [8, 8] });
  names();
}

// ── SHARED MRT NAME NORMALISATION ──
// Single source of truth — used by stationKeys (mrt-names.js) and _mrtNormalizeKey
function _expandMrtAbbreviations(core) {
  return core
    .replace(/\blor\b/g, 'lorong')
    .replace(/\bave\b/g, 'avenue')
    .replace(/\bpk\b/g, 'park')
    .replace(/\brd\b/g, 'road')
    .replace(/\bst\b/g, 'street')
    .replace(/\bdr\b/g, 'drive')
    .replace(/\bblvd\b/g, 'boulevard')
    .replace(/\bcres\b/g, 'crescent')
    .replace(/\bresvr\b/g, 'reservoir')
    .replace(/\bctrl\b/g, 'central')
    .replace(/\bpl\b/g, 'place')
    .replace(/\bbt\b/g, 'bukit')
    .replace(/\bgdns\b/g, 'gardens')
    .replace(/\bgdn\b/g, 'garden')
    .replace(/\bupp\b/g, 'upper')
    .replace(/\bs'goon\b/g, 'serangoon')
    .replace(/\btg\b/g, 'tanjong')
    .replace(/\bjln\b/g, 'jalan')
    .replace(/\bsth\b/g, 'south')
    .replace(/\bnth\b/g, 'north')
    .replace(/\bpde\b/g, 'parade')
    .replace(/\bpt\b/g, 'point')
    .replace(/\bterr\b/g, 'terrace')
    .replace(/\bc'wealth\b/g, 'commonwealth')
    .replace(/\bw'lands\b/g, 'woodlands')
    .replace(/\blk\b/g, 'link')
    .replace(/\bholland v\b/g, 'holland village');
}

// Strip directional/positional prefixes and station-type suffixes, then expand abbreviations.
// Pass stripSuffixes=true (default) for MRT lookup; false to keep just abbreviation expansion.
// Strips positional prefixes (Opp, Bef, Aft, Blk) and bus-stop suffixes
// (Stn/Ctrl/Int/Ter/Ctr) from a stop name to extract the core MRT station
// name. Used to match bus stops to their adjacent MRT stations so we can
// render the coloured line pills. e.g. "Opp Tampines MRT Stn" → "Tampines".
function normalizeMrtStopName(name, stripSuffixes = true) {
  let core = name;
  if (stripSuffixes) {
    core = core
      .replace(/^(Bef|Aft|Opp|Fr)\s+/i, '')
      .replace(/^(Lot|Blk)\s+[\w]+\s*\/\s*/i, '')
      .replace(/\/.*$/i, '')
      .replace(/\s+Lrt\b.*/i, '')
      .replace(/\s+Stn\b.*/i, '')
      .replace(/\s+Exit\s+\w+/i, '')
      .replace(/\s+Ctrl\b.*/i, '')
      .replace(/\s+Int\b.*/i, '')
      .trim();
  }
  return _expandMrtAbbreviations(core.toLowerCase().trim());
}

function _mrtNormalizeKey(name) {
  return normalizeMrtStopName(name, false);
}

function _mrtStationTap(name) {
  closeMrtMap();
  switchTab('stop');

  const key = _mrtNormalizeKey(name);
  const input = document.getElementById('stopInput');

  // Try to find bus stops whose description normalizes to this MRT station key
  if (ALL_STOPS) {
    const matches = ALL_STOPS.filter(s => stationKeys(s.Description).includes(key));

    if (matches.length > 0) {
      unifiedMatches = matches;
      unifiedHighlight = -1;
      if (input) input.value = name;
      document.getElementById('quickChips').style.display = 'none';
      document.getElementById('nearbySection').style.display = 'none';
      const box = document.getElementById('unifiedResults');
      if (box) {
        box.className = 'stop-name-results open';
        renderUnifiedResults();
      }
      if (input) input.focus();
      return;
    }
  }

  // Fallback: no stops loaded yet or no match — search by name
  if (input) {
    input.value = name;
    onUnifiedInput();
    input.focus();
  }
}

function toggleMrtMap() { _mrtOpen ? closeMrtMap() : openMrtMap(); }

function openMrtMap() {
  if (_mrtOpen) return;
  _mrtOpen = true;
  document.getElementById('mrt-map-panel').hidden = false;
  document.getElementById('mrt-map-btn').setAttribute('aria-expanded', 'true');
  document.getElementById('mrt-map').innerHTML = '<p class="empty-note"><i class="fa-solid fa-spinner fa-spin"></i> Loading Map…</p>';
  drawMrtMap();
}

function closeMrtMap() {
  _mrtOpen = false;
  _mrtMap?.remove();
  _mrtMap = null;
  document.getElementById('mrt-map-panel').hidden = true;
  document.getElementById('mrt-map-btn').setAttribute('aria-expanded', 'false');
}
