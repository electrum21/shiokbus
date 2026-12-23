(function () {
  const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
  const CITY = [103.8520, 1.2903];
  const SG = { w: 103.59, e: 104.10, s: 1.15, n: 1.48 };
  const BUS_MIN_ZOOM = 16;
  const STOP_ICON_ZOOM = 14.5;
  const MAX_POLL_STOPS = 25;
  const MAX_SPEED_MPS = 22, MATCH_SLACK_M = 250, TYPICAL_SPEED_MPS = 6;
  const POLL_MS = 20000;
  const POLL_MIN_GAP_MS = 10000;
  const BUS_TTL_MS = 50000;
  const FRAME_MS = 40;
  const BUS_PX = 42;
  const CAMPUS = [
    { flag: '_isNtu', lat: 1.3483, lng: 103.6831, routeKey: 'NtuRoute', fetch: r => fetchNtuBuses(r), op: 'NTU', paths: './assets/ntu-paths.json', nameKey: 'NtuStopName' },
    { flag: '_isNus', lat: 1.2966, lng: 103.7764, routeKey: 'NusRoute', fetch: r => fetchNusBuses(r), op: 'NUS', paths: './assets/nus-paths.json', nameKey: 'NusStopName' },
  ];
  const OP_COLORS = { 'op-sbs': '#5B2D8E', 'op-smrt': '#D7181C', 'op-tts': '#1A6B2A', 'op-gas': '#9A7000', 'op-private': '#1A2C5B', 'op-ntu': '#B5121B', 'op-nus': '#003D7C' };
  const OP_NAMES = { SBST: 'SBS Transit', SMRT: 'SMRT Buses', TTS: 'Tower Transit Singapore', GAS: 'Go-Ahead Singapore', NTU: 'NTU (ComfortDelGro)', NUS: 'NUS' };
  const LOAD_LABELS = { SEA: 'Seats available', SDA: 'Standing available', LSD: 'Crowded' };
  const LOAD_COLORS = { SEA: 'var(--green)', SDA: '#FF8C00', LSD: '#FF3333' };
  const TYPE_LABELS = { SD: 'Single deck', DD: 'Double deck', BD: 'Bendy' };
  const PALETTES = {
    light: { bg: '#FFF6E9', land: '#FFEFD9', water: '#A9DEF9', park: '#C9F0C1', road: '#FFFFFF', casing: '#F1D6C2', rail: '#D9C7E8', b0: '#FFD9E1', b1: '#E4C1F9', text: '#6B5B7B', halo: '#FFF6E9', glass: '#CFEFFF', roof: '#FFFFFF', wheel: '#4A4458', dot: '#FF8FAB', dotStroke: '#FFFFFF' },
    dark: { bg: '#1B1F3B', land: '#20254A', water: '#27407A', park: '#1F4A45', road: '#343C6E', casing: '#161A33', rail: '#4B3F78', b0: '#463C74', b1: '#7A5FB5', text: '#CFC8EE', halo: '#1B1F3B', glass: '#9FD8FF', roof: '#F2EEFF', wheel: '#0E1022', dot: '#FF8FAB', dotStroke: '#1B1F3B' },
  };

  const M = {
    map: null, lib: null, initing: null, open: false, ready: false, userMoved: false,
    stops: [], stopsLen: -1, stopsSrc: null,
    buses: new Map(), seq: 0, sel: null,
    pollTimer: null, lastPoll: 0, polling: false, moveTimer: null, raf: 0, lastFrame: 0, dirty: true,
    lastUpdate: 0, hudTimer: null, userMarker: null, baseOk: true,
    resultsHome: null,
    svcRoutes: new Map(), svcPending: new Set(), svcFail: new Map(),
    routeLines: new Map(), linePending: new Set(), lineFail: new Map(),
  };

  const $ = id => document.getElementById(id);
  const isLight = () => document.body.classList.contains('light');
  const pal = () => PALETTES[isLight() ? 'light' : 'dark'];
  const inSG = (lat, lng) => lat > SG.s && lat < SG.n && lng > SG.w && lng < SG.e;
  const esc = s => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
  const toRad = d => d * Math.PI / 180;

  // Flat-earth approximation of distMetres(): cheaper, and exact enough at city scale for per-frame use.
  function metres(lat1, lng1, lat2, lng2) {
    const x = toRad(lng2 - lng1) * Math.cos(toRad((lat1 + lat2) / 2)), y = toRad(lat2 - lat1);
    return Math.sqrt(x * x + y * y) * 6371000;
  }
  function bearing(lat1, lng1, lat2, lng2) {
    const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
    const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  function lerpAngle(a, b, t) {
    const d = ((b - a + 540) % 360) - 180;
    return (a + d * t + 360) % 360;
  }

  const ROAD_CLASSES = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'busway', 'bus_guideway']);
  const RK = 5e4, CELL = 0.001, SNAP_M = 40;

  function buildRoads() {
    const map = M.map;
    if (!map || !M.ready || !M.roadSource || map.getZoom() < 13) return;
    let feats;
    try { feats = map.querySourceFeatures(M.roadSource, { sourceLayer: 'transportation' }); } catch (e) { return; }
    const nodes = new Map(), cells = new Map();
    const node = (lng, lat) => {
      const k = Math.round(lng * RK) + ':' + Math.round(lat * RK);
      let n = nodes.get(k);
      if (!n) { n = { lng, lat, adj: [] }; nodes.set(k, n); }
      return n;
    };
    const link = (a, b, d) => {
      if (a === b || a.adj.some(e => e.n === b)) return false;
      a.adj.push({ n: b, d }); b.adj.push({ n: a, d });
      return true;
    };
    const addLine = line => {
      let prev = null;
      for (const c of line) {
        const n = node(c[0], c[1]);
        if (prev && prev !== n && link(prev, n, metres(prev.lat, prev.lng, n.lat, n.lng))) {
          const x0 = Math.floor(Math.min(prev.lng, n.lng) / CELL), x1 = Math.floor(Math.max(prev.lng, n.lng) / CELL);
          const y0 = Math.floor(Math.min(prev.lat, n.lat) / CELL), y1 = Math.floor(Math.max(prev.lat, n.lat) / CELL);
          for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
            const k = x + ':' + y;
            let list = cells.get(k);
            if (!list) cells.set(k, list = []);
            list.push([prev, n]);
          }
        }
        prev = n;
      }
    };
    for (const f of feats) {
      if (!ROAD_CLASSES.has(f.properties?.class)) continue;
      const g = f.geometry;
      if (g.type === 'LineString') addLine(g.coordinates);
      else if (g.type === 'MultiLineString') g.coordinates.forEach(addLine);
    }
    M.roads = { nodes, cells };
    for (const n of nodes.values()) {
      if (n.adj.length !== 1) continue;
      const s = roadSnap(n.lat, n.lng, 3, n);
      if (s) { link(n, s.a, s.da); link(n, s.b, s.db); }
    }
  }

  function roadSnap(lat, lng, maxM, skip, accept) {
    const roads = M.roads;
    if (!roads) return null;
    const kx = 111320 * Math.cos(toRad(lat)), ky = 110540;
    const cx = Math.floor(lng / CELL), cy = Math.floor(lat / CELL);
    let best = null, bestD = maxM;
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) {
      const list = roads.cells.get(x + ':' + y);
      if (!list) continue;
      for (const [a, b] of list) {
        if (a === skip || b === skip) continue;
        const ax = (a.lng - lng) * kx, ay = (a.lat - lat) * ky, bx = (b.lng - lng) * kx, by = (b.lat - lat) * ky;
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
        const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
        const px = ax + dx * t, py = ay + dy * t, d = Math.hypot(px, py);
        if (d < bestD) {
          if (accept && !accept(lat + py / ky, lng + px / kx)) continue;
          const len = Math.sqrt(len2);
          bestD = d;
          best = { lat: lat + py / ky, lng: lng + px / kx, a, b, da: len * t, db: len * (1 - t), d };
        }
      }
    }
    return best;
  }

  // ── ROUTE-CONSTRAINED SNAP ──
  // Buses are snapped to roads that lie near their own service's route (built
  // from its stop sequence), so a reading can't land on a parallel road.
  const CORRIDOR_M = 45;
  const svcKey = svc => String(svc).replace(/^0+/, '').toUpperCase();

  function loadSvcRoute(svc) {
    const key = svcKey(svc);
    if (M.svcRoutes.has(key) || M.svcPending.has(key)) return;
    if (Date.now() - (M.svcFail.get(key) || 0) < 60000) return;
    if (typeof fetchBusRoute !== 'function' || typeof stopByCode !== 'function') return;
    M.svcPending.add(key);
    fetchBusRoute(key).then(rows => {
      const byDir = new Map();
      for (const r of rows || []) {
        if (!byDir.has(r.Direction)) byDir.set(r.Direction, []);
        byDir.get(r.Direction).push(r);
      }
      const out = {};
      for (const [dir, list] of byDir) {
        list.sort((x, y) => x.StopSequence - y.StopSequence);
        const pts = [];
        for (const r of list) {
          const st = stopByCode(r.BusStopCode);
          const lat = parseFloat(st?.Latitude), lng = parseFloat(st?.Longitude);
          if (isFinite(lat) && isFinite(lng)) pts.push({ lat, lng, code: r.BusStopCode });
        }
        if (pts.length >= 2) out[dir] = { pts, last: String(list[list.length - 1].BusStopCode) };
      }
      if (Object.keys(out).length) M.svcRoutes.set(key, out);
      else M.svcFail.set(key, Date.now());
    }).catch(() => { M.svcFail.set(key, Date.now()); }).finally(() => M.svcPending.delete(key));
  }

  function routeDir(route, nb) {
    const dirs = Object.values(route);
    let hit = nb.destCode ? dirs.find(d => d.last === String(nb.destCode)) : null;
    if (!hit && nb.nextStop) hit = dirs.find(d => d.pts.some(p => p.code === nb.nextStop));
    return hit || null;
  }

  function distToLine(lat, lng, pts) {
    const kx = 111320 * Math.cos(toRad(lat)), ky = 110540;
    let best = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const ax = (pts[i - 1].lng - lng) * kx, ay = (pts[i - 1].lat - lat) * ky;
      const bx = (pts[i].lng - lng) * kx, by = (pts[i].lat - lat) * ky;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      const d = Math.hypot(ax + dx * t, ay + dy * t);
      if (d < best) best = d;
    }
    return best;
  }

  function snapForBus(nb) {
    const plain = () => roadSnap(nb.lat, nb.lng, SNAP_M);
    if (nb.campus) return plain();
    const route = M.svcRoutes.get(svcKey(nb.svc));
    if (!route) { loadSvcRoute(nb.svc); return plain(); }
    const dir = routeDir(route, nb);
    if (!dir) return plain();
    const near = roadSnap(nb.lat, nb.lng, SNAP_M, undefined, (la, ln) => distToLine(la, ln, dir.pts) <= CORRIDOR_M);
    return near || plain();
  }

  const LOCK_MAX_OFF_M = 120, LOCK_BACK_STOPS = 6, LOCK_JUMP_M = 3000, LOCK_HOLD_BACK_M = 400;
  const READING_AGE_MS = 5000, MAX_EST_SPEED = 16, EASE_MS = 1200;

  function busEstS(b, now) {
    if (b.sRef == null) return b.s;
    return Math.min(b.sCap ?? Infinity, b.sRef + (b.v || 0) * Math.max(0, now - b.tRef) / 1000);
  }

  function etaSpeed(line, s, nb) {
    const nk = line.stopS.findIndex(sv => sv > s + 3);
    if (nk < 0) return 0;
    let far = null;
    if (nb.etas) for (const [code, etaMin] of nb.etas) {
      const idx = line.codes.indexOf(String(code), nk);
      if (idx < 0 || etaMin == null || etaMin * 60 < 30) continue;
      const dist = line.stopS[idx] - s;
      if (dist > 60 && (!far || dist > far.dist)) far = { dist, sec: etaMin * 60 };
    }
    if (far) return Math.max(0, Math.min(MAX_EST_SPEED, far.dist / far.sec));
    const code = line.codes[nk], dist = line.stopS[nk] - s;
    let etaMin = nb.etas?.has(code) ? nb.etas.get(code) : code === String(nb.nextStop) ? nb.eta : null;
    if (etaMin == null) {
      const k = line.codes.indexOf(String(nb.nextStop));
      if (k >= 0 && nb.eta != null) { etaMin = nb.eta; return Math.max(0, Math.min(MAX_EST_SPEED, (line.stopS[k] - s) / Math.max(20, etaMin * 60))); }
      return TYPICAL_SPEED_MPS;
    }
    if (dist < 40 && etaMin < 0.6) return 0;
    return Math.max(0, Math.min(MAX_EST_SPEED, dist / Math.max(20, etaMin * 60)));
  }

  function applyMotion(b, lock, nb, now, reset) {
    let v;
    if (lock.campus) {
      const obs = !reset && b.sRaw != null && now > b.tRaw ? (lock.s - b.sRaw) / ((now - b.tRaw) / 1000) : null;
      v = obs != null && obs >= 0 && obs < MAX_EST_SPEED ? obs : (b.v ?? 0);
      b.sRaw = lock.s; b.tRaw = now;
      b.v = reset ? 0 : b.v == null ? v : b.v * 0.5 + v * 0.5;
      b.sRef = lock.s; b.tRef = now; b.sCap = lock.cap;
      if (reset) b.s = lock.s;
      b.sTo = busEstS(b, now);
      return;
    }
    v = etaSpeed(lock.line, lock.s, nb);
    b.v = reset || b.v == null ? v : b.v * 0.4 + v * 0.6;
    b.sRef = lock.s; b.tRef = now - READING_AGE_MS; b.sCap = lock.cap;
    if (reset) b.s = Math.min(lock.s, lock.cap);
    b.sTo = busEstS(b, now);
  }

  function relockService(key) {
    let changed = false;
    for (const b of M.buses.values()) {
      if (b.line || !b.raw || svcKey(b.svc) !== key) continue;
      const lock = routeLock(b.raw);
      if (!lock) continue;
      Object.assign(b, { line: lock.line, t0: Date.now(), dur: 1, path: null, headFinal: null });
      applyMotion(b, lock, b.raw, Date.now(), true);
      b.cur = { lat: lock.lat, lng: lock.lng }; b.from = { ...b.cur }; b.to = { ...b.cur };
      if (lock.brg != null) b.heading = b.headTo = lock.brg;
      if (lock.campus) b.destCode = lock.line.loop ? '' : lock.line.last;
      const nk = nextStopIdx(lock.line, lock.s);
      if (nk >= 0) {
        b.nextLine = lock.line; b.nextIdx = nk; b.nextStop = lock.line.codes[nk];
        b.eta = b.raw.etas?.has(b.nextStop) ? b.raw.etas.get(b.nextStop) : null;
      }
      changed = true;
    }
    if (changed) { M.dirty = true; startLoop(); }
  }

  function loadRouteLine(svc) {
    const key = svcKey(svc);
    if (M.routeLines.has(key) || M.linePending.has(key)) return;
    if (Date.now() - (M.lineFail.get(key) || 0) < 120000) return;
    if (typeof PROXY_URL === 'undefined') return;
    M.linePending.add(key);
    (async () => {
      const headers = typeof getProxyHeaders === 'function' ? await getProxyHeaders() : {};
      const res = await fetch(`${PROXY_URL}?endpoint=RouteLine&service=${encodeURIComponent(key)}`, { headers });
      if (!res.ok) throw new Error('routeline ' + res.status);
      const data = await res.json();
      const dirs = [];
      for (const d of data.dirs || []) {
        if (!Array.isArray(d.coords) || d.coords.length < 2 || !Array.isArray(d.stopIdx) || d.stopIdx.length !== d.codes?.length) continue;
        const pts = d.coords.map(([lng, lat]) => ({ lat, lng }));
        const cum = [0];
        for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + metres(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng));
        dirs.push({ dir: d.dir, pts, cum, total: cum[cum.length - 1], codes: d.codes.map(String), stopS: d.stopIdx.map(i => cum[Math.min(i, cum.length - 1)]), last: String(d.codes[d.codes.length - 1]) });
      }
      if (!dirs.length) throw new Error('empty');
      M.routeLines.set(key, { dirs });
      M.routeLineOk = true;
      relockService(key);
    })().catch(() => M.lineFail.set(key, Date.now())).finally(() => M.linePending.delete(key));
  }

  function linePoint(line, s) {
    const { pts, cum } = line;
    s = line.loop ? ((s % line.total) + line.total) % line.total : Math.max(0, Math.min(line.total, s));
    let lo = 1, hi = pts.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < s) lo = mid + 1; else hi = mid; }
    const a = pts[lo - 1], b = pts[lo], seg = cum[lo] - cum[lo - 1], f = seg > 0 ? (s - cum[lo - 1]) / seg : 1;
    return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f };
  }
  function lineBearing(line, s) {
    const a = linePoint(line, s - 5), b = linePoint(line, s + 7);
    return metres(a.lat, a.lng, b.lat, b.lng) > 1 ? bearing(a.lat, a.lng, b.lat, b.lng) : null;
  }

  function projectOnLine(line, lat, lng, s0, s1) {
    const { pts, cum } = line, kx = 111320 * Math.cos(toRad(lat)), ky = 110540;
    let best = null;
    for (let i = 1; i < pts.length; i++) {
      if (cum[i] < s0 || cum[i - 1] > s1) continue;
      const ax = (pts[i - 1].lng - lng) * kx, ay = (pts[i - 1].lat - lat) * ky;
      const dx = (pts[i].lng - pts[i - 1].lng) * kx, dy = (pts[i].lat - pts[i - 1].lat) * ky, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      const d = Math.hypot(ax + dx * t, ay + dy * t), s = cum[i - 1] + (cum[i] - cum[i - 1]) * t;
      if (s < s0 - 1 || s > s1 + 1) continue;
      if (!best || d < best.d) best = { s, d };
    }
    return best;
  }

  const CAMPUS_LOCK_MAX_OFF_M = 80, CAMPUS_LOOKAHEAD_M = 150;

  function buildCampusLine(svc, raw, nameKey) {
    const stops = (svc?.Directions?.['1']?.Stops || []).filter(st => Number.isFinite(+st.Latitude) && Number.isFinite(+st.Longitude));
    if (stops.length < 2) return null;
    const loop = svc._isLoop !== false;
    let pts = Array.isArray(raw) && raw.length > 1 ? raw.map(([lat, lng]) => ({ lat: +lat, lng: +lng })) : stops.map(st => ({ lat: +st.Latitude, lng: +st.Longitude }));
    if (loop) {
      const a = pts[0], z = pts[pts.length - 1];
      if (metres(a.lat, a.lng, z.lat, z.lng) > 3) pts = pts.concat([{ ...a }]);
    }
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + metres(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng));
    const line = { pts, cum, total: cum[cum.length - 1], loop, codes: [], stopS: [], names: [] };
    if (!(line.total > 0)) return null;
    let prev = 0;
    for (const st of stops) {
      const hi = loop ? line.total : line.total;
      let p = projectOnLine(line, +st.Latitude, +st.Longitude, prev, hi);
      const any = projectOnLine(line, +st.Latitude, +st.Longitude, 0, line.total);
      if (!p || (any && p.d > any.d + 120)) p = any;
      if (!p) continue;
      if (loop && !line.codes.length && p.s > line.total - 60) p = { s: 0, d: p.d };
      line.codes.push(String(st.BusStopCode)); line.stopS.push(p.s); line.names.push(st[nameKey] || st.Description || '');
      prev = Math.max(prev, p.s);
    }
    line.last = line.codes[line.codes.length - 1];
    return line.codes.length >= 2 ? line : null;
  }

  function loadCampusLine(nb) {
    const key = svcKey(nb.svc), c = nb.campus;
    if (M.routeLines.has(key) || M.linePending.has(key) || typeof campusPaths !== 'function') return;
    M.linePending.add(key);
    campusPaths(c.cfg.paths).then(paths => {
      const line = buildCampusLine(c.svcObj, paths?.[c.route], c.cfg.nameKey);
      if (!line) throw new Error('campus line');
      M.routeLines.set(key, { dirs: [line], campus: true });
      relockService(key);
    }).catch(() => M.lineFail.set(key, Date.now())).finally(() => M.linePending.delete(key));
  }

  function campusLock(nb) {
    const rl = M.routeLines.get(svcKey(nb.svc));
    if (!rl) { loadCampusLine(nb); return null; }
    const line = rl.dirs[0], { pts, cum } = line, kx = 111320 * Math.cos(toRad(nb.lat)), ky = 110540;
    let best = null;
    for (let i = 1; i < pts.length; i++) {
      const ax = (pts[i - 1].lng - nb.lng) * kx, ay = (pts[i - 1].lat - nb.lat) * ky;
      const dx = (pts[i].lng - pts[i - 1].lng) * kx, dy = (pts[i].lat - pts[i - 1].lat) * ky, l2 = dx * dx + dy * dy;
      if (!l2) continue;
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2));
      let d = Math.hypot(ax + dx * t, ay + dy * t);
      if (nb.heading != null) {
        const segB = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
        if (Math.abs(((nb.heading - segB + 540) % 360) - 180) > 100) d += 60;
      }
      if (!best || d < best.d) best = { s: cum[i - 1] + (cum[i] - cum[i - 1]) * t, d };
    }
    if (!best || best.d > CAMPUS_LOCK_MAX_OFF_M) return null;
    const pt = linePoint(line, best.s);
    return { line, s: best.s, cap: best.s + CAMPUS_LOOKAHEAD_M, lat: pt.lat, lng: pt.lng, brg: lineBearing(line, best.s), campus: true };
  }

  function nextStopIdx(line, s) {
    if (!line.loop) return line.stopS.findIndex(sv => sv > s + 3);
    const T = line.total, sm = ((s % T) + T) % T;
    let best = -1, bestD = Infinity;
    line.stopS.forEach((sv, i) => {
      const d = (((sv - sm - 3) % T) + T) % T;
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  }

  function routeLock(nb) {
    if (nb.campus) return campusLock(nb);
    if (!nb.nextStop) return null;
    const rl = M.routeLines.get(svcKey(nb.svc));
    if (!rl) { loadRouteLine(nb.svc); return null; }
    const cands = nb.destCode ? rl.dirs.filter(d => d.last === String(nb.destCode)) : [];
    const pool = (cands.length ? cands : rl.dirs).filter(d => d.codes.includes(String(nb.nextStop)));
    let best = null;
    for (const line of pool) {
      const hits = [];
      line.codes.forEach((c, i) => { if (c === String(nb.nextStop)) hits.push(i); });
      const visit = parseInt(nb.visit, 10);
      const order = visit >= 1 && hits[visit - 1] != null ? [hits[visit - 1], ...hits.filter((_, i) => i !== visit - 1)] : hits;
      for (const k of order) {
        const s1 = line.stopS[k] + 40, s0 = line.stopS[Math.max(0, k - LOCK_BACK_STOPS)] - 40;
        const p = projectOnLine(line, nb.lat, nb.lng, s0, s1);
        if (p && p.d <= LOCK_MAX_OFF_M && (!best || p.d < best.d - 15)) best = { line, s: Math.min(p.s, line.stopS[k]), d: p.d, cap: line.stopS[Math.min(k + 1, line.stopS.length - 1)] };
        if (best && best.line === line) break;
      }
    }
    if (!best) return null;
    const pt = linePoint(best.line, best.s);
    return { line: best.line, s: best.s, cap: best.cap, lat: pt.lat, lng: pt.lng, brg: lineBearing(best.line, best.s) };
  }

  function heapPush(h, item) {
    let i = h.push(item) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (h[p][0] <= h[i][0]) break;
      [h[p], h[i]] = [h[i], h[p]]; i = p;
    }
  }
  function heapPop(h) {
    const top = h[0], last = h.pop();
    if (h.length) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < h.length && h[l][0] < h[m][0]) m = l;
        if (r < h.length && h[r][0] < h[m][0]) m = r;
        if (m === i) break;
        [h[m], h[i]] = [h[i], h[m]]; i = m;
      }
    }
    return top;
  }

  function makePath(pts) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + metres(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng));
    return { pts, cum, total: cum[cum.length - 1], i: 1 };
  }

  function roadRoute(s1, s2, maxLen) {
    if ((s1.a === s2.a && s1.b === s2.b) || (s1.a === s2.b && s1.b === s2.a)) return makePath([s1, s2]);
    const dist = new Map(), prev = new Map(), heap = [];
    const relax = (n, d, from) => {
      if (d > maxLen || d >= (dist.get(n) ?? Infinity)) return;
      dist.set(n, d); prev.set(n, from); heapPush(heap, [d, n]);
    };
    relax(s1.a, s1.da, null); relax(s1.b, s1.db, null);
    let best = Infinity, bestEnd = null;
    while (heap.length) {
      const [d, u] = heapPop(heap);
      if (d >= best) break;
      if (d > dist.get(u)) continue;
      if (u === s2.a && d + s2.da < best) { best = d + s2.da; bestEnd = u; }
      if (u === s2.b && d + s2.db < best) { best = d + s2.db; bestEnd = u; }
      for (const e of u.adj) relax(e.n, d + e.d, u);
    }
    if (!bestEnd || best > maxLen) return null;
    const mid = [];
    for (let n = bestEnd; n; n = prev.get(n)) mid.push(n);
    mid.reverse();
    return makePath([s1, ...mid, s2]);
  }

  function alongPath(path, t) {
    const target = path.total * t, { pts, cum } = path;
    let i = path.i;
    if (cum[i - 1] > target) i = 1;
    while (i < pts.length - 1 && cum[i] < target) i++;
    path.i = i;
    const a = pts[i - 1], b = pts[i], seg = cum[i] - cum[i - 1];
    const f = seg > 0 ? Math.min(1, Math.max(0, (target - cum[i - 1]) / seg)) : 1;
    return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f, brg: seg > 1.5 ? bearing(a.lat, a.lng, b.lat, b.lng) : null };
  }

  function scheduleRoads() {
    clearTimeout(M.roadTimer);
    M.roadTimer = setTimeout(() => { if (M.open) buildRoads(); }, 500);
  }

  function loadLib() {
    if (M.lib) return M.lib;
    M.lib = new Promise((resolve, reject) => {
      if (window.maplibregl) return resolve();
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = 'assets/maplibre-gl.css';
      document.head.appendChild(css);
      const js = document.createElement('script');
      js.src = 'scripts/maplibre-gl.js';
      js.onload = () => resolve();
      js.onerror = () => { M.lib = null; reject(new Error('Map library failed to load')); };
      document.head.appendChild(js);
    });
    return M.lib;
  }

  async function loadBaseStyle() {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 7000);
    try {
      const res = await fetch(STYLE_URL, { signal: ctl.signal });
      if (!res.ok) throw new Error('style ' + res.status);
      const style = await res.json();
      if (!style || !Array.isArray(style.layers)) throw new Error('bad style');
      M.baseOk = true;
      return style;
    } catch (e) {
      M.baseOk = false;
      return { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': pal().bg } }] };
    } finally { clearTimeout(timer); }
  }

  function setPaint(id, prop, value) { try { M.map.setPaintProperty(id, prop, value); } catch (e) {} }
  function setLayout(id, prop, value) { try { M.map.setLayoutProperty(id, prop, value); } catch (e) {} }

  function applyPalette() {
    const map = M.map, p = pal();
    if (!map) return;
    const wrap = $('map3d-wrap');
    if (wrap) wrap.style.background = p.bg;
    const buildingColor = ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 8], 0, p.b0, 120, p.b1];
    for (const l of map.getStyle().layers) {
      if (l.id.startsWith('sb-')) continue;
      const sl = l['source-layer'] || '', id = l.id.toLowerCase();
      if (l.type === 'background') setPaint(l.id, 'background-color', p.bg);
      else if (l.type === 'fill') {
        if (sl === 'water') setPaint(l.id, 'fill-color', p.water);
        else if (sl === 'park' || sl === 'landcover') setPaint(l.id, 'fill-color', p.park);
        else if (sl === 'building') { setPaint(l.id, 'fill-color', p.b0); setPaint(l.id, 'fill-outline-color', p.b0); }
        else if (sl === 'landuse' || sl === 'aeroway') setPaint(l.id, 'fill-color', p.land);
        else if (sl === 'transportation') setPaint(l.id, 'fill-color', p.road);
        try { map.setPaintProperty(l.id, 'fill-pattern', undefined); } catch (e) {}
      } else if (l.type === 'line') {
        if (sl === 'waterway' || sl === 'water') setPaint(l.id, 'line-color', p.water);
        else if (sl === 'transportation') setPaint(l.id, 'line-color', /rail|transit/.test(id) ? p.rail : /casing|outline/.test(id) ? p.casing : p.road);
        else if (sl === 'boundary') setLayout(l.id, 'visibility', 'none');
        else if (sl === 'park' || sl === 'landcover') setPaint(l.id, 'line-color', p.park);
        else if (sl === 'aeroway') setPaint(l.id, 'line-color', p.road);
      } else if (l.type === 'fill-extrusion') {
        setPaint(l.id, 'fill-extrusion-color', buildingColor);
        setPaint(l.id, 'fill-extrusion-opacity', 0.92);
      } else if (l.type === 'symbol') {
        if (sl === 'poi' || sl === 'housenumber' || sl === 'aerodrome_label') setLayout(l.id, 'visibility', 'none');
        else { setPaint(l.id, 'text-color', p.text); setPaint(l.id, 'text-halo-color', p.halo); setPaint(l.id, 'text-halo-width', 1.4); }
      }
    }
    if (map.getLayer('sb-bg-tint')) setPaint('sb-bg-tint', 'background-color', p.bg);
    if (map.getLayer('sb-buildings')) setPaint('sb-buildings', 'fill-extrusion-color', buildingColor);
    if (map.getLayer('sb-stops-dot')) { setPaint('sb-stops-dot', 'circle-color', p.dot); setPaint('sb-stops-dot', 'circle-stroke-color', p.dotStroke); }
    if (map.getLayer('sb-stops-name')) { setPaint('sb-stops-name', 'text-color', p.text); setPaint('sb-stops-name', 'text-halo-color', p.halo); }
    M.dirty = true;
    drawBuses();
  }

  function canvasImage(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    draw(ctx);
    return { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data };
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function stopImage(color) {
    return canvasImage(72, 88, ctx => {
      ctx.fillStyle = 'rgba(40,30,70,0.22)';
      ctx.beginPath(); ctx.ellipse(36, 82, 12, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.moveTo(24, 56); ctx.lineTo(36, 82); ctx.lineTo(48, 56); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(36, 34, 31, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(36, 34, 25, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      roundRect(ctx, 21, 19, 30, 27, 7); ctx.fill();
      ctx.fillStyle = color;
      roundRect(ctx, 25, 23, 22, 10, 3); ctx.fill();
      ctx.beginPath(); ctx.arc(28, 40, 2.6, 0, Math.PI * 2); ctx.arc(44, 40, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(27, 48, 3.4, 0, Math.PI * 2); ctx.arc(45, 48, 3.4, 0, Math.PI * 2); ctx.fill();
    });
  }
  function labelImage(text, bg, fg) {
    const font = '700 26px LTAIdentity, "Barlow Condensed", Arial, sans-serif';
    const m = document.createElement('canvas').getContext('2d');
    m.font = font;
    const w = Math.max(56, Math.ceil(m.measureText(text).width) + 32), h = 56;
    return canvasImage(w, h, ctx => {
      ctx.fillStyle = '#FFFFFF';
      roundRect(ctx, 0, 0, w, 44, 22); ctx.fill();
      ctx.beginPath(); ctx.moveTo(w / 2 - 9, 42); ctx.lineTo(w / 2, 56); ctx.lineTo(w / 2 + 9, 42); ctx.closePath(); ctx.fill();
      ctx.fillStyle = bg;
      roundRect(ctx, 4, 4, w - 8, 36, 18); ctx.fill();
      ctx.font = font; ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, w / 2, 23);
    });
  }

  function addOwnLayers() {
    const map = M.map, p = pal();
    const empty = { type: 'FeatureCollection', features: [] };
    const layers = map.getStyle().layers;
    const firstSymbol = layers.find(l => l.type === 'symbol');
    M.roadSource = (M.baseOk && layers.find(l => l['source-layer'] === 'transportation' && l.source)?.source) || null;

    if (M.baseOk && !layers.some(l => l.type === 'fill-extrusion')) {
      const b = layers.find(l => l['source-layer'] === 'building' && l.source);
      if (b) {
        try {
          map.addLayer({
            id: 'sb-buildings', type: 'fill-extrusion', source: b.source, 'source-layer': 'building', minzoom: 14,
            paint: {
              'fill-extrusion-color': p.b0,
              'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
              'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
              'fill-extrusion-opacity': 0.92,
            },
          }, firstSymbol && firstSymbol.id);
        } catch (e) { logError('3D buildings layer', e); }
      }
    }

    map.addImage('sb-stop', stopImage('#FF8FAB'), { pixelRatio: 2 });
    map.addImage('sb-stop-campus', stopImage('#5BC8E8'), { pixelRatio: 2 });
    map.on('styleimagemissing', e => {
      if (!e.id.startsWith('sbl|') || map.hasImage(e.id)) return;
      const [, text, bg, fg] = e.id.split('|');
      map.addImage(e.id, labelImage(text, bg, fg), { pixelRatio: 2 });
    });

    map.addSource('sb-stops', { type: 'geojson', data: empty });
    map.addSource('sb-sel', { type: 'geojson', data: empty });
    map.addSource('sb-bus-parts', { type: 'geojson', data: empty });
    map.addSource('sb-bus-pts', { type: 'geojson', data: empty });

    map.addLayer({
      id: 'sb-stops-dot', type: 'circle', source: 'sb-stops', minzoom: 11.5, maxzoom: STOP_ICON_ZOOM,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 11.5, 1.4, 14.5, 4.5],
        'circle-color': p.dot, 'circle-stroke-color': p.dotStroke,
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 12, 0, 14.5, 1.5],
        'circle-opacity': 0.9,
      },
    });
    map.addLayer({
      id: 'sb-sel-ring', type: 'circle', source: 'sb-sel',
      paint: { 'circle-radius': 26, 'circle-color': '#FFD000', 'circle-opacity': 0.28, 'circle-stroke-color': '#FFD000', 'circle-stroke-width': 3, 'circle-pitch-alignment': 'map' },
    });
    map.addLayer({
      id: 'sb-bus-parts', type: 'fill-extrusion', source: 'sb-bus-parts', minzoom: BUS_MIN_ZOOM - 1,
      paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-opacity': 1 },
    });
    try { map.addLayer(meshLayer()); } catch (e) { MESH.ok = false; }
    map.addLayer({
      id: 'sb-stops-icon', type: 'symbol', source: 'sb-stops', minzoom: STOP_ICON_ZOOM,
      layout: {
        'icon-image': ['case', ['get', 'campus'], 'sb-stop-campus', 'sb-stop'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 14.5, 0.55, 17, 0.9],
        'icon-anchor': 'bottom', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
      },
    });
    const fontLayer = M.baseOk && layers.find(l => l.type === 'symbol' && Array.isArray(l.layout?.['text-font']));
    if (fontLayer) {
      try {
        map.addLayer({
          id: 'sb-stops-name', type: 'symbol', source: 'sb-stops', minzoom: 16.2,
          layout: { 'text-field': ['get', 'name'], 'text-font': fontLayer.layout['text-font'], 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 0.3], 'text-optional': true, 'text-max-width': 8 },
          paint: { 'text-color': p.text, 'text-halo-color': p.halo, 'text-halo-width': 1.5 },
        });
      } catch (e) { logError('stop names layer', e); }
    }
    map.addLayer({
      id: 'sb-bus-label', type: 'symbol', source: 'sb-bus-pts', minzoom: BUS_MIN_ZOOM - 1,
      layout: {
        'icon-image': ['get', 'img'], 'icon-anchor': 'bottom', 'icon-offset': [0, -30],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 13.5, 0.7, 17, 1],
        'icon-allow-overlap': true, 'icon-ignore-placement': true,
        'symbol-sort-key': ['get', 'sort'],
      },
    });
  }

  function refreshStops() {
    if (!M.map || !M.ready) return;
    const all = (typeof ALL_STOPS !== 'undefined' && ALL_STOPS) || null;
    if (!all) {
      if (typeof fetchAllStops === 'function') fetchAllStops().then(refreshStops).catch(() => hud('Could not load bus stops'));
      return;
    }
    if (all === M.stopsSrc && all.length === M.stopsLen) return;
    M.stopsSrc = all; M.stopsLen = all.length;
    M.stops = [];
    const features = [];
    for (const s of all) {
      const lat = parseFloat(s.Latitude), lng = parseFloat(s.Longitude);
      if (!isFinite(lat) || !isFinite(lng) || !inSG(lat, lng)) continue;
      const code = String(s.BusStopCode);
      M.stops.push({ code, lat, lng, lta: /^\d{5}$/.test(code) });
      features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties: { code, name: s.Description || '', campus: !!(s._isNtu || s._isNus) } });
    }
    M.map.getSource('sb-stops').setData({ type: 'FeatureCollection', features });
    schedulePoll(400);
  }

  const WX_POLL_MS = 5 * 60 * 1000, SUN_TICK_MS = 60000, WX_STATION_MAX_M = 6000;
  const RAIN_URLS = ['https://api-open.data.gov.sg/v2/real-time/api/rainfall', 'https://api.data.gov.sg/v1/environment/rainfall'];
  const WX = { stations: null, fetchedAt: 0, cond: 'clear', mm5: null, forecast: '', fail: false, sun: { az: 180, alt: 60 }, drops: [], rainRaf: 0, rainCanvas: null, flashTimer: null, wxTimer: null, sunTimer: null, intensity: 0, lastCenter: null };
  const clamp01 = x => Math.max(0, Math.min(1, x));
  const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const mixHex = (h1, h2, t) => {
    const a = parseInt(h1.slice(1), 16), b = parseInt(h2.slice(1), 16);
    const ch = sh => Math.round(((a >> sh) & 255) + ((((b >> sh) & 255) - ((a >> sh) & 255)) * t));
    return '#' + [16, 8, 0].map(sh => ch(sh).toString(16).padStart(2, '0')).join('');
  };

  function sunNow() {
    if (typeof getSunAtTime === 'function') { const s = getSunAtTime(new Date()); if (Number.isFinite(s?.alt) && Number.isFinite(s?.az)) return s; }
    return { az: 180, alt: 60 };
  }

  function parseRain(j) {
    const out = [];
    if (j?.data?.stations && Array.isArray(j.data.readings)) {
      const pos = new Map(j.data.stations.map(st => [st.id, st.location || st.labelLocation]));
      const latest = j.data.readings[0]?.data || [];
      for (const r of latest) { const p = pos.get(r.stationId); if (p && Number.isFinite(+r.value)) out.push({ lat: +p.latitude, lng: +p.longitude, mm: +r.value }); }
    } else if (j?.metadata?.stations && Array.isArray(j.items)) {
      const pos = new Map(j.metadata.stations.map(st => [st.id, st.location]));
      for (const r of j.items[0]?.readings || []) { const p = pos.get(r.station_id); if (p && Number.isFinite(+r.value)) out.push({ lat: +p.latitude, lng: +p.longitude, mm: +r.value }); }
    }
    return out.filter(s => inSG(s.lat, s.lng));
  }

  async function fetchRainfall() {
    for (const url of RAIN_URLS) {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
      try {
        const res = await fetch(url, { signal: ctl.signal });
        if (!res.ok) continue;
        const list = parseRain(await res.json());
        if (list.length) return list;
      } catch (e) { logError('loading rainfall', e); } finally { clearTimeout(t); }
    }
    return null;
  }

  function rainAt(lat, lng) {
    if (!WX.stations) return null;
    const near = WX.stations.map(s => ({ s, d: metres(lat, lng, s.lat, s.lng) })).filter(x => x.d <= WX_STATION_MAX_M).sort((a, b) => a.d - b.d).slice(0, 3);
    if (!near.length) return null;
    let wsum = 0, v = 0;
    for (const { s, d } of near) { const w = 1 / Math.max(300, d) ** 2; wsum += w; v += w * s.mm; }
    return v / wsum;
  }

  function classifyWeather() {
    if (!M.map) return;
    const c = M.map.getCenter();
    const fc = typeof getRainForCoords === 'function' ? (getRainForCoords(c.lat, c.lng) || '') : '';
    const mm5 = rainAt(c.lat, c.lng);
    let cond = 'clear', intensity = 0;
    if (mm5 != null && mm5 > 0.05) {
      cond = /thunder/i.test(fc) ? 'storm' : 'rain';
      intensity = clamp01(0.25 + (mm5 * 12) / 12);
    } else if (/shower|rain|thunder|cloud|overcast|haz|mist|fog|drizzle/i.test(fc)) cond = 'cloudy';
    else if (mm5 == null && !fc) cond = 'unknown';
    Object.assign(WX, { cond, intensity, mm5, forecast: fc, lastCenter: { lat: c.lat, lng: c.lng } });
  }

  function applyAtmosphere() {
    const map = M.map;
    if (!map || !M.ready) return;
    const { az, alt } = WX.sun;
    const day = smooth(-6, 4, alt), golden = day * (1 - smooth(4, 22, alt));
    const overcast = { clear: 0, unknown: 0, cloudy: 0.5, rain: 0.75, storm: 0.9 }[WX.cond] ?? 0;
    const altL = Math.max(alt, 8);
    const sunCol = mixHex(mixHex('#FFFFFF', '#FFB36B', golden), '#C9D3E0', overcast * 0.6);
    try {
      map.setLight({
        anchor: 'map',
        position: [1.5, az, Math.max(10, Math.min(80, 90 - altL))],
        color: day > 0.05 ? sunCol : '#8FA6FF',
        intensity: day > 0.05 ? 0.5 - 0.2 * overcast + 0.05 * golden : 0.18,
      });
    } catch (e) {}
    const skyDay = mixHex('#7EC8F2', '#F2A06E', golden), horDay = mixHex('#FFE6C9', '#FFC38A', golden);
    const skyCol = mixHex(mixHex('#0E1430', skyDay, day), '#8E98A6', overcast * 0.8);
    const horCol = mixHex(mixHex('#2A2F5A', horDay, day), '#B4BBC4', overcast * 0.8);
    try { map.setSky({ 'sky-color': skyCol, 'horizon-color': horCol, 'fog-color': mixHex(horCol, '#FFFFFF', 0.2), 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.85, 'atmosphere-blend': 0.6 }); } catch (e) {}

    const ar = toRad(az), al = toRad(altL);
    MESH.sun = day > 0.05 ? [Math.sin(ar) * Math.cos(al), Math.cos(ar) * Math.cos(al), Math.sin(al)] : [0.3, 0.4, 0.86];
    MESH.lightK = (0.3 + 0.7 * day) * (1 - 0.45 * overcast);
    MESH.ambK = 0.65 + 0.35 * day;
    MESH.shadowK = day * (1 - 0.85 * overcast);
    const len = Math.min(5, Math.max(0.6, 1.6 / Math.tan(al)));
    MESH.shadow = [-Math.sin(ar) * len, -Math.cos(ar) * len];

    const wrap = $('map3d-wrap');
    if (wrap) wrap.style.setProperty('--m3d-gloom', String(overcast * 0.22 + (1 - day) * 0.08));
    rainControl();
    updateWxChip();
    map.triggerRepaint();
  }

  function wxLabel() {
    const night = WX.sun.alt < -2;
    if (WX.cond === 'rain' || WX.cond === 'storm') {
      const mmh = (WX.mm5 || 0) * 12;
      const lvl = mmh < 2.5 ? 'Light rain' : mmh < 10 ? 'Moderate rain' : 'Heavy rain';
      return { icon: WX.cond === 'storm' ? 'fa-cloud-bolt' : mmh >= 10 ? 'fa-cloud-showers-heavy' : 'fa-cloud-rain', text: `${mmh.toFixed(1)} mm/h`, title: `${WX.cond === 'storm' ? 'Thundery, ' : ''}${lvl.toLowerCase()} · ${mmh.toFixed(1)} mm/h` };
    }
    if (WX.forecast) {
      const f = WX.forecast, full = f.replace(/\s*\((Day|Night)\)\s*/i, '');
      const [icon, text] = /thunder/i.test(f) ? ['fa-cloud-bolt', 'Thundery'] : /shower|rain|drizzle/i.test(f) ? ['fa-cloud-rain', 'Showers'] : /partly/i.test(f) ? [night ? 'fa-cloud-moon' : 'fa-cloud-sun', 'Cloudy'] : /cloud|overcast/i.test(f) ? ['fa-cloud', 'Cloudy'] : /haz|mist|fog/i.test(f) ? ['fa-smog', 'Hazy'] : [night ? 'fa-moon' : 'fa-sun', 'Fair'];
      return { icon, text, title: `${full}${WX.stations && WX.mm5 != null ? ', no rain now' : ''}` };
    }
    if (WX.stations && WX.mm5 != null) return { icon: night ? 'fa-moon' : 'fa-sun', text: 'Dry', title: 'No rain now' };
    return { icon: 'fa-cloud', text: '–', title: 'Weather unavailable' };
  }

  function updateWxChip() {
    const el = $('map3d-wx');
    if (!el || !M.map) return;
    const w = wxLabel(), { az, alt } = WX.sun;
    const rot = az - M.map.getBearing();
    const up = alt > -2, deg = Math.max(0, Math.round(alt));
    const sunTxt = up
      ? `<span class="m3d-sunarrow" style="transform:rotate(${rot.toFixed(1)}deg)"><i class="fa-solid fa-location-arrow" style="transform:rotate(-45deg)"></i></span>${deg}°`
      : '<i class="fa-solid fa-moon"></i>';
    el.title = `${w.title} · ${up ? `Sun ${deg}° ${typeof card === 'function' ? card(az) : ''}`.trim() : 'After sunset'}`;
    el.innerHTML = `<span><i class="fa-solid ${w.icon}"></i>${esc(w.text)}</span><span class="m3d-wx-sep"></span><span>${sunTxt}</span>`;
  }

  function rainControl() {
    const on = M.open && !M.offscreen && (WX.cond === 'rain' || WX.cond === 'storm') && !document.hidden;
    const cv = WX.rainCanvas;
    if (!cv) return;
    cv.style.display = on ? 'block' : 'none';
    if (on && !WX.rainRaf) WX.rainRaf = requestAnimationFrame(rainFrame);
    if (!on && WX.rainRaf) { cancelAnimationFrame(WX.rainRaf); WX.rainRaf = 0; }
    clearTimeout(WX.flashTimer);
    if (on && WX.cond === 'storm') scheduleFlash();
  }

  function scheduleFlash() {
    WX.flashTimer = setTimeout(() => {
      const f = $('map3d-flash');
      if (f && M.open && WX.cond === 'storm' && !document.hidden) {
        f.style.transition = 'none'; f.style.opacity = '0.55';
        requestAnimationFrame(() => { f.style.transition = 'opacity 0.45s ease-out'; f.style.opacity = '0'; });
      }
      if (WX.cond === 'storm') scheduleFlash();
    }, 6000 + Math.random() * 12000);
  }

  function rainFrame(ts) {
    WX.rainRaf = 0;
    const cv = WX.rainCanvas;
    if (!cv || cv.style.display === 'none') return;
    if (WX.lastRainTs && ts - WX.lastRainTs < 30) { WX.rainRaf = requestAnimationFrame(rainFrame); return; }
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const target = Math.round((40 + 520 * WX.intensity) * (w * h) / (1280 * 720));
    while (WX.drops.length < target) WX.drops.push({ x: Math.random() * w, y: Math.random() * h, v: 0.6 + Math.random() * 0.6, l: 8 + Math.random() * 12 });
    if (WX.drops.length > target) WX.drops.length = target;
    const dt = Math.min(50, ts - (WX.lastRainTs || ts)); WX.lastRainTs = ts;
    const slant = 0.22;
    g.strokeStyle = isLight() ? 'rgba(70,90,120,0.45)' : 'rgba(200,220,255,0.42)';
    g.lineWidth = 1.1;
    g.beginPath();
    for (const d of WX.drops) {
      if (!reduce) { d.y += d.v * dt * 1.4; d.x += d.v * dt * 1.4 * slant; }
      if (d.y > h + 20) { d.y = -20; d.x = Math.random() * (w + 60) - 60; }
      if (d.x > w + 20) d.x -= w + 40;
      g.moveTo(d.x, d.y); g.lineTo(d.x - d.l * slant, d.y - d.l);
    }
    g.stroke();
    if (!reduce) WX.rainRaf = requestAnimationFrame(rainFrame);
  }

  async function refreshWeather(force) {
    if (!M.open || document.hidden) return;
    if (force || !WX.stations || Date.now() - WX.fetchedAt > WX_POLL_MS - 5000) {
      const list = await fetchRainfall();
      if (list) { WX.stations = list; WX.fetchedAt = Date.now(); WX.fail = false; } else WX.fail = true;
    }
    WX.sun = sunNow();
    classifyWeather();
    applyAtmosphere();
  }

  function startWeather() {
    stopWeather();
    WX.sun = sunNow();
    refreshWeather(false);
    WX.wxTimer = setInterval(() => refreshWeather(false), WX_POLL_MS);
    WX.sunTimer = setInterval(() => { WX.sun = sunNow(); classifyWeather(); applyAtmosphere(); }, SUN_TICK_MS);
  }
  function stopWeather() {
    clearInterval(WX.wxTimer); clearInterval(WX.sunTimer); clearTimeout(WX.flashTimer);
    WX.wxTimer = WX.sunTimer = WX.flashTimer = null;
    if (WX.rainRaf) { cancelAnimationFrame(WX.rainRaf); WX.rainRaf = 0; }
    if (WX.rainCanvas) WX.rainCanvas.style.display = 'none';
  }

  function setupWeatherUi() {
    const wrap = $('map3d-wrap');
    if (!wrap || $('map3d-wx')) return;
    const css = document.createElement('style');
    css.textContent = `
      #map3d-wrap::after { content: ''; position: absolute; inset: 0; pointer-events: none; z-index: 1; background: linear-gradient(180deg, rgba(40,48,64,var(--m3d-gloom,0)) 0%, rgba(40,48,64,calc(var(--m3d-gloom,0) * 0.4)) 100%); transition: background 1s; }
      #map3d-rain { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 2; display: none; }
      #map3d-flash { position: absolute; inset: 0; pointer-events: none; z-index: 2; background: #F4F7FF; opacity: 0; }
      #map3d-top { position: absolute; top: 12px; left: 12px; z-index: 3; display: flex; align-items: center; gap: 6px; max-width: calc(100% - 120px); }
      #map3d-top #map3d-hud { position: static; max-width: none; min-width: 0; flex: 0 1 auto; }
      #map3d-wx { flex: 0 0 auto; display: flex; align-items: center; gap: 6px; padding: 7px 11px; border-radius: 999px; background: var(--card-bg); border: 1.5px solid var(--card-border); color: var(--white); font-family: 'LTAIdentity', sans-serif; font-size: 12px; font-weight: 700; box-shadow: 0 4px 14px #00000030; white-space: nowrap; cursor: default; }
      #map3d-wx i { color: var(--yellow, #FFD000); margin-right: 4px; }
      #map3d-wx .m3d-wx-sep { width: 1px; align-self: stretch; background: var(--card-border); }
      #map3d-wx .m3d-sunarrow { display: inline-block; transition: transform 0.3s; }`;
    document.head.appendChild(css);
    const chip = document.createElement('div'); chip.id = 'map3d-wx'; chip.textContent = '…';
    const top = document.createElement('div'); top.id = 'map3d-top';
    const rain = document.createElement('canvas'); rain.id = 'map3d-rain';
    const flash = document.createElement('div'); flash.id = 'map3d-flash';
    const canvas = $('map3d-canvas');
    canvas.after(rain); rain.after(flash);
    const hudEl = $('map3d-hud');
    hudEl.before(top); top.append(hudEl, chip);
    WX.rainCanvas = rain;
  }

  function hud(text) { const el = $('map3d-hud'); if (el) el.textContent = text; }
  function busHidden(b) {
    return !b.line && !b.campus && !!M.routeLineOk && !M.lineFail.has(svcKey(b.svc));
  }

  function updateHud() {
    if (!M.map || !M.ready) return;
    if (M.map.getZoom() < BUS_MIN_ZOOM) return hud('Zoom in to see live buses');
    if (!M.lastUpdate) return hud('Finding buses…');
    const vb = M.map.getBounds();
    let n = 0, onRoute = 0;
    for (const b of M.buses.values()) {
      if (busHidden(b) || !vb.contains([b.cur.lng, b.cur.lat])) continue;
      n++; if (b.line) onRoute++;
    }
    const age = Math.max(0, Math.round((Date.now() - M.lastUpdate) / 1000));
    const status = M.routeLineOk ? '' : n ? ' · approx. positions' : '';
    hud(`${n} bus${n === 1 ? '' : 'es'} in view${M.routeLineOk && n ? ` (${onRoute} on route)` : ''}${status} · ${age}s ago`);
  }

  function opInfo(svcNo, operator) {
    const key = (typeof normalizeServiceNo === 'function' ? normalizeServiceNo(String(svcNo).replace(/^0+/, '').toUpperCase()) : svcNo);
    const info = (typeof ALL_SERVICES !== 'undefined' && ALL_SERVICES) ? (ALL_SERVICES[key + '-1'] || ALL_SERVICES[key + '-2']) : null;
    const cls = typeof opClass === 'function' ? opClass((operator || '').toUpperCase(), !!info?._isPrivate) : 'op-smrt';
    return { cls, color: OP_COLORS[cls] || '#D7181C' };
  }

  const SAME_BUS_M = 250;

  function collectLta(results, codes, area) {
    const cands = [];
    results.forEach((res, i) => {
      if (res.status !== 'fulfilled') return;
      const stop = codes[i];
      for (const s of res.value.Services || []) {
        for (const nb of [s.NextBus, s.NextBus2, s.NextBus3]) {
          if (!nb || !nb.EstimatedArrival) continue;
          const lat = parseFloat(nb.Latitude), lng = parseFloat(nb.Longitude);
          if (!isFinite(lat) || !isFinite(lng) || !inSG(lat, lng)) continue;
          if (area && (lat < area.s || lat > area.n || lng < area.w || lng > area.e)) continue;
          const eta = (new Date(nb.EstimatedArrival).getTime() - Date.now()) / 60000;
          cands.push({ s, nb, lat, lng, eta, stop: stop.code, group: 'lta|' + s.ServiceNo + '|' + (nb.DestinationCode || '') + '|' + (nb.Type || 'SD') });
        }
      }
    });
    cands.sort((x, y) => x.eta - y.eta);
    const clusters = new Map();
    const out = [];
    for (const c of cands) {
      let list = clusters.get(c.group);
      if (!list) clusters.set(c.group, list = []);
      let best = null, bestD = SAME_BUS_M;
      for (const cl of list) {
        if (cl.stops.has(c.stop)) continue;
        const d = metres(c.lat, c.lng, cl.lat, cl.lng);
        if (d < bestD) { bestD = d; best = cl; }
      }
      if (best) { best.stops.add(c.stop); best.etas.set(c.stop, c.eta); continue; }
      const { s, nb } = c;
      const { cls, color } = opInfo(s.ServiceNo, s.Operator);
      const bus = {
        group: c.group, svc: s.ServiceNo, label: typeof formatSvcNo === 'function' ? formatSvcNo(s.ServiceNo) : s.ServiceNo,
        operator: (s.Operator || '').toUpperCase(), opCls: cls, color, fg: '#FFFFFF',
        lat: c.lat, lng: c.lng, type: nb.Type || 'SD', load: nb.Load || '', feature: nb.Feature || '',
        destCode: nb.DestinationCode || '', nextStop: c.stop, eta: c.eta, heading: null, campus: null, stops: new Set([c.stop]), etas: new Map([[c.stop, c.eta]]), visit: nb.VisitNumber || '',
      };
      list.push(bus);
      out.push(bus);
    }
    return out;
  }

  async function collectCampus(center) {
    const out = [];
    const priv = (typeof PRIVATE_SERVICES !== 'undefined' && PRIVATE_SERVICES) || null;
    if (!priv) return out;
    for (const c of CAMPUS) {
      if (metres(center.lat, center.lng, c.lat, c.lng) > 2600) continue;
      const svcs = Object.values(priv).filter(p => p[c.flag] && p[c.routeKey]);
      const results = await Promise.all(svcs.map(svc => c.fetch(svc[c.routeKey]).catch(() => ({ buses: [] }))));
      results.forEach((r, i) => {
        const svc = svcs[i];
        for (const b of r.buses || []) {
          const lat = Number(b.lat), lng = Number(b.lng);
          if (!isFinite(lat) || !isFinite(lng) || !inSG(lat, lng)) continue;
          out.push({
            group: 'campus|' + svc.ServiceNo, svc: svc.ServiceNo, label: String(svc[c.routeKey]),
            operator: c.op, opCls: c.flag === '_isNtu' ? 'op-ntu' : 'op-nus', color: svc.Color || OP_COLORS['op-ntu'], fg: svc.TextColor || '#FFFFFF',
            lat, lng, type: 'SD', load: b.crowd || '', feature: '', destCode: '', nextStop: '', eta: null,
            heading: Number.isFinite(b.heading) ? b.heading : null,
            plate: b.plate || '', campus: { ridership: b.ridership, capacity: b.capacity, flag: c.flag, route: String(svc[c.routeKey]), svcObj: svc, cfg: c },
          });
        }
      });
    }
    return out;
  }

  function mergeBuses(incoming, polledStops, campusPolled) {
    const now = Date.now();
    const byGroup = new Map();
    for (const b of M.buses.values()) {
      if (!byGroup.has(b.group)) byGroup.set(b.group, []);
      byGroup.get(b.group).push(b);
    }
    const claimed = new Set();
    const pairs = [];
    const locks = incoming.map(nb => routeLock(nb));
    incoming.forEach((nb, i) => {
      const lk = locks[i];
      for (const ob of byGroup.get(nb.group) || []) {
        if (nb.plate && ob.plate) { if (nb.plate === ob.plate) pairs.push([0, i, ob]); continue; }
        const dt = Math.max(1, (now - (ob.seen || now)) / 1000);
        const reach = MAX_SPEED_MPS * dt + MATCH_SLACK_M;
        if (lk && ob.line === lk.line) {
          let ds = lk.s - busEstS(ob, now);
          if (lk.line.loop) ds = ((ds % lk.line.total) + lk.line.total * 1.5) % lk.line.total - lk.line.total / 2;
          if (ds < -250 || ds > reach) continue;
          pairs.push([Math.abs(ds), i, ob]);
        } else {
          const d = metres(nb.lat, nb.lng, ob.to.lat, ob.to.lng);
          if (d > Math.min(1500, reach)) continue;
          pairs.push([d + (ob.line ? 200 : 0), i, ob]);
        }
      }
    });
    pairs.sort((a, b) => a[0] - b[0]);
    const matched = new Map();
    for (const [, i, ob] of pairs) {
      if (matched.has(i) || claimed.has(ob.id)) continue;
      matched.set(i, ob); claimed.add(ob.id);
    }
    incoming.forEach((nb, i) => {
      let b = matched.get(i);
      const lock = locks[i];
      if (lock) {
        const tgt = { lat: lock.lat, lng: lock.lng };
        if (!b) {
          const h = lock.brg ?? 0;
          b = { id: 'b' + (++M.seq), from: { ...tgt }, to: { ...tgt }, cur: { ...tgt }, heading: h, headTo: h, headFinal: null, path: null, t0: now, dur: 1, line: lock.line };
          M.buses.set(b.id, b);
          applyMotion(b, lock, nb, now, true);
        } else if (b.line === lock.line) {
          if (lock.line.loop) lock.s += lock.line.total * Math.round((b.s - lock.s) / lock.line.total);
          if (lock.campus) lock.cap = lock.s + CAMPUS_LOOKAHEAD_M;
          const ds = lock.s - b.s;
          const jump = ds > LOCK_JUMP_M || ds < -LOCK_HOLD_BACK_M;
          Object.assign(b, { path: null, headFinal: null });
          applyMotion(b, lock, nb, now, jump);
          if (jump) { const p = linePoint(lock.line, b.s); b.cur = { ...p }; b.from = { ...p }; b.to = { ...p }; if (lock.brg != null) b.heading = b.headTo = lock.brg; }
        } else {
          Object.assign(b, { line: lock.line, path: null, headFinal: null, from: { ...tgt }, to: { ...tgt }, cur: { ...tgt } });
          applyMotion(b, lock, nb, now, true);
          if (lock.brg != null) b.heading = b.headTo = lock.brg;
        }
        let nk = nextStopIdx(lock.line, lock.s);
        if (!lock.line.loop && b.nextLine === lock.line && b.nextIdx != null && (nk < 0 || nk < b.nextIdx)) nk = b.nextIdx;
        b.nextLine = lock.line; b.nextIdx = nk >= 0 ? nk : null;
        const nextStop = nk >= 0 ? lock.line.codes[nk] : nb.nextStop;
        const eta = lock.campus ? (b.nextStop === nextStop ? b.eta : null) : nb.etas?.has(nextStop) ? nb.etas.get(nextStop) : nextStop === nb.nextStop ? nb.eta : null;
        const destCode = lock.campus ? (lock.line.loop ? '' : lock.line.last) : nb.destCode;
        Object.assign(b, {
          group: nb.group, svc: nb.svc, label: nb.label, operator: nb.operator, opCls: nb.opCls, color: nb.color, fg: nb.fg,
          type: nb.type, load: nb.load, feature: nb.feature, destCode, nextStop, eta,
          plate: nb.plate || '', campus: nb.campus, seen: now, stops: nb.stops || null, raw: nb, missed: 0,
        });
        return;
      }
      if (b) b.line = null;
      const snap = snapForBus(nb);
      let tgt = snap ? { lat: snap.lat, lng: snap.lng } : { lat: nb.lat, lng: nb.lng };
      if (b && nb.heading == null) {
        const mv = metres(b.cur.lat, b.cur.lng, tgt.lat, tgt.lng);
        const turn = mv > 1 ? Math.abs(((bearing(b.cur.lat, b.cur.lng, tgt.lat, tgt.lng) - b.heading + 540) % 360) - 180) : 0;
        if (mv < 25 || (turn > 120 && mv < 200)) tgt = { lat: b.cur.lat, lng: b.cur.lng };
      }
      if (!b) {
        let heading = nb.heading;
        if (heading == null && nb.nextStop) {
          const st = typeof stopByCode === 'function' ? stopByCode(nb.nextStop) : null;
          const sl = parseFloat(st?.Latitude), sg = parseFloat(st?.Longitude);
          if (isFinite(sl) && isFinite(sg) && metres(nb.lat, nb.lng, sl, sg) > 15) heading = bearing(nb.lat, nb.lng, sl, sg);
        }
        if (snap && nb.heading == null) {
          const road = bearing(snap.a.lat, snap.a.lng, snap.b.lat, snap.b.lng);
          const off = heading == null ? 0 : Math.abs(((heading - road + 540) % 360) - 180);
          heading = off > 90 ? (road + 180) % 360 : road;
        }
        b = { id: 'b' + (++M.seq), from: { ...tgt }, to: { ...tgt }, cur: { ...tgt }, heading: heading ?? 0, headTo: heading ?? 0, headFinal: null, path: null, t0: now, dur: 1 };
        M.buses.set(b.id, b);
      } else {
        const moved = metres(b.cur.lat, b.cur.lng, tgt.lat, tgt.lng);
        b.from = { lat: b.cur.lat, lng: b.cur.lng };
        b.to = tgt;
        b.t0 = now;
        b.dur = moved > 4 ? POLL_MS : 1;
        b.path = null;
        if (snap && moved > 6 && moved < 1500 && tgt.lat === snap.lat && tgt.lng === snap.lng) {
          const start = roadSnap(b.cur.lat, b.cur.lng, SNAP_M);
          if (start) b.path = roadRoute(start, snap, moved * 2.5 + 150);
        }
        b.headFinal = nb.heading;
        if (!b.path) b.headTo = nb.heading != null ? nb.heading : (moved > 12 ? bearing(b.cur.lat, b.cur.lng, tgt.lat, tgt.lng) : b.heading);
      }
      Object.assign(b, {
        group: nb.group, svc: nb.svc, label: nb.label, operator: nb.operator, opCls: nb.opCls, color: nb.color, fg: nb.fg,
        type: nb.type, load: nb.load, feature: nb.feature, destCode: nb.destCode, nextStop: nb.nextStop, eta: nb.eta,
        plate: nb.plate || '', campus: nb.campus, seen: now, stops: nb.stops || null, raw: nb,
      });
    });
    for (const [id, b] of M.buses) {
      if (b.seen === now) continue;
      let gone = now - b.seen > BUS_TTL_MS;
      if (!gone && b.campus) gone = campusPolled.has(b.group);
      if (!gone && b.stops) for (const st of b.stops) if (polledStops.has(st)) { gone = true; break; }
      if (gone && b.line && !b.missed && now - b.seen <= BUS_TTL_MS) { b.missed = 1; continue; }
      if (gone) M.buses.delete(id);
    }
    const kept = [...M.buses.values()].filter(b => !b.campus && b.seen === now);
    for (const [id, b] of M.buses) {
      if (b.campus || b.seen === now) continue;
      if (kept.some(k => k.group === b.group && metres(k.to.lat, k.to.lng, b.to.lat, b.to.lng) < SAME_BUS_M)) M.buses.delete(id);
    }
    if (M.sel?.kind === 'bus') {
      if (M.buses.has(M.sel.id)) renderBusSheet(M.buses.get(M.sel.id));
      else closeSheet();
    }
    M.dirty = true;
    startLoop();
  }

  function pickStops() {
    const map = M.map, b = map.getBounds(), c = map.getCenter();
    const w = b.getWest(), e = b.getEast(), s = b.getSouth(), n = b.getNorth();
    const inView = [];
    for (const st of M.stops) {
      if (!st.lta || st.lng < w || st.lng > e || st.lat < s || st.lat > n) continue;
      const dx = st.lng - c.lng, dy = st.lat - c.lat;
      inView.push([dx * dx + dy * dy, st]);
    }
    inView.sort((a, b2) => a[0] - b2[0]);
    return inView.slice(0, MAX_POLL_STOPS).map(x => x[1]);
  }

  // Arrivals for all polled stops in one request, shaped like Promise.allSettled(). Falls back to one request
  // per stop when the deployed Worker has no BusArrivals endpoint (it answers 400).
  let batchArrivals = true;
  async function fetchArrivals(codes) {
    if (batchArrivals && codes.length > 1) {
      try {
        const res = await fetch(`${PROXY_URL}?endpoint=BusArrivals&stops=${codes.join(',')}`, { headers: await getProxyHeaders() });
        if (res.status !== 400) {
          const got = res.ok ? (await res.json()).stops : {};
          return codes.map(c => got[c]?.Services ? { status: 'fulfilled', value: { Services: got[c].Services } } : { status: 'rejected' });
        }
        batchArrivals = false;
      } catch (e) { return codes.map(() => ({ status: 'rejected' })); }
    }
    return Promise.allSettled(codes.map(c => fetchLTA(c)));
  }

  async function poll() {
    if (!M.open || !M.ready || M.polling || document.hidden || M.offscreen) return;
    if (M.map.getZoom() < BUS_MIN_ZOOM) {
      if (M.buses.size) {
        M.buses.clear(); M.lastUpdate = 0;
        if (M.sel?.kind === 'bus') closeSheet();
        M.dirty = true; startLoop();
      }
      updateHud();
      return;
    }
    M.polling = true; M.lastPoll = Date.now();
    try {
      const stops = pickStops();
      const c = M.map.getCenter();
      const [ltaRes, campus] = await Promise.all([
        fetchArrivals(stops.map(st => st.code)),
        collectCampus({ lat: c.lat, lng: c.lng }).catch(() => []),
      ]);
      if (!M.open) return;
      const vb = M.map.getBounds(), padX = (vb.getEast() - vb.getWest()) * 0.35, padY = (vb.getNorth() - vb.getSouth()) * 0.35;
      const area = { w: vb.getWest() - padX, e: vb.getEast() + padX, s: vb.getSouth() - padY, n: vb.getNorth() + padY };
      const incoming = collectLta(ltaRes, stops, area).concat(campus);
      const anyOk = ltaRes.some(r => r.status === 'fulfilled') || campus.length || !stops.length;
      if (anyOk) {
        const polledStops = new Set(stops.filter((st, i) => ltaRes[i].status === 'fulfilled').map(st => st.code));
        mergeBuses(incoming, polledStops, new Set(campus.map(b => b.group)));
        M.lastUpdate = Date.now();
      }
      updateHud();
    } finally { M.polling = false; }
  }

  function schedulePoll(delay) {
    clearTimeout(M.moveTimer);
    M.moveTimer = setTimeout(() => {
      const wait = POLL_MIN_GAP_MS - (Date.now() - M.lastPoll);
      if (wait > 0) return schedulePoll(wait);
      poll();
    }, delay);
  }

  function startTimers() {
    stopTimers();
    M.pollTimer = setInterval(poll, POLL_MS);
    M.hudTimer = setInterval(updateHud, 1000);
    schedulePoll(300);
  }
  function stopTimers() {
    clearInterval(M.pollTimer); clearInterval(M.hudTimer); clearTimeout(M.moveTimer); clearTimeout(M.roadTimer);
    M.pollTimer = M.hudTimer = M.moveTimer = null;
    cancelAnimationFrame(M.raf); M.raf = 0;
  }

  function localPoly(pts, lat, lng, cosLat, sinH, cosH) {
    const ring = pts.map(([x, y]) => {
      const east = x * sinH - y * cosH, north = x * cosH + y * sinH;
      return [lng + east / (111320 * cosLat), lat + north / 110540];
    });
    ring.push(ring[0]);
    return ring;
  }
  function roundedRect(L, W, r) {
    const hx = L / 2 - r, hy = W / 2 - r, pts = [];
    for (const [cx, cy, a0] of [[hx, hy, 0], [-hx, hy, 90], [-hx, -hy, 180], [hx, -hy, 270]]) {
      for (let i = 0; i <= 3; i++) { const a = toRad(a0 + i * 30); pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    }
    return pts;
  }
  function box(cx, cy, l, w) { return [[cx + l / 2, cy + w / 2], [cx - l / 2, cy + w / 2], [cx - l / 2, cy - w / 2], [cx + l / 2, cy - w / 2]]; }
  function tint(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const ch = s => { const v = (n >> s) & 255; return Math.round(v + (255 - v) * amt); };
    return '#' + [16, 8, 0].map(s => ch(s).toString(16).padStart(2, '0')).join('');
  }

  const LIVERY = { green: '#8FD42A', pod: '#7CC21F', glass: '#1E2A32', silver: '#DADFE3', black: '#15191C', wheel: '#1A1A1E', joint: '#3B3F44', led: '#FF9A1F', head: '#FFF4B8', tail: '#E5332A' };

  const CAMPUS_LIVERY = {
    'op-ntu': { body: '#1F56D8', roof: '#1A3FB0', pod: '#15338C', stripe: '#3FC1F0', bumper: '#E0263C', led: '#FFC247', rear: '#2E8FF0', mid: '#2566E4', cap: '#2F5BEA' },
    'op-nus': { body: '#F28A1C', roof: '#2458C9', pod: '#1B449C', stripe: '#F28A1C', bumper: '#F28A1C', led: '#FF5A4D' },
  };

  let CAP_N = 3;
  function capsule(x0, x1, W, rBack, rFront) {
    const hy = W / 2, pts = [];
    for (const [cx, cy, a0, r] of [[x1 - rFront, hy - rFront, 0, rFront], [x0 + rBack, hy - rBack, 90, rBack], [x0 + rBack, -(hy - rBack), 180, rBack], [x1 - rFront, -(hy - rFront), 270, rFront]]) {
      if (!r) { pts.push([cx, cy]); continue; }
      for (let i = 0; i <= CAP_N; i++) { const a = toRad(a0 + i * 90 / CAP_N); pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    }
    return pts;
  }

  function busFrame(lat, lng, heading) {
    return { lat, lng, cosLat: Math.cos(toRad(lat)), sinH: Math.sin(toRad(heading)), cosH: Math.cos(toRad(heading)) };
  }
  function framePoint(f, x, k) {
    return { lat: f.lat + (x * k * f.cosH) / 110540, lng: f.lng + (x * k * f.sinH) / (111320 * f.cosLat) };
  }

  function busSection(add, f, o) {
    const { x0, x1, W, body, dd, front, rear, wheels } = o;
    const rb = rear ? 0.9 : 0.25, rf = front ? 1.0 : 0.25;
    const full = capsule(x0, x1, W, rb, rf);
    const cap = rear ? 1.0 : 0;
    const glassBand = (base, top) => {
      if (cap) {
        add(f, capsule(x0, x0 + cap, W, rb, 0), base, top, body);
        add(f, capsule(x0 + cap, x1, W, 0, rf), base, top, LIVERY.glass);
      } else add(f, full, base, top, LIVERY.glass);
    };
    for (const wx of wheels) for (const sy of [1, -1]) {
      add(f, box(wx, sy * (W / 2 - 0.2), 1.6, 0.9), 0, 1.45, LIVERY.wheel);
      if (o.detail) add(f, box(wx, sy * (W / 2 + 0.3), 0.75, 0.14), 0.35, 1.1, LIVERY.silver);
    }
    let top;
    if (dd) {
      const nose = front ? 1.3 : 0;
      add(f, full, 0.6, 2.0, body);
      add(f, full, 2.0, 2.15, LIVERY.silver);
      glassBand(2.15, 3.55);
      if (nose) {
        add(f, capsule(x0, x1 - nose, W, rb, 0), 3.55, 4.4, body);
        add(f, capsule(x1 - nose, x1, W, 0, rf), 3.55, 4.4, LIVERY.black);
      } else add(f, full, 3.55, 4.4, body);
      glassBand(4.4, 5.85);
      if (nose) {
        add(f, capsule(x0, x1 - nose * 1.7, W, rb, 0), 5.85, 6.25, body);
        add(f, capsule(x1 - nose * 1.7, x1, W, 0, rf), 5.85, 6.25, LIVERY.black);
      } else add(f, full, 5.85, 6.25, body);
      top = 6.25;
      if (front) add(f, box(x1 + 0.04, 0, 0.14, W * 0.6), 3.7, 4.25, LIVERY.led);
    } else {
      const c = o.campus, len = x1 - x0, d = !!(o.detail && c);
      if (c && front) {
        const nose = 1.1, bumperTop = d ? 1.6 : 1.25;
        if (d && c.rear) {
          const s1 = x0 + len * 0.36, s2 = x0 + len * 0.5;
          add(f, capsule(x0, s1, W, rb, 0), 0.6, 2.2, c.rear);
          add(f, capsule(s1, s2, W, 0, 0), 0.6, 2.2, c.mid || body);
          add(f, capsule(s2, x1 - nose, W, 0, 0), 0.6, 2.2, body);
        } else add(f, capsule(x0, x1 - nose, W, rb, 0), 0.6, 2.2, body);
        add(f, capsule(x1 - nose, x1, W, 0, rf), 0.6, bumperTop, c.bumper);
        add(f, capsule(x1 - nose, x1, W, 0, rf), bumperTop, 2.2, LIVERY.black);
      } else add(f, full, 0.6, 2.2, body);
      add(f, full, 2.2, 2.38, c ? c.stripe : LIVERY.silver);
      glassBand(2.38, 4.15);
      if (d) for (const t of [0.2, 0.34, 0.48, 0.62]) add(f, box(x0 + len * t, 0, 0.16, W + 0.08), 2.38, 4.15, body);
      if (d && c.cap) {
        const cut = x1 - len * 0.2;
        add(f, capsule(x0, cut, W, rb, 0), 4.15, 4.5, c.roof);
        add(f, capsule(cut, x1, W, 0, rf), 4.15, 4.5, c.cap);
      } else add(f, full, 4.15, 4.5, c ? c.roof : body);
      top = 4.5;
      if (c) {
        const rearH = d ? 0.3 : 0.45, frontH = d ? 0.6 : 0.45;
        add(f, capsule(x0 + len * 0.08, x0 + len * 0.46, W * 0.7, 0.3, 0.3), top, top + rearH, c.pod);
        add(f, capsule(x0 + len * 0.52, x0 + len * 0.9, W * 0.7, 0.3, 0.3), top, top + frontH, c.pod);
      } else add(f, capsule(x0 + len * 0.3, x0 + len * 0.72, W * 0.62, 0.3, 0.3), top, top + 0.4, o.pod);
      if (d && front) for (const sy of [1, -1]) add(f, box(x1 - 0.9, sy * (W / 2 + 0.25), 0.3, 0.55), 2.5, 3.5, LIVERY.black);
      if (front) add(f, box(x1 + 0.04, 0, 0.14, W * 0.58), 3.55, 4.05, c ? c.led : LIVERY.led);
    }
    if (front) for (const sy of [1, -1]) add(f, box(x1 - 0.1, sy * W * 0.3, 0.4, 0.8), 0.95, 1.45, LIVERY.head);
    if (rear) for (const sy of [1, -1]) add(f, box(x0 + 0.1, sy * W * 0.32, 0.4, 0.6), 1.3, 1.8, LIVERY.tail);
  }

  // ---- NTU / NUS electric campus bus (Zhongtong-style, 10.5 m single deck) ----
  // Detailed model built from stacked extruded prisms. lvl 0 = far, 1 = mid (zoom >= 16), 2 = full detail (zoom >= 18).
  const NTU_LIVERY = {
    navy: '#0C2480', blue: '#1B46C8', blue2: '#2158D8', blue3: '#2B68E4', sky: '#27A9EA', ice: '#8EDEFB',
    roof: '#2147CC', pod: '#1B3BB0', podTop: '#2C52D2', glass: '#0F1923', glassHi: '#1E3041', door: '#182A3B',
    black: '#0A0C0F', pillar: '#0B1636', arch: '#05070D', tyre: '#2A2D33', rim: '#CBD2D8', hub: '#7C858D', chrome: '#D8DEE3',
    red: '#D4202E', white: '#FFFFFF', led: '#FFB02E', ledB: '#3DA5E8', head: '#D6E6F2', drl: '#8FD8F5',
    tail: '#E5332A', plate: '#F3F3F3', marker: '#FF9A1F', bolt: '#F7C32E',
    skirt: '#0C2480', belt: '#0C2480', rearPanel: '#27A9EA',
  };
  // NUS orange campus bus: same chassis, orange body, blue roof with an orange centre stripe
  const NUS_LIVERY = Object.assign({}, NTU_LIVERY, {
    blue: '#FF9626', skirt: '#EC8512', belt: '#D8760E', rearPanel: '#FF9626',
    roof: '#1F4DB8', pod: '#1B45A8', podTop: '#3568D0', pillar: '#2B2012', ledB: '#E5262A',
    stripe: '#FFA02E', navy: '#1A2F7A', crestRed: '#C8102E', ink: '#0F2F7A',
  });

  // letter glyphs for "NTU." as lists of [u, z, w, h] boxes in a 0.62 x 0.95 cell (u rightwards as read)
  const NTU_GLYPHS = {
    N: [[0, 0, .17, .95], [.45, 0, .17, .95], [.17, .66, .12, .29], [.25, .42, .12, .28], [.33, .2, .12, .28]],
    T: [[0, .78, .62, .17], [.225, 0, .17, .78]],
    U: [[0, .17, .17, .78], [.45, .17, .17, .78], [.1, 0, .42, .17]],
    '.': [[0, 0, .17, .17]],
    S: [[0, .78, .62, .17], [0, .5, .17, .28], [0, .39, .62, .17], [.45, .17, .17, .22], [0, 0, .62, .17]],
  };

  function campusBus(add, f, o) {
    const nus = o.kind === 'nus', C = nus ? NUS_LIVERY : NTU_LIVERY, lvl = o.lvl, W = 3.8, hw = W / 2;
    const x0 = -5.5, x1 = 5.5, L = x1 - x0, rb = 0.7, rf = 0.9, nose = 0.75;
    const wf = 2.85, wr = -2.8, arch = 0.85, archTop = 1.4;
    const full = capsule(x0, x1, W, rb, rf);
    const rect = (a, b, w = W) => capsule(a, b, w, 0, 0);

    // --- chassis / wheel wells ---
    add(f, capsule(x0 + 0.5, x1 - 1.1, W - 0.5, 0.3, 0.3), 0.3, archTop, C.arch);
    for (const wx of [wr, wf]) for (const s of [1, -1]) {
      const ty = s * (hw - 0.5);
      // round-ish tyre: three stacked slabs
      add(f, box(wx, ty, 0.85, 0.78), 0, 1.12, C.tyre);
      add(f, box(wx, ty, 1.2, 0.78), 0.14, 0.98, C.tyre);
      add(f, box(wx, ty, 1.04, 0.78), 0.05, 1.07, C.tyre);
      if (lvl >= 1) {
        const ry = s * (hw - 0.5 + 0.4);
        add(f, box(wx, ry, 0.62, 0.05), 0.2, 0.92, C.rim);
        add(f, box(wx, ry, 0.84, 0.05), 0.3, 0.82, C.rim);
        if (lvl >= 2) add(f, box(wx, s * (hw - 0.5 + 0.43), 0.3, 0.05), 0.46, 0.66, C.hub);
      }
    }

    // --- lower body between the wheel arches (0.45 .. archTop) ---
    const panel = nus ? [[x0, x1 - nose, C.blue, rb, 0]] : [[x0, -3.9, C.sky, rb, 0], [-3.9, -2.4, '#2A9AE6', 0, 0], [-2.4, -0.8, C.blue2, 0, 0], [-0.8, 1.2, C.blue3, 0, 0], [1.2, 2.2, C.blue2, 0, 0], [2.2, x1 - nose, C.blue, 0, 0]];
    const lowerSegs = [[x0, wr - arch], [wr + arch, wf - arch], [wf + arch, x1 - nose]];
    for (const [a, b] of lowerSegs) {
      add(f, capsule(a, b, W, a === x0 ? rb : 0, 0), 0.45, 0.95, C.skirt);
      for (const [pa, pb, col, r1] of panel) {
        const lo = Math.max(a, pa), hi2 = Math.min(b, pb);
        if (hi2 - lo > 0.01) add(f, capsule(lo, hi2, W, lo === x0 ? rb : 0, 0), 0.95, archTop, col);
      }
    }
    // main side panel above the arches (archTop .. 2.3): gradient from sky (rear) to royal blue (front)
    for (const [pa, pb, col, r1, r2] of panel) add(f, capsule(pa, pb, W, r1, r2), archTop, 2.3, col);
    // thin dark sill line under the windows
    add(f, full, 2.3, 2.38, C.belt);

    // --- front nose: red bumper, black fascia, windscreen, destination sign ---
    add(f, capsule(x1 - nose, x1, W, 0, rf), 0.45, 1.15, nus ? C.blue : C.red);
    if (nus) {                                                              // orange front corners, black centre fascia
      add(f, capsule(x1 - nose, x1, W, 0, rf), 1.15, 2.38, C.blue);
      add(f, box(x1 + 0.02, 0, 0.12, 2.1), 1.2, 2.38, C.black);
    } else add(f, capsule(x1 - nose, x1, W, 0, rf), 1.15, 2.38, C.black);
    add(f, capsule(x1 - nose, x1, W, 0, rf), 2.38, 3.35, C.glass);
    add(f, capsule(x1 - nose, x1, W, 0, rf), 3.35, 3.55, C.black);          // sign header; the roof curves over it from 3.55
    if (lvl >= 1) {
      // upper windscreen reflection band
      add(f, capsule(x1 - 0.25, x1 - 0.02, W - 0.6, 0, 0.7), 3.0, 3.35, C.glassHi);
      // destination LED (amber text bar + blue route box)
      add(f, box(x1 + 0.03, 0, 0.1, 1.55), 3.38, 3.53, '#050505');
      const ls = nus ? -1 : 1;                                           // route box sits on the viewer's left for NUS, right for NTU
      add(f, box(x1 + 0.05, -0.12 * ls, 0.09, 1.25), 3.4, 3.5, C.led);
      add(f, box(x1 + 0.05, 0.73 * ls, 0.09, 0.42), 3.39, 3.51, C.ledB);
      // headlights + DRL
      for (const s of [1, -1]) {
        add(f, box(x1 - 0.12, s * 1.3, 0.3, 0.56), 1.6, 1.92, C.head);
        add(f, box(x1 - 0.07, s * 1.27, 0.3, 0.46), 1.92, 1.99, C.drl);
      }
      // chrome grille line + plate
      add(f, box(x1 + 0.03, 0, 0.08, 1.9), 1.6, 1.68, C.chrome);
      add(f, box(x1 + 0.03, 0, 0.1, 1.2), 0.62, 1.0, C.plate);
      add(f, box(x1 + 0.05, 0, 0.1, 1.08), 0.68, 0.95, C.black);
    }
    // windscreen pillars
    for (const s of [1, -1]) add(f, box(x1 - 0.55, s * (hw - 0.05), 0.5, 0.12), 2.38, 3.45, C.black);

    // --- side window band (2.38 .. 3.7) ---
    const rearSill = 2.85, rearEnd = -2.55;
    add(f, rect(x0 + 0.8, rearEnd), 2.38, rearSill, C.rearPanel);                  // solid rear-quarter panel
    add(f, rect(x0 + 0.8, rearEnd), rearSill, 3.7, C.glass);                 // stepped rear windows
    add(f, rect(rearEnd, x1 - nose), 2.38, 3.7, C.glass);                    // main window band
    add(f, capsule(x0, x0 + 0.8, W, rb, 0), 2.38, 3.7, C.rearPanel);               // rear wall
    // pillars / window dividers
    const pillars = lvl >= 1 ? [-4.5, -3.6, -2.55, -1.0, 0.55, 2.1, 3.7] : [-2.55, 0.55, 3.7];
    for (const px of pillars) add(f, box(px, 0, 0.1, W + 0.06), px < rearEnd ? rearSill : 2.38, 3.7, C.pillar);
    // lower window ledge shadow (seats / reflection)
    if (lvl >= 1) add(f, rect(rearEnd + 0.1, x1 - nose - 0.1, W + 0.02), 2.38, 2.6, C.glassHi);

    // --- roof: blue shell + two raised battery pods ---
    // roof shell: stacked, progressively inset layers so the front rolls down into the windscreen header
    // and the side / rear edges round off (a prism-only approximation of a curved roof)
    {
      const N = 7, rz = 0.05, f1 = t => 1 - Math.sqrt(1 - t * t);
      for (let i = 0; i < N; i++) {
        const t = (i + 0.5) / N, z0 = 3.55 + rz * i, z1 = z0 + rz;
        const dx = 0.6 * f1(t), dy = 0.28 * f1(t), dr = 0.3 * f1(t), wl = W - 2 * dy, rfl = Math.max(0.3, rf - dx * 0.6);
        if (z1 <= 3.7 + 1e-6) add(f, capsule(x1 - 1.0, x1 - dx, wl, 0, rfl), z0, z1, C.roof);   // front-only curved cap above the sign
        else add(f, capsule(x0 + dr, x1 - dx, wl, Math.max(0.25, rb - dr), rfl), z0, z1, C.roof);
      }
    }
    add(f, capsule(x0 + 0.2, x1 - 0.9, W - 0.7, rb - 0.2, 0.4), 3.9, 3.96, C.pod);
    if (nus) add(f, capsule(x0 + 0.3, x1 - 1.5, W - 0.95, 0.3, 0.3), 3.96, 3.99, C.stripe);
    const px0 = x0 + L * 0.13, px1 = x0 + L * 0.44, px2 = x0 + L * 0.46, px3 = x0 + L * 0.84;
    add(f, capsule(px0, px1, W * 0.7, 0.35, 0.35), 3.96, 4.2, C.pod);
    add(f, capsule(px2, px3, W * 0.7, 0.35, 0.35), 3.96, nus ? 4.22 : 4.36, C.pod);
    if (lvl >= 1) {
      add(f, capsule(px0 + 0.1, px1 - 0.1, W * 0.7 - 0.25, 0.3, 0.3), 4.2, 4.25, C.podTop);
      add(f, capsule(px2 + 0.1, px3 - 0.1, W * 0.7 - 0.25, 0.3, 0.3), nus ? 4.22 : 4.36, nus ? 4.27 : 4.41, C.podTop);
    }

    // --- mirrors ---
    for (const s of [1, -1]) {
      add(f, box(x1 - 0.55, s * (hw + 0.22), 0.14, 0.5), 3.2, 3.3, C.black);
      add(f, box(x1 - 0.6, s * (hw + 0.45), 0.2, 0.1), 2.45, 3.3, C.black);
    }

    // --- tail lights, rear window, rear plate ---
    for (const s of [1, -1]) add(f, box(x0 + 0.16, s * 1.5, 0.3, 0.5), 1.4, 2.1, C.tail);
    add(f, box(x0 + 0.04, 0, 0.1, W * 0.62), 2.72, 3.5, C.glass);
    if (lvl >= 1) add(f, box(x0 + 0.05, 0, 0.1, 1.0), 0.95, 1.3, C.plate);

    // --- three doors on the kerb (left) side: front, middle, rear ---
    const doors = [4.15, 1.25, -4.3];
    if (lvl >= 1) for (const dx of doors) {
      const dy = hw + 0.055;
      add(f, box(dx, dy, 1.0, 0.06), 0.72, 1.12, C.skirt);                    // door lower panel
      add(f, box(dx, dy, 1.0, 0.06), 1.12, 3.55, C.door);                    // glazed leaves
      add(f, box(dx, dy + 0.02, 1.0, 0.04), 3.45, 3.55, C.pillar);            // door header
      if (lvl >= 2) {
        add(f, box(dx, dy + 0.02, 0.07, 0.1), 0.72, 3.55, C.black);           // centre seam
        add(f, box(dx - 0.5, dy + 0.02, 0.07, 0.1), 0.72, 3.55, C.black);
        add(f, box(dx + 0.5, dy + 0.02, 0.07, 0.1), 0.72, 3.55, C.black);
      }
    }
    // electric badge panel behind the windscreen (both sides)
    if (lvl >= 1) for (const s of [1, -1]) {
      add(f, box(x1 - 1.1, s * (hw + 0.025), 0.5, 0.06), 3.0, 3.3, C.black);
      if (lvl >= 2) add(f, box(x1 - 1.1, s * (hw + 0.055), 0.12, 0.06), 3.05, 3.25, C.bolt);
    }

    if (lvl < 2) return;

    // --- full-detail side graphics ---
    for (const s of [1, -1]) {
      const dir = -s;                                    // reading direction along +x: right side reads forward, left side reads rearward
      const sy = hw + 0.015;
      const clear = x => !(s === 1 && doors.some(d => Math.abs(x - d) < 0.6));   // keep decals off the door leaves
      // marker lights
      for (const mx of [wf + 0.95, wr - 0.95, 0.2]) if (clear(mx)) add(f, box(mx, s * (hw + 0.02), 0.14, 0.06), 1.5, 1.62, C.marker);
      if (nus) {
        const xa = -2.6, xb = -0.5;                      // span of the crest + wordmark group
        const pos = c => dir > 0 ? xa + c : xb - c;
        // crest (shield) + "NUS" wordmark
        add(f, box(pos(0.22), s * (hw + 0.02), 0.44, 0.05), 1.55, 2.25, C.navy);
        add(f, box(pos(0.22), s * (hw + 0.045), 0.28, 0.05), 1.7, 2.1, C.crestRed);
        add(f, box(pos(0.22), s * (hw + 0.07), 0.14, 0.05), 1.82, 1.98, C.white);
        let cursor = 0.62;
        for (const ch of ['N', 'U', 'S']) {
          for (const [gu, gz, gw, gh] of NTU_GLYPHS[ch]) {
            add(f, box(pos(cursor + (gu + gw / 2) * 0.62), s * (hw + 0.025), gw * 0.62, 0.05), 1.75 + gz * 0.52, 1.75 + (gz + gh) * 0.52, C.ink);
          }
          cursor += 0.52;
        }
        // "National University / of Singapore" as fine letter ticks
        const sub = [['National University', 1.6, 1.67], ['of Singapore', 1.5, 1.57]];
        for (const [txt, zb, zt] of sub) {
          let c = 0.62;
          for (const ch of txt) { if (ch !== ' ') add(f, box(pos(c), s * (hw + 0.02), 0.05, 0.04), zb, zt, C.ink); c += 0.08; }
        }
        // rear engine-bay vents
        for (const vx of [-4.85, -4.3]) if (clear(vx)) add(f, box(vx, s * (hw + 0.02), 0.4, 0.04), 1.05, 1.3, C.black);
      } else {
        // cyan "smart campus building" wireframe at the rear
        for (let i = 0; i < 9; i++) if (clear(-5.0 + i * 0.4)) add(f, box(-5.0 + i * 0.4, s * sy, 0.05, 0.05), 1.0, 2.28, C.ice);
        const gx = s === 1 ? [-3.0, 1.7] : [-3.55, 3.3];              // left side stops short of the rear door
        for (const z of [1.3, 1.65, 2.0]) add(f, box(gx[0], s * (hw + 0.03), gx[1], 0.08), z, z + 0.05, C.ice);
        // facet highlights on the royal-blue panel
        add(f, box(-0.2, s * sy, 1.6, 0.05), 0.95, 1.12, C.blue3);
        if (clear(1.4)) add(f, box(1.4, s * sy, 1.1, 0.05), 1.5, 1.62, C.ice);
        // "NTU." on the window glass, reads correctly from both sides
        let u0 = -2.45 + (dir > 0 ? 0 : 1.9);
        let cursor = 0;
        for (const ch of ['N', 'T', 'U', '.']) {
          for (const [gu, gz, gw, gh] of NTU_GLYPHS[ch]) {
            const cu = cursor + gu + gw / 2;
            add(f, box(dir > 0 ? u0 + cu : u0 - cu, s * (hw + 0.025), gw, 0.06), 2.55 + gz * 0.85, 2.55 + (gz + gh) * 0.85, C.white);
          }
          cursor += (ch === '.' ? 0.3 : 0.82);
        }
        // slogan lines: "SMART CAMPUS," / "SMARTER THINKING" as letter blocks
        const rows = [['SMART CAMPUS,', 1.62, 1.9, 0.2], ['SMARTER THINKING', 1.2, 1.52, 0.2]];
        for (const [txt, zb, zt, adv] of rows) {
          let c = 0;
          for (const ch of txt) {
            const lx = dir > 0 ? -2.3 + c : -2.3 + (txt.length * adv) - c;
            if (ch !== ' ' && ch !== ',' && clear(lx)) add(f, box(lx, s * (hw + 0.02), 0.12, 0.05), zb, zt, C.white);
            c += adv;
          }
        }
      }
    }
  }

  // ---- Public bus models: SG♥BUS lime-green livery (single deck / double deck / bendy) ----
  // Same approach as campusBus: stacked extruded prisms. lvl 0 = far, 1 = mid (zoom >= 16), 2 = full detail (zoom >= 18).
  // Frame: +x forward, +y towards the kerb (left) side where the doors are.
  const PUB = {
    green: '#8FD42A', roof: '#9BDD33', pod: '#84C722', greenDk: '#74B91D', skirt: '#68A819',
    black: '#0B0E11', glass: '#18232B', glassHi: '#2B3C48', pillar: '#0F171C', door: '#142029',
    silver: '#D7DDE1', silverDk: '#9FA9B0', arch: '#05070A', tyre: '#25282D', rim: '#CDD4D9', hub: '#7D878F',
    led: '#FF8A1F', ledBg: '#070707', head: '#F2F6F9', drl: '#BFE6FF', tail: '#E5332A', plate: '#F3F3F3',
    marker: '#FF9A1F', ink: '#0E1316', heart: '#E5262A', white: '#FFFFFF', wc: '#2C6BD6', vent: '#1D2328',
    joint: '#17191C', rib: '#0A0B0D', ribHi: '#2A2724',
  };
  const PUB_OPS = { SBST: ['SBS Transit', '#D5202F'], SMRT: ['SMRT', '#E2231A'], TTS: ['Tower Transit', '#1F7A33'], GAS: ['Go-Ahead', '#0E3B5B'] };
  // "SG♥BUS" decal glyphs, same [u, z, w, h] box format and 0.62 x 0.95 cell as NTU_GLYPHS
  const HEART_ROWS = [[1, 4, 5, 8], [0, 9], [0, 9], [0, 9], [1, 8], [2, 7], [3, 6], [4, 5]];
  const PUB_GLYPHS = Object.assign({}, NTU_GLYPHS, {
    G: [[0, .17, .17, .61], [.1, .78, .52, .17], [.1, 0, .52, .17], [.45, .17, .17, .3], [.28, .3, .34, .15]],
    B: [[0, 0, .17, .95], [.1, .78, .4, .17], [.1, .39, .4, .17], [.1, 0, .4, .17], [.45, .56, .17, .26], [.45, .17, .17, .24]],
    '*': HEART_ROWS.map((r, i) => {
      const z = (7 - i) * 0.95 / 8, u = c => c * 0.62 / 9, out = [];
      for (let j = 0; j < r.length; j += 2) out.push([u(r[j]), z, u(r[j + 1]) - u(r[j]), 0.95 / 8]);
      return out;
    }).flat(),
  });
  // seven-segment strokes (a top, b upper right, c lower right, d bottom, e lower left, f upper left, g middle) for the LED route number
  const SEG7 = {
    0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg',
    A: 'abcefg', B: 'cdefg', C: 'adef', D: 'bcdeg', E: 'adefg', F: 'aefg', G: 'acdef', H: 'bcefg', J: 'bcde', K: 'efg', L: 'def', M: 'abcef',
    N: 'ceg', P: 'abefg', R: 'efg', S: 'acdfg', T: 'defg', U: 'bcdef', W: 'bcdef', X: 'bcefg', Y: 'bcdfg', Z: 'abdeg',
  };

  // wheels as stacked slabs whose chord follows a circle (smooth round profile)
  function pubTyres(add, f, o, th) {
    const hw = o.W / 2, lvl = o.lvl, R = th / 2;
    const disc = (wx, y, wd, rad, m, col) => {
      for (let j = 0; j < m; j++) {
        const dz = -rad + (j + 0.5) * 2 * rad / m;
        add(f, box(wx, y, 2 * Math.sqrt(Math.max(0.0004, rad * rad - dz * dz)), wd), R - rad + j * 2 * rad / m, R - rad + (j + 1) * 2 * rad / m, col);
      }
    };
    for (const wx of o.wheels) for (const s of [1, -1]) {
      disc(wx, s * (hw - 0.5), 0.8, R, lvl >= 2 ? 9 : lvl >= 1 ? 6 : 3, PUB.tyre);
      if (lvl >= 1) {
        disc(wx, s * (hw - 0.1), 0.05, R * 0.74, lvl >= 2 ? 7 : 4, PUB.rim);
        if (lvl >= 2) disc(wx, s * (hw - 0.07), 0.05, R * 0.3, 3, PUB.hub);
      }
    }
  }
  // raked windscreen: slices that step back with height (smoother than a vertical pane)
  function pubGlass(add, f, o, xb, x1, rf, z0, z1, rk, divider) {
    const lvl = o.lvl, ms = lvl >= 2 ? 7 : lvl >= 1 ? 4 : 1, gh = (z1 - z0) / ms, k = lvl >= 1 ? rk : 0;
    for (let i = 0; i < ms; i++) {
      const a = z0 + i * gh, xf = x1 - k * (i + 1) / ms;
      add(f, capsule(xb, xf, o.W, 0, Math.max(0.3, rf - (x1 - xf))), a, a + gh, lvl >= 1 && i === ms - 1 ? PUB.glassHi : PUB.glass);
      if (divider && lvl >= 1) add(f, box(xf + 0.02, 0, 0.1, 0.1), a, a + gh, PUB.black);
    }
    return x1 - k;
  }

  // wheel-arch aware lower body: dark skirt + green panel between the arches (up to archTop)
  function pubLower(add, f, o, xb, archTop) {
    const { x0, W, wheels } = o, arch = 0.85;
    const rb = o.rear ? 0.7 : 0;
    const archs = wheels.map(w => [w - arch, w + arch]).sort((p, q) => p[0] - q[0]);
    const segs = []; let cur = x0;
    for (const [a, b] of archs) { if (a > cur) segs.push([cur, Math.min(a, xb)]); cur = Math.max(cur, b); }
    if (cur < xb) segs.push([cur, xb]);
    for (const [a, b] of segs) {
      if (b - a < 0.02) continue;
      add(f, capsule(a, b, W, a === x0 ? rb : 0, 0), 0.45, 0.95, PUB.skirt);
      add(f, capsule(a, b, W, a === x0 ? rb : 0, 0), 0.95, archTop, PUB.green);
    }
  }

  // LED destination sign: black panel, text bars on the left, route number (seven-segment) on the right
  function pubSign(add, f, o, xs, z0, z1) {
    const lvl = o.lvl, sw = o.W * 0.8, h = z1 - z0, label = String(o.label || '').toUpperCase().slice(0, 4);
    add(f, box(xs + 0.03, 0, 0.1, sw), z0, z1, PUB.ledBg);
    const zc0 = z0 + h * 0.16, zc1 = z1 - h * 0.16, dh = zc1 - zc0;
    if (lvl < 1) { add(f, box(xs + 0.05, 0, 0.08, sw * 0.7), zc0 + dh * 0.15, zc1 - dh * 0.15, PUB.led); return; }
    const dw = dh * 0.52, adv = dw * 1.32, n = Math.max(1, label.length), nw = n * adv - (adv - dw), yR = sw / 2 - 0.12;
    const yL = -sw / 2 + 0.12, tr = yR - nw - 0.16;
    if (lvl < 2) {
      add(f, box(xs + 0.05, yR - nw / 2, 0.08, nw), zc0, zc1, PUB.led);
      add(f, box(xs + 0.05, (yL + tr) / 2, 0.08, tr - yL), zc0 + dh * 0.3, zc1 - dh * 0.3, PUB.led);
      return;
    }
    // two lines of destination text as word blocks
    const words = [[0, .32], [.38, .2], [.64, .36]], span = tr - yL;
    for (const [rz0, rz1, off] of [[zc0, zc0 + dh * 0.38, 0], [zc1 - dh * 0.38, zc1, 0.06]]) {
      for (const [wa, wb] of words) {
        const a = yL + span * Math.min(1, wa + off), b = yL + span * Math.min(1, wb + off);
        if (b - a > 0.04) add(f, box(xs + 0.05, (a + b) / 2, 0.08, b - a), rz0, rz1, PUB.led);
      }
    }
    const st = Math.max(0.025, dw * 0.2);
    for (let i = 0; i < label.length; i++) {
      const segs = SEG7[label[i]] || 'g', yc = yR - nw + i * adv + dw / 2;
      const seg = { a: [0, dh - st, dw, st], b: [dw - st, dh / 2, st, dh / 2], c: [dw - st, 0, st, dh / 2], d: [0, 0, dw, st], e: [0, 0, st, dh / 2], f: [0, dh / 2, st, dh / 2], g: [0, dh / 2 - st / 2, dw, st] };
      for (const k of segs) { const [u, z, w, hh] = seg[k]; add(f, box(xs + 0.06, yc - dw / 2 + u + w / 2, 0.06, w), zc0 + z, zc0 + z + hh, PUB.led); }
    }
  }

  // "SG♥BUS" lettering, centred on xc, on side s (+1 kerb side, -1 offside)
  function pubDecal(add, f, o, s, xc, z0, h) {
    const hw = o.W / 2, dir = -s, k = h / 0.95, adv = 0.8 * k, chars = ['S', 'G', '*', 'B', 'U', 'S'];
    const total = chars.length * adv - 0.18 * k, y = s * (hw + 0.02);
    let cursor = 0;
    for (const ch of chars) {
      for (const [gu, gz, gw, gh] of PUB_GLYPHS[ch]) {
        const c = cursor + (gu + gw / 2) * k - total / 2;
        add(f, box(xc + dir * c, y, Math.max(0.03, gw * k), 0.05), z0 + gz * k, z0 + (gz + gh) * k, ch === '*' ? PUB.heart : PUB.ink);
      }
      cursor += adv;
    }
    add(f, box(xc, s * (hw + 0.02), total * 0.92, 0.05), z0 - 0.11, z0 - 0.07, PUB.ink);           // "Moving Ahead Together" line
  }
  // operator name as letter ticks (same trick as the NUS subtitle)
  function pubMark(add, f, o, s, xc, z0, h) {
    const op = PUB_OPS[o.op]; if (!op) return;
    const dir = -s, step = 0.085, total = op[0].length * step, hw = o.W / 2;
    let c = 0;
    for (const ch of op[0]) {
      if (ch !== ' ') add(f, box(xc + dir * (c - total / 2), s * (hw + 0.02), 0.05, 0.04), z0, z0 + h, op[1]);
      c += step;
    }
  }
  function pubDoors(add, f, o, doors, hw, z0, glassLo, glassHi, hdr) {
    const lvl = o.lvl; if (lvl < 1) return;
    for (const dx of doors) {
      const dy = hw + 0.055;
      add(f, box(dx, dy, 1.0, 0.06), z0, glassLo, PUB.greenDk);
      add(f, box(dx, dy, 1.0, 0.06), glassLo, glassHi, PUB.door);
      add(f, box(dx, dy + 0.02, 1.0, 0.04), glassHi, hdr, PUB.black);
      if (lvl >= 2) {
        for (const ox of [0, -0.5, 0.5]) add(f, box(dx + ox, dy + 0.02, 0.07, 0.1), z0, hdr, PUB.black);
        add(f, box(dx, dy + 0.03, 0.9, 0.04), glassLo + 0.04, glassLo + 0.1, PUB.silverDk);            // door sill rail
      }
    }
  }
  // wheelchair sticker + plate + badge on the green fascia
  function pubFascia(add, f, o, xs, z0, z1, wcZ) {
    const hw = o.W / 2, lvl = o.lvl;
    for (const s of [1, -1]) {
      add(f, box(xs - 0.1, s * (o.W * 0.3), 0.4, 0.82), z0 + 0.15, z0 + 0.62, PUB.head);               // headlight
      if (lvl >= 1) add(f, box(xs - 0.05, s * (o.W * 0.3), 0.4, 0.74), z0 + 0.62, z0 + 0.68, PUB.drl);
    }
    if (lvl < 1) return;
    add(f, box(xs + 0.03, 0, 0.09, 1.7), z0 + 0.08, z0 + 0.4, PUB.black);                                // lower intake
    add(f, box(xs + 0.03, 0, 0.1, 1.1), z1 - 0.34, z1 - 0.06, PUB.plate);                                // plate
    add(f, box(xs + 0.05, 0, 0.1, 0.98), z1 - 0.3, z1 - 0.1, PUB.black);
    if (lvl >= 2) {
      add(f, box(xs + 0.03, 0, 0.07, 0.5), z0 + 0.55, z0 + 0.72, PUB.silver);                           // badge
      add(f, box(xs + 0.03, hw - 0.4, 0.07, 0.34), wcZ, wcZ + 0.34, PUB.wc);                            // wheelchair sticker
      add(f, box(xs + 0.05, hw - 0.4, 0.07, 0.14), wcZ + 0.06, wcZ + 0.28, PUB.white);
    }
  }

  // Single-deck section. Used for the whole SD bus and for each half of the bendy.
  function pubSD(add, f, o) {
    const C = PUB, lvl = o.lvl, W = o.W, hw = W / 2, { x0, x1, wheels } = o, front = !!o.front, rear = !!o.rear;
    const rb = rear ? 0.7 : 0, rf = front ? 0.9 : 0, nose = front ? 0.85 : 0, xb = x1 - nose, archTop = 1.45;
    const cap = (a, b, z0, z1, col, wd = W) => add(f, capsule(a, b, wd, a === x0 ? rb : 0, b === x1 ? rf : 0), z0, z1, col);
    add(f, capsule(x0 + (rear ? 0.5 : 0), x1 - (front ? 1.1 : 0), W - 0.5, rear ? 0.3 : 0, front ? 0.3 : 0), 0.3, archTop, C.arch);
    pubTyres(add, f, o, 1.2);
    pubLower(add, f, o, xb, archTop);
    cap(x0, xb, archTop, 1.55, C.green);
    cap(x0, x1, 1.55, 1.65, C.silver);                                              // silver belt line under the windows
    // --- side windows 1.65 .. 3.5 ---
    const g0 = rear ? x0 + 0.7 : x0;
    if (rear) cap(x0, x0 + 0.7, 1.65, 3.5, C.green);
    cap(g0, xb, 1.65, 3.5, C.glass);
    if (lvl >= 1) cap(g0, xb, 1.65, 1.92, C.glassHi);                                // seat-back / ledge reflection
    if (lvl >= 1) {
      const px = [];
      for (let x = g0 + 0.5; x < xb - 0.2; x += 1.18) if (!o.doors.some(d => Math.abs(x - d) < 0.68)) px.push(x);
      for (const x of (lvl >= 2 ? px : px.filter((_, i) => i % 2 === 0))) add(f, box(x, 0, 0.1, W + 0.06), 1.65, 3.5, C.pillar);
    }
    cap(x0, xb, 3.5, 3.6, C.green);                                                  // roof header
    // --- front: spoiler, green fascia, windscreen, LED sign ---
    if (front) {
      cap(xb, x1, 0.45, 0.8, C.black);
      cap(xb, x1, 0.8, 1.55, C.green);
      const xt = pubGlass(add, f, o, xb, x1, rf, 1.65, 3.3, 0.3, true);
      add(f, capsule(xb, xt, W, 0, Math.max(0.3, rf - (x1 - xt))), 3.3, 3.6, C.black);
      if (lvl >= 1) for (const s of [1, -1]) add(f, box(xb + 0.05, s * (hw - 0.05), 0.5, 0.12), 1.65, 3.3, C.black);   // A-pillars
      pubSign(add, f, o, xt, 3.34, 3.56);
      pubFascia(add, f, o, x1, 0.8, 1.55, 1.72);
      for (const s of [1, -1]) {                                                     // mirrors
        add(f, box(xb - 0.1, s * (hw + 0.22), 0.14, 0.5), 3.0, 3.1, C.black);
        add(f, box(xb - 0.12, s * (hw + 0.42), 0.2, 0.1), 2.0, 3.1, C.black);
      }
    }
    // --- rear ---
    if (rear) {
      for (const s of [1, -1]) add(f, box(x0 + 0.16, s * 1.45, 0.3, 0.5), 1.3, 2.0, C.tail);
      add(f, box(x0 + 0.04, 0, 0.1, W * 0.6), 2.3, 3.35, C.glass);
      if (lvl >= 1) {
        add(f, box(x0 + 0.05, 0, 0.1, 1.0), 0.95, 1.25, C.plate);
        for (const s of [1, -1]) add(f, box(x0 + 0.85, s * (hw + 0.02), 0.8, 0.05), 0.95, 2.2, C.vent);   // engine bay louvres
      }
      if (lvl >= 2) for (const s of [1, -1]) for (let i = 0; i < 4; i++) add(f, box(x0 + 0.85, s * (hw + 0.04), 0.8, 0.03), 1.05 + i * 0.25, 1.11 + i * 0.25, C.arch);
    }
    // --- doors on the kerb side ---
    pubDoors(add, f, o, o.doors, hw, 0.72, 1.2, 3.42, 3.52);
    // --- roof shell + A/C pods ---
    const N = lvl >= 2 ? 10 : lvl >= 1 ? 7 : 3, rz = 0.3 / N, f1 = t => 1 - Math.sqrt(1 - t * t);
    for (let i = 0; i < N; i++) {
      const t = (i + 0.5) / N, z0 = 3.6 + rz * i, dx = 0.55 * f1(t), dy = 0.26 * f1(t), dr = rear ? 0.3 * f1(t) : 0;
      add(f, capsule(x0 + dr, x1 - (front ? dx : 0), W - 2 * dy, rear ? Math.max(0.25, rb - dr) : 0, front ? Math.max(0.3, rf - dx * 0.6) : 0), z0, z0 + rz, C.roof);
    }
    const top = 3.9;
    for (const [a, b, h] of o.pods) {
      add(f, capsule(a, b, W * 0.62, 0.3, 0.3), top, top + h, C.pod);
      if (lvl >= 2) for (const s of [1, -1]) {
        add(f, box((a + b) / 2, s * (W * 0.31 + 0.01), b - a - 0.7, 0.04), top + 0.08, top + 0.15, C.vent);
        add(f, box((a + b) / 2, s * (W * 0.31 + 0.01), b - a - 0.7, 0.04), top + 0.22, top + 0.29, C.vent);
      }
    }
    // --- side graphics & markers ---
    if (lvl >= 2) {
      for (const s of [1, -1]) {
        for (const mx of o.markers) add(f, box(mx, s * (hw + 0.02), 0.14, 0.06), 1.5, 1.6, C.marker);
        for (const xc of (s === 1 ? o.decalL : o.decalR)) pubDecal(add, f, o, s, xc, o.decalZ, 0.4);
        for (const xc of (s === 1 ? o.markL : o.markR)) pubMark(add, f, o, s, xc, 0.78, 0.2);
      }
    }
  }

  // Double-deck section (MAN A95 style): tri-axle, silver trim lines, black upper-deck front, SG♥BUS on the green belt.
  function pubDD(add, f, o) {
    const C = PUB, lvl = o.lvl, W = o.W, hw = W / 2, x0 = -5.9, x1 = 5.9, rb = 0.7, rf = 0.9, nose = 0.9, xb = x1 - nose, archTop = 1.55;
    const oo = Object.assign({ x0, x1, rear: true, front: true }, o);
    const cap = (a, b, z0, z1, col, wd = W) => add(f, capsule(a, b, wd, a === x0 ? rb : 0, b === x1 ? rf : 0), z0, z1, col);
    add(f, capsule(x0 + 0.5, x1 - 1.1, W - 0.5, 0.3, 0.3), 0.3, archTop, C.arch);
    pubTyres(add, f, oo, 1.3);
    pubLower(add, f, oo, xb, archTop);
    cap(x0, xb, archTop, 1.75, C.green);
    cap(x0, x1, 1.75, 1.87, C.silver);
    // lower deck windows 1.87 .. 3.5
    cap(x0, x0 + 0.7, 1.87, 3.5, C.green);
    cap(x0 + 0.7, xb, 1.87, 3.5, C.glass);
    if (lvl >= 1) cap(x0 + 0.7, xb, 1.87, 2.12, C.glassHi);
    pubGlass(add, f, o, xb, x1, rf, 1.87, 3.5, 0.25, true);                          // lower-deck windscreen
    cap(x0, x1, 3.5, 3.6, C.silver);
    // green belt (decal band) 3.6 .. 4.25, black sign band on the nose
    cap(x0, xb, 3.6, 4.25, C.green);
    cap(xb, x1, 3.6, 4.25, C.black);
    cap(x0, x1, 4.25, 4.33, C.silver);
    // upper deck windows 4.33 .. 5.65
    cap(x0, x0 + 0.7, 4.33, 5.65, C.green);
    cap(x0 + 0.7, xb, 4.33, 5.65, C.glass);
    if (lvl >= 1) cap(x0 + 0.7, xb, 4.33, 4.58, C.glassHi);
    pubGlass(add, f, o, xb, x1, rf, 4.33, 5.65, 0.3, true);                          // upper-deck panoramic windscreen
    if (lvl >= 1) {
      const lo = [], up = [];
      for (let x = x0 + 1.2; x < xb - 0.2; x += 1.15) { up.push(x); if (!o.doors.some(d => Math.abs(x - d) < 0.68)) lo.push(x); }
      for (const x of (lvl >= 2 ? lo : lo.filter((_, i) => i % 2 === 0))) add(f, box(x, 0, 0.1, W + 0.06), 1.87, 3.5, C.pillar);
      for (const x of (lvl >= 2 ? up : up.filter((_, i) => i % 2 === 0))) add(f, box(x, 0, 0.1, W + 0.06), 4.33, 5.65, C.pillar);
      for (const s of [1, -1]) add(f, box(xb + 0.05, s * (hw - 0.05), 0.5, 0.12), 1.87, 5.65, C.black);   // A-pillars
    }
    // silver vertical swoosh behind the front face
    if (lvl >= 1) for (const s of [1, -1]) add(f, box(xb + 0.02, s * (hw + 0.015), 0.32, 0.06), 1.0, 5.65, C.silver);
    // front: spoiler, green fascia, LED sign
    cap(xb, x1, 0.45, 0.8, C.black);
    cap(xb, x1, 0.8, 1.75, C.green);
    pubSign(add, f, o, x1, 3.66, 4.2);
    pubFascia(add, f, oo, x1, 0.8, 1.75, 1.95);
    for (const s of [1, -1]) {                                                       // big mirrors
      add(f, box(xb - 0.1, s * (hw + 0.22), 0.14, 0.55), 3.0, 3.1, C.black);
      add(f, box(xb - 0.12, s * (hw + 0.45), 0.2, 0.1), 2.0, 3.1, C.black);
    }
    // rear
    for (const s of [1, -1]) add(f, box(x0 + 0.16, s * 1.5, 0.3, 0.5), 1.3, 2.0, C.tail);
    add(f, box(x0 + 0.04, 0, 0.1, W * 0.6), 2.3, 3.4, C.glass);
    add(f, box(x0 + 0.04, 0, 0.1, W * 0.6), 4.55, 5.55, C.glass);
    if (lvl >= 1) {
      add(f, box(x0 + 0.05, 0, 0.1, 1.0), 0.95, 1.25, C.plate);
      for (const s of [1, -1]) {
        add(f, box(x0 + 0.85, s * (hw + 0.02), 0.8, 0.05), 0.95, 3.0, C.vent);       // engine bay louvres
        if (lvl >= 2) for (let i = 0; i < 7; i++) add(f, box(x0 + 0.85, s * (hw + 0.04), 0.8, 0.03), 1.05 + i * 0.28, 1.11 + i * 0.28, C.arch);
      }
    }
    pubDoors(add, f, o, o.doors, hw, 0.72, 1.3, 3.42, 3.52);
    // roof shell: green, black dome over the front (upper deck panoramic cap)
    add(f, capsule(x0, xb, W, rb, 0), 5.65, 5.75, C.green);
    add(f, capsule(xb, x1, W, 0, rf), 5.65, 5.75, C.black);
    const N = lvl >= 2 ? 10 : lvl >= 1 ? 7 : 3, rz = 0.3 / N, f1 = t => 1 - Math.sqrt(1 - t * t), cut = x1 - 2.0;
    for (let i = 0; i < N; i++) {
      const t = (i + 0.5) / N, z0 = 5.75 + rz * i, dx = 0.55 * f1(t), dy = 0.26 * f1(t), dr = 0.3 * f1(t), wl = W - 2 * dy;
      add(f, capsule(x0 + dr, cut, wl, Math.max(0.25, rb - dr), 0), z0, z0 + rz, C.roof);
      add(f, capsule(cut, x1 - dx, wl, 0, Math.max(0.3, rf - dx * 0.6)), z0, z0 + rz, C.black);
    }
    const top = 6.05;
    add(f, capsule(x0 + 0.8, x0 + 3.9, W * 0.6, 0.3, 0.3), top, top + 0.28, C.pod);                  // rear A/C unit
    if (lvl >= 2) for (const s of [1, -1]) add(f, box(x0 + 2.35, s * (W * 0.3 + 0.01), 2.4, 0.04), top + 0.1, top + 0.2, C.vent);
    if (lvl >= 2) {
      for (const s of [1, -1]) {
        for (const mx of [3.9, -0.9, -5.4]) add(f, box(mx, s * (hw + 0.02), 0.14, 0.06), 1.6, 1.7, C.marker);
        for (const xc of (s === 1 ? o.decalL : o.decalR)) pubDecal(add, f, o, s, xc, 3.72, 0.42);
        for (const xc of (s === 1 ? o.markL : o.markR)) pubMark(add, f, o, s, xc, 1.25, 0.22);
      }
    }
  }

  // Bendy: dark ribbed bellows (accordion) bridging the two sections, with a roof turntable cover
  function pubJoint(add, f, o) {
    const W = o.W, lvl = o.lvl;
    add(f, capsule(-0.9, 0.9, W * 0.9, 0.2, 0.2), 0.7, 3.62, PUB.joint);
    if (lvl >= 1) {
      for (let i = 0; i < 6; i++) {
        const x = -0.72 + i * 0.29, wide = i % 2 === 0;
        add(f, box(x, 0, 0.13, W * (wide ? 0.97 : 0.92)), 0.72, 3.6, wide ? PUB.ribHi : PUB.rib);
      }
    }
    add(f, box(0, 0, 1.9, W * 0.84), 3.62, 3.72, PUB.rib);
    if (lvl >= 1) add(f, box(0, 0, 1.2, W * 0.5), 3.72, 3.78, PUB.glassHi);
  }

  function busParts(b, k, out, detail, hi) {
    const publicBus = !b.campus && b.opCls !== 'op-private';
    const campus = CAMPUS_LIVERY[b.opCls] || null;
    const body = campus ? campus.body : publicBus ? LIVERY.green : b.color;
    const pod = publicBus ? LIVERY.pod : tint(b.color, 0.25);
    const W = 4.2;
    const add = (f, pts, base, height, c) => out.push({
      type: 'Feature', properties: { id: b.id, b: base * k, h: height * k, c },
      geometry: { type: 'Polygon', coordinates: [localPoly(pts.map(([x, y]) => [x * k, y * k]), f.lat, f.lng, f.cosLat, f.sinH, f.cosH)] },
    });
    const main = busFrame(b.cur.lat, b.cur.lng, b.heading);
    if (publicBus) {
      CAP_N = hi ? 8 : detail ? 5 : 3;
      const base = { lvl: hi ? 2 : detail ? 1 : 0, label: b.label, op: b.operator };
      if (b.type === 'DD') {
        pubDD(add, main, Object.assign({ W: 4.0, wheels: [2.7, -2.6, -4.3], doors: [4.35, -0.05], decalL: [-1.0], decalR: [-1.0], markL: [1.2], markR: [0.0] }, base));
      } else if (b.type === 'BD') {
        const trail = b.trail ?? b.heading;
        const BW = 3.9;
        pubSD(add, main, Object.assign({ W: BW, x0: -1.4, x1: 8.4, front: true, rear: false, wheels: [5.6, 0.4], doors: [7.05, 2.9], pods: [[0.4, 4.4, 0.34]], markers: [4.2, -0.9], decalL: [], decalR: [3.4], decalZ: 0.85, markL: [], markR: [1.5] }, base));
        const pivot = framePoint(main, -2.1, k);
        const mid = busFrame(pivot.lat, pivot.lng, lerpAngle(trail, b.heading, 0.5));
        pubJoint(add, mid, Object.assign({ W: BW }, base));
        const back = busFrame(pivot.lat, pivot.lng, trail);
        pubSD(add, back, Object.assign({ W: BW, x0: -7.2, x1: -0.7, front: false, rear: true, wheels: [-4.6], doors: [-2.5], pods: [[-6.4, -2.7, 0.34]], markers: [-6.2], decalL: [], decalR: [-2.0], decalZ: 0.85, markL: [], markR: [] }, base));
      } else {
        pubSD(add, main, Object.assign({ W: 3.9, x0: -5.5, x1: 5.5, front: true, rear: true, wheels: [2.5, -3.1], doors: [4.0, 0.6], pods: [[-2.2, 2.4, 0.32]], markers: [-4.6, 1.5], decalL: [-1.15], decalR: [-0.9], decalZ: 0.85, markL: [], markR: [0.95] }, base));
      }
      CAP_N = 3;
    } else if (b.type === 'DD') {
      busSection(add, main, { detail, x0: -5.8, x1: 5.8, W, body, pod, dd: true, front: true, rear: true, wheels: [3.7, -2.3, -4.1] });
    } else if (b.type === 'BD') {
      const trail = b.trail ?? b.heading;
      busSection(add, main, { detail, x0: -1.4, x1: 8.4, W, body, pod, dd: false, front: true, rear: false, wheels: [6.0, 0.4] });
      const pivot = framePoint(main, -2.1, k);
      const mid = busFrame(pivot.lat, pivot.lng, lerpAngle(trail, b.heading, 0.5));
      add(mid, capsule(-0.9, 0.9, W * 0.9, 0.3, 0.3), 0.7, 4.4, LIVERY.joint);
      const back = busFrame(pivot.lat, pivot.lng, trail);
      busSection(add, back, { detail, x0: -7.2, x1: -0.7, W, body, pod, dd: false, front: false, rear: true, wheels: [-4.6] });
    } else if (b.opCls === 'op-ntu' || b.opCls === 'op-nus') {
      campusBus(add, main, { kind: b.opCls === 'op-nus' ? 'nus' : 'ntu', lvl: hi ? 2 : detail ? 1 : 0 });
    } else {
      busSection(add, main, { detail, x0: -5.5, x1: 5.5, W, body, pod, campus, dd: false, front: true, rear: true, wheels: [3.4, -3.2] });
    }
  }

  const MESH = { ok: true, gl: null, prog: null, loc: null, meshes: {}, baked: new Map(), textures: new Map(), signs: new Map(), list: [], k: 1, failed: false };
  const ATLAS = { size: 1024, left: [0, 0, 1024, 256], right: [0, 256, 1024, 256], roof: [0, 512, 1024, 128], front: [0, 704, 256, 256], rear: [256, 704, 256, 256], under: [528, 720, 32, 32] };
  const SHAPES = {
    SD: { x0: -6, x1: 6, W: 2.55, H: 2.85, z0: 0.3, front: true, rear: true, rake: 0.34, wheels: [3.3, -2.6], doors: [[4.3, 5.5], [-0.9, 0.5]], bands: [[0.95, 2.3]], pods: [[-2.6, 1.9, 1.7, 0.26]] },
    DD: { x0: -6.2, x1: 6.2, W: 2.55, H: 4.1, z0: 0.3, front: true, rear: true, rake: 0.2, wheels: [3.5, -2.4, -3.8], doors: [[4.5, 5.7], [-0.7, 0.7]], bands: [[0.95, 2.0], [2.55, 3.6]], pods: [] },
    BDf: { x0: -1.2, x1: 8.4, W: 2.55, H: 2.85, z0: 0.3, front: true, rear: false, rake: 0.34, wheels: [5.7, 0.1], doors: [[6.7, 7.9], [2.3, 3.7]], bands: [[0.95, 2.3]], pods: [[1.2, 5.2, 1.7, 0.26]] },
    BDr: { x0: -7.6, x1: -0.7, W: 2.55, H: 2.85, z0: 0.3, front: false, rear: true, rake: 0, wheels: [-4.9], doors: [[-3.4, -2.0]], bands: [[0.95, 2.3]], pods: [[-6.4, -2.6, 1.7, 0.26]] },
    CIT: { x0: -5.95, x1: 6.0, W: 2.55, H: 2.6, z0: 0.3, front: true, rear: true, rake: 0.2, wheels: [3.2, -2.65], doors: [[4.55, 5.75], [-1.85, -0.6]], bands: [[1.04, 2.33]], pods: [], crown: 0.1, roofFront: 0.12, roofRear: 0.07, dip: 0.3 },
    MDD: { x0: -5.7, x1: 5.75, W: 2.55, H: 4.1, z0: 0.3, front: true, rear: true, rake: 0.12, wheels: [3.15, -2.5, -3.85], doors: [[4.22, 5.4], [-1.35, -0.15]], bands: [[1.02, 2.3], [2.95, 3.88]], pods: [], crown: 0.06, roofFront: 0.08, roofRear: 0.05, pillar: [3.9, 4.12] },
    EV: { x0: -6, x1: 6, W: 2.55, H: 2.95, z0: 0.3, front: true, rear: true, rake: 0.3, wheels: [3.3, -2.9], doors: [[4.3, 5.5], [-0.8, 0.6]], bands: [[1.15, 2.35]], pods: [[-5.2, -0.4, 1.9, 0.3], [0.2, 4.6, 1.9, 0.3]], crown: 0.14, roofFront: 0.17, roofRear: 0.08 },
  };
  const LIVERIES = {
    pub: { body: '#8FD42A', roof: '#8FD42A', pod: '#7FC522', stripe: '#D5DADE', style: 'pub' },
    cit: { body: '#8FD42A', roof: '#8FD42A', pod: '#8FD42A', stripe: '#DCE1E4', style: 'cit' },
    mdd: { body: '#8FD42A', roof: '#8FD42A', pod: '#8FD42A', stripe: '#DCE1E4', style: 'mdd' },
    ntu: { body: '#1F56D8', roof: '#1A3FB0', pod: '#16348F', stripe: '#3FC1F0', style: 'ntu', accent: '#E0263C' },
    nus: { body: '#F28A1C', roof: '#2458C9', pod: '#1B449C', stripe: '#F28A1C', style: 'nus', accent: '#2458C9' },
  };
  const WHEEL_R = 0.48, WHEEL_W = 0.3;

  function sstep(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

  function axisSamples(h, r, inner, steps = [45, 30, 15]) {
    const out = [];
    for (const deg of steps) out.push(-(h - r) - r * Math.tan(toRad(deg)));
    for (let i = 0; i <= inner; i++) out.push(-(h - r) + (2 * (h - r) * i) / inner);
    for (const deg of [...steps].reverse()) out.push((h - r) + r * Math.tan(toRad(deg)));
    return out;
  }

  function buildBody(s, r, plain, steps) {
    const hx = (s.x1 - s.x0) / 2, cx = (s.x0 + s.x1) / 2, hy = s.W / 2, hz = s.H / 2, cz = s.z0 + hz;
    const half = [hx, hy, hz];
    const samp = [axisSamples(hx, r, plain ? 1 : Math.max(6, Math.round(hx * 1.6)), steps), axisSamples(hy, r, plain ? 1 : 2, steps), axisSamples(hz, r, plain ? 1 : 4, steps)];
    const pos = [], nrm = [], uv = [], idx = [];
    const region = (name, u, v) => { const [rx, ry, rw, rh] = ATLAS[name]; const pad = 1.5; return [(rx + pad + u * (rw - 2 * pad)) / ATLAS.size, (ry + pad + v * (rh - 2 * pad)) / ATLAS.size]; };
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3, c = (a + 2) % 3;
      for (const sign of [1, -1]) {
        const base = pos.length / 3, nb = samp[b].length, nc = samp[c].length;
        for (let i = 0; i < nb; i++) for (let j = 0; j < nc; j++) {
          const p = [0, 0, 0];
          p[a] = sign * half[a]; p[b] = samp[b][i]; p[c] = samp[c][j];
          const d = [0, 0, 0];
          let len = 0;
          for (let t = 0; t < 3; t++) { const q = Math.max(-(half[t] - r), Math.min(half[t] - r, p[t])); d[t] = p[t] - q; len += d[t] * d[t]; }
          len = Math.sqrt(len);
          const n = [d[0] / len, d[1] / len, d[2] / len];
          pos.push(p[0] - d[0] + n[0] * r, p[1] - d[1] + n[1] * r, p[2] - d[2] + n[2] * r);
          nrm.push(n[0], n[1], n[2]);
          const ux = (p[0] + hx) / (2 * hx), uy = (p[1] + hy) / (2 * hy), uz = 1 - (p[2] + hz) / (2 * hz);
          let t;
          if (a === 0) t = sign > 0 ? region('front', uy, uz) : region('rear', 1 - uy, uz);
          else if (a === 1) t = region(sign > 0 ? 'left' : 'right', ux, uz);
          else t = sign > 0 ? region('roof', ux, uy) : region('under', 0.5, 0.5);
          uv.push(t[0], t[1]);
        }
        for (let i = 0; i < nb - 1; i++) for (let j = 0; j < nc - 1; j++) {
          const v0 = base + i * nc + j, v1 = v0 + nc, v2 = v1 + 1, v3 = v0 + 1;
          idx.push(v0, v1, v2, v0, v2, v3);
        }
      }
    }
    const count = pos.length / 3;
    if (!plain) {
      const top = s.z0 + s.H, waist = s.z0 + 1.0;
      for (let v = 0; v < count; v++) {
        let x = pos[v * 3] + cx, y = pos[v * 3 + 1], z = pos[v * 3 + 2] + cz;
        const side = (y / hy) * (y / hy);
        if (s.front) {
          const f = sstep(s.x1 - 1.5, s.x1, x);
          x -= s.rake * f * Math.min(1, Math.max(0, (z - waist) / (top - waist)));
          x -= 0.22 * f * side;
          y *= 1 - 0.035 * f;
        }
        if (s.rear) {
          const f = sstep(s.x0 + 1.2, s.x0, x);
          x += 0.1 * f * side;
          y *= 1 - 0.02 * f;
        }
        const crown = sstep(top - 0.5, top, z);
        z += (s.crown || 0.05) * crown * (1 - side);                                                   // camber: roof centre higher than its edges
        if (s.roofFront && s.front) z -= s.roofFront * crown * sstep(s.x1 - 1.9, s.x1 - 0.25, x);      // roof rolls down into the windscreen header
        if (s.roofRear && s.rear) z -= s.roofRear * crown * sstep(s.x0 + 1.3, s.x0 + 0.1, x);          // and curves over the tail
        pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
      }
      const acc = new Map(), key = v => Math.round(pos[v * 3] * 500) + ',' + Math.round(pos[v * 3 + 1] * 500) + ',' + Math.round(pos[v * 3 + 2] * 500);
      for (let t = 0; t < idx.length; t += 3) {
        const [i0, i1, i2] = [idx[t], idx[t + 1], idx[t + 2]];
        const ax = pos[i1 * 3] - pos[i0 * 3], ay = pos[i1 * 3 + 1] - pos[i0 * 3 + 1], az = pos[i1 * 3 + 2] - pos[i0 * 3 + 2];
        const bx = pos[i2 * 3] - pos[i0 * 3], by = pos[i2 * 3 + 1] - pos[i0 * 3 + 1], bz = pos[i2 * 3 + 2] - pos[i0 * 3 + 2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        if (nx * nrm[i0 * 3] + ny * nrm[i0 * 3 + 1] + nz * nrm[i0 * 3 + 2] < 0) { nx = -nx; ny = -ny; nz = -nz; }
        for (const i of [i0, i1, i2]) {
          const k = key(i);
          let e = acc.get(k);
          if (!e) acc.set(k, e = [0, 0, 0]);
          e[0] += nx; e[1] += ny; e[2] += nz;
        }
      }
      for (let v = 0; v < count; v++) {
        const e = acc.get(key(v)), l = Math.hypot(e[0], e[1], e[2]) || 1;
        nrm[v * 3] = e[0] / l; nrm[v * 3 + 1] = e[1] / l; nrm[v * 3 + 2] = e[2] / l;
      }
    }
    return packMesh(pos, nrm, uv, idx);
  }

  function buildWheel() {
    const pos = [], nrm = [], uv = [], idx = [], N = 20;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2, cxs = Math.cos(a), sn = Math.sin(a);
      for (const y of [1, -1]) { pos.push(cxs, y, sn); nrm.push(cxs, 0, sn); uv.push(0, 0); }
    }
    for (let i = 0; i < N; i++) { const v = i * 2; idx.push(v, v + 1, v + 3, v, v + 3, v + 2); }
    for (const y of [1, -1]) {
      const c = pos.length / 3;
      pos.push(0, y, 0); nrm.push(0, y, 0); uv.push(0, 0);
      for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI * 2; pos.push(Math.cos(a), y, Math.sin(a)); nrm.push(0, y, 0); uv.push(0, 0); }
      for (let i = 0; i < N; i++) idx.push(c, c + 1 + i, c + 2 + i);
    }
    return packMesh(pos, nrm, uv, idx);
  }

  function buildLathe(profile, N) {
    const pos = [], nrm = [], uv = [], idx = [], P = profile.length;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      for (const [r, y, nr, ny] of profile) {
        const l = Math.hypot(nr, ny) || 1;
        pos.push(r * ca, y, r * sa); nrm.push((nr / l) * ca, ny / l, (nr / l) * sa); uv.push(0, 0);
      }
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < P - 1; j++) {
      const v0 = i * P + j, v1 = (i + 1) * P + j;
      idx.push(v0, v1, v1 + 1, v0, v1 + 1, v0 + 1);
    }
    return packMesh(pos, nrm, uv, idx);
  }

  const TYRE_PROFILE = [[0.285, 0.125, 0, 1], [0.37, 0.14, 0.15, 1], [0.44, 0.13, 0.6, 0.8], [0.474, 0.1, 0.95, 0.3], [0.48, 0, 1, 0], [0.474, -0.1, 0.95, -0.3], [0.44, -0.13, 0.6, -0.8], [0.37, -0.14, 0.15, -1], [0.285, -0.125, 0, -1]];
  const RIM_PROFILE = [[0.292, 0.112, 0, 1], [0.276, 0.12, 0.35, 1], [0.248, 0.1, 0.6, 0.8], [0.205, 0.066, 0.25, 1], [0.135, 0.06, 0, 1], [0.118, 0.075, -0.5, 0.8], [0.098, 0.09, 0, 1], [0, 0.09, 0, 1]];
  const CAP_PROFILE = [[0.158, 0.07, 0, 1], [0.15, 0.1, 0.55, 0.8], [0.115, 0.13, 0.25, 1], [0.06, 0.142, 0.1, 1], [0, 0.145, 0, 1]];

  function buildQuad(axis) {
    if (axis === 'y') return packMesh([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], [1, 1, 0, 1, 0, 0, 1, 0], [0, 1, 2, 0, 2, 3]);
    const pos = axis === 'x' ? [0, -1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1] : [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
    const nrm = axis === 'x' ? [1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0] : [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
    return packMesh(pos, nrm, axis === 'x' ? [0, 1, 1, 1, 1, 0, 0, 0] : [0, 0, 1, 0, 1, 1, 0, 1], [0, 1, 2, 0, 2, 3]);
  }

  function packMesh(pos, nrm, uv, idx) {
    const n = pos.length / 3, data = new Float32Array(n * 8);
    for (let v = 0; v < n; v++) data.set([pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2], uv[v * 2], uv[v * 2 + 1]], v * 8);
    return { data, idx: new Uint16Array(idx), count: idx.length };
  }

  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const ch = sft => { const v = (n >> sft) & 255; return Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt)))); };
    return '#' + [16, 8, 0].map(sft => ch(sft).toString(16).padStart(2, '0')).join('');
  }

  function paintAtlas(shapeName, liv) {
    const s = SHAPES[shapeName], c = document.createElement('canvas');
    c.width = c.height = ATLAS.size;
    const g = c.getContext('2d');
    const L = s.x1 - s.x0, H = s.H, style = liv.style;
    g.fillStyle = liv.body; g.fillRect(0, 0, ATLAS.size, ATLAS.size);
    const glassFill = (x, y, w, h) => {
      const gr = g.createLinearGradient(0, y, 0, y + h);
      gr.addColorStop(0, '#10161B'); gr.addColorStop(0.55, '#1C262E'); gr.addColorStop(1, '#2A3842');
      g.fillStyle = gr; g.fillRect(x, y, w, h);
    };
    const rrect = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };

    // NTU "Smart Campus" livery art. Everything is placed in world-x so both sides line up; the left-side atlas region is
    // viewed mirrored (u grows towards the viewer's left), so text is flipped there to read correctly from outside.
    const ntuSideArt = (X, Y, PX, PY, isLeft) => {
      const lo = s.bands[0][0], hi = s.bands[0][1];
      const word = (str, xa, xb, zb, h, col) => {
        g.save(); g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
        g.font = `800 ${PY(h) / 0.72}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
        const w = g.measureText(str).width || 1;
        g.translate(X((xa + xb) / 2), Y(zb));
        g.scale((isLeft ? -1 : 1) * PX(xb - xa) / w, 1);
        g.fillText(str, 0, 0);
        g.restore();
      };
      // navy skirt along the bottom edge
      g.fillStyle = '#0C2480'; g.fillRect(X(s.x0), Y(0.16), PX(s.x1 - s.x0), PY(0.16));
      // solid rear-quarter panel (no glass) with a sky-blue gradient
      { const xa = s.x0 + 0.5, xb = s.x0 + 2.0, gr = g.createLinearGradient(0, Y(hi), 0, Y(lo));
        gr.addColorStop(0, '#3AB4F0'); gr.addColorStop(1, '#2A93E4');
        g.fillStyle = gr; g.fillRect(X(xa), Y(hi), PX(xb - xa), PY(hi - lo)); }
      // soft sweeping highlight lines
      g.save(); g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 3;
      for (const [a, b] of [[3.0, 6.6], [3.8, 7.8], [4.9, 9.4]]) {
        g.beginPath(); g.moveTo(X(s.x0 + a), Y(0.1)); g.quadraticCurveTo(X(s.x0 + a + 3), Y(0.18), X(s.x0 + b), Y(0.98)); g.stroke();
      }
      g.restore();
      // cyan wireframe "smart campus" towers at the rear
      g.save(); g.lineJoin = 'round';
      const tower = (xa, w, h) => {
        const zb = 0.12, dx = 0.18, dz = 0.1, E = 'rgba(205,245,255,0.85)';
        g.fillStyle = 'rgba(255,255,255,0.10)'; g.strokeStyle = E; g.lineWidth = 2;
        g.beginPath(); g.rect(X(xa), Y(zb + h), PX(w), PY(h)); g.fill(); g.stroke();
        g.beginPath(); g.moveTo(X(xa), Y(zb + h)); g.lineTo(X(xa + dx), Y(zb + h + dz)); g.lineTo(X(xa + w + dx), Y(zb + h + dz)); g.lineTo(X(xa + w), Y(zb + h)); g.closePath(); g.fill(); g.stroke();
        g.beginPath(); g.moveTo(X(xa + w), Y(zb + h)); g.lineTo(X(xa + w + dx), Y(zb + h + dz)); g.lineTo(X(xa + w + dx), Y(zb + dz)); g.lineTo(X(xa + w), Y(zb)); g.closePath(); g.fill(); g.stroke();
        g.lineWidth = 1; g.strokeStyle = 'rgba(205,245,255,0.4)';
        for (let z = zb + 0.17; z < zb + h - 0.05; z += 0.17) { g.beginPath(); g.moveTo(X(xa), Y(z)); g.lineTo(X(xa + w), Y(z)); g.stroke(); }
        for (let u = xa + 0.17; u < xa + w - 0.05; u += 0.17) { g.beginPath(); g.moveTo(X(u), Y(zb)); g.lineTo(X(u), Y(zb + h)); g.stroke(); }
      };
      for (const [a, w, h] of [[0.4, 0.55, 1.1], [1.05, 0.6, 1.75], [1.75, 0.5, 0.8], [2.3, 0.7, 0.95], [3.15, 0.55, 0.65]]) tower(s.x0 + a, w, h);
      g.restore();
      // wordmark + slogan (right side reads forward, left side is mirrored and kept clear of the doors)
      if (!isLeft) {
        word('NTU.', -2.0, -0.7, 0.56, 0.5, '#FFFFFF');
        word('SMART CAMPUS,', -2.0, -0.15, 0.36, 0.13, '#FFFFFF');
        word('SMARTER THINKING', -2.0, 0.2, 0.17, 0.13, '#FFFFFF');
        // black "electric" badge behind the windscreen
        g.fillStyle = '#0B0E12'; rrect(X(4.45), Y(1.95), PX(0.95), PY(0.42), 4); g.fill();
        g.strokeStyle = '#2B3B48'; g.lineWidth = 1.5; g.stroke();
        g.fillStyle = '#F7C32E'; g.beginPath();
        [[0.03, 0.15], [-0.05, -0.01], [0.0, -0.01], [-0.03, -0.15], [0.05, 0.02], [0.0, 0.02]].forEach(([du, dz], i) => { const px = X(4.62 + du), py = Y(1.74 + dz); i ? g.lineTo(px, py) : g.moveTo(px, py); });
        g.closePath(); g.fill();
        word('ELECTRIC', 4.78, 5.34, 1.6, 0.1, '#FFFFFF');
      } else word('NTU.', 0.85, 2.15, 0.56, 0.5, '#FFFFFF');
    };

    // Public-bus (SG♥BUS lime green) side art: skirt, dark wheel arches, wheelchair sticker and the SG♥BUS decal,
    // placed in the widest free stretch of the lower panel (clear of arches and, on the kerb side, the doors).
    const pubSideArt = (X, Y, PX, PY, isLeft) => {
      const lo = s.bands[0][0];
      g.fillStyle = '#5E9A16'; g.fillRect(X(s.x0), Y(0.16), PX(s.x1 - s.x0), PY(0.16));
      g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(X(s.x0), Y(lo), PX(s.x1 - s.x0), PY(0.1));
      const blocked = s.wheels.map(w => [w - 0.78, w + 0.78]);
      if (isLeft) for (const [a, b2] of s.doors) blocked.push([a - 0.15, b2 + 0.15]);
      blocked.sort((p, q) => p[0] - q[0]);
      let best = [0, 0], cur = s.x0 + (s.rear ? 0.8 : 0.3);
      const stop = s.x1 - (s.front ? 1.2 : 0.3);
      for (const [a, b2] of blocked) { if (a - cur > best[1] - best[0]) best = [cur, a]; cur = Math.max(cur, b2); }
      if (stop - cur > best[1] - best[0]) best = [cur, stop];
      const free = best[1] - best[0];
      if (free < 1.1) return;
      const xc = (best[0] + best[1]) / 2, zb = 0.42;
      g.save(); g.translate(X(xc), 0); if (isLeft) g.scale(-1, 1);
      const fpx = PY(0.34) / 0.72;
      g.font = `800 ${fpx}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
      g.textBaseline = 'alphabetic'; g.textAlign = 'left';
      const gap = PX(0.06), hs = PY(0.3), wSG = g.measureText('SG').width, wBUS = g.measureText('BUS').width;
      const total = wSG + gap + hs + gap + wBUS, fit = Math.min(1, PX(free * 0.92) / total);
      g.scale(fit, 1);
      let x = -total / 2;
      g.fillStyle = '#0E1316'; g.fillText('SG', x, Y(zb)); x += wSG + gap;
      // heart
      { const cx = x + hs / 2, top = Y(zb + 0.3), w = hs, h = hs * 0.95;
        g.fillStyle = '#E5262A'; g.beginPath();
        g.moveTo(cx, top + h); g.bezierCurveTo(cx - w * 0.75, top + h * 0.45, cx - w * 0.42, top - h * 0.12, cx, top + h * 0.28);
        g.bezierCurveTo(cx + w * 0.42, top - h * 0.12, cx + w * 0.75, top + h * 0.45, cx, top + h); g.fill(); }
      x += hs + gap;
      g.fillStyle = '#0E1316'; g.fillText('BUS', x, Y(zb));
      g.restore();
      // wheelchair sticker: on the front door glass (kerb side) / on the front panel clear of the arch (offside)
      if (s.front) {
        const wx = isLeft ? (s.doors[0][0] + s.doors[0][1]) / 2 : s.x1 - 1.0, zt = isLeft ? 1.7 : 0.95;
        g.fillStyle = '#2C6BD6'; rrect(X(wx - 0.17), Y(zt), PX(0.34), PY(0.34), 4); g.fill();
        g.fillStyle = '#FFFFFF'; g.beginPath(); g.ellipse(X(wx - 0.02), Y(zt - 0.11), PX(0.035), PY(0.035), 0, 0, Math.PI * 2); g.fill();
        g.fillRect(X(wx - 0.045), Y(zt - 0.17), PX(0.05), PY(0.14)); g.fillRect(X(wx - 0.045), Y(zt - 0.29), PX(0.12), PY(0.04));
      }
    };

    if (style === 'cit') {
      const glassGrad = (y0, y1) => {
        const gr = g.createLinearGradient(0, y0, 0, y1);
        gr.addColorStop(0, '#0B1015'); gr.addColorStop(0.45, '#17212A'); gr.addColorStop(1, '#2C3B47');
        return gr;
      };
      const pane = (path, y0, y1) => {
        g.fillStyle = glassGrad(y0, y1); g.fill(path);
        g.save(); g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,0.3)'; g.fill(path); g.restore();
      };
      const lo = s.bands[0][0], hi = s.bands[0][1], dip = s.dip || 0, dipA = s.x1 - 2.0, dipB = s.x1 - 0.75;

      const citSide = (name, isLeft) => {
        const [rx, ry, rw, rh] = ATLAS[name];
        const X = x => rx + ((x - s.x0) / L) * rw, Y = z => ry + (1 - z / H) * rh, PX = m => (m / L) * rw, PY = m => (m / H) * rh;
        const loAt = x => lo - dip * sstep(dipA, dipB, x);
        g.save(); g.beginPath(); g.rect(rx, ry, rw, rh); g.clip();
        g.fillStyle = liv.body; g.fillRect(rx, ry, rw, rh);
        const sh = g.createLinearGradient(0, ry, 0, ry + rh);
        sh.addColorStop(0, 'rgba(255,255,255,0.14)'); sh.addColorStop(0.35, 'rgba(255,255,255,0.03)'); sh.addColorStop(0.75, 'rgba(0,0,0,0.04)'); sh.addColorStop(1, 'rgba(0,0,0,0.26)');
        g.fillStyle = sh; g.fillRect(rx, ry, rw, rh);

        g.strokeStyle = 'rgba(0,0,0,0.2)'; g.lineWidth = 1.4;
        const seams = isLeft ? [s.x0 + 1.45, -3.6, 0.6, 1.95] : [s.x0 + 1.45, -3.6, -1.0, 0.6, 1.95, 4.3];
        for (const sx of seams) { g.beginPath(); g.moveTo(X(sx), Y(0.12)); g.lineTo(X(sx), Y(loAt(sx) - 0.12)); g.stroke(); }
        g.beginPath(); g.moveTo(X(s.x0 + 0.1), Y(0.2)); g.lineTo(X(s.x1 - 0.1), Y(0.2)); g.stroke();

        const xa = s.x0 + 0.2, xb = s.x1 + 0.35, rr = 0.1;
        const band = new Path2D();
        band.moveTo(X(xa + rr), Y(hi));
        band.lineTo(X(xb), Y(hi));
        band.lineTo(X(xb), Y(lo - dip));
        band.lineTo(X(dipB), Y(lo - dip));
        band.bezierCurveTo(X(dipB - 0.55), Y(lo - dip), X(dipA + 0.45), Y(lo), X(dipA), Y(lo));
        band.lineTo(X(xa + rr), Y(lo));
        band.quadraticCurveTo(X(xa), Y(lo), X(xa), Y(lo + rr));
        band.lineTo(X(xa), Y(hi - rr));
        band.quadraticCurveTo(X(xa), Y(hi), X(xa + rr), Y(hi));
        band.closePath();
        pane(band, Y(hi), Y(lo - dip));
        g.save(); g.clip(band);
        g.fillStyle = 'rgba(78,96,112,0.32)';
        for (let x = s.x0 + 0.9; x < s.x1 - 1.6; x += 0.82) { g.beginPath(); g.ellipse(X(x), Y(lo + 0.22), PX(0.2), PY(0.2), 0, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = 'rgba(200,220,235,0.05)';
        for (let x = s.x0 + 0.4; x < s.x1; x += 2.35) { g.beginPath(); g.moveTo(X(x), Y(lo - dip)); g.lineTo(X(x + 0.55), Y(lo - dip)); g.lineTo(X(x + 1.45), Y(hi)); g.lineTo(X(x + 0.9), Y(hi)); g.closePath(); g.fill(); }
        g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(rx, Y(hi - 0.18), rw, PY(0.025));
        g.fillStyle = '#05080A';
        for (let x = xa + 1.5; x < s.x1 - 1.0; x += 1.5) g.fillRect(X(x) - PX(0.03), Y(hi), PX(0.06), PY(hi - lo + dip));
        g.fillRect(rx, Y(hi), rw, PY(0.06));
        if (!isLeft) g.fillRect(X(s.x1 - 1.25) - PX(0.025), Y(hi), PX(0.05), PY(hi - lo + dip));
        g.restore();

        g.strokeStyle = '#E1E6E9'; g.lineWidth = PY(0.045); g.lineCap = 'round';
        g.beginPath();
        for (let x = xa + 0.05; x <= xb; x += 0.05) { const z = loAt(x) - 0.07; x === xa + 0.05 ? g.moveTo(X(x), Y(z)) : g.lineTo(X(x), Y(z)); }
        g.stroke();
        g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1;
        g.beginPath(); for (let x = xa + 0.05; x <= xb; x += 0.05) { const z = loAt(x) - 0.095; x === xa + 0.05 ? g.moveTo(X(x), Y(z)) : g.lineTo(X(x), Y(z)); } g.stroke();

        if (isLeft) for (const [a, b2] of s.doors) {
          const top = hi + 0.02, bot = 0.06, mid = (a + b2) / 2;
          g.fillStyle = '#23282C'; g.fillRect(X(a), Y(top), PX(b2 - a), PY(top - bot));
          for (const [la, lb] of [[a + 0.05, mid - 0.025], [mid + 0.025, b2 - 0.05]]) {
            g.fillStyle = '#5F676E'; g.fillRect(X(la), Y(top - 0.04), PX(lb - la), PY(top - 0.04 - bot - 0.04));
            g.fillStyle = '#1B1F23'; g.fillRect(X(la + 0.02), Y(top - 0.06), PX(lb - la - 0.04), PY(top - 0.06 - bot - 0.06));
            const p = new Path2D(); const r2 = 0.05;
            const gx0 = la + 0.035, gx1 = lb - 0.035, gz0 = 0.18, gz1 = top - 0.08;
            p.moveTo(X(gx0 + r2), Y(gz1)); p.lineTo(X(gx1 - r2), Y(gz1)); p.quadraticCurveTo(X(gx1), Y(gz1), X(gx1), Y(gz1 - r2));
            p.lineTo(X(gx1), Y(gz0 + r2)); p.quadraticCurveTo(X(gx1), Y(gz0), X(gx1 - r2), Y(gz0));
            p.lineTo(X(gx0 + r2), Y(gz0)); p.quadraticCurveTo(X(gx0), Y(gz0), X(gx0), Y(gz0 + r2));
            p.lineTo(X(gx0), Y(gz1 - r2)); p.quadraticCurveTo(X(gx0), Y(gz1), X(gx0 + r2), Y(gz1)); p.closePath();
            pane(p, Y(gz1), Y(gz0));
            g.save(); g.clip(p);
            g.fillStyle = 'rgba(78,96,112,0.28)'; g.fillRect(X(gx0), Y(1.05), PX(gx1 - gx0), PY(0.05));
            g.fillStyle = 'rgba(210,225,235,0.07)'; g.beginPath(); g.moveTo(X(gx0), Y(gz0)); g.lineTo(X(gx0 + 0.18), Y(gz0)); g.lineTo(X(gx1), Y(gz1)); g.lineTo(X(gx1 - 0.18), Y(gz1)); g.closePath(); g.fill();
            g.restore();
            g.fillStyle = '#C9CFD3'; g.fillRect(X((la + lb) / 2) - PX(0.012), Y(1.6), PX(0.024), PY(0.9));
          }
          g.fillStyle = '#0A0C0E'; g.fillRect(X(mid) - PX(0.02), Y(top), PX(0.04), PY(top - bot));
          g.fillStyle = '#FFB020'; g.fillRect(X(a) + PX(0.02), Y(top - 0.03), PX(b2 - a) - PX(0.04), PY(0.025));
        }
        if (!isLeft) {
          g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(X(s.x1 - 1.25) - PX(0.06), Y(lo - dip - 0.02), PX(0.12), PY(0.03));
          g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 1.5;
          g.strokeRect(X(4.25), Y(0.62), PX(0.3), PY(0.22));
        }

        const grille = (x0g, x1g, z0g, z1g) => {
          g.fillStyle = '#14181B'; g.fillRect(X(x0g), Y(z1g), PX(x1g - x0g), PY(z1g - z0g));
          g.fillStyle = '#6D9A2A';
          for (let z = z0g + 0.05; z < z1g - 0.02; z += 0.07) g.fillRect(X(x0g + 0.03), Y(z + 0.025), PX(x1g - x0g - 0.06), PY(0.025));
          g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1.5; g.strokeRect(X(x0g), Y(z1g), PX(x1g - x0g), PY(z1g - z0g));
        };
        if (isLeft) grille(s.x0 + 0.35, s.x0 + 1.1, 0.32, 0.86); else grille(s.x0 + 0.22, s.x0 + 1.32, 0.24, 0.92);

        pubSideArt(X, Y, PX, PY, isLeft);

        g.fillStyle = '#2D3134'; g.fillRect(rx, Y(0.1), rw, PY(0.1));
        g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(rx, Y(0.1), rw, PY(0.012));
        for (const wx of s.wheels) {
          const cz = WHEEL_R - s.z0;
          g.fillStyle = '#5E9A16'; g.beginPath(); g.ellipse(X(wx), Y(cz), PX(0.66), PY(0.66), 0, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#06080A'; g.beginPath(); g.ellipse(X(wx), Y(cz), PX(0.6), PY(0.6), 0, 0, Math.PI * 2); g.fill();
        }
        g.fillStyle = '#FFA21A';
        for (const mx of [s.x0 + 1.9, -0.4, 1.7, 4.3]) {
          if (s.wheels.some(w => Math.abs(w - mx) < 0.75) || (isLeft && s.doors.some(([a, b2]) => mx > a - 0.1 && mx < b2 + 0.1))) continue;
          g.fillRect(X(mx), Y(0.36), PX(0.11), PY(0.05));
        }
        g.restore();
      };
      citSide('left', true); citSide('right', false);

      {
        const [rx, ry, rw, rh] = ATLAS.roof, W = s.W;
        const X = x => rx + ((x - s.x0) / L) * rw, Yr = y => ry + ((y + W / 2) / W) * rh;
        g.fillStyle = liv.roof; g.fillRect(rx, ry, rw, rh);
        const sh = g.createLinearGradient(0, ry, 0, ry + rh);
        sh.addColorStop(0, 'rgba(0,0,0,0.2)'); sh.addColorStop(0.5, 'rgba(255,255,255,0.12)'); sh.addColorStop(1, 'rgba(0,0,0,0.2)');
        g.fillStyle = sh; g.fillRect(rx, ry, rw, rh);
        g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 1.2;
        for (let x = s.x0 + 1.2; x < s.x1 - 0.4; x += 1.2) { g.beginPath(); g.moveTo(X(x), Yr(-0.95)); g.lineTo(X(x), Yr(0.95)); g.stroke(); }
        for (const hx of [-4.9, 4.55]) {
          g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(X(hx - 0.36), Yr(-0.36), (0.72 / L) * rw, (0.72 / W) * rh);
          g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(X(hx - 0.3), Yr(-0.3), (0.6 / L) * rw, (0.6 / W) * rh);
        }
        g.fillStyle = '#121518'; g.fillRect(X(s.x1 - 0.32), ry, rw, rh);
      }

      const citEnd = (name, isFront) => {
        const [rx, ry, rw, rh] = ATLAS[name], W = s.W;
        const X = y => rx + ((y + W / 2) / W) * rw, Y = z => ry + (1 - z / H) * rh, PX = m => (m / W) * rw, PY = m => (m / H) * rh;
        const rect = (y0, z0, w, h, r) => { const p = new Path2D(); const x = X(y0), y = Y(z0 + h), ww = PX(w), hh = PY(h), rr2 = Math.min(r, ww / 2, hh / 2); p.moveTo(x + rr2, y); p.arcTo(x + ww, y, x + ww, y + hh, rr2); p.arcTo(x + ww, y + hh, x, y + hh, rr2); p.arcTo(x, y + hh, x, y, rr2); p.arcTo(x, y, x + ww, y, rr2); p.closePath(); return p; };
        g.save(); g.beginPath(); g.rect(rx, ry, rw, rh); g.clip();
        g.fillStyle = liv.body; g.fillRect(rx, ry, rw, rh);
        const sh = g.createLinearGradient(rx, 0, rx + rw, 0);
        sh.addColorStop(0, 'rgba(0,0,0,0.16)'); sh.addColorStop(0.5, 'rgba(255,255,255,0.06)'); sh.addColorStop(1, 'rgba(0,0,0,0.16)');
        g.fillStyle = sh; g.fillRect(rx, ry, rw, rh);
        if (isFront) {
          const mlo = lo - dip - 0.05;
          g.fillStyle = '#0D1013'; g.fill(rect(-W / 2 + 0.04, mlo, W - 0.08, H - 0.06 - mlo, PX(0.16)));
          const ws = rect(-W / 2 + 0.1, mlo + 0.05, W - 0.2, H - 0.5 - mlo - 0.05, PX(0.1));
          pane(ws, Y(H - 0.5), Y(mlo));
          g.save(); g.clip(ws);
          g.fillStyle = 'rgba(78,96,112,0.35)';
          g.beginPath(); g.ellipse(X(-0.75), Y(mlo + 0.42), PX(0.32), PY(0.22), 0, 0, Math.PI * 2); g.fill();
          g.fillStyle = 'rgba(30,38,46,0.9)'; g.fillRect(X(-1.05), Y(mlo + 0.32), PX(0.6), PY(0.06));
          g.fillStyle = 'rgba(210,225,235,0.09)';
          g.beginPath(); g.moveTo(X(-1.1), Y(mlo)); g.lineTo(X(-0.55), Y(mlo)); g.lineTo(X(0.35), Y(H - 0.5)); g.lineTo(X(-0.2), Y(H - 0.5)); g.closePath(); g.fill();
          g.beginPath(); g.moveTo(X(0.35), Y(mlo)); g.lineTo(X(0.55), Y(mlo)); g.lineTo(X(1.05), Y(H - 0.5)); g.lineTo(X(0.85), Y(H - 0.5)); g.closePath(); g.fill();
          g.restore();
          g.fillStyle = '#05070A'; g.fillRect(X(-W / 2 + 0.1), Y(H - 0.46), PX(W - 0.2), PY(0.06));
          g.fillStyle = '#DDE2E5'; g.fillRect(rx, Y(mlo - 0.02), rw, PY(0.05));
          g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(rx, Y(mlo - 0.07), rw, PY(0.012));
          const star = (cy, cz, r) => {
            g.strokeStyle = '#E8ECEF'; g.lineWidth = PX(0.018);
            g.beginPath(); g.ellipse(X(cy), Y(cz), PX(r), PY(r), 0, 0, Math.PI * 2); g.stroke();
            g.beginPath();
            for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3; g.moveTo(X(cy), Y(cz)); g.lineTo(X(cy + Math.cos(a) * r), Y(cz - Math.sin(a) * r)); }
            g.stroke();
          };
          g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(X(-0.55), Y(0.71), PX(1.1), PY(0.035));
          star(0, 0.6, 0.075);
          for (const sy of [-1, 1]) {
            const hx0 = sy > 0 ? 0.72 : -1.2, hw2 = 0.48;
            g.fillStyle = '#1A1E22'; g.fill(rect(hx0, 0.38, hw2, 0.2, PX(0.05)));
            g.fillStyle = '#DCE4EA'; g.fill(rect(hx0 + 0.03, 0.41, hw2 - 0.06, 0.14, PX(0.04)));
            g.fillStyle = '#FFFFFF';
            for (const off of [0.12, 0.3]) { g.beginPath(); g.ellipse(X(hx0 + (sy > 0 ? off : hw2 - off)), Y(0.48), PX(0.05), PY(0.05), 0, 0, Math.PI * 2); g.fill(); }
            g.fillStyle = '#FFA21A'; g.fill(rect(sy > 0 ? hx0 + hw2 - 0.1 : hx0 + 0.03, 0.41, 0.07, 0.14, PX(0.02)));
            g.fillStyle = '#B7C0C6'; g.fill(rect(sy > 0 ? 0.82 : -1.12, 0.26, 0.3, 0.05, PX(0.02)));
          }
          g.fillStyle = '#F2F4F5'; g.fill(rect(-0.3, 0.24, 0.6, 0.12, PX(0.02)));
          g.fillStyle = '#20252A'; for (let i = 0; i < 7; i++) g.fillRect(X(-0.25 + i * 0.075), Y(0.33), PX(0.045), PY(0.06));
          g.fillStyle = '#2D3134'; g.fillRect(rx, Y(0.16), rw, PY(0.16));
          g.fillStyle = '#121518'; g.fill(rect(-0.75, 0.05, 1.5, 0.07, PX(0.02)));
        } else {
          const rw0 = rect(-W / 2 + 0.22, 1.62, W - 0.44, 0.72, PX(0.1));
          pane(rw0, Y(2.34), Y(1.62));
          g.save(); g.clip(rw0);
          g.fillStyle = 'rgba(78,96,112,0.3)';
          for (const sy of [-0.6, 0, 0.6]) { g.beginPath(); g.ellipse(X(sy), Y(1.72), PX(0.2), PY(0.16), 0, 0, Math.PI * 2); g.fill(); }
          g.fillStyle = 'rgba(210,225,235,0.08)'; g.beginPath(); g.moveTo(X(-0.9), Y(1.62)); g.lineTo(X(-0.5), Y(1.62)); g.lineTo(X(0.1), Y(2.34)); g.lineTo(X(-0.3), Y(2.34)); g.closePath(); g.fill();
          g.restore();
          g.fillStyle = '#05070A'; g.fill(rect(-0.52, 2.1, 1.04, 0.2, PX(0.03)));
          g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 1.5; g.stroke(rect(-0.95, 0.38, 1.9, 1.1, PX(0.06)));
          g.fillStyle = '#14181B'; g.fill(rect(-0.72, 0.95, 1.44, 0.4, PX(0.03)));
          g.fillStyle = '#6D9A2A'; for (let z = 0.99; z < 1.32; z += 0.065) g.fillRect(X(-0.69), Y(z + 0.025), PX(1.38), PY(0.025));
          g.fillStyle = '#C9CFD3'; g.fill(rect(-0.18, 0.62, 0.36, 0.04, PX(0.01)));
          for (const sy of [-1, 1]) {
            const ty = sy > 0 ? W / 2 - 0.3 : -W / 2 + 0.08;
            g.fillStyle = '#1A1E22'; g.fill(rect(ty - 0.02, 0.48, 0.26, 1.02, PX(0.05)));
            g.fillStyle = '#D9262B'; g.fill(rect(ty, 1.08, 0.22, 0.4, PX(0.04)));
            g.fillStyle = '#FFA21A'; g.fill(rect(ty, 0.84, 0.22, 0.2, PX(0.03)));
            g.fillStyle = '#EEF1F3'; g.fill(rect(ty, 0.66, 0.22, 0.14, PX(0.03)));
            g.fillStyle = '#B5121B'; g.fill(rect(ty, 0.5, 0.22, 0.12, PX(0.03)));
          }
          g.fillStyle = '#F2F4F5'; g.fill(rect(-0.3, 0.28, 0.6, 0.12, PX(0.02)));
          g.fillStyle = '#20252A'; for (let i = 0; i < 7; i++) g.fillRect(X(-0.25 + i * 0.075), Y(0.37), PX(0.045), PY(0.06));
          g.fillStyle = '#2D3134'; g.fillRect(rx, Y(0.2), rw, PY(0.2));
        }
        g.restore();
      };
      citEnd('front', true); citEnd('rear', false);
      { const [rx, ry, rw, rh] = ATLAS.under; g.fillStyle = '#17181B'; g.fillRect(rx - 8, ry - 8, rw + 16, rh + 16); }

      return c;
    }

    if (style === 'mdd') {
      const glassGrad = (y0, y1) => {
        const gr = g.createLinearGradient(0, y0, 0, y1);
        gr.addColorStop(0, '#0B1015'); gr.addColorStop(0.45, '#17212A'); gr.addColorStop(1, '#2C3B47');
        return gr;
      };
      const pane = (path, y0, y1) => {
        g.fillStyle = glassGrad(y0, y1); g.fill(path);
        g.save(); g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,0.3)'; g.fill(path); g.restore();
      };
      const [loB, hiB] = s.bands[0], [loU, hiU] = s.bands[1];
      const [pA, pB] = s.pillar, frontDip = 0.22;
      const SILVER = '#D3D9DD';

      const decal = (X, Y, PX, PY, isLeft, xc, zb, h) => {
        g.save(); g.translate(X(xc), 0); if (isLeft) g.scale(-1, 1);
        const fpx = PY(h) / 0.72;
        g.font = `800 ${fpx}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
        g.textBaseline = 'alphabetic'; g.textAlign = 'left';
        const gap = PX(0.06), hs = PY(h * 0.9), wSG = g.measureText('SG').width, wBUS = g.measureText('BUS').width;
        const total = wSG + gap + hs + gap + wBUS;
        let x = -total / 2;
        g.fillStyle = '#0E1316'; g.fillText('SG', x, Y(zb)); x += wSG + gap;
        const cx = x + hs / 2, top = Y(zb + h * 0.9), w = hs, hh = hs * 0.95;
        g.fillStyle = '#E5262A'; g.beginPath();
        g.moveTo(cx, top + hh); g.bezierCurveTo(cx - w * 0.75, top + hh * 0.45, cx - w * 0.42, top - hh * 0.12, cx, top + hh * 0.28);
        g.bezierCurveTo(cx + w * 0.42, top - hh * 0.12, cx + w * 0.75, top + hh * 0.45, cx, top + hh); g.fill();
        x += hs + gap;
        g.fillStyle = '#0E1316'; g.fillText('BUS', x, Y(zb));
        g.restore();
      };
      const wheelchair = (X, Y, PX, PY, wx, zt) => {
        g.fillStyle = '#2C6BD6'; g.fillRect(X(wx - 0.15), Y(zt), PX(0.3), PY(0.3));
        g.fillStyle = '#FFFFFF'; g.beginPath(); g.ellipse(X(wx - 0.02), Y(zt - 0.09), PX(0.03), PY(0.03), 0, 0, Math.PI * 2); g.fill();
        g.fillRect(X(wx - 0.04), Y(zt - 0.15), PX(0.045), PY(0.12)); g.fillRect(X(wx - 0.04), Y(zt - 0.25), PX(0.11), PY(0.035));
      };

      const mddSide = (name, isLeft) => {
        const [rx, ry, rw, rh] = ATLAS[name];
        const X = x => rx + ((x - s.x0) / L) * rw, Y = z => ry + (1 - z / H) * rh, PX = m => (m / L) * rw, PY = m => (m / H) * rh;
        const lowAt = x => loB + 0.85 * sstep(s.x0 + 2.3, s.x0 + 1.0, x) - frontDip * sstep(pA - 0.2, s.x1 - 0.6, x);
        const upAt = x => loU + 0.32 * sstep(s.x0 + 1.0, s.x0 + 0.35, x);
        const trace = (fn, xa, xb, off) => { g.beginPath(); for (let x = xa; x <= xb + 1e-6; x += 0.04) { const z = fn(x) + off; x === xa ? g.moveTo(X(x), Y(z)) : g.lineTo(X(x), Y(z)); } };
        g.save(); g.beginPath(); g.rect(rx, ry, rw, rh); g.clip();
        g.fillStyle = liv.body; g.fillRect(rx, ry, rw, rh);
        const sh = g.createLinearGradient(0, ry, 0, ry + rh);
        sh.addColorStop(0, 'rgba(255,255,255,0.12)'); sh.addColorStop(0.4, 'rgba(255,255,255,0.02)'); sh.addColorStop(0.8, 'rgba(0,0,0,0.05)'); sh.addColorStop(1, 'rgba(0,0,0,0.26)');
        g.fillStyle = sh; g.fillRect(rx, ry, rw, rh);

        g.strokeStyle = 'rgba(0,0,0,0.2)'; g.lineWidth = 1.4;
        for (const sx of isLeft ? [s.x0 + 1.2, -4.6, 1.2] : [s.x0 + 1.2, -4.6, -1.2, 1.2, 2.2]) { g.beginPath(); g.moveTo(X(sx), Y(0.12)); g.lineTo(X(sx), Y(lowAt(sx) - 0.14)); g.stroke(); }
        g.beginPath(); g.moveTo(X(s.x0 + 0.1), Y(0.2)); g.lineTo(X(pA - 0.1), Y(0.2)); g.stroke();
        if (!isLeft) { g.strokeRect(X(1.35), Y(0.82), PX(1.0), PY(0.55)); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(X(1.75), Y(0.5), PX(0.2), PY(0.03)); }

        const black = new Path2D(), br = 0.22;
        black.moveTo(X(pB - 0.02), Y(lowAt(pB) - 0.02));
        black.lineTo(X(pB - 0.02), Y(H - br));
        black.quadraticCurveTo(X(pB - 0.02), Y(H), X(pB + br), Y(H));
        black.lineTo(X(s.x1 + 0.4), Y(H)); black.lineTo(X(s.x1 + 0.4), Y(lowAt(s.x1) - 0.02)); black.closePath();
        g.fillStyle = '#0B0E11'; g.fill(black);

        const up = new Path2D(), rr = 0.12, ua = s.x0 + 0.3;
        up.moveTo(X(ua + rr), Y(hiU)); up.lineTo(X(pA), Y(hiU)); up.lineTo(X(pA), Y(loU));
        for (let x = pA; x >= ua + 0.05; x -= 0.04) up.lineTo(X(x), Y(upAt(x)));
        up.quadraticCurveTo(X(ua), Y(upAt(ua)), X(ua), Y(upAt(ua) + rr));
        up.lineTo(X(ua), Y(hiU - rr)); up.quadraticCurveTo(X(ua), Y(hiU), X(ua + rr), Y(hiU)); up.closePath();
        pane(up, Y(hiU), Y(loU));

        const la = s.x0 + 0.95;
        const low = new Path2D();
        low.moveTo(X(la + rr), Y(hiB)); low.lineTo(X(pA), Y(hiB)); low.lineTo(X(pA), Y(lowAt(pA)));
        for (let x = pA; x >= la; x -= 0.04) low.lineTo(X(x), Y(lowAt(x)));
        low.lineTo(X(la), Y(hiB - rr)); low.quadraticCurveTo(X(la), Y(hiB), X(la + rr), Y(hiB)); low.closePath();
        pane(low, Y(hiB), Y(loB));

        const fu = new Path2D();
        fu.moveTo(X(pB + 0.1), Y(hiU)); fu.lineTo(X(s.x1 + 0.4), Y(hiU)); fu.lineTo(X(s.x1 + 0.4), Y(loU)); fu.lineTo(X(pB + 0.1), Y(loU)); fu.closePath();
        pane(fu, Y(hiU), Y(loU));
        if (!isLeft) {
          const fl = new Path2D();
          fl.moveTo(X(pB + 0.1), Y(hiB)); fl.lineTo(X(s.x1 + 0.4), Y(hiB)); fl.lineTo(X(s.x1 + 0.4), Y(lowAt(s.x1) + 0.06)); fl.lineTo(X(pB + 0.1), Y(lowAt(pB + 0.1) + 0.06)); fl.closePath();
          pane(fl, Y(hiB), Y(lowAt(s.x1)));
        }

        for (const [path, zlo, zhi, seatC] of [[up, loU, hiU, 'rgba(46,78,150,0.5)'], [low, loB, hiB, 'rgba(70,92,120,0.32)'], [fu, loU, hiU, 'rgba(46,78,150,0.5)']]) {
          g.save(); g.clip(path);
          g.fillStyle = seatC;
          for (let x = s.x0 + 0.8; x < s.x1 - 0.4; x += 0.78) { g.beginPath(); g.ellipse(X(x), Y(zlo + 0.25), PX(0.2), PY(0.22), 0, 0, Math.PI * 2); g.fill(); }
          g.fillStyle = 'rgba(200,220,235,0.05)';
          for (let x = s.x0 + 0.3; x < s.x1; x += 2.4) { g.beginPath(); g.moveTo(X(x), Y(zlo - 0.9)); g.lineTo(X(x + 0.55), Y(zlo - 0.9)); g.lineTo(X(x + 1.5), Y(zhi)); g.lineTo(X(x + 0.95), Y(zhi)); g.closePath(); g.fill(); }
          g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(rx, Y(zhi - 0.17), rw, PY(0.022));
          g.fillStyle = '#05080A';
          for (let x = s.x0 + 1.75; x < pA - 0.5; x += 1.5) g.fillRect(X(x) - PX(0.03), Y(zhi), PX(0.06), PY(zhi - zlo + 1));
          g.fillRect(rx, Y(zhi), rw, PY(0.06));
          g.restore();
        }

        g.lineCap = 'round';
        g.strokeStyle = SILVER; g.lineWidth = PY(0.05);
        trace(upAt, ua + 0.08, pA, -0.075); g.stroke();
        trace(lowAt, la + 0.06, s.x1 + 0.35, -0.08); g.stroke();
        g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1;
        trace(upAt, ua + 0.08, pA, -0.105); g.stroke();
        trace(lowAt, la + 0.06, s.x1 + 0.35, -0.11); g.stroke();

        {
          const pg = g.createLinearGradient(X(pA), 0, X(pB), 0);
          pg.addColorStop(0, '#9AA2A8'); pg.addColorStop(0.45, '#E4E8EB'); pg.addColorStop(1, '#AAB2B8');
          g.fillStyle = pg;
          const p = new Path2D(), zb = lowAt(pA) - 0.1;
          p.moveTo(X(pA), Y(zb)); p.lineTo(X(pA), Y(H - 0.32)); p.quadraticCurveTo(X(pA), Y(H - 0.06), X(pB + 0.22), Y(H - 0.06));
          p.lineTo(X(pB + 0.22), Y(H - 0.12)); p.quadraticCurveTo(X(pB), Y(H - 0.14), X(pB), Y(H - 0.34)); p.lineTo(X(pB), Y(zb)); p.closePath();
          g.fill(p);
        }
        g.fillStyle = '#16191C'; g.fillRect(X(pB + 0.1), Y(loU - 0.05), PX(s.x1 - pB), PY(0.04));
        g.fillStyle = '#C9CFD3'; g.fillRect(X(pB + 0.32), Y(2.62), PX(0.45), PY(0.07));
        g.fillStyle = '#FFFFFF'; g.fillRect(X(pB + 0.32), Y(2.52), PX(0.32), PY(0.04));
        if (isLeft) { g.fillStyle = '#E5262A'; g.fillRect(X(pB + 0.32), Y(2.45), PX(0.38), PY(0.05)); }

        if (isLeft) for (const [a, b2] of s.doors) {
          const top = hiB + 0.02, bot = 0.06, mid = (a + b2) / 2;
          g.fillStyle = '#16191C'; g.fillRect(X(a), Y(top), PX(b2 - a), PY(top - bot));
          for (const [da, db] of [[a + 0.04, mid - 0.02], [mid + 0.02, b2 - 0.04]]) {
            g.fillStyle = '#7C858C'; g.fillRect(X(da), Y(top - 0.04), PX(db - da), PY(top - 0.04 - bot - 0.04));
            g.fillStyle = '#1B1F23'; g.fillRect(X(da + 0.02), Y(top - 0.06), PX(db - da - 0.04), PY(top - 0.06 - bot - 0.06));
            const gx0 = da + 0.035, gx1 = db - 0.035, gz0 = 0.18, gz1 = top - 0.08;
            const p = new Path2D(); p.rect(X(gx0), Y(gz1), PX(gx1 - gx0), PY(gz1 - gz0));
            pane(p, Y(gz1), Y(gz0));
            g.save(); g.clip(p);
            g.strokeStyle = '#F1C21B'; g.lineWidth = PX(0.035);
            const hx = (gx0 + gx1) / 2;
            g.beginPath(); g.moveTo(X(hx - 0.12), Y(0.95)); g.quadraticCurveTo(X(hx - 0.12), Y(1.3), X(hx + 0.08), Y(1.32)); g.lineTo(X(hx + 0.18), Y(1.32)); g.stroke();
            g.fillStyle = 'rgba(210,225,235,0.07)'; g.beginPath(); g.moveTo(X(gx0), Y(gz0)); g.lineTo(X(gx0 + 0.18), Y(gz0)); g.lineTo(X(gx1), Y(gz1)); g.lineTo(X(gx1 - 0.18), Y(gz1)); g.closePath(); g.fill();
            g.restore();
          }
          g.fillStyle = '#0A0C0E'; g.fillRect(X(mid) - PX(0.02), Y(top), PX(0.04), PY(top - bot));
          g.fillStyle = '#FFB020'; g.fillRect(X(a) + PX(0.02), Y(top - 0.03), PX(b2 - a) - PX(0.04), PY(0.025));
        }

        const grille = (x0g, x1g, z0g, z1g) => {
          g.fillStyle = '#121518'; g.fillRect(X(x0g), Y(z1g), PX(x1g - x0g), PY(z1g - z0g));
          g.fillStyle = '#3A4046';
          for (let z = z0g + 0.05; z < z1g - 0.03; z += 0.075) g.fillRect(X(x0g + 0.03), Y(z + 0.025), PX(x1g - x0g - 0.06), PY(0.022));
        };
        grille(s.x0 + 0.14, s.x0 + 0.52, 0.34, 1.42);
        grille(s.x0 + 0.1, s.x0 + 0.46, 1.58, 2.5);

        decal(X, Y, PX, PY, isLeft, -2.0, 2.42, 0.42);
        if (isLeft) wheelchair(X, Y, PX, PY, (s.doors[0][0] + s.doors[0][1]) / 2, 1.75);

        g.fillStyle = '#2D3134'; g.fillRect(rx, Y(0.1), rw, PY(0.1));
        g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(rx, Y(0.1), rw, PY(0.012));
        const cz = WHEEL_R - s.z0;
        g.fillStyle = '#5E9A16';
        g.beginPath(); g.ellipse(X(s.wheels[0]), Y(cz), PX(0.66), PY(0.66), 0, 0, Math.PI * 2); g.fill();
        { const [r1, r2] = [s.wheels[1], s.wheels[2]]; g.beginPath(); g.ellipse(X(r1), Y(cz), PX(0.66), PY(0.66), 0, 0, Math.PI * 2); g.ellipse(X(r2), Y(cz), PX(0.66), PY(0.66), 0, 0, Math.PI * 2); g.fill(); g.fillRect(X(r2), Y(cz + 0.66), PX(r1 - r2), PY(0.66 + cz)); }
        g.fillStyle = '#06080A';
        g.beginPath(); g.ellipse(X(s.wheels[0]), Y(cz), PX(0.6), PY(0.6), 0, 0, Math.PI * 2); g.fill();
        { const [r1, r2] = [s.wheels[1], s.wheels[2]]; g.beginPath(); g.ellipse(X(r1), Y(cz), PX(0.6), PY(0.6), 0, 0, Math.PI * 2); g.ellipse(X(r2), Y(cz), PX(0.6), PY(0.6), 0, 0, Math.PI * 2); g.fill(); g.fillRect(X(r2), Y(cz + 0.6), PX(r1 - r2), PY(0.6 + cz)); }
        g.fillStyle = '#FFA21A';
        for (const mx of [s.x0 + 1.4, -1.6, 0.6, 2.2]) {
          if (s.wheels.some(w => Math.abs(w - mx) < 0.75) || (isLeft && s.doors.some(([a, b2]) => mx > a - 0.1 && mx < b2 + 0.1))) continue;
          g.fillRect(X(mx), Y(0.42), PX(0.1), PY(0.045));
        }
        g.restore();
      };
      mddSide('left', true); mddSide('right', false);

      {
        const [rx, ry, rw, rh] = ATLAS.roof, W = s.W;
        const X = x => rx + ((x - s.x0) / L) * rw, Yr = y => ry + ((y + W / 2) / W) * rh;
        g.fillStyle = liv.roof; g.fillRect(rx, ry, rw, rh);
        const sh = g.createLinearGradient(0, ry, 0, ry + rh);
        sh.addColorStop(0, 'rgba(0,0,0,0.2)'); sh.addColorStop(0.5, 'rgba(255,255,255,0.12)'); sh.addColorStop(1, 'rgba(0,0,0,0.2)');
        g.fillStyle = sh; g.fillRect(rx, ry, rw, rh);
        g.strokeStyle = 'rgba(0,0,0,0.1)'; g.lineWidth = 1.2;
        for (let x = s.x0 + 1.3; x < pA; x += 1.3) { g.beginPath(); g.moveTo(X(x), Yr(-0.95)); g.lineTo(X(x), Yr(0.95)); g.stroke(); }
        for (const hx of [-3.2, 1.0]) {
          g.fillStyle = 'rgba(0,0,0,0.26)'; g.fillRect(X(hx - 0.36), Yr(-0.36), (0.72 / L) * rw, (0.72 / W) * rh);
          g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(X(hx - 0.3), Yr(-0.3), (0.6 / L) * rw, (0.6 / W) * rh);
        }
        const cap = g.createLinearGradient(0, ry, 0, ry + rh);
        cap.addColorStop(0, '#07090B'); cap.addColorStop(0.5, '#1A1F24'); cap.addColorStop(1, '#07090B');
        g.fillStyle = cap; g.beginPath(); g.moveTo(X(pA + 0.15), ry); g.quadraticCurveTo(X(pA - 0.25), ry + rh / 2, X(pA + 0.15), ry + rh); g.lineTo(rx + rw, ry + rh); g.lineTo(rx + rw, ry); g.closePath(); g.fill();
      }

      const mddEnd = (name, isFront) => {
        const [rx, ry, rw, rh] = ATLAS[name], W = s.W;
        const X = y => rx + ((y + W / 2) / W) * rw, Y = z => ry + (1 - z / H) * rh, PX = m => (m / W) * rw, PY = m => (m / H) * rh;
        const rect = (y0, z0, w, h, r) => { const p = new Path2D(); const x = X(y0), y = Y(z0 + h), ww = PX(w), hh = PY(h), r2 = Math.min(r, ww / 2, hh / 2); p.moveTo(x + r2, y); p.arcTo(x + ww, y, x + ww, y + hh, r2); p.arcTo(x + ww, y + hh, x, y + hh, r2); p.arcTo(x, y + hh, x, y, r2); p.arcTo(x, y, x + ww, y, r2); p.closePath(); return p; };
        g.save(); g.beginPath(); g.rect(rx, ry, rw, rh); g.clip();
        g.fillStyle = liv.body; g.fillRect(rx, ry, rw, rh);
        const sh = g.createLinearGradient(rx, 0, rx + rw, 0);
        sh.addColorStop(0, 'rgba(0,0,0,0.16)'); sh.addColorStop(0.5, 'rgba(255,255,255,0.06)'); sh.addColorStop(1, 'rgba(0,0,0,0.16)');
        g.fillStyle = sh; g.fillRect(rx, ry, rw, rh);
        if (isFront) {
          const mlo = loB - frontDip - 0.04;
          g.fillStyle = '#0B0E11'; g.fill(rect(-W / 2, mlo, W, H - mlo + 0.2, PX(0.22)));
          const ws = (z0, z1, crew) => {
            const p = rect(-W / 2 + 0.1, z0, W - 0.2, z1 - z0, PX(0.1));
            pane(p, Y(z1), Y(z0));
            g.save(); g.clip(p);
            g.fillStyle = crew;
            for (const sy of [-0.75, -0.25, 0.25, 0.75]) { g.beginPath(); g.ellipse(X(sy), Y(z0 + 0.25), PX(0.17), PY(0.2), 0, 0, Math.PI * 2); g.fill(); }
            g.fillStyle = 'rgba(210,225,235,0.09)';
            g.beginPath(); g.moveTo(X(-1.1), Y(z0)); g.lineTo(X(-0.55), Y(z0)); g.lineTo(X(0.3), Y(z1)); g.lineTo(X(-0.25), Y(z1)); g.closePath(); g.fill();
            g.beginPath(); g.moveTo(X(0.35), Y(z0)); g.lineTo(X(0.55), Y(z0)); g.lineTo(X(1.0), Y(z1)); g.lineTo(X(0.8), Y(z1)); g.closePath(); g.fill();
            g.restore();
            return p;
          };
          ws(loU, H - 0.14, 'rgba(46,78,150,0.55)');
          g.save(); g.clip(rect(-W / 2 + 0.1, loU, W - 0.2, H - 0.14 - loU, 4));
          g.strokeStyle = 'rgba(205,212,218,0.75)'; g.lineWidth = PY(0.03);
          g.beginPath(); g.moveTo(X(-W / 2 + 0.1), Y(loU + 0.42)); g.lineTo(X(W / 2 - 0.1), Y(loU + 0.42)); g.stroke();
          for (const sy of [-0.6, 0, 0.6]) { g.beginPath(); g.moveTo(X(sy), Y(loU)); g.lineTo(X(sy), Y(loU + 0.42)); g.stroke(); }
          g.restore();
          g.fillStyle = '#05070A'; g.fill(rect(-W / 2 + 0.12, hiB + 0.08, W - 0.24, loU - hiB - 0.16, PX(0.04)));
          ws(mlo + 0.06, hiB + 0.02, 'rgba(78,96,112,0.35)');
          g.fillStyle = 'rgba(30,38,46,0.9)'; g.fillRect(X(-1.05), Y(mlo + 0.42), PX(0.55), PY(0.06));
          wheelchair(X, Y, PX, PY, 0.95, mlo + 0.42);
          g.fillStyle = '#F2F4F5'; g.fillRect(X(0.55), Y(mlo + 0.36), PX(0.22), PY(0.16));
          g.strokeStyle = '#E3E8EB'; g.lineWidth = PY(0.05); g.lineCap = 'round';
          g.beginPath(); g.moveTo(X(-W / 2 + 0.05), Y(mlo + 0.02)); g.lineTo(X(-0.35), Y(mlo - 0.07)); g.lineTo(X(0.35), Y(mlo - 0.07)); g.lineTo(X(W / 2 - 0.05), Y(mlo + 0.02)); g.stroke();
          g.fillStyle = '#CFD5D9';
          g.font = `800 ${PY(0.12) / 0.72}px "Barlow Condensed", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
          g.fillText('MAN', X(0), Y(0.5));
          for (const sy of [-1, 1]) {
            const hx0 = sy > 0 ? 0.62 : -1.18, hw2 = 0.56;
            const hl = new Path2D();
            hl.moveTo(X(hx0), Y(0.58)); hl.lineTo(X(hx0 + hw2), Y(0.58)); hl.lineTo(X(hx0 + hw2 - (sy > 0 ? 0 : 0.08)), Y(0.76)); hl.lineTo(X(hx0 + (sy > 0 ? 0.08 : 0)), Y(0.76)); hl.closePath();
            g.fillStyle = '#1A1E22'; g.fill(hl);
            g.fillStyle = '#E8EEF2';
            for (const off of [0.14, 0.34]) { g.beginPath(); g.ellipse(X(hx0 + (sy > 0 ? off : hw2 - off)), Y(0.67), PX(0.065), PY(0.065), 0, 0, Math.PI * 2); g.fill(); }
            g.strokeStyle = '#9FE3FF'; g.lineWidth = 2; g.beginPath(); g.moveTo(X(hx0 + 0.04), Y(0.6)); g.lineTo(X(hx0 + hw2 - 0.04), Y(0.6)); g.stroke();
            g.fillStyle = '#1A1E22'; g.fill(rect(sy > 0 ? 0.78 : -1.14, 0.28, 0.36, 0.14, PX(0.03)));
            g.fillStyle = '#E8EEF2'; g.fill(rect(sy > 0 ? 0.8 : -1.12, 0.3, 0.14, 0.1, PX(0.02)));
            g.fillStyle = '#FFA21A'; g.fill(rect(sy > 0 ? 0.96 : -0.96, 0.3, 0.14, 0.1, PX(0.02)));
          }
          g.fillStyle = '#F2F4F5'; g.fill(rect(-0.3, 0.16, 0.6, 0.12, PX(0.02)));
          g.fillStyle = '#20252A'; for (let i = 0; i < 7; i++) g.fillRect(X(-0.25 + i * 0.075), Y(0.25), PX(0.045), PY(0.06));
          g.fillStyle = '#2D3134'; g.fillRect(rx, Y(0.1), rw, PY(0.1));
        } else {
          const rwp = rect(-W / 2 + 0.25, loU + 0.1, W - 0.5, hiU - loU - 0.15, PX(0.1));
          pane(rwp, Y(hiU), Y(loU));
          g.save(); g.clip(rwp);
          g.fillStyle = 'rgba(46,78,150,0.5)';
          for (const sy of [-0.6, 0, 0.6]) { g.beginPath(); g.ellipse(X(sy), Y(loU + 0.3), PX(0.2), PY(0.2), 0, 0, Math.PI * 2); g.fill(); }
          g.restore();
          g.fillStyle = '#05070A'; g.fill(rect(-0.55, 2.42, 1.1, 0.26, PX(0.03)));
          g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 1.5; g.stroke(rect(-0.95, 0.42, 1.9, 1.75, PX(0.06)));
          g.fillStyle = '#121518'; g.fill(rect(-0.75, 1.3, 1.5, 0.7, PX(0.03)));
          g.fillStyle = '#3A4046'; for (let z = 1.34; z < 1.98; z += 0.075) g.fillRect(X(-0.72), Y(z + 0.025), PX(1.44), PY(0.022));
          for (const sy of [-1, 1]) {
            const ty = sy > 0 ? W / 2 - 0.3 : -W / 2 + 0.08;
            g.fillStyle = '#1A1E22'; g.fill(rect(ty - 0.02, 0.5, 0.26, 1.2, PX(0.05)));
            g.fillStyle = '#D9262B'; g.fill(rect(ty, 1.2, 0.22, 0.48, PX(0.04)));
            g.fillStyle = '#FFA21A'; g.fill(rect(ty, 0.94, 0.22, 0.22, PX(0.03)));
            g.fillStyle = '#EEF1F3'; g.fill(rect(ty, 0.72, 0.22, 0.17, PX(0.03)));
            g.fillStyle = '#B5121B'; g.fill(rect(ty, 0.52, 0.22, 0.15, PX(0.03)));
          }
          g.fillStyle = '#F2F4F5'; g.fill(rect(-0.3, 0.3, 0.6, 0.12, PX(0.02)));
          g.fillStyle = '#20252A'; for (let i = 0; i < 7; i++) g.fillRect(X(-0.25 + i * 0.075), Y(0.39), PX(0.045), PY(0.06));
          g.fillStyle = '#2D3134'; g.fillRect(rx, Y(0.22), rw, PY(0.22));
        }
        g.restore();
      };
      mddEnd('front', true); mddEnd('rear', false);
      { const [rx, ry, rw, rh] = ATLAS.under; g.fillStyle = '#17181B'; g.fillRect(rx - 8, ry - 8, rw + 16, rh + 16); }
      return c;
    }

    const side = (name, isLeft) => {
      const [rx, ry, rw, rh] = ATLAS[name];
      const X = x => rx + ((x - s.x0) / L) * rw, Y = z => ry + (1 - z / H) * rh, PX = m => (m / L) * rw, PY = m => (m / H) * rh;
      g.save(); g.beginPath(); g.rect(rx, ry, rw, rh); g.clip();
      g.fillStyle = liv.body; g.fillRect(rx, ry, rw, rh);
      if (style === 'ntu') {
        const gr = g.createLinearGradient(rx, 0, rx + rw, 0);
        gr.addColorStop(0, '#35B0EE'); gr.addColorStop(0.22, '#2A8FE6'); gr.addColorStop(0.5, '#2060DA'); gr.addColorStop(0.8, '#1B4CC8'); gr.addColorStop(1, '#163EAE');
        g.fillStyle = gr; g.fillRect(rx, ry, rw, rh);
        g.globalAlpha = 0.35; g.fillStyle = '#8FE0FF';
        for (const [a, b2, w2] of [[0.4, 2.6, 0.9], [1.8, 3.6, 0.5], [3.3, 4.6, 0.35]]) { g.beginPath(); g.moveTo(X(s.x0 + a), Y(0)); g.lineTo(X(s.x0 + a + w2), Y(0)); g.lineTo(X(s.x0 + b2 + w2), Y(H)); g.lineTo(X(s.x0 + b2), Y(H)); g.closePath(); g.fill(); }
        g.globalAlpha = 1;
        g.fillStyle = liv.accent; g.beginPath(); g.moveTo(X(s.x1 - 1.5), Y(0)); g.lineTo(X(s.x1), Y(0)); g.lineTo(X(s.x1), Y(0.95)); g.closePath(); g.fill();
      }
      if (style === 'nus') { g.fillStyle = liv.roof; g.beginPath(); g.moveTo(X(s.x0), Y(H)); g.lineTo(X(s.x1), Y(H)); g.lineTo(X(s.x1), Y(H - 0.5)); g.lineTo(X(s.x1 - 2.6), Y(H - 0.28)); g.lineTo(X(s.x0 + 2.4), Y(H - 0.28)); g.lineTo(X(s.x0), Y(H - 0.5)); g.closePath(); g.fill(); }
      const sh = g.createLinearGradient(0, ry, 0, ry + rh);
      sh.addColorStop(0, 'rgba(255,255,255,0.16)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.22)');
      g.fillStyle = sh; g.fillRect(rx, ry, rw, rh);
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(rx, Y(0.5), rw, 2);
      s.bands.forEach(([lo, hi], bi) => {
        const xa = s.rear ? s.x0 + 0.55 : s.x0 - 0.2, xb = s.front ? s.x1 + 0.2 : s.x1 + 0.2;
        g.fillStyle = liv.stripe; g.fillRect(X(xa), Y(lo) , PX(xb - xa), PY(0.07));
        g.save(); rrect(X(xa), Y(hi), PX(xb - xa), PY(hi - lo), PY(0.12)); g.clip();
        glassFill(X(xa), Y(hi), PX(xb - xa), PY(hi - lo));
        g.fillStyle = 'rgba(255,255,255,0.07)';
        for (let x = s.x0 + 1; x < s.x1; x += 2.9) { g.beginPath(); g.moveTo(X(x), Y(lo)); g.lineTo(X(x + 0.5), Y(lo)); g.lineTo(X(x + 1.3), Y(hi)); g.lineTo(X(x + 0.8), Y(hi)); g.closePath(); g.fill(); }
        g.fillStyle = '#0A0E11';
        for (let x = xa + 1.45; x < s.x1 - 0.6; x += 1.45) g.fillRect(X(x) - 1.5, Y(hi), 3, PY(hi - lo));
        g.restore();
        if (s.front && style === 'pub' && bi === s.bands.length - 1 && s.bands.length > 1) { g.fillStyle = '#15191C'; g.fillRect(X(s.x1 - 1.5), Y(H), PX(1.7), PY(H - s.bands[0][1] - 0.1)); glassFill(X(s.x1 - 1.4), Y(hi), PX(1.6), PY(hi - lo)); }
      });
      if (s.front && style !== 'pub') { g.fillStyle = '#15191C'; g.fillRect(X(s.x1 - 0.55), Y(s.bands[0][1] + 0.3), PX(0.8), PY(s.bands[0][1] + 0.3 - 0.9)); }
      if (isLeft) for (const [a, b2] of s.doors) {
        const top = s.bands[0][1], x = X(a), w = PX(b2 - a), y = Y(top), h = PY(top - 0.1);
        glassFill(x, y, w, h);
        g.fillStyle = 'rgba(255,255,255,0.08)'; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x + w * 0.35, y + h); g.lineTo(x + w, y); g.lineTo(x + w * 0.65, y); g.closePath(); g.fill();
        g.strokeStyle = '#AEB5BB'; g.lineWidth = 2.5; g.strokeRect(x + 1, y + 1, w - 2, h - 2);
        g.beginPath(); g.moveTo(x + w / 2, y); g.lineTo(x + w / 2, y + h); g.stroke();
      }
      if (!isLeft && s.rear) { g.fillStyle = 'rgba(0,0,0,0.3)'; for (let i = 0; i < 6; i++) g.fillRect(X(s.x0 + 0.5), Y(0.85 - i * 0.09), PX(1.1), 2); }
      if (style === 'ntu') ntuSideArt(X, Y, PX, PY, isLeft);
      if (style === 'pub') pubSideArt(X, Y, PX, PY, isLeft);
      for (const wx of s.wheels) {
        const ar = style === 'ntu' || style === 'pub' ? 0.74 : 0.64;
        g.fillStyle = style === 'ntu' ? '#05070B' : style === 'pub' ? '#05070A' : '#0B0C0E'; g.beginPath(); g.ellipse(X(wx), Y(WHEEL_R - s.z0), PX(ar), PY(ar), 0, 0, Math.PI * 2); g.fill();
        if (style === 'ntu' || style === 'pub') { g.strokeStyle = style === 'ntu' ? '#0A1C6A' : '#4E8A12'; g.lineWidth = 4; g.stroke(); }
      }
      g.fillStyle = '#FFB020'; for (let x = s.x0 + 1.5; x < s.x1 - 1; x += 3.2) g.fillRect(X(x), Y(0.72), PX(0.12), PY(0.06));
      g.restore();
    };
    side('left', true); side('right', false);

    {
      const [rx, ry, rw, rh] = ATLAS.roof;
      g.fillStyle = liv.roof; g.fillRect(rx, ry, rw, rh);
      const X = x => rx + ((x - s.x0) / L) * rw;
      if (style === 'pub' && s.bands.length > 1) { g.fillStyle = '#15191C'; g.fillRect(X(s.x1 - 2.2), ry, rw, rh); }
      if (style === 'nus') { g.fillStyle = liv.body; g.fillRect(X(s.x0 + 2.4), ry + rh * 0.2, (2.4 / L) * rw, rh * 0.6); }
      g.strokeStyle = 'rgba(0,0,0,0.14)'; g.lineWidth = 1.5;
      for (let x = s.x0 + 1.5; x < s.x1; x += 1.5) { g.beginPath(); g.moveTo(X(x), ry); g.lineTo(X(x), ry + rh); g.stroke(); }
      g.fillStyle = 'rgba(0,0,0,0.22)';
      for (const hx of [s.x0 + L * 0.2, s.x0 + L * 0.82]) g.fillRect(X(hx), ry + rh * 0.36, (0.7 / L) * rw, rh * 0.28);
      const sh = g.createLinearGradient(0, ry, 0, ry + rh);
      sh.addColorStop(0, 'rgba(0,0,0,0.18)'); sh.addColorStop(0.5, 'rgba(255,255,255,0.1)'); sh.addColorStop(1, 'rgba(0,0,0,0.18)');
      g.fillStyle = sh; g.fillRect(rx, ry, rw, rh);
    }

    const endFace = (name, isFront) => {
      const [rx, ry, rw, rh] = ATLAS[name], W = s.W;
      const X = y => rx + ((y + W / 2) / W) * rw, Y = z => ry + (1 - z / H) * rh, PX = m => (m / W) * rw, PY = m => (m / H) * rh;
      g.save(); g.beginPath(); g.rect(rx, ry, rw, rh); g.clip();
      g.fillStyle = liv.body; g.fillRect(rx, ry, rw, rh);
      if (style === 'nus') { g.fillStyle = liv.roof; g.fillRect(rx, ry, rw, PY(0.3)); }
      if (!(isFront ? s.front : s.rear)) { g.fillStyle = '#2B2E32'; g.fillRect(rx, ry, rw, rh); g.restore(); return; }
      const lo = s.bands[0][0], hi = s.bands[0][1], dd = s.bands.length > 1;
      if (isFront) {
        const maskTop = dd ? H - 0.12 : H - 0.14, maskLo = style === 'pub' ? lo - 0.25 : 0.12;
        g.fillStyle = '#121518'; rrect(X(-W / 2 + 0.07), Y(maskTop), PX(W - 0.14), PY(maskTop - maskLo), PX(0.16)); g.fill();
        const ws = (zlo, zhi) => {
          g.save(); rrect(X(-W / 2 + 0.16), Y(zhi), PX(W - 0.32), PY(zhi - zlo), PX(0.12)); g.clip();
          const gr = g.createLinearGradient(0, Y(zhi), 0, Y(zlo));
          gr.addColorStop(0, '#141C22'); gr.addColorStop(1, '#3A4B57');
          g.fillStyle = gr; g.fillRect(rx, Y(zhi), rw, PY(zhi - zlo));
          g.fillStyle = 'rgba(255,255,255,0.09)'; g.beginPath(); g.moveTo(X(-0.9), Y(zlo)); g.lineTo(X(-0.3), Y(zlo)); g.lineTo(X(0.5), Y(zhi)); g.lineTo(X(-0.1), Y(zhi)); g.closePath(); g.fill();
          g.restore();
        };
        ws(lo - 0.05, dd ? hi : hi - 0.15);
        if (dd) ws(s.bands[1][0], s.bands[1][1] + 0.1);
        g.strokeStyle = '#06080A'; g.lineWidth = 2;
        for (const sx of [-0.55, 0.45]) { g.beginPath(); g.moveTo(X(sx), Y(lo)); g.lineTo(X(sx + 0.55), Y(lo + 0.5)); g.stroke(); }
        if (style === 'pub') { g.fillStyle = liv.stripe; g.fillRect(rx, Y(lo - 0.25), rw, PY(0.05)); }
        if (style === 'ntu') {
          const wl = lo - 0.05;
          g.fillStyle = liv.body;                                                   // blue corners wrapping round from the side panels
          for (const sy of [-1, 1]) g.fillRect(X(sy > 0 ? W / 2 - 0.3 : -W / 2), Y(wl), PX(0.3), PY(wl - 0.5));
          for (const sy of [-1, 1]) {                                               // angular headlight clusters + cyan DRL
            g.fillStyle = '#E6F1F8'; g.beginPath();
            g.moveTo(X(sy * 0.38), Y(0.66)); g.lineTo(X(sy * 0.98), Y(0.78)); g.lineTo(X(sy * 0.98), Y(0.98)); g.lineTo(X(sy * 0.48), Y(0.9)); g.closePath(); g.fill();
            g.strokeStyle = '#8FD8F5'; g.lineWidth = 3; g.beginPath(); g.moveTo(X(sy * 0.4), Y(0.6)); g.lineTo(X(sy * 0.98), Y(0.72)); g.stroke();
          }
          g.fillStyle = liv.accent; g.fillRect(rx, Y(0.5), rw, PY(0.4));            // red bumper
          g.fillStyle = '#0B0D10'; rrect(X(-0.95), Y(0.46), PX(1.9), PY(0.26), 4); g.fill();   // intake
          g.fillStyle = '#9AA3AA'; for (const z of [0.38, 0.3, 0.22]) g.fillRect(X(-0.85), Y(z), PX(1.7), PY(0.02));
          g.fillStyle = '#F3F3F3'; rrect(X(-0.3), Y(0.8), PX(0.6), PY(0.17), 3); g.fill();      // plate
          g.fillStyle = '#CBD2D8'; g.beginPath(); g.ellipse(X(0), Y(0.95), PX(0.09), PY(0.09), 0, 0, Math.PI * 2); g.fill();   // badge
        }
        if (style === 'nus') { g.fillStyle = liv.body; g.fillRect(rx, Y(0.3), rw, PY(0.3)); }
        if (style !== 'ntu') for (const sy of [-1, 1]) {
          g.fillStyle = '#F4F7FA'; rrect(X(sy * 0.86 - 0.24), Y(0.62), PX(0.48), PY(0.2), 3); g.fill();
          g.fillStyle = '#FFB020'; g.fillRect(X(sy * 1.06 - 0.05), Y(0.6), PX(0.1), PY(0.16));
        }
        g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(rx, Y(0.2), rw, PY(0.2));
      } else {
        const wlo = dd ? s.bands[1][0] : lo + 0.5, whi = dd ? s.bands[1][1] : hi;
        g.save(); rrect(X(-W / 2 + 0.3), Y(whi), PX(W - 0.6), PY(whi - wlo), PX(0.1)); g.clip(); glassFill(rx, Y(whi), rw, PY(whi - wlo)); g.restore();
        g.fillStyle = 'rgba(0,0,0,0.25)'; rrect(X(-0.85), Y(lo + 0.3), PX(1.7), PY(lo - 0.05), 4); g.fill();
        g.fillStyle = 'rgba(0,0,0,0.3)'; for (let i = 0; i < 5; i++) g.fillRect(X(-0.7), Y(0.9 - i * 0.12), PX(1.4), 2);
        for (const sy of [-1, 1]) {
          g.fillStyle = '#E5332A'; rrect(X(sy * 1.04 - 0.1), Y(1.25), PX(0.2), PY(0.4), 3); g.fill();
          g.fillStyle = '#FFB020'; rrect(X(sy * 1.04 - 0.1), Y(0.82), PX(0.2), PY(0.2), 3); g.fill();
          g.fillStyle = '#F4F7FA'; rrect(X(sy * 1.04 - 0.1), Y(0.6), PX(0.2), PY(0.12), 2); g.fill();
        }
        g.fillStyle = '#101316'; rrect(X(0.2), Y(H - 0.2), PX(0.85), PY(0.3), 3); g.fill();
        g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(rx, Y(0.2), rw, PY(0.2));
      }
      g.restore();
    };
    endFace('front', true); endFace('rear', false);
    { const [rx, ry, rw, rh] = ATLAS.under; g.fillStyle = '#17181B'; g.fillRect(rx - 8, ry - 8, rw + 16, rh + 16); }
    return c;
  }

  function paintSign(text, color) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#07090A'; g.fillRect(0, 0, 256, 64);
    let size = 52;
    g.font = `700 ${size}px "Barlow Condensed", Arial, sans-serif`;
    while (size > 18 && g.measureText(text).width > 228) { size -= 3; g.font = `700 ${size}px "Barlow Condensed", Arial, sans-serif`; }
    g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = color; g.shadowBlur = 6;
    g.fillText(text, 128, 35);
    return c;
  }

  const MESH_VS = `
    attribute vec3 a_pos; attribute vec3 a_nrm; attribute vec2 a_uv;
    uniform mat4 u_mvp; varying vec3 v_nrm; varying vec2 v_uv;
    void main() { v_nrm = a_nrm; v_uv = a_uv; gl_Position = u_mvp * vec4(a_pos, 1.0); }`;
  const MESH_FS = `
    precision mediump float;
    uniform sampler2D u_tex; uniform vec4 u_color; uniform float u_mode; uniform vec3 u_light; uniform vec3 u_amb;
    varying vec3 v_nrm; varying vec2 v_uv;
    void main() {
      if (u_mode > 1.5 && u_mode < 2.5) {
        vec2 p = abs(v_uv * 2.0 - 1.0);
        float d = length(max(p - vec2(0.62, 0.45), 0.0));
        gl_FragColor = vec4(0.0, 0.0, 0.0, u_color.a * (1.0 - smoothstep(0.0, 0.5, d)));
        return;
      }
      vec4 base = u_mode > 0.5 ? texture2D(u_tex, v_uv) : u_color;
      if (u_mode > 2.5) { gl_FragColor = vec4(base.rgb, 1.0); return; }
      float glass = u_mode > 0.5 ? clamp((1.0 - base.a) * 3.4, 0.0, 1.0) : 0.0;
      vec3 n = normalize(v_nrm);
      float dif = max(dot(n, u_light), 0.0);
      float sky = n.z * 0.5 + 0.5;
      vec3 lit = base.rgb * (u_amb.x + u_amb.y * sky + u_amb.z * dif);
      float gloss = pow(max(dot(n, normalize(u_light + vec3(0.0, 0.0, 1.0))), 0.0), mix(28.0, 70.0, glass)) * mix(0.16, 0.6, glass);
      vec3 env = mix(vec3(0.26, 0.31, 0.37), vec3(0.74, 0.83, 0.92), clamp(n.z * 0.7 + 0.4, 0.0, 1.0)) * (u_amb.x + 0.1);
      lit = mix(lit, lit * 0.8 + env * 0.3, glass);
      gl_FragColor = vec4(lit + gloss, 1.0);
    }`;

  function meshUpload(gl, m) {
    m.vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, m.vbo); gl.bufferData(gl.ARRAY_BUFFER, m.data, gl.STATIC_DRAW);
    m.ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    return m;
  }

  // Merges a bus model's fixed parts (wheels, bolts, mirrors, roof units) into one mesh per colour, so they
  // cost a few draw calls per bus instead of one each. emit(put) lists them: put(mesh, offset, scale, colour).
  const SMALL_PART = 0.25; // boxes up to this half-size (m) get plain bevels: under a third of a pixel off, even at full zoom
  function bakeParts(gl, emit) {
    const groups = new Map(), out = [];
    emit((mesh, t, sc, color) => {
      if (mesh === MESH.meshes.box && Math.max(...sc) <= SMALL_PART) mesh = MESH.meshes.boxLo;
      const key = color.join(',');
      let list = groups.get(key), g = list && list[list.length - 1];
      const n = mesh.data.length / 8;
      if (!list) groups.set(key, list = []);
      if (!g || g.verts + n > 65535) list.push(g = { color, verts: 0, count: 0, parts: [] }); // Uint16 indices
      g.parts.push({ mesh, t, sc }); g.verts += n; g.count += mesh.count;
    });
    for (const list of groups.values()) for (const g of list) {
      const data = new Float32Array(g.verts * 8), idx = new Uint16Array(g.count);
      let v = 0, k = 0;
      for (const { mesh, t, sc } of g.parts) {
        const src = mesh.data, base = v;
        for (let i = 0; i < src.length; i += 8, v++) for (let a = 0; a < 3; a++) {
          data[v * 8 + a] = t[a] + sc[a] * src[i + a];
          data[v * 8 + 3 + a] = Math.sign(sc[a]) * src[i + 3 + a];
        }
        for (const i of mesh.idx) idx[k++] = base + i;
      }
      out.push({ color: g.color, mesh: meshUpload(gl, { data, idx, count: g.count }) });
    }
    return out;
  }

  function meshInit(gl) {
    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) || 'shader');
      return sh;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, MESH_VS));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, MESH_FS));
    gl.bindAttribLocation(prog, 0, 'a_pos'); gl.bindAttribLocation(prog, 1, 'a_nrm'); gl.bindAttribLocation(prog, 2, 'a_uv');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link');
    MESH.gl = gl; MESH.prog = prog;
    MESH.loc = {};
    for (const u of ['u_mvp', 'u_tex', 'u_color', 'u_mode', 'u_light', 'u_amb']) MESH.loc[u] = gl.getUniformLocation(prog, u);
    const upload = m => meshUpload(gl, m);
    if (gl.bindVertexArray) gl.bindVertexArray(null);
    for (const name of Object.keys(SHAPES)) MESH.meshes[name] = upload(buildBody(SHAPES[name], 0.2, false));
    MESH.meshes.box = upload(buildBody({ x0: -1, x1: 1, W: 2, H: 2, z0: -1 }, 0.28, true));
    MESH.meshes.boxLo = upload(buildBody({ x0: -1, x1: 1, W: 2, H: 2, z0: -1 }, 0.28, true, [45])); // see SMALL_PART
    MESH.meshes.wheel = upload(buildWheel());
    MESH.meshes.sign = upload(buildQuad('x'));
    MESH.meshes.ground = upload(buildQuad('z'));
    MESH.meshes.signY = upload(buildQuad('y'));
    MESH.meshes.tyre = upload(buildLathe(TYRE_PROFILE, 28));
    MESH.meshes.rim = upload(buildLathe(RIM_PROFILE, 28));
    MESH.meshes.cap = upload(buildLathe(CAP_PROFILE, 20));
  }

  function meshTexture(gl, map, key, paint, max) {
    let t = map.get(key);
    if (t) { map.delete(key); map.set(key, t); return t; }
    const canvas = paint();
    t = gl.createTexture();
    const flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL), pre = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pre);
    map.set(key, t);
    if (map.size > max) { const old = map.keys().next().value; gl.deleteTexture(map.get(old)); map.delete(old); }
    return t;
  }

  function busLivery(b) {
    if (b.opCls === 'op-ntu') return ['ntu', LIVERIES.ntu];
    if (b.opCls === 'op-nus') return ['nus', LIVERIES.nus];
    if (!b.campus && b.opCls !== 'op-private') return ['pub', LIVERIES.pub];
    return ['c' + b.color, { body: b.color, roof: b.color, pod: shade(b.color, -0.15), stripe: '#D5DADE', style: 'priv' }];
  }

  function hexRgba(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, a];
  }

  function meshRender(gl, args) {
    const main = args?.defaultProjectionData?.mainMatrix || args?.modelViewProjectionMatrix || args;
    if (!main || main.length !== 16 || !MESH.list.length) return;
    if (!MESH.prog) meshInit(gl);
    const loc = MESH.loc, k = MESH.k, light = isLight();
    gl.useProgram(MESH.prog);
    if (gl.bindVertexArray) gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE0); gl.uniform1i(loc.u_tex, 0);
    const ambK = MESH.ambK ?? 1, lightK = MESH.lightK ?? 1;
    gl.uniform3f(loc.u_amb, (light ? 0.5 : 0.4) * ambK, (light ? 0.22 : 0.18) * ambK, (light ? 0.5 : 0.42) * lightK);
    for (let i = 0; i < 3; i++) gl.enableVertexAttribArray(i);
    let bound = null;
    const mvp = new Float32Array(16), mm = new Float64Array(16);
    const sun = MESH.sun || [0.36, 0.48, 0.8];
    const draw = (mesh, fr, t, sc, mode, color, tex) => {
      if (bound !== mesh) {
        gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
        bound = mesh;
      }
      const s = fr.s;
      mm[0] = s * sc[0] * fr.sin; mm[1] = -s * sc[0] * fr.cos; mm[2] = 0; mm[3] = 0;
      mm[4] = -s * sc[1] * fr.cos; mm[5] = -s * sc[1] * fr.sin; mm[6] = 0; mm[7] = 0;
      mm[8] = 0; mm[9] = 0; mm[10] = s * sc[2]; mm[11] = 0;
      mm[12] = fr.ox + s * (t[0] * fr.sin - t[1] * fr.cos); mm[13] = fr.oy + s * (-t[0] * fr.cos - t[1] * fr.sin); mm[14] = s * t[2]; mm[15] = 1;
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) mvp[c * 4 + r] = main[r] * mm[c * 4] + main[4 + r] * mm[c * 4 + 1] + main[8 + r] * mm[c * 4 + 2] + main[12 + r] * mm[c * 4 + 3];
      gl.uniformMatrix4fv(loc.u_mvp, false, mvp);
      gl.uniform1f(loc.u_mode, mode);
      gl.uniform4fv(loc.u_color, color || [1, 1, 1, 1]);
      gl.uniform3f(loc.u_light, (sun[0] * fr.sin + sun[1] * fr.cos) * Math.sign(sc[0]), (-sun[0] * fr.cos + sun[1] * fr.sin) * Math.sign(sc[1]), sun[2] * Math.sign(sc[2]));
      if (tex) gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    };
    const frameAt = (lat, lng, heading) => {
      const mc = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0);
      return { ox: mc.x, oy: mc.y, s: mc.meterInMercatorCoordinateUnits() * k, sin: Math.sin(toRad(heading)), cos: Math.cos(toRad(heading)), lat, lng, heading };
    };
    const offset = (fr, x) => ({ lat: fr.lat + (x * k * fr.cos) / 110540, lng: fr.lng + (x * k * fr.sin) / (111320 * Math.cos(toRad(fr.lat))) });
    const C = { tyre: [0.075, 0.078, 0.085, 1], steel: [0.72, 0.75, 0.78, 1], steelRear: [0.5, 0.53, 0.56, 1], chrome: [0.9, 0.92, 0.94, 1], hole: [0.04, 0.045, 0.05, 1], nut: [0.8, 0.82, 0.85, 1], black: [0.06, 0.065, 0.07, 1], trim: [0.17, 0.19, 0.2, 1] };
    const drawBaked = (key, fr, emit) => {
      let parts = MESH.baked.get(key);
      if (!parts) { MESH.baked.set(key, parts = bakeParts(gl, emit)); bound = null; }
      for (const p of parts) draw(p.mesh, fr, [0, 0, 0], [1, 1, 1], 0, p.color);
    };
    const citDetails = (j, s) => {
      const fr = j.fr, top = s.z0 + s.H, hy = s.W / 2, green = hexRgba(j.liv.pod, 1), greenHi = hexRgba(shade(j.liv.pod, 0.12), 1);
      const waist = s.z0 + 1.0, lean = z => s.rake * Math.min(1, Math.max(0, (z - waist) / (top - waist)));
      drawBaked('CIT', fr, put => {
        s.wheels.forEach((wx, wi) => {
          const front = wi === 0;
          for (const sy of [1, -1]) {
            const yc = sy * (hy - 0.105);
            put(MESH.meshes.tyre, [wx, yc, WHEEL_R], [1, sy, 1], C.tyre);
            put(MESH.meshes.rim, [wx, yc - (front ? 0 : sy * 0.012), WHEEL_R], [1, sy, 1], front ? C.steel : C.steelRear);
            for (let i = 0; i < 6; i++) {
              const a = (i / 6) * Math.PI * 2 + 0.26;
              put(MESH.meshes.box, [wx + 0.212 * Math.cos(a), yc + sy * (front ? 0.082 : 0.07), WHEEL_R + 0.212 * Math.sin(a)], [0.032, 0.012, 0.032], C.hole);
            }
            if (front) put(MESH.meshes.cap, [wx, yc, WHEEL_R], [1, sy, 1], C.chrome);
            else for (let i = 0; i < 10; i++) {
              const a = (i / 10) * Math.PI * 2;
              put(MESH.meshes.box, [wx + 0.108 * Math.cos(a), yc + sy * 0.095, WHEEL_R + 0.108 * Math.sin(a)], [0.015, 0.012, 0.015], C.nut);
            }
          }
        });
        const roofZ = top + (s.crown || 0.05);
        put(MESH.meshes.box, [1.4, 0, roofZ + 0.1], [2.45, 0.98, 0.16], green);
        put(MESH.meshes.box, [1.55, 0, roofZ + 0.21], [2.05, 0.82, 0.08], greenHi);
        for (const sy of [1, -1]) {
          for (let x = -0.6; x <= 3.4; x += 0.5) put(MESH.meshes.box, [x, sy * 0.985, roofZ + 0.1], [0.17, 0.012, 0.06], C.trim);
        }
        for (const gx of [0.5, 2.6]) put(MESH.meshes.box, [gx, 0, roofZ + 0.292], [0.42, 0.42, 0.012], C.trim);
        put(MESH.meshes.box, [-4.1, 0, roofZ + 0.06], [0.55, 0.62, 0.11], green);
        put(MESH.meshes.box, [-4.1, 0, roofZ + 0.175], [0.4, 0.45, 0.012], C.trim);
        put(MESH.meshes.box, [-5.3, 0, roofZ + 0.03], [0.32, 0.5, 0.06], greenHi);

        for (const sy of [1, -1]) {
          const ax = s.x1 - 0.3, ay = sy * (hy - 0.08), az = top - 0.12;
          put(MESH.meshes.box, [ax + 0.05, ay + sy * 0.12, az], [0.16, 0.05, 0.035], C.black);
          put(MESH.meshes.box, [ax + 0.24, ay + sy * 0.2, az - 0.07], [0.05, 0.035, 0.08], C.black);
          put(MESH.meshes.box, [ax + 0.31, ay + sy * 0.22, az - 0.28], [0.035, 0.03, 0.17], C.black);
          put(MESH.meshes.box, [ax + 0.36, ay + sy * 0.22, az - 0.62], [0.06, 0.13, 0.22], C.black);
          put(MESH.meshes.box, [ax + 0.405, ay + sy * 0.22, az - 0.62], [0.012, 0.1, 0.18], [0.32, 0.38, 0.44, 1]);
        }
        const wz = s.z0 + s.bands[0][0] - (s.dip || 0) + 0.04;
        for (const sy of [1, -1]) put(MESH.meshes.box, [s.x1 - lean(wz) + 0.03, sy * 0.42, wz], [0.012, 0.4, 0.012], C.black);
        put(MESH.meshes.box, [s.x1 - 0.02, 0, s.z0 + 0.12], [0.06, hy - 0.32, 0.1], C.trim);
        put(MESH.meshes.box, [s.x0 + 0.03, 0, s.z0 + 0.14], [0.07, hy - 0.2, 0.12], C.trim);
      });

      const label = String(j.b.label || '');
      const st = meshTexture(gl, MESH.signs, label + '|#FF9A1F', () => paintSign(label, '#FF9A1F'), 96);
      const fz = top - 0.33;
      draw(MESH.meshes.sign, fr, [s.x1 - lean(fz) + 0.03, 0, fz], [1, 1.02, 0.13], 3, null, st);
      draw(MESH.meshes.signY, fr, [3.75, hy + 0.008, s.z0 + s.bands[0][1] - 0.17], [0.42, 1, 0.105], 3, null, st);
      draw(MESH.meshes.sign, fr, [s.x0 - 0.012, 0, s.z0 + 2.2], [1, -0.42, 0.08], 3, null, st);
    };
    const mddDetails = (j, s) => {
      const fr = j.fr, top = s.z0 + s.H, hy = s.W / 2, polished = [0.86, 0.88, 0.9, 1];
      const waist = s.z0 + 1.0, lean = z => s.rake * Math.min(1, Math.max(0, (z - waist) / (top - waist)));
      drawBaked('MDD', fr, put => {
        s.wheels.forEach((wx, wi) => {
          const front = wi === 0;
          for (const sy of [1, -1]) {
            const yc = sy * (hy - 0.105);
            put(MESH.meshes.tyre, [wx, yc, WHEEL_R], [1, sy, 1], C.tyre);
            put(MESH.meshes.rim, [wx, yc - (front ? 0 : sy * 0.012), WHEEL_R], [1, sy, 1], front ? polished : C.steel);
            for (let i = 0; i < 10; i++) {
              const a = (i / 10) * Math.PI * 2 + 0.1;
              put(MESH.meshes.box, [wx + 0.2 * Math.cos(a), yc + sy * (front ? 0.085 : 0.073), WHEEL_R + 0.2 * Math.sin(a)], [0.022, 0.01, 0.03], C.hole);
            }
            if (front) put(MESH.meshes.cap, [wx, yc, WHEEL_R], [1, sy, 1], C.chrome);
            else for (let i = 0; i < 10; i++) {
              const a = (i / 10) * Math.PI * 2;
              put(MESH.meshes.box, [wx + 0.108 * Math.cos(a), yc + sy * 0.095, WHEEL_R + 0.108 * Math.sin(a)], [0.015, 0.012, 0.015], C.nut);
            }
          }
        });
        for (const sy of [1, -1]) {
          const ax = s.x1 - 0.3, ay = sy * (hy - 0.08), az = s.z0 + 2.62;
          put(MESH.meshes.box, [ax + 0.05, ay + sy * 0.12, az], [0.16, 0.05, 0.035], C.black);
          put(MESH.meshes.box, [ax + 0.24, ay + sy * 0.2, az - 0.07], [0.05, 0.035, 0.08], C.black);
          put(MESH.meshes.box, [ax + 0.31, ay + sy * 0.22, az - 0.25], [0.035, 0.03, 0.14], C.black);
          put(MESH.meshes.box, [ax + 0.36, ay + sy * 0.22, az - 0.56], [0.06, 0.13, 0.2], C.black);
          put(MESH.meshes.box, [ax + 0.405, ay + sy * 0.22, az - 0.56], [0.012, 0.1, 0.16], [0.32, 0.38, 0.44, 1]);
        }
        const wz = s.z0 + s.bands[0][0] - 0.2;
        for (const sy of [1, -1]) put(MESH.meshes.box, [s.x1 - lean(wz) + 0.03, sy * 0.42, wz], [0.012, 0.4, 0.012], C.black);
        put(MESH.meshes.box, [s.x1 - 0.02, 0, s.z0 + 0.1], [0.06, hy - 0.32, 0.09], C.trim);
        put(MESH.meshes.box, [s.x0 + 0.03, 0, s.z0 + 0.14], [0.07, hy - 0.2, 0.12], C.trim);
        put(MESH.meshes.box, [-1.0, 0, top + (s.crown || 0.05) + 0.02], [0.4, 0.4, 0.04], hexRgba(shade(j.liv.pod, 0.1), 1));
      });

      const label = String(j.b.label || '');
      const st = meshTexture(gl, MESH.signs, label + '|#FF9A1F', () => paintSign(label, '#FF9A1F'), 96);
      const fz = s.z0 + (s.bands[0][1] + s.bands[1][0]) / 2;
      draw(MESH.meshes.sign, fr, [s.x1 - lean(fz) + 0.03, 0, fz], [1, 1.05, 0.2], 3, null, st);
      draw(MESH.meshes.signY, fr, [3.3, hy + 0.008, s.z0 + s.bands[0][1] - 0.18], [0.42, 1, 0.105], 3, null, st);
      draw(MESH.meshes.sign, fr, [s.x0 - 0.012, 0, s.z0 + 2.55], [1, -0.5, 0.11], 3, null, st);
    };
    const jobs = [];
    for (const b of MESH.list) {
      const [lk, liv] = busLivery(b), fr = frameAt(b.cur.lat, b.cur.lng, b.heading);
      const campus = lk === 'ntu' || lk === 'nus';
      if (b.type === 'BD' && !campus) {
        const trail = b.trail ?? b.heading, pv = offset(fr, -1.9);
        jobs.push({ b, fr, shape: 'BDf', lk, liv, sign: true });
        jobs.push({ b, fr: frameAt(pv.lat, pv.lng, lerpAngle(trail, b.heading, 0.5)), joint: true });
        jobs.push({ b, fr: frameAt(pv.lat, pv.lng, trail), shape: 'BDr', lk, liv });
      } else if (lk === 'pub' && b.type === 'DD') jobs.push({ b, fr, shape: 'MDD', lk: 'mdd', liv: LIVERIES.mdd, sign: true });
      else if (lk === 'pub') jobs.push({ b, fr, shape: 'CIT', lk: 'cit', liv: LIVERIES.cit, sign: true });
      else jobs.push({ b, fr, shape: campus ? 'EV' : b.type === 'DD' ? 'DD' : 'SD', lk, liv, sign: true });
    }
    gl.depthMask(false);
    for (const j of jobs) {
      if (j.joint) continue;
      const s = SHAPES[j.shape], L = s.x1 - s.x0;
      const sh = MESH.shadow || [0.25, -0.2], shK = MESH.shadowK ?? 1;
      const ox = sh[0] * j.fr.sin + sh[1] * j.fr.cos, oy = -sh[0] * j.fr.cos + sh[1] * j.fr.sin;
      const base = light ? 0.3 : 0.42;
      draw(MESH.meshes.ground, j.fr, [(s.x0 + s.x1) / 2 + ox * 0.6, oy * 0.6, 0.03], [L / 2 + 1.1 + Math.abs(ox) * 0.3, s.W / 2 + 0.95 + Math.abs(oy) * 0.3, 1], 2, [0, 0, 0, base * (0.35 + 0.65 * shK)]);
    }
    gl.depthMask(true);
    const tyre = [0.07, 0.07, 0.08, 1], hub = [0.62, 0.64, 0.66, 1], dark = [0.09, 0.1, 0.11, 1], rib = [0.2, 0.21, 0.23, 1];
    for (const j of jobs) {
      if (j.joint) {
        drawBaked('joint', j.fr, put => {
          put(MESH.meshes.box, [0, 0, 1.72], [0.75, 1.2, 1.36], rib);
          for (const x of [-0.45, -0.15, 0.15, 0.45]) put(MESH.meshes.box, [x, 0, 1.72], [0.06, 1.25, 1.4], dark);
        });
        continue;
      }
      const s = SHAPES[j.shape];
      const tex = meshTexture(gl, MESH.textures, j.shape + '|' + j.lk, () => paintAtlas(j.shape, j.liv), 24);
      bound = null;
      draw(MESH.meshes[j.shape], j.fr, [0, 0, 0], [1, 1, 1], 1, null, tex);
      if (j.shape === 'CIT') { citDetails(j, s); continue; }
      if (j.shape === 'MDD') { mddDetails(j, s); continue; }
      const top = s.z0 + s.H;
      drawBaked(j.shape + '|' + j.lk, j.fr, put => {
        for (const wx of s.wheels) for (const sy of [1, -1]) {
          const y = sy * (s.W / 2 - WHEEL_W / 2 + 0.05);
          put(MESH.meshes.wheel, [wx, y, WHEEL_R], [WHEEL_R, WHEEL_W / 2, WHEEL_R], tyre);
          put(MESH.meshes.wheel, [wx, y + sy * 0.02, WHEEL_R], [WHEEL_R * 0.56, WHEEL_W / 2, WHEEL_R * 0.56], hub);
        }
        const podCol = hexRgba(j.liv.pod, 1);
        for (const [a, c, w, h] of s.pods) put(MESH.meshes.box, [(a + c) / 2, 0, top + (s.crown || 0.05) + h / 2 - 0.09], [(c - a) / 2, w / 2, h / 2 + 0.09], podCol);
        if (s.front) for (const sy of [1, -1]) {
          put(MESH.meshes.box, [s.x1 - 0.42, sy * (s.W / 2 + 0.2), s.z0 + 1.75], [0.07, 0.1, 0.22], dark);
          put(MESH.meshes.box, [s.x1 - 0.5, sy * (s.W / 2 + 0.08), s.z0 + 1.95], [0.03, 0.14, 0.03], dark);
        }
      });
      if (s.front) {
        if (j.sign) {
          const dd = s.bands.length > 1, zc = dd ? s.z0 + (s.bands[0][1] + s.bands[1][0]) / 2 : top - 0.42;
          const waist = s.z0 + 1.0, lean = s.rake * Math.min(1, Math.max(0, (zc - 0.18 - waist) / (top - waist)));
          const label = String(j.b.campus ? (j.b.label || j.b.svc) : j.b.label || '');
          const col = j.lk === 'ntu' ? '#8CFFC0' : j.lk === 'nus' ? '#FFD23F' : '#FF9A1F';
          const st = meshTexture(gl, MESH.signs, label + '|' + col, () => paintSign(label, col), 96);
          draw(MESH.meshes.sign, j.fr, [s.x1 - lean + 0.035, 0, zc], [1, 0.8, 0.2], 3, null, st);
        }
      }
    }
    for (let i = 1; i < 3; i++) gl.disableVertexAttribArray(i);
    gl.bindBuffer(gl.ARRAY_BUFFER, null); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  function meshLayer() {
    return {
      id: 'sb-bus-mesh', type: 'custom', renderingMode: '3d',
      render(gl, args) {
        if (!MESH.ok) return;
        try { meshRender(gl, args); } catch (e) {
          MESH.ok = false; MESH.list = [];
          console.error('3D bus meshes unavailable, using block models', e);
          M.dirty = true; startLoop();
        }
      },
      onRemove() { MESH.prog = null; MESH.textures.clear(); MESH.signs.clear(); MESH.meshes = {}; MESH.baked.clear(); },
    };
  }

  function meshBusAt(pt) {
    if (!MESH.ok || !MESH.list.length) return null;
    let best = null, bestD = Math.max(16, BUS_PX * 0.5) ** 2;
    for (const b of MESH.list) {
      const p = M.map.project([b.cur.lng, b.cur.lat]), d = (p.x - pt.x) ** 2 + (p.y - 6 - pt.y) ** 2;
      if (d < bestD) { bestD = d; best = b; }
    }
    return best;
  }

  function busesShifted() {
    const map = M.map;
    const res = 78271.517 * Math.cos(toRad(map.getCenter().lat)) / Math.pow(2, map.getZoom());
    const tol = (0.35 * res / 111320) ** 2;
    const vb = map.getBounds(), pad = 0.004;
    const w = vb.getWest() - pad, e = vb.getEast() + pad, so = vb.getSouth() - pad, n = vb.getNorth() + pad;
    for (const b of M.buses.values()) {
      const d = b.drawn;
      if (!d) return true;
      if (b.cur.lng < w || b.cur.lng > e || b.cur.lat < so || b.cur.lat > n) { if (d.v) return true; continue; }
      if (!d.v || (b.cur.lat - d.lat) ** 2 + (b.cur.lng - d.lng) ** 2 > tol || Math.abs(((b.heading - d.h + 540) % 360) - 180) > 0.4 || (b.trail != null && Math.abs(((b.trail - d.t + 540) % 360) - 180) > 0.4)) return true;
    }
    return false;
  }

  function drawBuses() {
    const map = M.map;
    if (!map || !M.ready || !map.getSource('sb-bus-parts')) return;
    const zoom = map.getZoom();
    const parts = [], pts = [], meshList = [];
    MESH.list = [];
    if (zoom >= BUS_MIN_ZOOM - 1) {
      const res = 78271.517 * Math.cos(toRad(map.getCenter().lat)) / Math.pow(2, zoom);
      const k = Math.min(40, Math.max(1.2, BUS_PX * res / 11));
      const detail = zoom >= 16, hi = zoom >= 18;
      const vb = map.getBounds(), pad = 0.004;
      const w = vb.getWest() - pad, e = vb.getEast() + pad, so = vb.getSouth() - pad, n = vb.getNorth() + pad;
      const useMesh = MESH.ok && !!map.getLayer('sb-bus-mesh');
      if (useMesh) { MESH.list = meshList; MESH.k = Math.min(40, Math.max(1, BUS_PX * res / 12)); }
      for (const b of M.buses.values()) {
        const vis = !(b.cur.lng < w || b.cur.lng > e || b.cur.lat < so || b.cur.lat > n);
        b.drawn = { lat: b.cur.lat, lng: b.cur.lng, h: b.heading, t: b.trail, v: vis };
        if (!vis || busHidden(b)) continue;
        if (useMesh) meshList.push(b); else busParts(b, k, parts, detail, hi);
        pts.push({ type: 'Feature', properties: { id: b.id, img: `sbl|${b.label}|${b.color}|${b.fg}`, sort: -b.cur.lat }, geometry: { type: 'Point', coordinates: [b.cur.lng, b.cur.lat] } });
      }
    }
    if (parts.length || M.partsShown) map.getSource('sb-bus-parts').setData({ type: 'FeatureCollection', features: parts });
    M.partsShown = parts.length > 0;
    map.triggerRepaint();
    map.getSource('sb-bus-pts').setData({ type: 'FeatureCollection', features: pts });
    if (M.sel?.kind === 'bus') {
      const b = M.buses.get(M.sel.id);
      if (b) setSelPoint(b.cur.lng, b.cur.lat);
    }
    M.dirty = false;
  }

  function frame(ts) {
    M.raf = 0;
    if (!M.open || !M.ready || M.offscreen) return;
    if (ts - M.lastFrame >= FRAME_MS) {
      M.lastFrame = ts;
      const now = Date.now();
      let moving = false;
      const dtMs = Math.min(500, ts - (M.prevTs ?? ts));
      M.prevTs = ts;
      const ease = 1 - Math.exp(-dtMs / EASE_MS);
      for (const b of M.buses.values()) {
        const t = Math.min(1, (now - b.t0) / b.dur);
        if (b.line) {
          const target = busEstS(b, now);
          b.sTo = target;
          const gap = target - b.s;
          if (gap > 0.05) {
            b.s += Math.max(Math.min(gap, 0.3), gap * ease);
            const p = linePoint(b.line, b.s);
            b.cur.lat = p.lat; b.cur.lng = p.lng;
            b.to = { lat: p.lat, lng: p.lng };
            const brg = lineBearing(b.line, b.s);
            if (brg != null) b.headTo = brg;
            moving = true;
          } else if ((b.v || 0) > 0.05 && target < (b.sCap ?? Infinity)) moving = true;
        } else if (t < 1 || b.cur.lat !== b.to.lat || b.cur.lng !== b.to.lng) {
          if (b.path && t < 1) {
            const p = alongPath(b.path, t);
            b.cur.lat = p.lat; b.cur.lng = p.lng;
            if (p.brg != null) b.headTo = p.brg;
          } else {
            b.cur.lat = b.from.lat + (b.to.lat - b.from.lat) * t;
            b.cur.lng = b.from.lng + (b.to.lng - b.from.lng) * t;
            if (t >= 1 && b.headFinal != null) b.headTo = b.headFinal;
          }
          moving = true;
        }
        const gap = Math.abs(((b.headTo - b.heading + 540) % 360) - 180);
        if (gap > 0.5) { b.heading = lerpAngle(b.heading, b.headTo, 0.2); moving = true; }
        else if (gap > 0) b.heading = b.headTo;
        if (b.type === 'BD') {
          if (b.trail == null) b.trail = b.heading;
          const lag = Math.abs(((b.heading - b.trail + 540) % 360) - 180);
          if (lag > 0.5) { b.trail = lerpAngle(b.trail, b.heading, t < 1 ? 0.07 : 0.2); moving = true; }
        }
      }
      if (M.dirty || (moving && busesShifted())) drawBuses();
      if (!moving) return;
    }
    M.raf = requestAnimationFrame(frame);
  }
  function startLoop() { if (!M.raf && M.open && M.ready && !M.offscreen) M.raf = requestAnimationFrame(frame); }

  function setSelPoint(lng, lat) {
    const src = M.map?.getSource('sb-sel');
    if (src) src.setData({ type: 'FeatureCollection', features: lng == null ? [] : [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [lng, lat] } }] });
  }

  function parkResults() {
    const res = $('results-stop'), home = M.resultsHome;
    if (!res || !home || res.parentNode === home.parent) return;
    home.parent.insertBefore(res, home.marker);
    if (typeof currentTab !== 'undefined' && currentTab !== 'stop') res.style.display = 'none';
  }
  function borrowResults() {
    const res = $('results-stop'), body = $('map3d-sheet-stop');
    if (!res || !body) return;
    if (!M.resultsHome) {
      const marker = document.createComment('results-stop-home');
      res.parentNode.insertBefore(marker, res.nextSibling);
      M.resultsHome = { parent: res.parentNode, marker };
    }
    if (res.parentNode !== body) body.appendChild(res);
    res.style.display = 'block';
  }

  function showSheet(kind) {
    const sheet = $('map3d-sheet');
    if (!sheet) return;
    $('map3d-sheet-bus').style.display = kind === 'bus' ? 'block' : 'none';
    $('map3d-sheet-stop').style.display = kind === 'stop' ? 'block' : 'none';
    sheet.classList.add('open');
    sheet.scrollTop = 0;
  }
  function closeSheet() {
    const sheet = $('map3d-sheet');
    if (sheet) sheet.classList.remove('open');
    M.sel = null;
    setSelPoint(null);
    parkResults();
    if (M.map && M.ready && M.open) M.map.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 300 });
  }

  function openStop(code) {
    const st = typeof stopByCode === 'function' ? stopByCode(code) : null;
    const lat = parseFloat(st?.Latitude), lng = parseFloat(st?.Longitude);
    M.sel = { kind: 'stop', code };
    if (isFinite(lat) && isFinite(lng)) {
      setSelPoint(lng, lat);
      const h = $('map3d-wrap').clientHeight;
      M.map.easeTo({ center: [lng, lat], zoom: Math.max(M.map.getZoom(), 16), padding: { top: 0, left: 0, right: 0, bottom: Math.round(h * 0.45) }, duration: 700 });
    }
    borrowResults();
    showSheet('stop');
    const input = $('stopInput');
    if (input) input.value = code;
    lastStopCode = code;
    doSearch();
  }

  function campusEta(b) {
    const c = b.campus, line = b.line;
    if (!c || !line || b.nextIdx == null) return;
    const code = line.codes[b.nextIdx], name = line.names?.[b.nextIdx];
    if (!name || b.etaFor === code + '@' + Math.floor(Date.now() / 20000)) return;
    b.etaFor = code + '@' + Math.floor(Date.now() / 20000);
    const done = mins => {
      if (b.nextStop !== code) return;
      b.eta = mins;
      if (M.sel?.kind === 'bus' && M.sel.id === b.id) renderBusSheet(b, true);
    };
    if (c.flag === '_isNtu' && typeof fetchNtuEta === 'function') fetchNtuEta(name, c.route).then(r => done(r && !r.error && r.ETA != null ? Number(r.ETA) : null)).catch(() => {});
    else if (c.flag === '_isNus' && typeof fetchNusEta === 'function' && typeof nusMinsFor === 'function') fetchNusEta(name).then(r => { const l = nusMinsFor(r, c.route); done(l && l.length ? l[0] : null); }).catch(() => {});
  }

  function renderBusSheet(b, fromEta) {
    const el = $('map3d-sheet-bus');
    if (!el) return;
    if (!fromEta) campusEta(b);
    const sn = c => (typeof stopByCode === 'function' && stopByCode(c)?.Description) || c;
    const c = b.campus;
    let destHtml;
    if (b.destCode) destHtml = `<span class="m3d-dim">towards</span><br>${esc(sn(b.destCode))}`;
    else if (c && b.line?.loop) destHtml = `<span class="m3d-dim">${c.flag === '_isNtu' ? 'NTU' : 'NUS'} campus loop</span><br>${esc(sn(b.line.codes[0]))} ↻`;
    else destHtml = `<span class="m3d-dim">${c ? 'Campus shuttle' : 'In service'}</span>`;
    const etaTxt = b.eta == null ? (c && b.nextStop ? '<span class="m3d-dim">ETA loading…</span>' : '') : b.eta <= 1 ? '<strong>Arriving</strong>' : `<strong>${Math.round(b.eta)} min</strong>`;
    const unknown = '<span class="m3d-dim">Not available</span>';
    const rows = [
      ['Next stop', b.nextStop ? `${esc(sn(b.nextStop))} <span class="m3d-dim">(${esc(String(b.nextStop).replace(/^(NTU|NUS)-/, ''))})</span>${etaTxt ? ` · ${etaTxt}` : ''}` : unknown],
      ['Crowd', b.load ? `<span class="m3d-dot" style="background:${LOAD_COLORS[b.load] || 'var(--muted)'}"></span>${LOAD_LABELS[b.load] || esc(b.load)}${c && c.capacity ? ` <span class="m3d-dim">(${c.ridership ?? '?'} / ${c.capacity})</span>` : ''}` : unknown],
      ['Bus type', `${typeof busTypeIcon === 'function' ? busTypeIcon(b.type || 'SD', true, 'var(--muted)') : ''} ${TYPE_LABELS[b.type] || 'Single deck'}${b.feature === 'WAB' ? ' · <i class="fa-solid fa-wheelchair"></i> Wheelchair accessible' : ''}`],
      ['Operator', esc(OP_NAMES[b.operator] || b.operator || 'Private operator')],
    ];
    const svcArg = esc(String(b.svc).replace(/'/g, ''));
    el.innerHTML = `
      <div class="m3d-bus-head">
        <div class="m3d-pill" style="background:${b.color};color:${b.fg}">${esc(b.label)}</div>
        <div class="m3d-bus-dest">${destHtml}</div>
      </div>
      <div class="m3d-rows">${rows.map(([k, v]) => `<div class="m3d-row"><span class="m3d-key">${k}</span><span class="m3d-val">${v}</span></div>`).join('')}</div>
      <div class="m3d-actions">
        <button class="m3d-btn" onclick="map3d.viewRoute('${svcArg}','${esc(b.nextStop || '')}')"><i class="fa-solid fa-route"></i> View route</button>
        <button class="m3d-btn alt" ${b.nextStop ? `onclick="map3d.openStop('${esc(b.nextStop)}')"` : 'disabled style="opacity:.45;cursor:default"'}><i class="fa-solid fa-clock"></i> Stop arrivals</button>
      </div>`;
  }

  function openBus(id) {
    const b = M.buses.get(id);
    if (!b) return;
    parkResults();
    M.sel = { kind: 'bus', id };
    setSelPoint(b.cur.lng, b.cur.lat);
    renderBusSheet(b);
    showSheet('bus');
  }

  function onMapClick(e) {
    const map = M.map, pt = e.point;
    const hitBox = r => [[pt.x - r, pt.y - r], [pt.x + r, pt.y + r]];
    const busLayers = ['sb-bus-label', 'sb-bus-parts'].filter(l => map.getLayer(l));
    let f = map.queryRenderedFeatures(hitBox(6), { layers: busLayers })[0];
    if (f) return openBus(f.properties.id);
    const hit = meshBusAt(pt);
    if (hit) return openBus(hit.id);
    const stopLayers = ['sb-stops-icon', 'sb-stops-dot'].filter(l => map.getLayer(l));
    const hits = map.queryRenderedFeatures(hitBox(12), { layers: stopLayers });
    if (hits.length) {
      let best = hits[0], bestD = Infinity;
      for (const h of hits) {
        const p = map.project(h.geometry.coordinates), d = (p.x - pt.x) ** 2 + (p.y - 14 - pt.y) ** 2;
        if (d < bestD) { bestD = d; best = h; }
      }
      return openStop(best.properties.code);
    }
    closeSheet();
  }

  function placeUser(lat, lng) {
    if (!M.map) return;
    if (!M.userMarker) {
      const el = document.createElement('div');
      el.className = 'm3d-user';
      M.userMarker = new maplibregl.Marker({ element: el }).setLngLat([lng, lat]).addTo(M.map);
    } else M.userMarker.setLngLat([lng, lat]);
  }
  function locate(force) {
    if (!navigator.geolocation) { if (force && typeof toast === 'function') toast('Location is not available on this device'); return; }
    navigator.geolocation.getCurrentPosition(pos => {
      const lat = pos.coords.latitude, lng = pos.coords.longitude;
      if (!inSG(lat, lng)) { if (force && typeof toast === 'function') toast('You seem to be outside Singapore'); return; }
      try { userLat = lat; userLng = lng; } catch (e) {}
      placeUser(lat, lng);
      if (force || !M.userMoved) M.map.flyTo({ center: [lng, lat], zoom: Math.max(M.map.getZoom(), 16), duration: 1400, essential: true });
    }, () => { if (force && typeof toast === 'function') toast('Could not get your location'); }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
  }

  async function init() {
    const wrap = $('map3d-wrap'), el = $('map3d-canvas');
    if (!wrap || !el) return;
    hud('Loading map…');
    await loadLib();
    const style = await loadBaseStyle();
    let center = CITY, known = false;
    try { if (userLat != null && userLng != null && inSG(userLat, userLng)) { center = [userLng, userLat]; known = true; } } catch (e) {}
    const map = new maplibregl.Map({
      container: el, style, center, pixelRatio: Math.min(2, window.devicePixelRatio || 1), fadeDuration: 0, zoom: 16, pitch: 58, bearing: -18, maxPitch: 72, minZoom: 10.5,
      maxBounds: [[103.35, 1.0], [104.3, 1.65]], attributionControl: { compact: true },
    });
    M.map = map;
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([en]) => {
        const off = !en.isIntersecting;
        if (off === !!M.offscreen) return;
        M.offscreen = off;
        if (off) { if (M.raf) { cancelAnimationFrame(M.raf); M.raf = 0; } }
        else { M.dirty = true; startLoop(); if (M.open) schedulePoll(300); }
        rainControl();
      }).observe(el);
    }
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    await new Promise(resolve => map.once('load', resolve));
    addOwnLayers();
    M.ready = true;
    applyPalette();
    if (!M.baseOk) $('map3d-note').style.display = 'block';
    if (known) placeUser(center[1], center[0]);

    map.on('click', onMapClick);
    let hoverPt = null; // hit-test at most once per frame, at the latest pointer position
    map.on('mousemove', e => {
      const queued = hoverPt;
      hoverPt = e.point;
      if (!queued) requestAnimationFrame(updateHover);
    });
    const updateHover = () => {
      const pt = hoverPt;
      hoverPt = null;
      const layers = ['sb-bus-label', 'sb-bus-parts', 'sb-stops-icon', 'sb-stops-dot'].filter(l => map.getLayer(l));
      map.getCanvas().style.cursor = (map.queryRenderedFeatures(pt, { layers }).length || meshBusAt(pt)) ? 'pointer' : '';
    };
    map.on('dragstart', () => { M.userMoved = true; });
    map.on('zoom', () => { M.dirty = true; startLoop(); });
    map.on('moveend', () => { updateHud(); M.dirty = true; startLoop(); if (M.open) { schedulePoll(900); scheduleRoads(); } });
    map.on('sourcedata', e => { if (M.open && M.roadSource && e.sourceId === M.roadSource && e.isSourceLoaded) scheduleRoads(); });

    new MutationObserver(() => applyPalette()).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && M.open) { schedulePoll(200); refreshWeather(false); }
      else rainControl();
    });
    window.addEventListener('resize', () => { if (M.open) map.resize(); });

    setupWeatherUi();
    map.on('rotate', updateWxChip);
    map.on('moveend', () => {
      const c = map.getCenter();
      if (!WX.lastCenter || metres(c.lat, c.lng, WX.lastCenter.lat, WX.lastCenter.lng) > 2500) { classifyWeather(); applyAtmosphere(); }
    });
    refreshStops();
    locate(false);
  }

  function onTab(tab) {
    const isMap = tab === 'map';
    document.body.classList.toggle('m3d-tab', isMap);   // lets CSS drop the generic bottom padding on the map tab
    if (!isMap) {
      if (M.open) { M.open = false; stopTimers(); stopWeather(); }
      $('map3d-wrap')?.classList.remove('full');
      document.body.classList.remove('m3d-noscroll');
      closeSheet();
      parkResults();
      return;
    }
    M.open = true;
    const begin = () => { M.map.resize(); refreshStops(); startTimers(); startLoop(); updateHud(); scheduleRoads(); startWeather(); };
    if (M.ready) return begin();
    if (!M.initing) {
      M.initing = init().then(() => { if (M.open) begin(); }).catch(e => {
        M.initing = null;
        hud('3D map could not start');
        const note = $('map3d-note');
        if (note) { note.textContent = 'The 3D map could not start on this device or browser.'; note.style.display = 'block'; }
        console.error(e);
      });
    }
  }

  function toggleFull() {
    const wrap = $('map3d-wrap');
    if (!wrap) return;
    const on = wrap.classList.toggle('full');
    document.body.classList.toggle('m3d-noscroll', on);
    const icon = $('map3d-full-icon');
    if (icon) icon.className = on ? 'fa-solid fa-compress' : 'fa-solid fa-expand';
    if (M.map) setTimeout(() => M.map.resize(), 60);
  }

  function viewRoute(svc, stopCode) {
    if (typeof goToService === 'function') goToService(svc, stopCode || undefined);
  }

  window.map3d = { onTab, openStop, openBus, closeSheet, locate: () => locate(true), toggleFull, viewRoute, _state: M, _mesh: MESH, _wx: WX, _wxApply: () => { classifyWeather(); applyAtmosphere(); }, _roads: { buildRoads, roadSnap, roadRoute } };
})();