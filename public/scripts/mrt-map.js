// mrt-map.js: MRT network map: hotspots, pinch/scroll zoom, station name matching.
// ── MRT INTERACTIVE SVG MAP ──
let _mrtOpen = false;
let _mrt = { zoom: 1, x: 0, y: 0 };
let _mrtDragged = false;

const MRT_PNG_COORDS = {
  'NS1': [20.870, 56.805], // Jurong East
  'NS2': [20.841, 51.893], // Bukit Batok
  'NS3': [20.841, 47.101], // Bukit Gombak
  'NS4': [20.870, 42.219], // Choa Chu Kang
  'NS5': [20.811, 36.272], // Yew Tee
  'NS7': [20.870, 30.592], // Kranji
  'NS8': [22.262, 25.917], // Marsiling
  'NS9': [30.906, 24.112], // Woodlands
  'NS10': [35.968, 24.142], // Admiralty
  'NS11': [39.609, 23.935], // Sembawang
  'NS12': [43.339, 24.142], // Canberra
  'NS13': [46.773, 25.592], // Yishun
  'NS14': [48.845, 28.639], // Khatib
  'NS15': [48.431, 31.361], // Yio Chu Kang
  'NS16': [48.401, 34.822], // Ang Mo Kio
  'NS17': [48.845, 38.728], // Bishan
  'NS18': [48.845, 40.651], // Braddell
  'NS19': [48.401, 43.402], // Toa Payoh
  'NS20': [47.217, 46.598], // Novena
  'NS21': [44.938, 48.964], // Newton
  'NS22': [41.741, 53.107], // Orchard
  'NS23': [44.612, 56.065], // Somerset
  'NS24': [49.408, 59.556], // Dhoby Ghaut
  'NS25': [55.003, 66.124], // City Hall
  'NS26': [54.737, 68.846], // Raffles Place
  'NS27': [56.306, 72.988], // Marina Bay
  'NS28': [57.904, 75.444], // Marina South Pier
  'EW1': [83.126, 38.609], // Pasir Ris
  'EW2': [83.629, 40.888], // Tampines
  'EW3': [83.570, 43.609], // Simei
  'EW4': [83.067, 45.266], // Tanah Merah
  'EW5': [77.501, 45.266], // Bedok
  'EW6': [73.298, 47.574], // Kembangan
  'EW7': [70.219, 50.118], // Eunos
  'EW8': [67.969, 52.988], // Paya Lebar
  'EW9': [65.423, 55.385], // Aljunied
  'EW10': [63.558, 57.278], // Kallang
  'EW11': [61.575, 59.290], // Lavender
  'EW12': [59.384, 61.509], // Bugis
  'EW13': [55.003, 66.124], // City Hall
  'EW14': [54.737, 68.846], // Raffles Place
  'EW15': [46.684, 70.118], // Tanjong Pagar
  'EW16': [43.991, 66.065], // Outram Park
  'EW17': [40.409, 64.112], // Tiong Bahru
  'EW18': [38.396, 62.071], // Redhill
  'EW19': [36.353, 60.178], // Queenstown
  'EW20': [34.695, 58.521], // Commonwealth
  'EW21': [32.090, 56.716], // Buona Vista
  'EW22': [28.360, 56.746], // Dover
  'EW23': [25.192, 56.746], // Clementi
  'EW24': [20.870, 56.805], // Jurong East
  'EW25': [17.052, 56.746], // Chinese Garden
  'EW26': [13.766, 56.568], // Lakeside
  'EW27': [11.664, 55.059], // Boon Lay
  'EW28': [9.858, 52.840], // Pioneer
  'EW29': [9.710, 50.414], // Joo Koon
  'EW30': [9.710, 47.988], // Gul Circle
  'EW31': [9.710, 45.562], // Tuas Crescent
  'EW32': [9.710, 43.166], // Tuas West Road
  'EW33': [9.710, 40.769], // Tuas Link
  'CG1': [87.685, 48.373], // Expo
  'CG2': [91.978, 48.402], // Changi Airport
  'NE1': [42.777, 73.402], // HarbourFront
  'NE3': [43.991, 66.065], // Outram Park
  'NE4': [46.536, 63.817], // Chinatown
  'NE5': [48.017, 62.160], // Clarke Quay
  'NE6': [49.408, 59.556], // Dhoby Ghaut
  'NE7': [51.924, 53.935], // Little India
  'NE8': [51.776, 51.154], // Farrer Park
  'NE9': [51.806, 48.580], // Boon Keng
  'NE10': [53.375, 45.888], // Potong Pasir
  'NE11': [55.388, 43.373], // Woodleigh
  'NE12': [58.141, 40.680], // Serangoon
  'NE13': [60.687, 38.550], // Kovan
  'NE14': [62.818, 36.746], // Hougang
  'NE15': [64.713, 34.882], // Buangkok
  'NE16': [66.637, 33.077], // Sengkang
  'NE17': [70.337, 28.521], // Punggol
  'NE18': [72.321, 26.893], // Punggol Coast
  'CC1': [49.408, 59.556], // Dhoby Ghaut
  'CC2': [55.181, 62.130], // Bras Basah
  'CC3': [59.177, 66.154], // Esplanade
  'CC4': [64.358, 67.544], // Promenade
  'CC5': [66.578, 64.675], // Nicoll Highway
  'CC6': [67.584, 62.012], // Stadium
  'CC7': [68.206, 59.112], // Mountbatten
  'CC8': [68.354, 56.391], // Dakota
  'CC9': [67.969, 52.988], // Paya Lebar
  'CC10': [66.607, 48.935], // MacPherson
  'CC11': [64.683, 45.740], // Tai Seng
  'CC12': [62.315, 43.254], // Bartley
  'CC13': [58.141, 40.680], // Serangoon
  'CC14': [54.263, 39.112], // Lorong Chuan
  'CC15': [48.845, 38.728], // Bishan
  'CC16': [44.257, 39.586], // Marymount
  'CC17': [41.060, 41.213], // Caldecott
  'CC19': [35.702, 46.183], // Botanic Gardens
  'CC20': [33.541, 49.763], // Farrer Road
  'CC21': [32.445, 53.195], // Holland Village
  'CC22': [32.090, 56.716], // Buona Vista
  'CC23': [32.179, 59.408], // one-north
  'CC24': [32.771, 61.834], // Kent Ridge
  'CC25': [33.570, 64.142], // Haw Par Villa
  'CC26': [34.991, 66.805], // Pasir Panjang
  'CC27': [36.767, 69.053], // Labrador Park
  'CC28': [39.047, 71.065], // Telok Blangah
  'CC29': [42.777, 73.402], // HarbourFront
  'CC30': [46.270, 74.497], // Keppel
  'CC31': [49.556, 74.970], // Cantonment
  'CC32': [53.079, 74.675], // Prince Edward Road
  'CE1': [60.983, 70.740], // Bayfront
  'CE2': [56.306, 72.988], // Marina Bay
  'DT1': [28.064, 32.041], // Bukit Panjang
  'DT2': [30.343, 32.959], // Cashew
  'DT3': [30.817, 35.148], // Hillview
  'DT4': [30.847, 37.396], // Hume
  'DT5': [30.817, 39.586], // Beauty World
  'DT6': [30.847, 41.834], // King Albert Park
  'DT7': [30.935, 44.024], // Sixth Avenue
  'DT8': [31.972, 45.503], // Tan Kah Kee
  'DT9': [35.702, 46.183], // Botanic Gardens
  'DT10': [41.089, 46.154], // Stevens
  'DT11': [44.938, 48.964], // Newton
  'DT12': [51.924, 53.935], // Little India
  'DT13': [54.440, 56.509], // Rochor
  'DT14': [59.384, 61.509], // Bugis
  'DT15': [64.358, 67.544], // Promenade
  'DT16': [60.983, 70.740], // Bayfront
  'DT17': [57.282, 71.657], // Downtown
  'DT18': [52.102, 68.935], // Telok Ayer
  'DT19': [46.536, 63.817], // Chinatown
  'DT20': [46.329, 60.769], // Fort Canning
  'DT21': [55.950, 59.941], // Bencoolen
  'DT22': [58.082, 57.751], // Jalan Besar
  'DT23': [60.924, 54.911], // Bendemeer
  'DT24': [62.966, 52.899], // Geylang Bahru
  'DT25': [64.861, 50.947], // Mattar
  'DT26': [66.607, 48.935], // MacPherson
  'DT27': [69.035, 46.746], // Ubi
  'DT28': [71.018, 44.763], // Kaki Bukit
  'DT29': [73.002, 42.899], // Bedok North
  'DT30': [76.288, 41.686], // Bedok Reservoir
  'DT31': [79.722, 41.657], // Tampines West
  'DT32': [83.629, 40.888], // Tampines
  'DT33': [87.655, 43.609], // Tampines East
  'DT34': [87.626, 45.621], // Upper Changi
  'DT35': [87.685, 48.373], // Expo
  'TE1': [28.301, 21.331], // Woodlands North
  'TE2': [30.906, 24.112], // Woodlands
  'TE3': [32.623, 25.947], // Woodlands South
  'TE4': [34.577, 27.959], // Springleaf
  'TE5': [36.590, 30.059], // Lentor
  'TE6': [38.484, 32.071], // Mayflower
  'TE7': [40.557, 34.615], // Bright Hill
  'TE8': [40.971, 37.751], // Upper Thomson
  'TE9': [41.060, 41.213], // Caldecott
  'TE11': [41.089, 46.154], // Stevens
  'TE12': [41.030, 48.728], // Napier
  'TE13': [41.030, 50.917], // Orchard Boulevard
  'TE14': [41.741, 53.107], // Orchard
  'TE15': [41.030, 55.799], // Great World
  'TE16': [41.089, 58.432], // Havelock
  'TE17': [43.991, 66.065], // Outram Park
  'TE18': [47.573, 67.781], // Maxwell
  'TE19': [51.895, 71.982], // Shenton Way
  'TE20': [56.306, 72.988], // Marina Bay
  'TE22': [67.288, 70.799], // Gardens by the Bay
  'TE23': [71.285, 66.923], // Tanjong Rhu
  'TE24': [73.150, 65.059], // Katong Park
  'TE25': [74.985, 63.195], // Tanjong Katong
  'TE26': [76.850, 61.331], // Marine Parade
  'TE27': [78.715, 59.497], // Marine Terrace
  'TE28': [80.551, 57.633], // Siglap
  'TE29': [82.208, 56.006], // Bayshore
  'BP1': [20.870, 42.219], // Choa Chu Kang
  'BP2': [26.495, 40.799], // South View
  'BP3': [26.495, 38.373], // Keat Hong
  'BP4': [26.495, 35.976], // Teck Whye
  'BP5': [26.495, 33.580], // Phoenix
  'BP6': [28.064, 32.041], // Bukit Panjang
  'BP7': [27.620, 29.320], // Petir
  'BP8': [28.271, 28.166], // Pending
  'BP9': [27.886, 26.953], // Bangkit
  'BP10': [26.495, 26.213], // Fajar
  'BP11': [24.926, 26.953], // Segar
  'BP12': [24.689, 28.166], // Jelapang
  'BP13': [25.400, 29.320], // Senja
  'STC': [66.637, 33.077], // Sengkang
  'SE1': [70.219, 35.178], // Compassvale
  'SE2': [71.226, 36.183], // Rumbia
  'SE3': [71.403, 38.018], // Bakau
  'SE4': [69.331, 37.811], // Kangkar
  'SE5': [68.265, 36.775], // Ranggung
  'SW1': [64.979, 29.970], // Cheng Lim
  'SW2': [64.062, 28.964], // Farmway
  'SW3': [63.055, 28.018], // Kupang
  'SW4': [61.693, 27.781], // Thanggam
  'SW5': [60.805, 28.639], // Fernvale
  'SW6': [61.279, 29.793], // Layar
  'SW7': [62.226, 30.740], // Tongkang
  'SW8': [63.144, 31.627], // Renjong
  'PTC': [70.337, 28.521], // Punggol
  'PE1': [72.054, 31.154], // Cove
  'PE2': [72.943, 32.456], // Meridian
  'PE3': [74.067, 33.609], // Coral Edge
  'PE4': [75.903, 33.521], // Riviera
  'PE5': [75.962, 31.864], // Kadaloor
  'PE6': [74.956, 30.858], // Oasis
  'PE7': [73.801, 29.852], // Damai
  'PW1': [69.420, 25.592], // Sam Kee
  'PW2': [68.591, 24.586], // Teck Lee
  'PW3': [67.614, 23.580], // Punggol Point
  'PW4': [65.749, 23.580], // Samudera
  'PW5': [65.631, 25.207], // Nibong
  'PW6': [66.489, 26.065], // Sumang
  'PW7': [67.614, 26.953], // Soo Teck
};

// Stations that share the same physical location (deduplicate hotspots)
const MRT_PNG_DEDUPE = {
  'EW24': 'NS1', 'TE2': 'NS9', 'CC15': 'NS17',
  'DT11': 'NS21', 'TE14': 'NS22',
  'NE6': 'NS24', 'CC1': 'NS24',
  'EW13': 'NS25', 'EW14': 'NS26', 'CE2': 'NS27', 'TE20': 'NS27',
  'DT35': 'CG1', 'EW8': 'CC9', 'DT26': 'CC10',
  'EW12': 'DT14', 'DT15': 'CC4',
  'NE3': 'EW16', 'TE17': 'EW16',
  'CC22': 'EW21', 'NE1': 'CC29',
  'NE4': 'DT19', 'NE7': 'DT12',
  'NE12': 'CC13', 'CC17': 'TE9',
  'CC19': 'DT9', 'CE1': 'DT16',
  'DT10': 'TE11',
  'DT32': 'EW2',
  'BP1': 'NS4', 'BP6': 'DT1',
  'STC': 'NE16', 'PTC': 'NE17',
};

const MRT_HIT_RADIUS_PX = 18;

function _mrtStationName(code) {
  return (typeof MRT_CODE_LOOKUP !== 'undefined' && MRT_CODE_LOOKUP[code]?.name) || code;
}

function _buildMrtHotspots() {
  const container = document.getElementById('mrt-hotspots');
  if (!container || container.dataset.built) return;
  container.dataset.built = '1';
  container.style.pointerEvents = 'auto';

  const stations = [];
  for (const [code, [px, py]] of Object.entries(MRT_PNG_COORDS)) {
    if (MRT_PNG_DEDUPE[code]) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mrt-hotspot';
    btn.style.cssText = `position:absolute;left:${px}%;top:${py}%;width:2.4%;height:2.4%;transform:translate(-50%,-50%);border-radius:50%;background:transparent;border:none;cursor:pointer;padding:0;pointer-events:none;-webkit-tap-highlight-color:rgba(0,0,0,0);z-index:10`;
    btn.setAttribute('data-stn', code);
    btn.setAttribute('aria-label', _mrtStationName(code));
    btn.addEventListener('click', () => { if (!_mrtDragged) _mrtStationTap(_mrtStationName(code)); });
    btn.addEventListener('focus', () => setActive(st));
    btn.addEventListener('blur', () => setActive(null));
    const st = { code, x: px / 100, y: py / 100, btn };
    stations.push(st);
    container.appendChild(btn);
  }

  let active = null;
  function setActive(st) {
    if (active === st) return;
    if (active) { active.btn.style.background = 'transparent'; active.btn.style.boxShadow = 'none'; }
    active = st;
    if (st) {
      st.btn.style.background = 'rgba(255,255,255,0.18)';
      st.btn.style.boxShadow = '0 0 0 2px rgba(255,255,255,0.5)';
      const name = _mrtStationName(st.code);
      container.title = name;
      st.btn.setAttribute('aria-label', name);
      container.style.cursor = 'pointer';
    } else {
      container.title = '';
      container.style.cursor = '';
    }
  }

  function nearest(clientX, clientY) {
    const r = container.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const x = clientX - r.left, y = clientY - r.top;
    let best = null, bestD = Infinity;
    for (const st of stations) {
      const dx = st.x * r.width - x, dy = st.y * r.height - y, d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = st; }
    }
    const radius = Math.max(MRT_HIT_RADIUS_PX, 0.012 * r.width);
    return bestD <= radius * radius ? best : null;
  }

  container.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') setActive(nearest(e.clientX, e.clientY)); });
  container.addEventListener('pointerleave', () => setActive(null));
  container.addEventListener('click', e => {
    if (_mrtDragged || e.detail === 0) return;
    const st = nearest(e.clientX, e.clientY);
    if (st) _mrtStationTap(_mrtStationName(st.code));
  });
}

// ── SHARED MRT NAME NORMALISATION ──
// Single source of truth — used by mrtPills, alertsForStopName, mrtPillsForName, _mrtNormalizeKey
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
    const matches = ALL_STOPS.filter(s => normalizeMrtStopName(s.Description) === key);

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
  _mrtOpen = true;
  const img = document.getElementById('mrt-map-img');
  if (img && !img.getAttribute('src')) img.src = img.dataset.src; // downloaded on first open; init()'s load handler fits the hotspots
  document.getElementById('mrt-map-panel').style.maxHeight = '9999px';
  document.getElementById('mrt-map-btn').style.borderColor = 'var(--cyan)';
  document.getElementById('mrt-map-btn').style.color = 'var(--cyan)';
  _mrt = { zoom: 1, x: 0, y: 0 };
  setTimeout(() => { _buildMrtHotspots(); _mrtApply(); }, 50);
}

function closeMrtMap() {
  _mrtOpen = false;
  document.getElementById('mrt-map-panel').style.maxHeight = '0';
  document.getElementById('mrt-map-btn').style.borderColor = '';
  document.getElementById('mrt-map-btn').style.color = '';
}

function _mrtFitHotspots() {
  const img = document.getElementById('mrt-map-img');
  const hs = document.getElementById('mrt-hotspots');
  if (!img || !hs) return;
  const cw = img.clientWidth, ch = img.clientHeight, nw = img.naturalWidth, nh = img.naturalHeight;
  if (!cw || !ch || !nw || !nh) return;
  const s = Math.min(cw / nw, ch / nh), w = nw * s, h = nh * s;
  hs.style.left = `${(cw - w) / 2}px`;
  hs.style.top = `${(ch - h) / 2}px`;
  hs.style.width = `${w}px`;
  hs.style.height = `${h}px`;
}

function _mrtApply() {
  _mrtFitHotspots();
  const inner = document.getElementById('mrt-map-inner');
  const wrap = document.getElementById('mrt-map-zoom-wrap');
  if (!inner || !wrap) return;
  const ww = wrap.clientWidth, wh = wrap.clientHeight;
  const maxX = Math.max(0, (ww * _mrt.zoom - ww) / 2);
  const maxY = Math.max(0, (wh * _mrt.zoom - wh) / 2);
  _mrt.x = Math.max(-maxX, Math.min(maxX, _mrt.x));
  _mrt.y = Math.max(-maxY, Math.min(maxY, _mrt.y));
  inner.style.transformOrigin = 'center center';
  inner.style.transform = `scale(${_mrt.zoom}) translate(${_mrt.x / _mrt.zoom}px, ${_mrt.y / _mrt.zoom}px)`;
}

(function () {
  function init() {
    const wrap = document.getElementById('mrt-map-zoom-wrap');
    if (!wrap) return;

    const img = document.getElementById('mrt-map-img');
    if (img) {
      if (img.complete && img.naturalWidth) _mrtFitHotspots();
      else img.addEventListener('load', _mrtFitHotspots, { once: true });
    }
    window.addEventListener('resize', () => { if (_mrtOpen) _mrtApply(); });

    let lastDist = 0;
    let dragStartX = 0, dragStartY = 0, panStartX = 0, panStartY = 0;
    let isDragging = false;
    let dragMoved = false;

    function getTouchDist(e) {
      const t = e.touches;
      return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    }

    wrap.addEventListener('touchstart', e => {
      _mrtDragged = false;
      dragMoved = false;
      if (e.touches.length === 2) {
        lastDist = getTouchDist(e);
        isDragging = false;
      } else if (e.touches.length === 1) {
        dragStartX = e.touches[0].clientX;
        dragStartY = e.touches[0].clientY;
        panStartX = _mrt.x; panStartY = _mrt.y;
        isDragging = true;
      }
    }, { passive: true });

    wrap.addEventListener('touchmove', e => {
      if (e.touches.length === 2) {
        e.preventDefault();
        _mrtDragged = true;
        const dist = getTouchDist(e);
        if (lastDist > 0) _mrt.zoom = Math.max(1, Math.min(8, _mrt.zoom * dist / lastDist));
        lastDist = dist;
        _mrtApply();
      } else if (e.touches.length === 1 && isDragging) {
        const dx = e.touches[0].clientX - dragStartX;
        const dy = e.touches[0].clientY - dragStartY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
          _mrtDragged = true;
          if (_mrt.zoom > 1) {
            e.preventDefault();
            _mrt.x = panStartX + dx;
            _mrt.y = panStartY + dy;
            _mrtApply();
          }
        }
      }
    }, { passive: false });

    wrap.addEventListener('touchend', e => {
      if (e.touches.length < 2) lastDist = 0;
      if (e.touches.length === 0) isDragging = false;
      setTimeout(() => { _mrtDragged = false; }, 100);
    }, { passive: true });

    let mouseDown = false, mouseSX = 0, mouseSY = 0, mousePX = 0, mousePY = 0;
    wrap.addEventListener('mousedown', e => {
      mouseDown = true; _mrtDragged = false;
      mouseSX = e.clientX; mouseSY = e.clientY;
      mousePX = _mrt.x; mousePY = _mrt.y;
      wrap.style.cursor = 'grabbing';
      e.preventDefault();
    });
    window.addEventListener('mousemove', e => {
      if (!mouseDown) return;
      const dx = e.clientX - mouseSX, dy = e.clientY - mouseSY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) _mrtDragged = true;
      _mrt.x = mousePX + dx; _mrt.y = mousePY + dy;
      _mrtApply();
    });
    window.addEventListener('mouseup', () => {
      mouseDown = false;
      wrap.style.cursor = 'grab';
      setTimeout(() => { _mrtDragged = false; }, 50);
    });

    wrap.addEventListener('wheel', e => {
      e.preventDefault();
      _mrt.zoom = Math.max(1, Math.min(8, _mrt.zoom * (e.deltaY < 0 ? 1.12 : 0.88)));
      _mrtApply();
    }, { passive: false });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
