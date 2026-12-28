// stop-times.js: The last bus tonight, and the buses at a stop that are not running now.
// LTA's live times only list buses that are on their way. The Worker adds the first and last bus of every service at a
// stop, from LTA's nightly timetable: [{ s: '14', d: 1, wd: ['0530', '2345'], sat: […], sun: […] }].
const LAST_BUS_WARN_MINS = 60;
const STOP_TIMES_RETRY_MS = 5 * 60000;
const _stopTimes = {}; // stop code → its list, { loading } or { failedAt }

async function loadStopTimes(code) {
  const had = _stopTimes[code];
  if (!/^\d{5}$/.test(code) || Array.isArray(had) || had?.loading || Date.now() - had?.failedAt < STOP_TIMES_RETRY_MS) return;
  _stopTimes[code] = { loading: true };
  try {
    const res = await fetch(`${PROXY_URL}?endpoint=StopTimes&BusStopCode=${code}`, { headers: await getProxyHeaders() });
    if (!res.ok) throw new Error('stop times ' + res.status);
    _stopTimes[code] = await res.json();
    fillLastBuses();
    if (PINS.some(p => p.stop === code) && document.getElementById('my-buses')?.offsetParent) renderMyBuses();
  } catch(e) {
    _stopTimes[code] = { failedAt: Date.now() };
    logError('loading first and last buses', e); // the live times do not need them
  }
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Minutes after midnight today, also of other days: 1450 and -1430 are both "00:10"
const clockText = mins => { const m = ((mins % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

// Where a service stands: `running` while it is between its first and last bus, `next` the next first bus, `ended` the
// last time it finished. Each is { day, from, to }: day 0 is today, times are minutes after midnight today. Buses after
// midnight belong to the day before, so yesterday counts as well. LTA runs Sunday times on public holidays.
function serviceWindows(times, now = sgNow()) {
  const at = now.getHours() * 60 + now.getMinutes(), mins = t => +t.slice(0, 2) * 60 + +t.slice(2);
  const windows = [];
  for (let day = -1; day <= 7; day++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day);
    const kind = PUBLIC_HOLIDAYS.has(isoDay(d)) || d.getDay() === 0 ? 'sun' : d.getDay() === 6 ? 'sat' : 'wd';
    const [first, last] = times[kind] || [];
    if (!first) continue;
    const from = mins(first);
    let to = mins(last || first);
    if (to < from) to += 1440;
    windows.push({ day, from: from + day * 1440, to: to + day * 1440 });
  }
  return { at, running: windows.find(w => at >= w.from && at <= w.to), next: windows.find(w => w.from > at),
    ended: windows.filter(w => w.to < at).pop() };
}

// The timetable entry of a service at a stop, in direction `dir` if known. Null while it is not loaded.
function stopTimesOf(stop, svc, dir) {
  const list = _stopTimes[stop];
  if (!Array.isArray(list)) return null;
  const same = list.filter(t => normalizeServiceNo(t.s) === normalizeServiceNo(svc));
  return same.find(t => String(t.d) === String(dir)) || same[0] || null;
}

// "Last Bus 23:45" during the last hour, and for half an hour after it in case that bus is late. Otherwise ''
function lastBusHtml(stop, svc, dir) {
  const t = stopTimesOf(stop, svc, dir);
  if (!t) return '';
  const { at, running, ended } = serviceWindows(t);
  const last = running ? (running.to - at <= LAST_BUS_WARN_MINS ? running.to : null) : ended && at - ended.to <= 30 ? ended.to : null;
  if (last === null) return '';
  const text = newsHoursToday(svc) ? 'Last Bus Time Is Different Today' : `Last Bus ${clockText(last)}`;
  return `<div class="bus-last"><i class="fa-solid fa-moon"></i> ${text}</div>`;
}

// Why there are no live times: "Service Ended, First Bus 05:30"
function notRunningText(t) {
  if (newsHoursToday(t.s)) return 'No Times Now, Hours Are Different Today';
  const now = sgNow(), { running, next, ended } = serviceWindows(t, now);
  if (running) return `No Times Now, Last Bus ${clockText(running.to)}`;
  if (!next) return 'No Service';
  const first = clockText(next.from);
  // Until 4am, people waiting are still at the end of the evening before
  const justEnded = ended && (ended.day === 0 || (ended.day === -1 && now.getHours() < 4));
  if (next.day === 0 || (justEnded && next.day === 1)) return `${justEnded ? 'Service Ended, ' : ''}First Bus ${first}`;
  const day = next.day === 1 ? 'Tomorrow' : DAY_NAMES[(now.getDay() + next.day) % 7];
  return `${justEnded ? 'Service Ended' : 'No Service Today'}, First Bus ${day} ${first}`;
}

// Fills the last bus lines and the "Not Running Now" list of the stop on screen
function fillLastBuses() {
  document.querySelectorAll('[data-last-bus]').forEach(el => {
    el.innerHTML = lastBusHtml(...el.dataset.lastBus.split('|'));
  });
  const box = document.getElementById('not-running');
  const berths = box ? berthsOf(box.dataset.stop) : [], all = berths.flatMap(b => Array.isArray(_stopTimes[b]) ? _stopTimes[b] : []);
  if (!berths.some(b => Array.isArray(_stopTimes[b])) || berths.some(b => _stopTimes[b]?.loading)) return;
  const live = new Set(box.dataset.live.split(',').map(normalizeServiceNo));
  const here = new Set(all.map(t => normalizeServiceNo(t.s)));
  const idle = [...here].filter(s => !live.has(s) && !EXCLUDED_SERVICES.has(s)
    && !(/^\d+[A-DST]$/.test(s) && here.has(s.slice(0, -1)))) // short trips of a bus that is listed itself
    .sort((a, b) => parseInt(a) - parseInt(b) || a.localeCompare(b));
  const open = box.querySelector('details')?.open ?? !box.dataset.live;
  box.innerHTML = !idle.length ? '' : `<details class="idle-buses"${open ? ' open' : ''}>
    <summary><span>${idle.length} Not Running Now</span><i class="fa-solid fa-chevron-down"></i></summary>
    ${idle.map(svc => {
      const info = ALL_SERVICES?.[svc + '-1'] || ALL_SERVICES?.[svc + '-2'], stop = berths.find(b => stopTimesOf(b, svc));
      return `<button class="idle-bus" onclick="goToService('${escapeHtml(svc)}', '${stop}')">
        <span class="svc-drop-num ${opClass(info?.Operator || '', false)}">${escapeHtml(formatSvcNo(svc))}</span>
        <span>${notRunningText(stopTimesOf(stop, svc))}</span></button>`;
    }).join('')}</details>`;
}
