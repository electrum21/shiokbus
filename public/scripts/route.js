// route.js: Route view, sun seat analysis and trip map.
// ── ROUTE SUN ANALYSIS ──
// AVG_SPEED_MPS: ~18 km/h in Singapore traffic = 5 m/s
const AVG_SPEED_MPS = 5;

// Returns the initial compass bearing (0–360°) from point A to point B using
// the forward azimuth formula. 0° = north, 90° = east, 180° = south, 270° = west.
function bearingBetween(lat1, lng1, lat2, lng2) {
  const φ1 = lat1*Math.PI/180, φ2 = lat2*Math.PI/180;
  const dλ = (lng2-lng1)*Math.PI/180;
  const y = Math.sin(dλ)*Math.cos(φ2);
  const x = Math.cos(φ1)*Math.sin(φ2) - Math.sin(φ1)*Math.cos(φ2)*Math.cos(dλ);
  let b = Math.atan2(y,x)*180/Math.PI;
  return (b+360)%360;
}

// The core seat recommendation engine. Walks every consecutive stop pair along
// the route, computes the road bearing between them, then works out the sun's
// position at the estimated time the bus will be on that segment (accounting for
// travel time so far). For each segment it calculates how much direct sunlight
// hits the left vs right window — the perpendicular component of the sun relative
// to the bus heading, weighted by altitude (a low sun is less intense) and segment
// length. Whichever side accumulates less weighted exposure over the full journey
// is the recommended side. Returns null if no stop coordinates are available.
function computeRouteSeating(stops, stopMap) {
  // Build segments with lat/lng, bearing, distance, estimated time offset
  const segments = [];
  let elapsed = 0; // seconds from now
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stopMap[String(stops[i].BusStopCode).padStart(5,'0')];
    const b = stopMap[String(stops[i+1].BusStopCode).padStart(5,'0')];
    if (!a?.Latitude || !b?.Latitude) continue;
    const lat1=parseFloat(a.Latitude), lng1=parseFloat(a.Longitude);
    const lat2=parseFloat(b.Latitude), lng2=parseFloat(b.Longitude);
    const dist = distMetres(lat1,lng1,lat2,lng2);
    const bear = bearingBetween(lat1,lng1,lat2,lng2);
    const segTime = dist / AVG_SPEED_MPS; // seconds
    const midTime = elapsed + segTime/2;
    // Sun position at mid-segment time
    const t = new Date(Date.now() + midTime*1000);
    const sun = getSunAtTime(t);
    segments.push({ bear, dist, sun, elapsed, segTime, lat1,lng1,lat2,lng2 });
    elapsed += segTime;
  }

  if (!segments.length) return null;

  // Tally weighted sun exposure per side
  let leftSun=0, rightSun=0, totalDist=0;
  const segResults = segments.map(seg => {
    const { bear, dist, sun } = seg;
    if (sun.alt < 3) return { ...seg, side:'any', score:0, exposure:'none' };
    const rel = (sun.az - bear + 360) % 360;
    const sunOnRight = rel < 180;
    const perp = Math.abs(Math.sin(rel*Math.PI/180));
    const altF = Math.sin(Math.abs(sun.alt)*Math.PI/180);
    const score = perp * altF;
    const exposure = score>.65?'high':score>.3?'medium':'low';
    if (sunOnRight) rightSun += score * dist;
    else leftSun += score * dist;
    totalDist += dist;
    return { ...seg, side: sunOnRight?'right':'left', score, exposure };
  });

  // Overall recommendation
  const leftPct  = Math.round(leftSun  / (totalDist||1) * 100);
  const rightPct = Math.round(rightSun / (totalDist||1) * 100);
  const recSide = leftPct <= rightPct ? 'left' : 'right';
  const sunSide = recSide === 'left' ? 'right' : 'left';
  const avoidPct = Math.max(leftPct, rightPct);
  const totalMins = Math.round(elapsed/60);

  return { recSide, sunSide, leftPct, rightPct, avoidPct, totalMins, segResults };
}

function buildRouteSeatingPanel(analysis) {
  if (!analysis) return '';
  const { recSide, avoidPct, totalMins, segResults } = analysis;

  // Mini route strip — each segment coloured by sun exposure
  const stripSegs = segResults.map(seg => {
    if (seg.side==='any' || seg.exposure==='none') return `<div class="rsp-seg rsp-any" style="flex:${Math.round(seg.dist)}"></div>`;
    const sunIsOnRecSide = seg.side === analysis.recSide;
    return `<div class="rsp-seg" style="flex:${Math.round(seg.dist)};background:${sunIsOnRecSide?'#FF880050':'#00E07A30'}"></div>`;
  }).join('');

  const oppSide = recSide === 'left' ? 'right' : 'left';
  const shade = avoidPct > 60 ? 'most of' : avoidPct > 30 ? 'part of' : 'a bit of';
  const timeStr = totalMins > 0 ? `~${totalMins} min ride` : 'this ride';

  let headline, sub, emoji;
  if (avoidPct < 10) {
    emoji = '<i class="fa-solid fa-glasses"></i>';
    headline = `Any Seat Is Fine`;
    sub = `The sun is low or behind the bus — no direct glare expected during this ride.`;
  } else {
    emoji = recSide === 'left' ? '<i class="fa-solid fa-arrow-left"></i>' : '<i class="fa-solid fa-arrow-right"></i>';
    headline = `Sit on the <strong>${recSide === 'left' ? 'Left' : 'Right'} Side</strong> of the Bus`;
    sub = `The sun will shine through the <strong style="color:#FFD000">${oppSide} windows</strong> for ${shade} the ${timeStr}. The ${recSide} side stays shaded.`;
  }

  return `
  <div class="rsp-card">
    <div class="rsp-title"><i class="fa-solid fa-sun"></i> Best Seat for This Journey</div>
    <div class="rsp-banner">
      <div class="rsp-emoji">${emoji}</div>
      <div>
        <div class="rsp-rec">${headline}</div>
        <div class="rsp-sub" style="margin-top:4px;line-height:1.5">${sub}</div>
      </div>
    </div>
    <div style="margin-bottom:6px;font-size:10px;color:var(--muted);text-transform:uppercase;letter-spacing:1px">Sun Exposure Along the Route</div>
    <div class="rsp-strip-wrap">
      <div class="rsp-strip-label">Boarding</div>
      <div class="rsp-strip">${stripSegs}</div>
      <div class="rsp-strip-label">Alighting</div>
    </div>
    <div class="rsp-legend">
      <div class="rsp-leg-item"><div class="rsp-leg-dot" style="background:#00E07A50;border:1px solid #00E07A80"></div>Shaded Stretch</div>
      <div class="rsp-leg-item"><div class="rsp-leg-dot" style="background:#FF880050;border:1px solid #FF888890"></div>Sunny Stretch</div>
    </div>
  </div>`;
}

// First and last bus from the first stop, days with the same times on one line: [['Daily', '05:20 – 23:45']].
// LTA counts public holidays as Sundays, and writes times after midnight as 24xx.
function operatingHours(stop) {
  const time = t => /^\d{4}$/.test(t || '') ? String(t.slice(0, 2) % 24).padStart(2, '0') + ':' + t.slice(2) : '';
  const days = ['WD', 'SAT', 'SUN'].map(d => {
    const first = time(stop?.[d + '_FirstBus']), last = time(stop?.[d + '_LastBus']);
    return !first ? 'No Service' : !last || first === last ? `${first} Only` : `${first} – ${last}`;
  });
  const [wd, sat, sun] = days;
  if (days.every(t => t === 'No Service')) return [];
  if (wd === sat && sat === sun) return [['Daily', wd]];
  if (wd === sat) return [['Mon to Sat', wd], ['Sun and Public Holidays', sun]];
  if (sat === sun) return [['Mon to Fri', wd], ['Sat, Sun and Public Holidays', sat]];
  return [['Mon to Fri', wd], ['Sat', sat], ['Sun and Public Holidays', sun]];
}

// "7:00am – 12:00am" as "07:00 – 00:00", like the times from LTA
const to24Hour = text => text.replace(/(\d+):(\d+)\s*(am|pm)/gi, (_, h, m, half) => String(h % 12 + (/pm/i.test(half) ? 12 : 0)).padStart(2, '0') + ':' + m);

function toggleRouteDetails(btn) {
  const panel = document.getElementById('route-details');
  panel.hidden = !panel.hidden;
  btn.setAttribute('aria-expanded', !panel.hidden);
}

function formatFreq(freq) {
  if (!freq || freq === '-' || freq === '0') return null;
  // Reject zero-range values like "0-0", "00-00"
  if (/^0+[-–]0+$/.test(freq.trim())) return null;
  // Collapse "15-15" or "15–15" to just "15"
  const rangeMatch = freq.trim().match(/^(\d+)[-–](\d+)$/);
  if (rangeMatch) {
    const lo = parseInt(rangeMatch[1]), hi = parseInt(rangeMatch[2]);
    return (lo === hi ? `${lo}` : `${lo}-${hi}`) + ' min';
  }
  return freq + ' min';
}

let _padMapSrc = null, _padMapLen = 0, _padMap = {};
function paddedStopMap(allStops) {
  if (!allStops) return {};
  if (allStops !== _padMapSrc || allStops.length !== _padMapLen) {
    const m = {};
    for (const st of allStops) m[padCode(st.BusStopCode)] = st;
    _padMap = m; _padMapSrc = allStops; _padMapLen = allStops.length;
  }
  return _padMap;
}

const titleCase = t => t.toLowerCase().replace(/(^|\s)\w/g, c => c.toUpperCase());

function renderRoute(rd, allStops) {
  const dir = rd.directions[rd.currentDir];
  const stopMap = paddedStopMap(allStops);


  // Look up service metadata for this direction
  const svcNormKey = normalizeServiceNo(rd.svc.toUpperCase());
  const svcInfo = rd.svcMap
    ? rd.svcMap[svcNormKey + '-' + dir.dir] || null
    : null;

  const category = svcInfo?.Category || null;
  const operator = svcInfo?.Operator || null;
  const loopDesc = loopInfo(svcNormKey)?.place || (rd.directions.length === 1 && svcInfo?.LoopDesc) || null;
  const amPeak   = formatFreq(svcInfo?.AM_Peak_Freq);
  const amOff    = formatFreq(svcInfo?.AM_Offpeak_Freq);
  const pmPeak   = formatFreq(svcInfo?.PM_Peak_Freq);
  const pmOff    = formatFreq(svcInfo?.PM_Offpeak_Freq);

  const opLabel = operator === 'SBST' ? 'SBS Transit' : operator === 'SMRT' ? 'SMRT Buses' : operator === 'TTS' ? 'Tower Transit' : operator === 'GAS' ? 'Go-Ahead' : operator === 'NTU' ? 'NTU (CDG)' : operator === 'NUS' ? 'NUS' : operator || '';
  const catColor = 'var(--white)';
  const catLabel = category === 'CITY_LINK' ? 'CITY DIRECT' : category === 'CAMPUS' ? 'CAMPUS RIDER' : category;
  function opToColor(op, isPrivate) {
    const u = (op||'').toUpperCase();
    if (u === 'TTS') return '#1A6B2A';
    if (u === 'SBST' || u === 'SBS' || u.includes('SBS')) return '#5B2D8E';
    if (u === 'GAS') return '#9A7000';
    if (u === 'SMRT') return '#D7181C';
    if (u.includes('TONG TAR')) return '#1A6B2A';
    return isPrivate ? '#1A2C5B' : '#D7181C';
  }
  const isNtuSvc = !!svcInfo?._isNtu;
  const isNusSvc = !!svcInfo?._isNus;
  const isNusLoop = isNusSvc && svcInfo._isLoop !== false; // R1/R2 are point-to-point, the rest circle
  const opBg = ((isNtuSvc || isNusSvc) && svcInfo.Color) ? svcInfo.Color : opToColor(operator, !!(rd.svcMap?.[svcNormKey + '-1']?._isPrivate || rd.svcMap?.[svcNormKey + '-2']?._isPrivate));

  const freqs = [['Morning Peak', amPeak], ['Daytime', amOff], ['Evening Peak', pmPeak], ['Night', pmOff]].filter(([, f]) => f);
  const addHeadways = (list, note) => (list || []).forEach(h => freqs.push([`${h.from} – ${h.to.replace(/^24/, '00')}${note}`, `${h.every} min`]));
  addHeadways(svcInfo?.Headways, '');
  addHeadways(svcInfo?.HolidayHeadways, ' (Holidays)');
  const hours = operatingHours(dir.stops[0]);
  if (!hours.length && svcInfo?._isScheduled && svcInfo.OperatingHours) hours.push(['', to24Hour(svcInfo.OperatingHours)]);
  // Changing direction keeps the details open
  const oldDetails = document.getElementById('route-details');
  const detailsOpen = !!oldDetails && !oldDetails.hidden && oldDetails.dataset.svc === rd.svc;

  // Compute sun seating recommendation for the whole route
  // NTU campus loops circle forever, so the closing leg (last stop back to the first) is part of the ride
  const routeSunAnalysis = computeRouteSeating((isNtuSvc || isNusLoop) && dir.stops.length > 1 ? [...dir.stops, dir.stops[0]] : dir.stops, stopMap);
  const routeSunPanel = buildRouteSeatingPanel(routeSunAnalysis);

  // Store for addSvcFavFromRoute
  _currentRouteData = { rd, stopMap, isLoop: rd.directions.length === 1, loopDesc };

  let html = `
    <div class="route-sticky-header">
      <div class="route-head">
        <span class="route-plate" style="background:${opBg};color:${(isNusSvc && svcInfo.TextColor) || '#fff'}">${formatSvcNo(rd.svc)}</span>
        <div class="route-head-text">${[catLabel && titleCase(catLabel), opLabel].filter(Boolean).map(t => `<span>${escapeHtml(t)}</span>`).join('')}</div>
        <button class="icon-btn" onclick="shareView()" title="Share a Link to This Service" aria-label="Share a Link to This Service"><i class="fa-solid fa-share-nodes"></i></button>
        <button class="icon-btn" id="svc-fav-btn-${rd.svc}" onclick="addSvcFavFromRoute('${rd.svc}')" title="Save This Service" aria-label="Save This Service" style="color:${(window._favs||{})['svc_'+favSvcId(rd.svc)]?'var(--yellow)':'var(--muted)'}">${(window._favs||{})['svc_'+favSvcId(rd.svc)]?'<i class="fa-solid fa-star"></i>':'<i class="fa-regular fa-star"></i>'}</button>
      </div>
    <div class="dir-toggle${rd.directions.length === 1 ? ' single' : ''}">`;

  const isLoop = rd.directions.length === 1;
  // Dual-loop: LTA DataMall stores both loops as a single Direction 1.
  // Prefer build-time set; fall back to runtime detection (for future-proofing if LTA ever adds Dir2).
  const isDualLoop = (rd.svc in DUAL_LOOP_SVCS) || (rd.directions.length > 1 && rd.directions.every(d => {
    const first = d.stops[0]?.BusStopCode;
    const last = d.stops[d.stops.length - 1]?.BusStopCode;
    return first && last && String(first) === String(last);
  }));
  rd.directions.forEach((d, i) => {
    const dFirst = stopMap[padCode(d.stops[0]?.BusStopCode)]?.Description || d.stops[0]?._pbsStop?.Description || d.stops[0]?.BusStopCode || '?';
    const dLast = stopMap[padCode(d.stops[d.stops.length-1]?.BusStopCode)]?.Description || d.stops[d.stops.length-1]?._pbsStop?.Description || d.stops[d.stops.length-1]?.BusStopCode || '?';
    let label;
    if (isDualLoop) {
      const dualData = DUAL_LOOP_SVCS[rd.svc] || {};
      if (rd.directions.length === 1) {
        // Single direction containing both loops — show both loop descs on one button
        const loops = [dualData.dir1, dualData.dir2].filter(Boolean).join(' / ')
          || loopDesc || '';
        label = '<div class="dir-btn-dest">' + escapeHtml(dFirst) + ' ↻</div>'
          + (loops ? '<div class="dir-btn-loop">via ' + escapeHtml(loops) + '</div>' : '');
      } else {
        // Rare case: LTA splits into two directions — show per-direction label
        const dirLoopDesc = (i === 0 ? dualData.dir1 : dualData.dir2)
          || rd.svcMap?.[normalizeServiceNo(rd.svc.toUpperCase()) + '-' + (i + 1)]?.LoopDesc || '';
        label = '<div class="dir-btn-dest">' + escapeHtml(dFirst) + ' ↻</div>'
          + (dirLoopDesc ? '<div class="dir-btn-loop">via ' + escapeHtml(dirLoopDesc) + '</div>' : '');
      }
    } else if (isNtuSvc) {
      // NTU campus shuttles are all loops: loop arrow instead of →
      label = '<div class="dir-btn-dest">' + escapeHtml(dFirst) + ' ↻ ' + escapeHtml(dLast) + '</div>';
    } else if (isNusSvc) {
      // NUS: loops (A1/A2/D1/D2/K/P) get ↻, point-to-point R1/R2 keep →
      label = '<div class="dir-btn-dest">' + escapeHtml(dFirst) + (isNusLoop ? ' ↻ ' : ' → ') + escapeHtml(dLast) + '</div>';
    } else {
      const loopLine = (isLoop && loopDesc) ? '<div class="dir-btn-loop">via ' + escapeHtml(loopDesc) + '</div>' : '';
      label = isLoop
        ? '<div class="dir-btn-dest">' + escapeHtml(dFirst) + (dFirst === dLast ? ' ↻' : (loopDesc ? ' ↻ ' : ' → ') + escapeHtml(dLast)) + '</div>' + loopLine
        : '<div class="dir-btn-dest">To ' + escapeHtml(dLast) + '</div>';
    }
    // One direction only: the same tab, always active, with nothing to switch to
    html += isLoop ? '<div class="dir-btn active">' + label + '</div>'
      : '<button class="dir-btn' + (i===rd.currentDir?' active':'') + '" onclick="switchDir(' + i + ')">' + label + '</button>';
  });

  html += `</div>`; // close dir-toggle
  html += `<div class="route-tools">
      <button class="secondary-btn" id="journey-details-btn" onclick="toggleJourneyDetails()" aria-expanded="false"><i class="fa-solid fa-sun"></i> Seating</button>
      ${freqs.length || hours.length ? `<button class="secondary-btn" onclick="toggleRouteDetails(this)" aria-expanded="${detailsOpen}" aria-controls="route-details"><i class="fa-regular fa-clock"></i> Details</button>` : ''}
      ${isNtuSvc ? ntuLiveButton(rd.svc) : isNusSvc ? nusLiveButton(rd.svc) : dir.stops.some(s => s._pbsStop) ? '' : publicLiveButton(rd.svc)}
    </div>
    <div class="route-details" id="route-details" data-svc="${escapeHtml(rd.svc)}"${detailsOpen ? '' : ' hidden'}>
      ${hours.length ? `<h3>Operating Hours</h3>
      <p>First and last bus from ${escapeHtml(stopMap[padCode(dir.stops[0]?.BusStopCode)]?.Description || dir.stops[0]?._pbsStop?.Description || 'the first stop')}</p>
      <dl class="route-hours">${hours.map(([when, t]) => `<div>${when ? `<dt>${when}</dt>` : ''}<dd>${escapeHtml(t)}</dd></div>`).join('')}</dl>` : ''}
      ${freqs.length ? `<h3>Frequency</h3><dl class="route-freq">${freqs.map(([when, f]) => `<div><dt>${when}</dt><dd>${f}</dd></div>`).join('')}</dl>` : ''}
    </div>
    ${svcInfo?._isScheduled ? '<p class="empty-note">Times for this service are estimated from its schedule.</p>' : ''}
    <div id="journey-details-here"></div>`;

  html += `</div>`; // close route-sticky-header
  html += `<div class="news-slot" data-news-service="${escapeHtml(rd.svc)}"></div>`;
  html += `<div class="stops-scroll-wrap"><div>`; // start scrollable stops

  dir.stops.forEach((s, i) => {
    const info = stopMap[padCode(s.BusStopCode)];
    const name = info?.Description || s._pbsStop?.Description || s.BusStopCode || '—';
    const road = info?.RoadName || s._pbsStop?.RoadName || '';
    const displayCode = s.BusStopCode || '-';
    // For PBS stops without a bus stop code, use a synthetic key so IDs remain unique/valid
    const stopKey = s.BusStopCode || ('pbs-seq-' + s.StopSequence);
    const dist = s.Distance ? (s.Distance >= 1 ? s.Distance.toFixed(1)+'km' : Math.round(s.Distance*1000)+'m') : '';
    const isLast = i === dir.stops.length - 1;
    const wdFirst = s.WD_FirstBus && s.WD_FirstBus !== '-' ? s.WD_FirstBus : null;
    const wdLast  = s.WD_LastBus  && s.WD_LastBus  !== '-' ? s.WD_LastBus  : null;
    const satFirst= s.SAT_FirstBus && s.SAT_FirstBus !== '-' ? s.SAT_FirstBus : null;
    const satLast = s.SAT_LastBus  && s.SAT_LastBus  !== '-' ? s.SAT_LastBus  : null;
    const sunFirst= s.SUN_FirstBus && s.SUN_FirstBus !== '-' ? s.SUN_FirstBus : null;
    const sunLast = s.SUN_LastBus  && s.SUN_LastBus  !== '-' ? s.SUN_LastBus  : null;
    const fmtTime = t => t ? t.slice(0,2)+':'+t.slice(2) : '—';
    const timingRows = (wdFirst||satFirst||sunFirst) ? `
      <div class="rs-timing-grid">
        <div class="rs-timing-head"></div><div class="rs-timing-head">First</div><div class="rs-timing-head">Last</div>
        <div class="rs-timing-day">Weekday</div><div class="rs-timing-val">${fmtTime(wdFirst)}</div><div class="rs-timing-val">${fmtTime(wdLast)}</div>
        ${satFirst ? `<div class="rs-timing-day">Saturday</div><div class="rs-timing-val">${fmtTime(satFirst)}</div><div class="rs-timing-val">${fmtTime(satLast)}</div>` : ''}
        ${sunFirst ? `<div class="rs-timing-day">Sunday</div><div class="rs-timing-val">${fmtTime(sunFirst)}</div><div class="rs-timing-val">${fmtTime(sunLast)}</div>` : ''}
      </div>` : '';
    const alerts = alertsForStopName(name);
    html += `
      <div class="route-stop-item">
        <div class="route-line"><div class="route-dot">${s.StopSequence}</div>${!isLast ? '<div class="route-connector"></div>' : ''}</div>
        <div style="flex:1;min-width:0">
          <div class="route-stop-card" onclick="toggleRouteStop('rs-${stopKey}-${i}', '${stopKey}', this)">
            <div class="route-stop-info">
              <div class="route-stop-name"><span data-stop-name="${escapeHtml(name)}">${stopLabel(name, true)}</span>${
                /Changi Airport Ter|Seletar Airport/i.test(name) ? ' <i class="fa-solid fa-plane"></i>' : ''}${
                /S'pore Zoo/i.test(name) ? ' <i class="fa-solid fa-paw"></i>' : ''}${
                /Bird Paradise/i.test(name) ? ' <i class="fa-solid fa-dove"></i>' : ''}${
                /Marina Bay Cruise Ctr/i.test(name) ? ' <i class="fa-solid fa-ship"></i>' : ''}</div>
              <div class="route-stop-code">${displayCode}${road ? `<span>${escapeHtml(road)}</span>` : ''}</div>
            </div>
            ${alerts.length ? `<button class="route-warn-btn icon-btn" onclick="event.stopPropagation();openTrainAlertModal()" title="Train Disruption on ${escapeHtml(alerts.map(a => a.Line).join(', '))}" style="color:#FF3333"><i class="fa-solid fa-triangle-exclamation"></i></button>` : ''}
            ${dist ? `<span class="route-dist">${dist}</span>` : ''}
            <i class="rs-chevron fa-solid fa-chevron-down"></i>
          </div>
          <div class="rs-expand" id="rs-${stopKey}-${i}">
            <div class="rs-expand-inner">
              <div class="action-bar">
                ${s.BusStopCode ? actionButton('fa-sign-hanging', 'Stop', `quickLoad('${s.BusStopCode}')`)
                  + actionButton('fa-location-dot', 'Map', `viewStopOnMap('${s.BusStopCode}',${jsArg(name)},${jsArg(road)},${jsArg(rd.svc)})`)
                  + favActionButton('stop_' + s.BusStopCode, 'Save', `addStopFav('${s.BusStopCode}',${jsArg(name)},${jsArg(road)})`) : ''}
                ${canAlightAt(dir.stops, stopMap, i) ? actionButton('fa-regular fa-bell', 'Alight Alert', `startAlightAlert(${i})`) : ''}
                ${timingRows ? actionButton('fa-regular fa-clock', 'First / Last', `toggleRouteTiming('rtp-${stopKey}-${i}', this)`) : ''}
                ${timingRows || s._pbsStop ? actionButton('fa-rotate-right', 'Refresh', `loadArrivalsInRoute('${stopKey}', '${s.StopSequence}')`) : ''}
              </div>
              ${timingRows ? `<div class="rs-timing-panel" id="rtp-${stopKey}-${i}" style="display:none">${timingRows}</div>` : ''}
              <div class="rs-arrivals" id="ra-${stopKey}-${i}">
                <div class="rs-arrivals-placeholder">Loading…</div>
              </div>
            </div>
          </div>
        </div>
      </div>`;
  });

  html += `</div></div>`; // close inner div and stops-scroll-wrap
  // Store for plan trip use
  planStops = dir.stops;
  planStopMap = stopMap;
  planSunAnalysis = routeSunAnalysis;
  planCircular = isNtuSvc || isNusLoop;
  planBoardIdx = -1; planAlightIdx = -1;
  _boardMins = null;

  const tabsHtml = `
    <div id="journey-details-wrap" style="display:none">
      <div id="jp-sun" style="display:none">${routeSunPanel}</div>
      <div id="jp-plan" style="display:block">
        <div class="plan-trip-wrap">
          <div style="display:flex;gap:10px">
            <div class="plan-stop-group" style="flex:1;min-width:0">
              <div class="plan-stop-label"><i class="fa-solid fa-circle-dot" style="color:var(--green)"></i> Board At</div>
              <div class="plan-stop-input-wrap">
                <input class="plan-stop-input" id="plan-board-input" placeholder="Search Stop Name…" oninput="filterPlanStops('board');updatePlanClearBtn('board')" onfocus="openPlanDrop('board')" onblur="closePlanDropDelay('board')" autocomplete="off"/>
                <button class="plan-stop-clear" id="plan-board-clear" onmousedown="event.preventDefault();clearPlanStop('board')"><i class="fa-solid fa-xmark" style="color:#fff"></i></button>
                <div class="plan-stop-dropdown" id="plan-board-drop"></div>
              </div>
            </div>
            <div class="plan-stop-group" style="flex:1;min-width:0">
              <div class="plan-stop-label"><i class="fa-solid fa-circle-dot" style="color:var(--red)"></i> Alight At</div>
              <div class="plan-stop-input-wrap">
                <input class="plan-stop-input" id="plan-alight-input" placeholder="Search Stop Name…" oninput="filterPlanStops('alight');updatePlanClearBtn('alight')" onfocus="openPlanDrop('alight')" onblur="closePlanDropDelay('alight')" autocomplete="off"/>
                <button class="plan-stop-clear" id="plan-alight-clear" onmousedown="event.preventDefault();clearPlanStop('alight')"><i class="fa-solid fa-xmark" style="color:#fff"></i></button>
                <div class="plan-stop-dropdown" id="plan-alight-drop"></div>
              </div>
            </div>
          </div>
          <div id="plan-trip-result"></div>
        </div>
      </div>
    </div>`;

  document.getElementById('results-service').innerHTML = html;
  const detailsSlot = document.getElementById('journey-details-here');
  if (detailsSlot) detailsSlot.outerHTML = tabsHtml;

  // Inject train alerts for any affected stations in this route
  const routeAlertSet = new Map();
  dir.stops.forEach(s => {
    const name = stopMap[s.BusStopCode]?.Description || '';
    alertsForStopName(name).forEach(a => routeAlertSet.set(a.Line, a));
  });
  const routeAlerts = [...routeAlertSet.values()];
  if (routeAlerts.length) {
    const alertHtml = routeAlerts.map(renderInlineAlert).join('');
    const firstCard = document.querySelector('#results-service .route-card-outer');
    if (firstCard) firstCard.insertAdjacentHTML('afterbegin', alertHtml);
  }
  updateTrainAlertBanner();
  fillNewsSlots();

  // Reset board/alight selection when route re-renders
  populatePlanDropdowns();
}

function toggleJourneyDetails() {
  const wrap = document.getElementById('journey-details-wrap');
  const btn  = document.getElementById('journey-details-btn');
  if (!wrap) return;
  const isOpen = wrap.style.display !== 'none';
  wrap.style.display = isOpen ? 'none' : 'block';
  btn?.setAttribute('aria-expanded', !isOpen);
}

function populatePlanDropdowns() {
  // Pre-build option list for both dropdowns
  renderPlanDrop('board', '');
  renderPlanDrop('alight', '');
}

function renderPlanDrop(which, query) {
  const drop = document.getElementById(`plan-${which}-drop`);
  const q = query.toLowerCase().trim();
  const minIdx = (!planCircular && which === 'alight' && planBoardIdx >= 0) ? planBoardIdx + 1 : 0;
  let ordered = planStops.map((s, i) => ({ s, i }));
  if (planCircular) {
    // Loop: any stop except the one on the other field. For alight, list stops in riding order after the board stop, wrapping round the loop.
    const other = which === 'alight' ? planBoardIdx : planAlightIdx;
    ordered = ordered.filter(({ i }) => i !== other);
    if (which === 'alight' && planBoardIdx >= 0) {
      ordered = [...ordered.filter(({ i }) => i > planBoardIdx), ...ordered.filter(({ i }) => i < planBoardIdx)];
    }
  }
  const filtered = ordered.filter(({ s, i }) => {
    if (i < minIdx) return false;
    const info = s.BusStopCode ? planStopMap[padCode(s.BusStopCode)] : null;
    const name = (info?.Description || s._pbsStop?.Description || String(s.BusStopCode ?? '') || '').toLowerCase();
    const road = (info?.RoadName   || s._pbsStop?.RoadName    || '').toLowerCase();
    const code = String(s.BusStopCode ?? '').toLowerCase();
    return !q || name.includes(q) || road.includes(q) || code.includes(q);
  }).slice(0, 200);

  drop.innerHTML = filtered.map(({ s, i }) => {
    const info = s.BusStopCode ? planStopMap[padCode(s.BusStopCode)] : null;
    const name = info?.Description || s._pbsStop?.Description || s.BusStopCode || '—';
    const road = info?.RoadName    || s._pbsStop?.RoadName    || '';
    const code = s.BusStopCode || '-';
    return `<div class="plan-drop-item" data-which="${which}" data-idx="${i}" data-name="${escapeHtml(name)}">
      <span class="plan-drop-seq">${s.StopSequence}</span>
      <div><div class="plan-drop-name">${escapeHtml(name)}</div><div class="plan-drop-code">${code}${road ? ' · ' + escapeHtml(road) : ''}</div></div>
    </div>`;
  }).join('');

  drop.querySelectorAll('.plan-drop-item').forEach(el => {
    el.addEventListener('mousedown', () => {
      selectPlanStop(el.dataset.which, parseInt(el.dataset.idx), el.dataset.name);
    });
  });
}

function filterPlanStops(which) {
  const q = document.getElementById(`plan-${which}-input`).value;
  renderPlanDrop(which, q);
  document.getElementById(`plan-${which}-drop`).classList.add('open');
}

function openPlanDrop(which) {
  renderPlanDrop(which, document.getElementById(`plan-${which}-input`).value);
  document.getElementById(`plan-${which}-drop`).classList.add('open');
}

function closePlanDropDelay(which) {
  setTimeout(() => document.getElementById(`plan-${which}-drop`).classList.remove('open'), 200);
}

function selectPlanStop(which, idx, name) {
  document.getElementById(`plan-${which}-input`).value = name;
  document.getElementById(`plan-${which}-drop`).classList.remove('open');
  if (which === 'board') {
    planBoardIdx = idx;
    // Reset alight if it's now before board (on a loop: only if it's the same stop)
    if (planAlightIdx >= 0 && (planCircular ? planAlightIdx === planBoardIdx : planAlightIdx <= planBoardIdx)) {
      planAlightIdx = -1;
      document.getElementById('plan-alight-input').value = '';
    }
    renderPlanDrop('alight', document.getElementById('plan-alight-input').value);
  } else {
    planAlightIdx = idx;
    if (planCircular) {
      if (planBoardIdx === idx) { planBoardIdx = -1; document.getElementById('plan-board-input').value = ''; }
      renderPlanDrop('board', document.getElementById('plan-board-input').value);
    }
  }
  updatePlanClearBtn('board'); updatePlanClearBtn('alight');
  if (planBoardIdx >= 0 && planAlightIdx >= 0) runPlanTrip();
}

function clearPlanStop(which) {
  const input = document.getElementById('plan-' + which + '-input');
  input.value = '';
  if (which === 'board') { planBoardIdx = -1; }
  else { planAlightIdx = -1; }
  updatePlanClearBtn(which);
  document.getElementById('plan-trip-result').innerHTML = '';
  input.focus();
}

function updatePlanClearBtn(which) {
  const input = document.getElementById('plan-' + which + '-input');
  const btn = document.getElementById('plan-' + which + '-clear');
  if (!btn) return;
  btn.classList.toggle('visible', input.value.length > 0);
  btn.style.color = '#fff';
}

// Stops ridden from board to alight. On a loop with alight before board, the bus runs on past the last stop and wraps to the start.
function planTripStops(boardIdx, alightIdx) {
  if (planCircular && alightIdx < boardIdx) return [...planStops.slice(boardIdx), ...planStops.slice(0, alightIdx + 1)];
  return planStops.slice(boardIdx, alightIdx + 1);
}

function runPlanTrip() {
  if (planBoardIdx < 0 || planAlightIdx < 0) return;
  if (planAlightIdx === planBoardIdx || (!planCircular && planAlightIdx < planBoardIdx)) {
    toast('<i class="fa-solid fa-triangle-exclamation"></i> Alighting stop must be after boarding stop.');
    return;
  }
  const sliced = planTripStops(planBoardIdx, planAlightIdx);
  renderPlanTripResult(tripSeating(sliced), sliced, planBoardIdx, planAlightIdx);
}

// ── BOARDING TIME ──
// The slider under the trip map, to see the seat advice for another time of the day.
const SUN_FROM = 7 * 60, SUN_TO = 19 * 60; // about sunrise to sunset, all year round
let _boardMins = null; // minutes after midnight in Singapore, or null for now
function boardingTime() {
  if (_boardMins === null) return new Date();
  const d = sgNow();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 0, _boardMins - 480));
}

// The seat advice for a trip, and the sun on each part of it in planLastSegResults
function tripSeating(sliced) {
  if (_boardMins !== null) {
    const analysis = computeRouteSeatingSlice(sliced, planStopMap, 0, boardingTime().getTime());
    planLastSegResults = analysis?.segResults || [];
    return analysis;
  }
  const boardElapsed = planSunAnalysis?.segResults?.slice(0, planBoardIdx).reduce((a, s) => a + s.segTime, 0) || 0;
  const analysis = computeRouteSeatingSlice(sliced, planStopMap, boardElapsed);
  planLastSegResults = planCircular ? (analysis?.segResults || []) : (planSunAnalysis?.segResults?.slice(planBoardIdx, planAlightIdx) || []);
  return analysis;
}

// From the slider (minutes after midnight) or its Now button (null). Changes the card in place, so the slider can be dragged
function setBoardingTime(mins) {
  _boardMins = mins;
  const sliced = planTripStops(planBoardIdx, planAlightIdx), analysis = tripSeating(sliced);
  if (!analysis) return;
  document.querySelector('.trip-result-card').classList.toggle('sunny', analysis.avoidPct > 40);
  document.getElementById('trip-advice').innerHTML = tripAdviceHtml(analysis, sliced);
  updateBoardingTime();
  tripMap?._segLines?.forEach(({ line, i }) => line.setStyle({ color: tripSegColor(i) }));
  updateSunDirectionOnTripMap();
}
function updateBoardingTime() {
  const range = document.getElementById('board-time'), now = sgNow();
  const text = _boardMins === null ? 'Now' : clockText(_boardMins);
  if (_boardMins === null) range.value = now.getHours() * 60 + now.getMinutes();
  range.setAttribute('aria-valuetext', text);
  document.getElementById('board-time-text').textContent = text;
  document.getElementById('board-now').hidden = _boardMins === null;
}

const mixHex = (a, b, t) => '#' + [1, 3, 5].map(i => {
  const from = parseInt(a.slice(i, i + 2), 16), to = parseInt(b.slice(i, i + 2), 16);
  return Math.round(from + (to - from) * t).toString(16).padStart(2, '0');
}).join('');
// How strong the sun is on a part of the trip (0 to 1) as a colour: mild #FFD000, moderate #FF8800, strong #FF3333
const sunColor = score => score < 0.5 ? mixHex('#FFD000', '#FF8800', score / 0.5) : mixHex('#FF8800', '#FF3333', (score - 0.5) / 0.5);
const segScore = seg => !seg || seg.exposure === 'none' || seg.side === 'any' ? 0 : seg.score || 0;
// Of a line on the trip map: halfway between this part and the next
function tripSegColor(i) {
  const segs = planLastSegResults;
  const score = (segScore(segs[i]) + segScore(segs[Math.min(i + 1, segs.length - 1)])) / 2;
  return score > 0 ? sunColor(score) : document.body.classList.contains('light') ? '#4A6090' : '#8899BB';
}

// Which side to sit on, and the strip with the sun along the way
function tripAdviceHtml({ recSide, sunSide, avoidPct, totalMins }, sliced) {
  const noSun = avoidPct < 10, boardingSun = getSunAtTime(boardingTime()).alt >= 3;
  const emoji = noSun ? '<i class="fa-solid fa-glasses"></i>' : recSide === 'left' ? '<i class="fa-solid fa-arrow-left"></i>' : '<i class="fa-solid fa-arrow-right"></i>';
  const intensity = avoidPct > 60 ? 'strongly' : avoidPct > 30 ? 'moderately' : 'slightly';
  const isSunny = avoidPct > 40;
  const stripHtml = planLastSegResults.map(seg => !seg || seg.exposure === 'none' || seg.side === 'any'
    ? `<div class="trip-seg" style="flex:${Math.round(seg?.dist||1)};background:#FFFFFF10"></div>`
    : `<div class="trip-seg" style="flex:${Math.round(seg.dist)};background:${sunColor(seg.score || 0)}80"></div>`).join('');
  return `
      <div class="trip-rec-row">
        <div class="trip-rec-emoji">${emoji}</div>
        <div>
          <div class="trip-rec-side${isSunny?' sunny':''}">${noSun ? 'Any Seat Is Fine' : `Sit on the <strong>${recSide.toUpperCase()} Side</strong>`}</div>
          <div class="trip-rec-detail">
            ${noSun ? (boardingSun ? 'Hardly any sun on either side' : 'No direct sun expected') + ' — sit anywhere you like.' : `Sun hits the ${sunSide} windows ${intensity}`}<br>
            ~${totalMins} min · ${sliced.length - 1} Stops
          </div>
        </div>
      </div>
      <div class="trip-seg-strip">${stripHtml}</div>`;
}

function renderPlanTripResult(analysis, sliced, boardIdx, alightIdx) {
  const container = document.getElementById('plan-trip-result');
  if (!analysis) { container.innerHTML = '<div class="rs-arrivals-placeholder">Not enough location data for this segment.</div>'; return; }
  const isSunny = analysis.avoidPct > 40;

  const boardStop = planStops[boardIdx];
  const alightStop = planStops[alightIdx];
  const boardName = planStopMap[boardStop.BusStopCode]?.Description || boardStop._pbsStop?.Description || boardStop.Description || boardStop.BusStopCode;
  const alightName = planStopMap[alightStop.BusStopCode]?.Description || alightStop._pbsStop?.Description || alightStop.Description || alightStop.BusStopCode;

  container.innerHTML = `
    <div class="trip-result-card${isSunny?' sunny':''}">
      <div class="trip-result-map-wrap" style="position:relative"><div id="trip-map"></div>
        <div class="map-legend-inline" id="map-legend-box">
          <div onclick="toggleMapLegend()" style="font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;font-size:9px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span>Sun Intensity</span><span id="map-legend-chevron" style="font-size:10px;transition:transform .2s">▾</span>
          </div>
          <div id="map-legend-items" style="margin-top:3px">
            <div style="display:flex;align-items:center;gap:6px">
              <div style="width:80px;height:4px;border-radius:2px;flex-shrink:0;background:linear-gradient(to right,#4A6090,#FFD000,#FF8800,#FF3333)"></div>
            </div>
            <div style="display:flex;justify-content:space-between;width:80px;margin-top:2px">
              <span class="map-legend-item-label">No Sun</span>
              <span class="map-legend-item-label">Strong</span>
            </div>
          </div>
        </div>
      </div>
      <div class="board-time">
        <div class="board-time-head"><label for="board-time">Boarding Time</label><b id="board-time-text"></b>
          <button id="board-now" onclick="setBoardingTime(null)">Now</button></div>
        <input type="range" id="board-time" min="${SUN_FROM}" max="${SUN_TO}" step="15" oninput="setBoardingTime(+this.value)">
        <div class="board-time-ends"><span>${clockText(SUN_FROM)}</span><span>${clockText(SUN_TO)}</span></div>
      </div>
      <div id="trip-advice" aria-live="polite">${tripAdviceHtml(analysis, sliced)}</div>
      <div class="trip-stops-row">
        <span><i class="fa-solid fa-circle-dot" style="color:var(--green)"></i> ${escapeHtml(boardName)}</span>
        <span><i class="fa-solid fa-circle-dot" style="color:var(--red)"></i> ${escapeHtml(alightName)}</span>
      </div>
    </div>`;

  updateBoardingTime();

  // Init trip map
  setTimeout(() => initTripMap(sliced), 50);
}

// Coloured by planLastSegResults
function initTripMap(sliced) {
  if (tripMap) { tripMap.remove(); tripMap = null; }
  function stopLatLng(s) {
    const info = s.BusStopCode ? planStopMap[s.BusStopCode] : null;
    if (info?.Latitude) return [parseFloat(info.Latitude), parseFloat(info.Longitude)];
    const pb = s._pbsStop;
    if (pb?.Latitude) return [parseFloat(pb.Latitude), parseFloat(pb.Longitude)];
    if (s.Latitude) return [parseFloat(s.Latitude), parseFloat(s.Longitude)];
    return null;
  }
  const stopCoords = sliced.map(stopLatLng);
  const validCoords = stopCoords.filter(Boolean);
  if (validCoords.length < 2) return;

  tripMap = L.map('trip-map', { zoomControl: false, attributionControl: false });
  addMapCredits(tripMap, ONEMAP_CREDIT, ROADS_CREDIT);
  L.tileLayer(document.body.classList.contains('light') ? 'https://www.onemap.gov.sg/maps/tiles/Default/{z}/{x}/{y}.png' : 'https://www.onemap.gov.sg/maps/tiles/Night/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(tripMap);

  // Draw stop markers immediately
  sliced.forEach((s, i) => {
    const coords = stopLatLng(s);
    if (!coords) return;
    const isBoard = i === 0, isAlight = i === sliced.length - 1;
    const color = isBoard ? '#00E07A' : isAlight ? '#FF3333' : '#FFFEF580';
    L.circleMarker(coords, {
      radius: isBoard || isAlight ? 9 : 4,
      fillColor: color, color: '#000', weight: 1.5, fillOpacity: 1, zIndexOffset: 100
    }).addTo(tripMap);
  });

  tripMap.fitBounds(validCoords, { padding: [48, 48] });
  tripMap.whenReady(() => {
    setTimeout(() => updateSunDirectionOnTripMap(), 300);
  });

  // Fetch road-snapped geometry from OSRM in chunks of 25 waypoints
  const map = tripMap;
  map._segLines = []; // recoloured when the boarding time changes
  const addLine = (i, coords, style) => map._segLines.push({ i, line: L.polyline(coords, { color: tripSegColor(i), weight: 5, ...style }).addTo(map) });
  (async () => {
    const pairs = stopCoords.map((c, i) => ({ c, i })).filter(x => x.c);
    const CHUNK = 25;
    for (let start = 0; start < pairs.length - 1; start += CHUNK - 1) {
      const chunk = pairs.slice(start, start + CHUNK);
      if (chunk.length < 2) break;
      const coordStr = chunk.map(p => `${p.c[1]},${p.c[0]}`).join(';');
      const url = `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=false&geometries=geojson&annotations=false&steps=true`;
      try {
        const res = await fetch(url);
        const data = await res.json();
        if (tripMap !== map) return; // another trip was opened meanwhile
        if (data.code !== 'Ok' || !data.routes?.[0]?.legs) throw new Error('no route');
        data.routes[0].legs.forEach((leg, j) => {
          const legCoords = leg.steps.flatMap(step =>
            step.geometry.coordinates.map(([lng, lat]) => [lat, lng])
          );
          if (legCoords.length >= 2) {
            addLine(chunk[j].i, legCoords, { opacity: 0.9 });
          } else {
            addLine(chunk[j].i, [chunk[j].c, chunk[j + 1].c], { opacity: 0.7, dashArray: '6 4' });
          }
        });
      } catch {
        if (tripMap !== map) return;
        chunk.slice(0, -1).forEach((a, j) => addLine(a.i, [a.c, chunk[j + 1].c], { opacity: 0.7, dashArray: '6 4' }));
      }
    }
  })();
}

function toggleMapLegend() {
  const items = document.getElementById('map-legend-items');
  const chevron = document.getElementById('map-legend-chevron');
  if (!items) return;
  const collapsed = items.style.display === 'none';
  items.style.display = collapsed ? 'block' : 'none';
  chevron.style.transform = collapsed ? '' : 'rotate(-90deg)';
}

// Draws a live sun position indicator on the trip map — a circular marker
// at the edge of the map bounds showing where the sun currently is, with a
// dashed ray pointing toward the route centre. Updates in real time as the
// sun moves (called on a 60-second interval while the map is open), and follows the boarding time that is chosen.
function updateSunDirectionOnTripMap() {
  if (!tripMap) return;
  if (tripMap._sunMarker) { tripMap.removeLayer(tripMap._sunMarker); delete tripMap._sunMarker; }
  if (tripMap._sunRay) { tripMap.removeLayer(tripMap._sunRay); delete tripMap._sunRay; }

  const sun = getSunAtTime(boardingTime());
  if (sun.alt < 3) return;

  // Sun azimuth: direction sun is coming FROM (opposite of where it shines TO)
  const az = sun.az; // degrees clockwise from north

  const bounds = tripMap.getBounds();
  const north = bounds.getNorth(), south = bounds.getSouth();
  const east = bounds.getEast(), west = bounds.getWest();
  const centerLat = (north + south) / 2;
  const centerLng = (east + west) / 2;
  const latSpan = (north - south) * 0.4;
  const lngSpan = (east - west) * 0.4;

  // Place sun at map edge in the direction it's coming FROM
  const fromRad = (az) * Math.PI / 180;
  const fromLat = centerLat + Math.cos(fromRad) * latSpan;
  const fromLng = centerLng + Math.sin(fromRad) * lngSpan;

  const sunSvg = `<svg width="32" height="32" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" class="trip-sun-icon" style="filter:drop-shadow(0 0 6px rgba(255,210,0,1))">
    <circle cx="18" cy="18" r="7" fill="#FFD000"/>
    <line x1="18" y1="2" x2="18" y2="8" stroke="#FFD000" stroke-width="2.2" stroke-linecap="round"/>
    <line x1="18" y1="28" x2="18" y2="34" stroke="#FFD000" stroke-width="2.2" stroke-linecap="round"/>
    <line x1="2" y1="18" x2="8" y2="18" stroke="#FFD000" stroke-width="2.2" stroke-linecap="round"/>
    <line x1="28" y1="18" x2="34" y2="18" stroke="#FFD000" stroke-width="2.2" stroke-linecap="round"/>
    <line x1="5.5" y1="5.5" x2="9.8" y2="9.8" stroke="#FFD000" stroke-width="2.2" stroke-linecap="round"/>
    <line x1="26.2" y1="26.2" x2="30.5" y2="30.5" stroke="#FFD000" stroke-width="2.2" stroke-linecap="round"/>
    <line x1="30.5" y1="5.5" x2="26.2" y2="9.8" stroke="#FFD000" stroke-width="2.2" stroke-linecap="round"/>
    <line x1="9.8" y1="26.2" x2="5.5" y2="30.5" stroke="#FFD000" stroke-width="2.2" stroke-linecap="round"/>
  </svg>`;

  const sunIcon = L.divIcon({ html: sunSvg, className: '', iconAnchor: [16, 16] });
  const marker = L.marker([fromLat, fromLng], { icon: sunIcon, interactive: false, zIndexOffset: 500 });
  marker.addTo(tripMap);
  tripMap._sunMarker = marker;

  // Draw dashed ray from sun toward center of route
  const ray = L.polyline([[fromLat, fromLng], [centerLat, centerLng]], {
    color: '#FFD000', weight: 1.5, opacity: 0.4, dashArray: '6 7'
  });
  ray.addTo(tripMap);
  tripMap._sunRay = ray;
}

function computeRouteSeatingSlice(stops, stopMap, startElapsed, from = Date.now()) {
  const segments = [];
  let elapsed = startElapsed;
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stopMap[String(stops[i].BusStopCode).padStart(5,'0')]   || stops[i]._pbsStop;
    const b = stopMap[String(stops[i+1].BusStopCode).padStart(5,'0')] || stops[i+1]._pbsStop;
    if (!a?.Latitude || !b?.Latitude) continue;
    const lat1=parseFloat(a.Latitude), lng1=parseFloat(a.Longitude);
    const lat2=parseFloat(b.Latitude), lng2=parseFloat(b.Longitude);
    const dist = distMetres(lat1,lng1,lat2,lng2);
    const bear = bearingBetween(lat1,lng1,lat2,lng2);
    const segTime = dist / AVG_SPEED_MPS;
    const t = new Date(from + (elapsed + segTime/2)*1000);
    const sun = getSunAtTime(t);
    segments.push({ bear, dist, sun, segTime });
    elapsed += segTime;
  }
  if (!segments.length) return null;
  let leftSun=0, rightSun=0, totalDist=0;
  const segResults = segments.map(seg => {
    if (seg.sun.alt < 3) return { ...seg, side:'any', score:0, exposure:'none' };
    const rel = (seg.sun.az - seg.bear + 360) % 360;
    const sunOnRight = rel < 180;
    const score = Math.abs(Math.sin(rel*Math.PI/180)) * Math.sin(Math.abs(seg.sun.alt)*Math.PI/180);
    if (sunOnRight) rightSun += score * seg.dist;
    else leftSun += score * seg.dist;
    totalDist += seg.dist;
    return { ...seg, side: sunOnRight?'right':'left', score, exposure: score>.65?'high':score>.3?'medium':'low' };
  });
  const totalMins = Math.round(segments.reduce((a,s)=>a+s.segTime,0)/60);
  const leftPct = Math.round(leftSun/(totalDist||1)*100);
  const rightPct = Math.round(rightSun/(totalDist||1)*100);
  const recSide = leftPct <= rightPct ? 'left' : 'right';
  const sunSide = recSide === 'left' ? 'right' : 'left';
  const avoidPct = Math.max(leftPct, rightPct);
  return { recSide, sunSide, avoidPct, totalMins, segResults };
}

function switchDir(i) {
  if (!routeData) return Promise.resolve();
  routeData.currentDir = i;
  return fetchAllStops()
    .then(stops => renderRoute(routeData, stops))
    .catch(() => renderRoute(routeData, ALL_STOPS || null));
}
