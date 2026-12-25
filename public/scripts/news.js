// news.js: Upcoming and recent bus changes. The News page needs a signed-in account; notices on service and stop
// pages are for everyone.
// ── NEWS ──
// Three sources, the first two from the Worker: lta-news.json (LTA's announcements page, read several times a day),
// service-changes.json (what changed overnight in LTA's route data), and assets/news.json, which is written by hand
// to add something or to replace an LTA item with better wording (format in the README).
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

// Announcements from the Worker, without any that a hand-written notice (with the same `poster` file name) replaces.
function noticesFromLta(items, written) {
  const replaced = new Set(written.map(n => n.poster).filter(Boolean));
  return items.filter(n => NEWS_KINDS[n.kind] && (n.from || n.dates?.length) && !replaced.has(n.url?.split('/').pop()))
    .map(n => ({ ...n, detail: '', time: n.time?.replace(/\b(first|last) bus\b/gi, m => m.toLowerCase() === 'last bus' ? 'Last Bus' : 'First Bus'), services: (n.services || []).map(normalizeServiceNo), source: 'LTA Announcement', auto: true,
      stops: (n.stops || []).map(st => ({ ...st, services: st.services?.map(normalizeServiceNo) })),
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
    // A written notice only names its poster; LTA's list has the address
    const hand = (written.value || []).map(n => ({ url: items.find(i => n.poster && posterFile(i) === n.poster)?.url, ...n }));
    const announced = [...hand, ...noticesFromLta(items, hand)];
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
  if (window._currentUser) renderFavourites();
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

// "Skips A, B. Also stops at C."
function newsStopSummary(stops) {
  return Object.entries(NEWS_STOP_TEXT).map(([change, text]) => {
    const list = stops.filter(st => st.change === change);
    if (!list.length) return '';
    const names = list.slice(0, 4).map(st => change === 'moved'
      ? `${newsStopName(st)} (${st.code}) to ${st.to}` : `${newsStopName(st)} (${st.code})`);
    const more = list.length - names.length;
    return `${text}${change === 'moved' ? ':' : ''} ${names.join(', ')}${more ? ` and ${more} more` : ''}.`;
  }).filter(Boolean).join(' ');
}

function newsStopHere(n, code) {
  return n.stops.filter(st => st.code === code).map(st => {
    const list = (st.services || n.services).map(formatSvcNo);
    const who = `${list.length > 1 ? 'Services' : 'Service'} ${list.join(', ')}`;
    if (st.change === 'moved') return `This stop is temporarily at ${st.to}.`;
    if (st.change === 'added') return `${who} also stop${list.length > 1 ? '' : 's'} here.`;
    return `${who} ${list.length > 1 ? 'do' : 'does'} not stop here.`;
  }).join(' ');
}

// ── POSTERS ──
// "Show Poster" on a news card draws LTA's PDF on the page. Phones cannot show a PDF inside a page by themselves, so
// PDF.js does it; it is large, so it is only loaded when someone opens a poster.
const POSTER_WIDTH = 1600; // pixels: sharp enough to zoom into, small enough for the memory of a phone
const POSTER_ZOOMS = [1, 1.5, 2, 3];
let _pdfJs = null;
function loadPdfJs() {
  return _pdfJs ||= import(new URL('scripts/pdf/pdf.min.js', document.baseURI)).then(lib => {
    lib.GlobalWorkerOptions.workerSrc = new URL('scripts/pdf/pdf.worker.min.js', document.baseURI).href;
    return lib;
  }).catch(e => { _pdfJs = null; throw e; });
}

function newsPosterHtml(n) {
  const file = posterFile(n);
  return file ? `<details class="news-poster-box" data-poster="${escapeHtml(file)}" data-title="${escapeHtml(n.title)}" ontoggle="showPoster(this)">
      <summary>Show Poster</summary>
      <div class="poster-tools" hidden>
        <span class="poster-page" aria-live="polite"></span>
        <button class="icon-btn" onclick="zoomPoster(this, -1)" aria-label="Zoom Out" disabled><i class="fa-solid fa-magnifying-glass-minus"></i></button>
        <button class="icon-btn" onclick="zoomPoster(this, 1)" aria-label="Zoom In"><i class="fa-solid fa-magnifying-glass-plus"></i></button>
      </div>
      <div class="news-poster-pages" tabindex="0" role="region" aria-label="LTA poster"></div>
      <a class="news-poster" href="${escapeHtml(n.url)}" target="_blank" rel="noopener">Open on LTA’s Website</a>
    </details>` : '';
}

async function showPoster(box) {
  box.querySelector('summary').textContent = box.open ? 'Hide Poster' : 'Show Poster';
  const pages = box.querySelector('.news-poster-pages');
  if (!box.open || box.dataset.state) return; // loading or shown already
  box.dataset.state = 'loading';
  pages.innerHTML = '<p><i class="fa-solid fa-spinner fa-spin"></i> Loading Poster…</p>';
  let pdf;
  try {
    const [lib, headers] = await Promise.all([loadPdfJs(), getProxyHeaders()]);
    const res = await fetch(`${PROXY_URL}?endpoint=Poster&file=${encodeURIComponent(box.dataset.poster)}`, { headers });
    if (!res.ok) throw new Error('poster ' + res.status);
    pdf = await lib.getDocument({ data: await res.arrayBuffer(), isEvalSupported: false }).promise;
    const sizes = [];
    for (let i = 1; i <= pdf.numPages; i++) sizes.push((await pdf.getPage(i)).getViewport({ scale: 1 }));
    pages.innerHTML = `<div class="poster-sheet">${sizes.map((v, i) => `<div class="poster-leaf" data-page="${i + 1}" style="aspect-ratio:${v.width}/${v.height}"></div>`).join('')}</div>`;
    box.querySelector('.poster-tools').hidden = false;
    box.dataset.state = 'shown';
    watchPosterPages(box, pages, pdf);
  } catch(e) {
    logError('showing a poster', e);
    pdf?.destroy();
    pages.innerHTML = '<p>The poster could not be loaded. You can still open it on LTA’s website.</p>';
    delete box.dataset.state; // closing and opening it tries again
  }
}

// Draws the pages in and near view, and drops the others again: a phone has no memory for a long poster all at once
function watchPosterPages(box, pages, pdf) {
  const label = box.querySelector('.poster-page');
  const showPage = () => {
    const middle = pages.scrollTop + pages.clientHeight / 2, leaves = [...pages.querySelectorAll('.poster-leaf')];
    const at = leaves.filter(l => l.offsetTop <= middle).length || 1, text = `Page ${at} of ${leaves.length}`;
    if (label.textContent !== text) label.textContent = text;
  };
  const watcher = new IntersectionObserver(entries => {
    if (!box.isConnected) { watcher.disconnect(); pdf.destroy(); return; }
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) drawPosterPage(target, pdf, box.dataset.title); else target.replaceChildren();
    }
  }, { root: pages, rootMargin: '60%' });
  pages.querySelectorAll('.poster-leaf').forEach(l => watcher.observe(l));
  pages.addEventListener('scroll', showPage, { passive: true });
  showPage();
}

async function drawPosterPage(leaf, pdf, title) {
  if (leaf.firstChild) return;
  const canvas = document.createElement('canvas');
  leaf.append(canvas);
  try {
    const page = await pdf.getPage(+leaf.dataset.page);
    const viewport = page.getViewport({ scale: POSTER_WIDTH / page.getViewport({ scale: 1 }).width });
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `LTA poster: ${title}, page ${leaf.dataset.page} of ${pdf.numPages}`);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  } catch(e) {
    canvas.remove();
    if (leaf.isConnected) logError('drawing a poster page', e);
  }
}

// Zooms around the middle of what is in view
function zoomPoster(btn, step) {
  const tools = btn.closest('.poster-tools'), pages = tools.nextElementSibling, sheet = pages.firstElementChild;
  const i = Math.max(0, Math.min(POSTER_ZOOMS.length - 1, POSTER_ZOOMS.indexOf(+(sheet.dataset.zoom || 1)) + step));
  const x = (pages.scrollLeft + pages.clientWidth / 2) / pages.scrollWidth, y = (pages.scrollTop + pages.clientHeight / 2) / pages.scrollHeight;
  sheet.dataset.zoom = POSTER_ZOOMS[i];
  sheet.style.width = POSTER_ZOOMS[i] * 100 + '%';
  pages.scrollLeft = x * pages.scrollWidth - pages.clientWidth / 2;
  pages.scrollTop = y * pages.scrollHeight - pages.clientHeight / 2;
  const [out, into] = tools.querySelectorAll('button');
  out.disabled = i === 0;
  into.disabled = i === POSTER_ZOOMS.length - 1;
}

function newsPosterLink(n) {
  return n.url ? `<a class="news-poster" href="${escapeHtml(n.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">LTA Poster</a>` : '';
}

function newsNoticeHtml(n, detail) {
  const kind = NEWS_KINDS[n.kind];
  const body = `<i class="fa-solid ${kind.icon}"></i>
    <span><b>${escapeHtml(newsWhen(n))}</b> · ${escapeHtml(n.title)}${detail ? `<small>${escapeHtml(detail)}</small>` : ''}</span>`;
  // Tapping it opens the News page, for people who can. The poster link is for everyone.
  return `<div class="news-notice"${window._currentUser ? ` role="button" tabindex="0" onclick="switchTab('news')" onkeydown="if(event.key==='Enter'&&event.target===this)switchTab('news')"` : ''}>${body}${newsPosterLink(n)}</div>`;
}

// One quiet line that opens to the details, however many changes there are
function newsGroupHtml(list, detail) {
  if (!list.length) return '';
  const one = list.length === 1;
  return `<details class="news-group"><summary><i class="fa-solid fa-triangle-exclamation"></i>
    <span>${one ? escapeHtml(list[0].title) : `${list.length} Service Changes`}</span><i class="fa-solid fa-chevron-down"></i></summary>
    ${list.map(n => newsNoticeHtml(n, detail(n))).join('')}</details>`;
}

// The change that makes a bus skip a stop today, if any
// Whether a notice changes the first or last bus today, so LTA's usual times cannot be trusted
function newsHoursToday(svc) {
  return newsForService(svc).some(n => n.kind === 'hours' && newsPhase(n).phase === 'now');
}
function newsSkipHere(svc, stop) {
  return newsForService(svc).find(n => newsPhase(n).phase === 'now' &&
    newsStopsFor(n, svc).some(st => st.code === stop && (st.change === 'skipped' || st.change === 'removed')));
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
    const [stop, svc] = el.dataset.newsSkip.split('|'), n = newsSkipHere(svc, stop);
    el.innerHTML = n ? `<div class="bus-skip"><i class="fa-solid fa-triangle-exclamation"></i> Skips This Stop: ${escapeHtml(newsWhen(n))}</div>` : '';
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

// Pill in the operator's colour, as in the All Services list. Plain if the service is not in LTA's list (yet).
function newsChipHtml(s) {
  const svc = normalizeServiceNo(s);
  const info = ALL_SERVICES?.[svc + '-1'] || ALL_SERVICES?.[svc + '-2'];
  const colour = info ? ` svc-drop-num ${opClass(info.Operator, !!info._isPrivate)}` : '';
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
  const stops = newsStopSummary(n.stops || []);
  return `<article class="news-card">
    <div class="news-meta"><span class="news-kind"><i class="fa-solid ${kind.icon}"></i> ${kind.label}</span><span class="news-when">${escapeHtml(newsWhen(n))}</span></div>
    <h3>${escapeHtml(n.title)}</h3>
    ${favs.length ? `<div class="news-fav"><i class="fa-solid fa-star"></i> Affects Your Favourites: ${escapeHtml(favs.join(', '))}</div>` : ''}
    ${n.detail ? `<p>${escapeHtml(n.detail)}</p>` : ''}
    ${stops ? `<p>${escapeHtml(stops)}</p>` : ''}
    ${newsMissing(n) ? `<p>${newsMissing(n)}</p>` : ''}
    ${n.kind === 'removed' ? '' : `<div class="news-chips">${n.services.slice(0, NEWS_MAX_CHIPS).map(newsChipHtml).join('')}</div>
    ${rest.length ? `<details><summary>Show ${rest.length} More Services</summary><div class="news-chips">${rest.map(newsChipHtml).join('')}</div></details>` : ''}`}
    ${newsPosterHtml(n)}
    <div class="news-source">Source: ${escapeHtml(n.source)}${posterFile(n) ? '' : ' ' + newsPosterLink(n)}</div>
  </article>`;
}

function renderNews() {
  const box = document.getElementById('news-list');
  if (!box) return;
  if (!window._currentUser) {
    box.innerHTML = `<div class="news-locked">
      <i class="fa-solid fa-lock"></i>
      <h3>Sign In to See Bus News</h3>
      <p>See upcoming route changes, diversions and new services in one place, with the ones that affect your favourites first.</p>
      <button class="settings-signin-btn" onclick="authAction()"><i class="fa-solid fa-user"></i> Sign In with Google</button>
    </div>`;
    return;
  }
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
  const lock = document.getElementById('news-lock');
  if (lock) lock.style.display = window._currentUser ? 'none' : '';
  const seen = newsSeen();
  const unread = !window._currentUser ? 0 : (NEWS || []).filter(n => newsIsNear(n) && !seen.has(n.id)).length;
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
