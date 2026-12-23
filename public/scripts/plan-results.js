// plan-results.js: Journey planner results.
function getBusLegInfo(svc) {
  let badgeColor = '#D7181C';
  if (ALL_SERVICES) {
    const info = ALL_SERVICES[normalizeServiceNo(svc.toUpperCase()) + '-1'] || null;
    if (info?.Operator) {
      const op = info.Operator.toUpperCase();
      if (op === 'TTS') badgeColor = '#1A6B2A';
      else if (op === 'SBST' || op.includes('SBS')) badgeColor = '#5B2D8E';
      else if (op === 'GAS') badgeColor = '#9A7000';
    }
  }
  return { badgeColor };
}

function formatMins(m) {
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), rem = m % 60;
  if (rem === 0) return h === 1 ? '1 hour' : h + ' hours';
  return h + ' hr ' + rem + ' min';
}

async function renderPlanResults(itineraries) {
  const resultsEl = document.getElementById('plan-results');
  const fromName = document.getElementById('planFromInput').value.trim();
  const toName = document.getElementById('planToInput').value.trim();
  const planFavKey = 'plan_' + (planFromCode||'') + '_' + (planToCode||'');
  const isSaved = !!(window._favs && window._favs[planFavKey]);
  let html = `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;gap:8px">
    <div style="font-size:11px;font-weight:700;letter-spacing:1px;color:var(--muted);text-transform:uppercase;flex-shrink:0">${itineraries.length} route${itineraries.length>1?'s':''} found</div>
    <button onclick="addPlanFav()" id="plan-fav-btn" style="background:none;border:1.5px solid var(--card-border);border-radius:20px;padding:4px 12px;font-size:12px;cursor:pointer;color:${isSaved?'var(--yellow)':'var(--muted)'};font-family:'LTAIdentity',sans-serif;font-weight:700;letter-spacing:.5px;transition:all .2s;white-space:nowrap;flex-shrink:0">
      ${isSaved ? '<i class="fa-solid fa-star"></i> Saved' : '<i class="fa-regular fa-star"></i> Save route'}
    </button>
  </div>`;
  itineraries.forEach((itin, idx) => {
    const totalMins = Math.round(itin.duration / 60);
    const walkMins = Math.round(itin.walkTime / 60);
    const transitLegs = itin.legs.filter(l => l.mode === 'BUS' || l.mode === 'SUBWAY' || l.mode === 'TRAM');
    const transfers = Math.max(0, transitLegs.length - 1);
    let legHtml = '';
    let busLegIdx = 0;
    itin.legs.forEach(leg => {
      if (leg.mode === 'WALK') {
        const wm = Math.round(leg.duration / 60);
        if (wm > 0) legHtml += `<div class="plan-leg plan-leg-walk" style="display:flex;align-items:center;gap:8px"><i class="fa-solid fa-person-walking"></i> <span class="plan-walk-pill">Walk</span> <span class="plan-leg-meta">${formatMins(wm)}</span></div>`;
      } else if (leg.mode === 'BUS') {
        const svc = leg.routeShortName || leg.route || '?';
        const legMins = Math.round(leg.duration / 60);
        const sunHtml = getPlanSunPill(leg);
        const { badgeColor } = getBusLegInfo(svc);
        const arrivalId = `plan-arrival-${idx}-${busLegIdx}`;
        busLegIdx++;
        legHtml += `
          <div class="plan-leg plan-leg-bus">
            <div style="display:flex;align-items:center;gap:8px">
              <i class="fa-solid fa-bus"></i> <div class="plan-bus-badge" style="background:${badgeColor}">${escapeHtml(formatSvcNo(svc))}</div>
              <div class="plan-leg-meta">${formatMins(legMins)}</div>
              <div style="flex:1"></div>
              ${sunHtml}
            </div>
            <div class="plan-leg-stops" style="padding-left:24px"><span class="plan-stop-link" data-stop-name="${escapeHtml(leg.from?.name)}">${escapeHtml(leg.from?.name)}</span> → <span class="plan-stop-link" data-stop-name="${escapeHtml(leg.to?.name)}">${escapeHtml(leg.to?.name)}</span></div>
            <div id="${arrivalId}" style="padding-left:24px;margin-top:5px;font-size:12px;color:var(--muted)"><i class="fa-solid fa-spinner fa-spin"></i> Fetching arrival…</div>
          </div>`;
      } else if (leg.mode === 'SUBWAY' || leg.mode === 'TRAM') {
        const code = leg.routeShortName || leg.route || '?';
        const legMins = Math.round(leg.duration / 60);
        const { name: lineName, color: lineColor, abbr } = mrtLineName(code);
        const fromCode = leg.from?.stopCode;
        const toCode = leg.to?.stopCode;
        const stationPill = (c) => {
          if (!c) return '';
          const upper = c.toUpperCase();
          const isMrt = /^(NS|EW|CG|NE|CC|CE|DT|TE|BP|SE|SW|PE|PW)\d/.test(upper) || /^(STC|PTC)$/.test(upper);
          if (!isMrt) return '';
          return `<span class="mrt-line-pill" style="background:${lineColor}">${c}</span>`;
        };
        legHtml += `<div class="plan-leg plan-leg-mrt">
          <div style="display:flex;align-items:center;gap:8px">
            <i class="fa-solid fa-train-subway"></i> <div class="plan-bus-badge" style="background:${lineColor}">${lineName}</div>
            <span class="plan-leg-meta">${formatMins(legMins)}</span>
          </div>
          <div class="plan-leg-stops" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-left:24px">
            <span>${escapeHtml(leg.from?.name)}</span>${stationPill(fromCode)}
            <span>→</span>
            <span>${escapeHtml(leg.to?.name)}</span>${stationPill(toCode)}
          </div>
          ${(() => {
            const legAffected = new Map();
            [fromCode, toCode].forEach(c => {
              if (!c) return;
              TRAIN_ALERTS.forEach(a => {
                if (!a.Stations) return;
                const affected = a.Stations.split(',').map(s => s.trim().toUpperCase());
                if (affected.includes(c.toUpperCase())) legAffected.set(a.Line, a);
              });
            });
            return [...legAffected.values()].map(renderInlineAlert).join('');
          })()}
        </div>`;
      }
    });
    // Build route summary pills
    const summaryParts = [];
    itin.legs.forEach(leg => {
      if (leg.mode === 'WALK') {
        const wm = Math.round(leg.duration / 60);
        if (wm > 0) summaryParts.push(`<span class="plan-summary-walk"><i class="fa-solid fa-person-walking"></i></span>`);
      } else if (leg.mode === 'BUS') {
        const svc = leg.routeShortName || leg.route || '?';
        const { badgeColor } = getBusLegInfo(svc);
        summaryParts.push(`<span class="plan-summary-bus" style="background:${badgeColor}">${escapeHtml(svc)}</span>`);
      } else if (leg.mode === 'SUBWAY' || leg.mode === 'TRAM') {
        const code = leg.routeShortName || leg.route || '?';
        const { color: lineColor, abbr } = mrtLineName(code);
        summaryParts.push(`<span class="plan-summary-mrt" style="background:${lineColor}">${abbr || code}</span>`);
      }
    });
    const summaryHtml = summaryParts.join('<span class="plan-summary-arrow">›</span>');

    // Check if any MRT leg uses affected stations
    const itinAlerts = new Map();
    itin.legs.forEach(leg => {
      if (leg.mode !== 'SUBWAY' && leg.mode !== 'TRAM') return;
      [leg.from?.stopCode, leg.to?.stopCode].forEach(code => {
        if (!code) return;
        TRAIN_ALERTS.forEach(a => {
          if (!a.Stations) return;
          const affected = a.Stations.split(',').map(s => s.trim().toUpperCase());
          if (affected.includes(code.toUpperCase())) itinAlerts.set(a.Line, a);
        });
      });
    });
    const itinWarnHtml = itinAlerts.size
      ? `<button onclick="event.stopPropagation();openTrainAlertModal()" title="Train disruption: ${[...itinAlerts.keys()].join(', ')}" style="background:none;border:none;cursor:pointer;font-size:18px;padding:0;line-height:1;flex-shrink:0"><i class="fa-solid fa-triangle-exclamation"></i></button>`
      : '';

    html += `
      <div class="plan-card" onclick="togglePlanCard(${idx})">
        <div class="plan-card-header">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;flex:1">
              <div class="plan-total-time">${formatMins(totalMins)}</div>
              <div class="plan-route-summary" style="margin-top:0">${summaryHtml}</div>
            </div>
            ${itinWarnHtml}
            <div style="font-size:18px;color:#999;transition:transform .2s" id="plan-chevron-${idx}">›</div>
        </div>
        <div class="plan-card-legs" id="plan-legs-${idx}" style="display:none">${legHtml}</div>
      </div>`;
  });
  resultsEl.innerHTML = html;
  togglePlanCard(0);

  // Fetch live arrivals for all bus legs in parallel
  const fetches = [];
  itineraries.forEach((itin, idx) => {
    let busLegIdx = 0;
    itin.legs.forEach(leg => {
      if (leg.mode !== 'BUS') return;
      const svc = leg.routeShortName || leg.route || '?';
      const boardCode = leg.from?.stopCode || '';
      const arrivalId = `plan-arrival-${idx}-${busLegIdx}`;
      busLegIdx++;
      if (!boardCode) {
        const el = document.getElementById(arrivalId);
        if (el) el.textContent = '';
        return;
      }
      fetches.push(
        fetchLTA(boardCode).then(data => {
          const el = document.getElementById(arrivalId);
          if (!el) return;
          const match = data.Services?.find(s => s.ServiceNo === svc);
          if (!match || !match.NextBus?.EstimatedArrival) {
            el.innerHTML = '<span style="font-size:11px;color:var(--muted)"><i class="fa-solid fa-triangle-exclamation"></i> No data</span>';
            return;
          }
          const nb1 = match.NextBus, nb2 = match.NextBus2, nb3 = match.NextBus3;
          const loadColor = { SEA: 'var(--green)', SDA: '#FF8C00', LSD: '#FF3333' };
          function timing(nb) {
            if (!nb?.EstimatedArrival) return '';
            const m = minsFrom(nb.EstimatedArrival);
            const label = m <= 0 ? 'ARR' : `${m}`;
            const unit = m <= 0 ? '' : 'min';
            const col = loadColor[nb.Load] || 'var(--muted)';
            return `<div style="display:flex;align-items:center;gap:4px;min-width:40px">
              <div style="font-family:'LTAIdentity',sans-serif;font-weight:700;font-size:13px;line-height:1;color:var(--muted)">${label}<span style="font-size:10px;font-weight:500;margin-left:1px">${unit}</span></div>
              ${busTypeIcon(nb.Type, true, col)}
            </div>`;
          }
          el.innerHTML = `<div style="display:flex;align-items:center;gap:10px;padding:2px 0 0">
            ${timing(nb1)}${timing(nb2)}${timing(nb3)}
          </div>`;
        }).catch(() => {
          const el = document.getElementById(arrivalId);
          if (el) el.textContent = '';
        })
      );
    });
  });
  await Promise.allSettled(fetches);
}

function togglePlanCard(idx) {
  const legs = document.getElementById('plan-legs-' + idx);
  const chevron = document.getElementById('plan-chevron-' + idx);
  if (!legs) return;
  const open = legs.style.display === 'none';
  legs.style.display = open ? 'block' : 'none';
  if (chevron) chevron.style.transform = open ? 'rotate(90deg)' : '';
}

function getPlanSunPill(leg) {
  const fromLat = leg.from?.lat, fromLng = leg.from?.lon;
  const toLat = leg.to?.lat, toLng = leg.to?.lon;
  if (!fromLat || !toLat) return '';
  const bear = bearingBetween(fromLat, fromLng, toLat, toLng);
  const sun = getSunAtTime(new Date());
  if (sun.alt < 3) return `<div class="plan-sun-pill" style="background:#1E3560;color:var(--muted)"><i class="fa-solid fa-glasses"></i> Any seat</div>`;
  const rel = (sun.az - bear + 360) % 360;
  const perp = Math.abs(Math.sin(rel*Math.PI/180));
  const altF = Math.sin(Math.abs(sun.alt)*Math.PI/180);
  const score = perp * altF;
  if (score < 0.1) return `<div class="plan-sun-pill" style="background:#1E3560;color:var(--muted)"><i class="fa-solid fa-glasses"></i> Any seat</div>`;
  const recSide = rel < 180 ? 'left' : 'right';
  return `<div class="plan-sun-pill"><i class="fa-solid fa-sun"></i> Sit ${recSide}</div>`;
}
