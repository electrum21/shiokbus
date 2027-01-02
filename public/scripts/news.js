// news.js: Upcoming and recent bus changes. The News page needs a signed-in account; notices on service and stop
// pages are for everyone.
// ── NEWS ──
// Three sources, the first two from the Worker: lta-news.json (LTA's announcements page, read several times a day),
// service-changes.json (what changed overnight in LTA's route data), and assets/news.json, which only gives the stops of a poster
// the Worker cannot read (format in the README). The wording of every notice is the Worker's.
const NEWS_AHEAD_DAYS = 14;  // service, stop and favourite notices start this many days before a change
const NEWS_AFTER_DAYS = 7;   // and permanent changes stay on them this long afterwards
const NEWS_RECENT_DAYS = 30; // how long finished items stay on the News page
const NEWS_MAX_CHIPS = 15;
const NEWS_KINDS = {
  new:       { label: 'New Service', icon: 'fa-plus' },
  service:   { label: 'Service Change', icon: 'fa-bus' },
  route:     { label: 'Route Change', icon: 'fa-route' },
  diversion: { label: 'Diversion', icon: 'fa-diamond-turn-right' },
  stop:      { label: 'Bus Stops', icon: 'fa-sign-hanging' },
  hours:     { label: 'Operating Hours', icon: 'fa-clock' },
  removed:   { label: 'Withdrawn', icon: 'fa-ban' },
};
const NEWS_SEEN_KEY = 'shiokbus_news_seen';
let NEWS = null; // null until loaded, and if loading failed
let NEWS_CHECKED = null; // when the Worker last read LTA's page
let _newsLoading = null, _newsLoadedAt = 0;

// ── DATES ("YYYY-MM-DD") ──
// Buses that run past midnight belong to the evening before, so the day changes at 4am.
function newsToday() {
  const d = sgNow(-4 * 3600000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 86400000); }
function newsDate(iso, weekday = true) {
  const d = new Date(iso + 'T12:00:00');
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${weekday ? days[d.getDay()] + ' ' : ''}${d.getDate()} ${months[d.getMonth()]}`;
}

// Where a notice stands today: phase 'now', 'soon' or 'past', and the date it is next (or was last) relevant.
// A notice has either `dates` (single days), `from` + `to`, `from` + `ongoing` (temporary, end not announced), or
// only `from` (a permanent change).
function newsPhase(n, today = newsToday()) {
  if (n.dates) {
    const next = n.dates.find(d => d >= today);
    if (!next) return { phase: 'past', date: n.dates[n.dates.length - 1] };
    return { phase: next === today ? 'now' : 'soon', date: next };
  }
  if (n.from > today) return { phase: 'soon', date: n.from };
  if (n.to) return n.to >= today ? { phase: 'now', date: n.from } : { phase: 'past', date: n.to };
  return { phase: n.ongoing || n.from === today ? 'now' : 'past', date: n.from };
}

function newsWhen(n, today = newsToday()) {
  const time = n.time ? `, ${n.time}` : '';
  const { phase, date } = newsPhase(n, today);
  if (n.dates) {
    if (phase === 'now') {
      const later = n.dates.filter(d => d > today);
      return `Today${time}${later.length ? ` (also ${later.map(d => newsDate(d, false)).join(', ')})` : ''}`;
    }
    return (n.dates.length > 1 ? n.dates.map(d => newsDate(d, false)).join(' and ') : newsDate(date)) + time;
  }
  if (n.to) return phase === 'now' ? `Now Until ${newsDate(n.to)}${time}` : `${newsDate(n.from)} to ${newsDate(n.to)}${time}`;
  if (n.ongoing) return phase === 'now' ? `Since ${newsDate(n.from)}, Until Further Notice${time}` : `From ${newsDate(n.from)}${time}`;
  if (phase === 'now') return `From Today${time}`;
  return `${phase === 'soon' ? 'From' : 'Since'} ${newsDate(n.from)}${time}`;
}

// Whether a notice is close enough to today to show on service, stop and favourite cards.
function newsIsNear(n, today = newsToday()) {
  const { phase, date } = newsPhase(n, today);
  if (phase === 'now') return true;
  if (phase === 'soon') return daysBetween(today, date) <= NEWS_AHEAD_DAYS;
  return !n.dates && !n.to && daysBetween(date, today) <= NEWS_AFTER_DAYS;
}

// ── LOADING ──
function newsStopName(st) { return st.name || stopByCode(st.code)?.Description || `stop ${st.code}`; }

const NEWS_LINK = 'https://www.lta.gov.sg/content/dam/';
const posterFile = n => n.url?.startsWith(NEWS_LINK) && /\.pdf$/i.test(n.url) ? n.url.split('/').pop() : '';

// Announcements from the Worker. The wording is the Worker's alone. For a poster it cannot read the stops of, assets/news.json
// gives the stops (and only those), checked against LTA's route data.
function noticesFromLta(items, stopsOf) {
  const given = new Map(stopsOf.map(o => [o.poster, o.stops]));
  return items.filter(n => NEWS_KINDS[n.kind] && (n.from || n.dates?.length))
    .map(n => ({ ...n, detail: n.detail || '', time: n.time?.replace(/\b(first|last) bus\b/gi, m => m.toLowerCase() === 'last bus' ? 'Last Bus' : 'First Bus'), services: (n.services || []).map(normalizeServiceNo), source: 'LTA Announcement', auto: true,
      stops: ((n.stops?.length ? n.stops : given.get(n.url?.split('/').pop())) || []).map(st => ({ ...st, services: st.services?.map(normalizeServiceNo) })),
      url: n.url?.startsWith(NEWS_LINK) ? n.url : null }));
}

// Turns the Worker's nightly list into notices. Changes that an announcement already explains are left out, and
// services whose stops changed in the same way are shown together.
function noticesFromChanges(changes, written) {
  const lasting = written.filter(n => n.from && !n.to);
  const explained = c => lasting.some(n => Math.abs(daysBetween(n.from, c.date)) <= 7 &&
    n.services.some(s => normalizeServiceNo(s) === normalizeServiceNo(c.service)));
  const groups = new Map();
  for (const c of changes) {
    if (!/^[A-Za-z0-9]{1,6}$/.test(c.service) || !NEWS_KINDS[c.kind] || explained(c)) continue;
    const key = c.kind === 'route' ? JSON.stringify([c.date, c.added, c.removed]) : c.date + c.kind + c.service;
    const g = groups.get(key);
    if (g) g.services.push(c.service);
    else groups.set(key, { ...c, services: [c.service] });
  }
  return [...groups.values()].map(g => {
    const who = `${g.services.length > 1 ? 'Services' : 'Service'} ${g.services.map(formatSvcNo).join(', ')}`;
    const stops = [
      ...(g.added || []).map(code => ({ code, change: 'added' })),
      ...(g.removed || []).map(code => ({ code, change: 'removed' })),
    ];
    return {
      id: `auto-${g.date}-${g.kind}-${g.services[0]}`, kind: g.kind, from: g.date, services: g.services, stops,
      title: g.kind === 'new' ? `${who} Added` : g.kind === 'removed' ? `${who} No Longer Listed` : `${who}: Route Changed`,
      detail: '', source: "Found in LTA's Route Data",
    };
  });
}

async function fetchNewsJson(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return res.json();
}

function loadNews() {
  if (NEWS && Date.now() - _newsLoadedAt < 3600000) return Promise.resolve();
  return _newsLoading ||= _loadNews().finally(() => { _newsLoading = null; });
}
async function _loadNews() {
  const fromWorker = async file => fetchNewsJson(`${PROXY_URL}?endpoint=static&file=${file}`, { headers: await getProxyHeaders() });
  const [written, changes, lta] = await Promise.allSettled([
    fetchNewsJson('assets/news.json'), fromWorker('service-changes.json'), fromWorker('lta-news.json'),
  ]);
  if (written.status === 'rejected') logError('loading news', written.reason);
  if (changes.status === 'rejected') logError('loading route changes', changes.reason);
  if (lta.status === 'rejected') logError('loading LTA announcements', lta.reason);
  if ([written, changes, lta].some(r => r.status === 'fulfilled')) {
    const items = lta.value?.items || [];
    const announced = noticesFromLta(items, written.value || []);
    NEWS = [...announced, ...noticesFromChanges(changes.value || [], announced)];
    NEWS_CHECKED = lta.value?.checked || null;
    _newsLoadedAt = Date.now();
  }
  updateNewsUi();
}

function updateNewsUi() {
  updateNewsBadge();
  fillNewsSlots();
  renderMyBuses(); // warns about pinned buses that skip their stop
  if (currentTab === 'news') renderNews();
  renderFavourites();
}

// ── LOOKUPS ──
function newsStopsFor(n, svc) {
  const s = normalizeServiceNo(svc);
  return (n.stops || []).filter(st => !st.services || st.services.some(x => normalizeServiceNo(x) === s));
}
function newsForService(svc) {
  const s = normalizeServiceNo(svc);
  return (NEWS || []).filter(n => newsIsNear(n) && n.services.some(x => normalizeServiceNo(x) === s));
}
function newsForStop(code) {
  return (NEWS || []).filter(n => newsIsNear(n) && (n.stops || []).some(st => st.code === code));
}
// Names of the user's favourites that a notice affects
function newsFavourites(n) {
  const favs = Object.values(window._favs || {});
  const services = new Set(n.services.map(normalizeServiceNo));
  const codes = new Set((n.stops || []).map(st => st.code));
  return favs.filter(f => f.type === 'service' ? services.has(normalizeServiceNo(f.id)) : f.type === 'stop' && codes.has(f.id)).map(f => f.name);
}

// ── NOTICES ON OTHER PAGES ──
const NEWS_STOP_TEXT = { skipped: 'Skips', removed: 'No longer stops at', added: 'Also stops at', moved: 'Stop moved' };

// "Skips A, B. Also stops at C." With `html`, the words are escaped and each stop that exists today links to its page.
function newsStopSummary(stops, html = false) {
  const esc = html ? escapeHtml : x => x;
  return Object.entries(NEWS_STOP_TEXT).map(([change, text]) => {
    const list = stops.filter(st => st.change === change);
    if (!list.length) return '';
    // A stop can be listed more than once, for services that start skipping it at different times
    const codes = [...new Set(list.map(st => st.code))];
    const names = codes.slice(0, 4).map(code => {
      const same = list.filter(st => st.code === code), [st] = same;
      const from = same.length === 1 && st.from ? st.from : '';
      const to = change === 'moved' ? ` to ${esc(st.to)}` : '';
      if (html && /^\d{5}$/.test(code) && stopByCode(code)) {
        return `<a class="news-stop" href="?stop=${code}" onclick="event.preventDefault();event.stopPropagation();quickLoad('${code}')">${esc(newsStopName(st))} (${code})</a>${from ? ` (from ${esc(from)})` : ''}${to}`;
      }
      return `${esc(newsStopName(st))} (${esc(code)}${from ? `, from ${esc(from)}` : ''})${to}`;
    });
    const more = codes.length - names.length;
    return `${text}${change === 'moved' ? ':' : ''} ${names.join(', ')}${more ? ` and ${more} more` : ''}.`;
  }).filter(Boolean).join(' ');
}

function newsStopHere(n, code) {
  return n.stops.filter(st => st.code === code).map(st => {
    const list = (st.services || n.services).map(formatSvcNo);
    const who = `${list.length > 1 ? 'Services' : 'Service'} ${list.join(', ')}`;
    if (st.change === 'moved') return `This stop is temporarily at ${st.to}.`;
    if (st.change === 'added') return `${who} also stop${list.length > 1 ? '' : 's'} here.`;
    return `${who} ${list.length > 1 ? 'do' : 'does'} not stop here${st.from ? ` from ${st.from}` : ''}.`;
  }).join(' ');
}

// ── POSTERS ──
// LTA's posters stay on LTA's website: the app only links to them.
function newsPosterLink(n) {
  return n.url ? `<a class="news-poster" href="${escapeHtml(n.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">LTA Poster</a>` : '';
}

function newsNoticeHtml(n, detail) {
  const kind = NEWS_KINDS[n.kind];
  const body = `<i class="fa-solid ${kind.icon}"></i>
    <span><b>${escapeHtml(newsWhen(n))}</b> · ${escapeHtml(n.title)}${detail ? `<small>${escapeHtml(detail)}</small>` : ''}</span>`;
  // Tapping it opens the News page
  return `<div class="news-notice" role="button" tabindex="0" onclick="switchTab('news')" onkeydown="if(event.key==='Enter'&&event.target===this)switchTab('news')">${body}${newsPosterLink(n)}</div>`;
}

// One quiet line that opens to the details, however many changes there are
function newsGroupHtml(list, detail) {
  if (!list.length) return '';
  const one = list.length === 1;
  return `<details class="news-group"><summary><i class="fa-solid fa-triangle-exclamation"></i>
    <span>${one ? escapeHtml(list[0].title) : `${list.length} Service Changes`}</span><i class="fa-solid fa-chevron-down"></i></summary>
    ${list.map(n => newsNoticeHtml(n, detail(n))).join('')}</details>`;
}

// Whether a notice changes the first or last bus today, so LTA's usual times cannot be trusted
function newsHoursToday(svc) {
  return newsForService(svc).some(n => n.kind === 'hours' && newsPhase(n).phase === 'now');
}
// When a bus skips a stop today: "Today, From 9pm", or '' if it does not
function newsSkipHere(svc, stop) {
  for (const n of newsForService(svc)) {
    const st = newsPhase(n).phase === 'now' && newsStopsFor(n, svc).find(st => st.code === stop && (st.change === 'skipped' || st.change === 'removed'));
    if (st) return newsWhen(st.from ? { ...n, time: `From ${st.from}` } : n);
  }
  return '';
}

// Service and stop pages contain empty slots, filled when they are drawn and again if the news arrives later.
function fillNewsSlots() {
  document.querySelectorAll('[data-news-service]').forEach(el => {
    const svc = el.dataset.newsService;
    el.innerHTML = newsGroupHtml(newsForService(svc), n => newsStopSummary(newsStopsFor(n, svc)) || n.detail);
  });
  document.querySelectorAll('[data-news-stop]').forEach(el => {
    const code = el.dataset.newsStop;
    el.innerHTML = newsGroupHtml(newsForStop(code), n => newsStopHere(n, code));
  });
  fillLastBuses(); // some of its texts depend on the news
  document.querySelectorAll('[data-news-skip]').forEach(el => {
    const [stop, svc] = el.dataset.newsSkip.split('|'), when = newsSkipHere(svc, stop);
    el.innerHTML = when ? `<div class="bus-skip"><i class="fa-solid fa-triangle-exclamation"></i> Skips This Stop: ${escapeHtml(when)}</div>` : '';
  });
}

// One line for a favourite card, or ''
function newsFavLine(f) {
  const list = f.type === 'service' ? newsForService(f.id) : f.type === 'stop' ? newsForStop(f.id) : [];
  if (!list.length) return '';
  const n = list.find(x => newsPhase(x).phase === 'now') || list[0];
  return `${NEWS_KINDS[n.kind].label}: ${newsWhen(n)}`;
}

// ── NEWS PAGE ──
function openNewsService(svc) { switchTab('service'); selectService(svc); }

const newsServiceInfo = svc => ALL_SERVICES?.[svc + '-1'] || ALL_SERVICES?.[svc + '-2'];

// Who runs a new service: from LTA's list, or from the poster while the service is not in the list yet
function newsOperator(n) {
  if (n.kind !== 'new') return '';
  const listed = new Set(n.services.map(s => newsServiceInfo(normalizeServiceNo(s))?.Operator).filter(Boolean));
  return OPERATOR_NAMES[listed.size === 1 ? [...listed][0] : listed.size ? '' : n.operator] || '';
}

// Pill in the operator's colour, as in the All Services list. For a service that is not in LTA's list yet, the operator
// can come from its poster; without one the pill is plain. Such a pill cannot be opened.
function newsChipHtml(s, operator) {
  const svc = normalizeServiceNo(s);
  const info = newsServiceInfo(svc) || (OPERATOR_NAMES[operator] && { Operator: operator });
  const colour = info ? ` svc-drop-num ${opClass(info.Operator, !!info._isPrivate)}` : '';
  // A service that LTA does not list yet has no page to open: its pill is only a label
  if (!newsServiceInfo(svc)) return `<span class="news-chip news-chip-static${colour}">${escapeHtml(formatSvcNo(s))}</span>`;
  return `<button class="news-chip${colour}" onclick="openNewsService('${escapeHtml(svc)}')">${escapeHtml(formatSvcNo(s))}</button>`;
}

// Some posters are drawings that cannot be read automatically: say what is missing rather than leave it out silently
function newsMissing(n) {
  if (!n.auto) return '';
  const what = [!n.services.length && 'Buses', ['diversion', 'stop'].includes(n.kind) && !n.stops.length && 'Stops'].filter(Boolean);
  return what.length ? `See LTA Poster for the ${what.join(' and ')} Affected` : '';
}

function newsCardHtml(n) {
  const kind = NEWS_KINDS[n.kind];
  const rest = n.services.slice(NEWS_MAX_CHIPS);
  const favs = newsFavourites(n);
  const stops = newsStopSummary(n.stops || [], true);
  return `<article class="news-card">
    <div class="news-meta"><span class="news-kind"><i class="fa-solid ${kind.icon}"></i> ${kind.label}</span><span class="news-when">${escapeHtml(newsWhen(n))}</span></div>
    <h3>${escapeHtml(n.title)}</h3>
    ${favs.length ? `<div class="news-fav"><i class="fa-solid fa-star"></i> Affects Your Favourites: ${escapeHtml(favs.join(', '))}</div>` : ''}
    ${n.detail ? `<p>${escapeHtml(n.detail)}</p>` : ''}
    ${stops ? `<p>${stops}</p>` : ''}
    ${n.kind === 'new' && n.hours ? `<p>Runs ${escapeHtml(n.hours)}</p>` : ''}
    ${newsOperator(n) ? `<p>Operated by ${newsOperator(n)}</p>` : ''}
    ${newsMissing(n) ? `<p>${newsMissing(n)}</p>` : ''}
    ${n.kind === 'removed' ? '' : `<div class="news-chips">${n.services.slice(0, NEWS_MAX_CHIPS).map(s => newsChipHtml(s, n.operator)).join('')}</div>
    ${rest.length ? `<details><summary>Show ${rest.length} More Services</summary><div class="news-chips">${rest.map(s => newsChipHtml(s, n.operator)).join('')}</div></details>` : ''}`}
    ${posterFile(n) ? `<a class="news-poster news-poster-open" href="${escapeHtml(n.url)}" target="_blank" rel="noopener">See Poster on LTA’s Website <i class="fa-solid fa-arrow-up-right-from-square"></i></a>` : ''}
    <div class="news-source">Source: ${escapeHtml(n.source)}${n.auto && n.detail ? ', Summary by AI' : ''}${posterFile(n) ? '' : ' ' + newsPosterLink(n)}</div>
  </article>`;
}

function renderNews() {
  const box = document.getElementById('news-list');
  if (!box) return;
  if (!NEWS) {
    box.innerHTML = _newsLoading
      ? '<div class="fav-empty"><i class="fa-solid fa-spinner fa-spin"></i> Loading News…</div>'
      : '<div class="fav-empty">News could not be loaded. Open this page again to retry.</div>';
    return;
  }
  const today = newsToday();
  const items = NEWS.map(n => ({ n, ...newsPhase(n, today), fav: newsFavourites(n).length > 0 }));
  const section = (title, phase, order) => {
    const list = items.filter(i => i.phase === phase && (phase !== 'past' || daysBetween(i.date, today) <= NEWS_RECENT_DAYS))
      .sort((a, b) => b.fav - a.fav || order * a.date.localeCompare(b.date));
    return list.length ? `<h2>${title}</h2>${list.map(i => newsCardHtml(i.n)).join('')}` : '';
  };
  box.innerHTML = section('Happening Now', 'now', -1) + section('Coming Up', 'soon', 1) + section('Recent Changes', 'past', -1)
    || '<div class="fav-empty">No bus changes to report.</div>';
  if (NEWS_CHECKED) {
    const at = new Date(NEWS_CHECKED).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    box.innerHTML += `<div class="news-source">LTA's announcements last checked ${escapeHtml(at)}. Details are extracted automatically; the poster is the final word.</div>`;
  }
  markNewsSeen();
}

// ── UNREAD COUNT ──
function newsSeen() {
  try { return new Set(JSON.parse(localStorage.getItem(NEWS_SEEN_KEY)) || []); } catch(e) { return new Set(); }
}
function updateNewsBadge() {
  const badge = document.getElementById('news-badge');
  if (!badge) return;
  const seen = newsSeen();
  const unread = (NEWS || []).filter(n => newsIsNear(n) && !seen.has(n.id)).length;
  badge.textContent = unread > 9 ? '9+' : unread;
  badge.style.display = unread ? '' : 'none';
}
// Only notices near enough to count are marked, so one that is still weeks away is announced again when it gets close.
function markNewsSeen() {
  const seen = newsSeen();
  const ids = NEWS.filter(n => newsIsNear(n) || seen.has(n.id)).map(n => n.id);
  try { localStorage.setItem(NEWS_SEEN_KEY, JSON.stringify(ids)); } catch(e) { logError('saving read news', e); }
  updateNewsBadge();
}
