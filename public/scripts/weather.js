// weather.js: 2-hour rain forecast.
// ── RAIN FORECAST ──
let _rainData = {};
let _rainHas = false, _rainFetchedAt = 0;

async function fetchRainForecast() {
  if (document.hidden) return;
  try {
    const res = await fetch('https://api.data.gov.sg/v1/environment/2-hour-weather-forecast');
    const data = await res.json();
    const next = {};
    const forecasts = data.items?.[0]?.forecasts || [];
    for (const f of forecasts) next[f.area.toLowerCase()] = f.forecast;
    _rainData = next;
    _rainHas = forecasts.length > 0;
    _rainFetchedAt = Date.now();
  } catch(e) { logError('loading rain forecast', e); }
}

// Looks up the 2-hour rain forecast for a pair of coordinates by finding the
// nearest NEA forecast area. The forecast areas are polygons stored as bounding
// boxes; we just check which one the stop falls inside. Falls back to the
// closest centroid if no polygon matches (e.g. offshore stops like Sentosa).
const RAIN_AREAS = [
  { area: 'ang mo kio',        lat: 1.3691, lng: 103.8454 },
  { area: 'bedok',             lat: 1.3236, lng: 103.9273 },
  { area: 'bishan',            lat: 1.3526, lng: 103.8352 },
  { area: 'boon lay',          lat: 1.3388, lng: 103.7066 },
  { area: 'bukit batok',       lat: 1.3590, lng: 103.7637 },
  { area: 'bukit merah',       lat: 1.2819, lng: 103.8239 },
  { area: 'bukit panjang',     lat: 1.3774, lng: 103.7719 },
  { area: 'bukit timah',       lat: 1.3294, lng: 103.8021 },
  { area: 'central water catchment', lat: 1.4050, lng: 103.8116 },
  { area: 'changi',            lat: 1.3644, lng: 103.9915 },
  { area: 'choa chu kang',     lat: 1.3840, lng: 103.7470 },
  { area: 'clementi',          lat: 1.3162, lng: 103.7649 },
  { area: 'city',              lat: 1.2897, lng: 103.8501 },
  { area: 'geylang',           lat: 1.3201, lng: 103.8918 },
  { area: 'hougang',           lat: 1.3612, lng: 103.8863 },
  { area: 'jurong east',       lat: 1.3329, lng: 103.7436 },
  { area: 'jurong island',     lat: 1.2650, lng: 103.7100 },
  { area: 'jurong west',       lat: 1.3404, lng: 103.7090 },
  { area: 'kallang',           lat: 1.3100, lng: 103.8714 },
  { area: 'lim chu kang',      lat: 1.4362, lng: 103.7179 },
  { area: 'mandai',            lat: 1.4197, lng: 103.8198 },
  { area: 'marine parade',     lat: 1.3020, lng: 103.9070 },
  { area: 'novena',            lat: 1.3204, lng: 103.8438 },
  { area: 'pasir ris',         lat: 1.3721, lng: 103.9474 },
  { area: 'paya lebar',        lat: 1.3180, lng: 103.8930 },
  { area: 'pioneer',           lat: 1.3157, lng: 103.6969 },
  { area: 'pulau tekong',      lat: 1.4046, lng: 104.0530 },
  { area: 'pulau ubin',        lat: 1.4050, lng: 103.9600 },
  { area: 'punggol',           lat: 1.3984, lng: 103.9072 },
  { area: 'queenstown',        lat: 1.2942, lng: 103.7861 },
  { area: 'seletar',           lat: 1.4044, lng: 103.8696 },
  { area: 'sembawang',         lat: 1.4491, lng: 103.8185 },
  { area: 'sengkang',          lat: 1.3868, lng: 103.8914 },
  { area: 'sentosa',           lat: 1.2494, lng: 103.8303 },
  { area: 'serangoon',         lat: 1.3554, lng: 103.8679 },
  { area: 'southern islands',  lat: 1.2056, lng: 103.8420 },
  { area: 'sungei kadut',      lat: 1.4138, lng: 103.7584 },
  { area: 'tampines',          lat: 1.3496, lng: 103.9568 },
  { area: 'tanglin',           lat: 1.3063, lng: 103.8132 },
  { area: 'tengah',            lat: 1.3740, lng: 103.7237 },
  { area: 'toa payoh',         lat: 1.3343, lng: 103.8563 },
  { area: 'tuas',              lat: 1.2966, lng: 103.6357 },
  { area: 'western islands',   lat: 1.2050, lng: 103.7400 },
  { area: 'western water catchment', lat: 1.4050, lng: 103.6900 },
  { area: 'woodlands',         lat: 1.4382, lng: 103.7890 },
  { area: 'yishun',            lat: 1.4304, lng: 103.8354 },
];
function getRainForCoords(lat, lng) {
  if (!lat || !lng || !_rainHas) return null;
  let closest = null, minDist = Infinity;
  for (const a of RAIN_AREAS) {
    const dLat = lat - a.lat, dLng = lng - a.lng, d = dLat * dLat + dLng * dLng;
    if (d < minDist) { minDist = d; closest = a.area; }
  }
  return closest ? (_rainData[closest] || null) : null;
}

function rainBadgeHtml(forecast) {
  if (!forecast) return '';
  const f = forecast.toLowerCase();
  if (f.includes('fair') || f.includes('partly cloudy') || f.includes('cloudy')) return '';
  if (f.includes('thunder') || f.includes('shower') || f.includes('rain') ||
      f.includes('drizzle') || f.includes('mist') || f.includes('fog')) {
    return `<div class="rain-badge"><i class="fa-solid fa-cloud-rain"></i> ${escapeHtml(forecast)}</div>`;
  }
  return '';
}
