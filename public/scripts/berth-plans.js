// Berth plans for bus interchanges: which berth each service leaves from, and a schematic of where the berths are.
// assets/berth-plans.json = { "<stop code of the interchange>": { name, checked, source, alighting, berths, layout } }.
//   berths: { "B1": { services: ["3", "50"], also: "a note about the berth" } }
//   split: { "265": { "B2": "to Ang Mo Kio Ave 10", "B5": "to Ang Mo Kio Ave 9" } }, for a service that boards at two
//   berths, one for each way it goes. Only a service named here may be on more than one berth.
//   atCode: { "46008": { "911": "B12" } }, for an interchange with more than one stop code, where the code of a bus's
//   card already says which of those berths it leaves from. The plan is kept under the code of the stop's page.
//   layout (left out when no layout map was found): { width, height, zones: [{ kind: road | park | platform, x, y, w, h }], labels: [{ text, x, y, turn? }],
//   boxes: [{ id, x, y, w, h, bus: { x, y, w, h, turn? } or a list of them }] }: a sign for each berth id, and one with id "A" for
//   the berths where buses only let passengers off. The bus is the one parked at the berth.
// LTA's data does not say which berth a service uses, so the berths are written by hand, from a source that is named in the file.

const BERTH_PLANS_FILE = assetUrl('berth-plans.json');
let BERTH_PLANS = null, _berthPlansLoading = null;

function loadBerthPlans() {
  return _berthPlansLoading ||= fetch(BERTH_PLANS_FILE)
    .then(r => { if (!r.ok) throw new Error(`berth plans: ${r.status}`); return r.json(); })
    .catch(e => { logError('loading berth plans', e); return {}; })
    .then(plans => { BERTH_PLANS = plans; fillBerthSlots(); return plans; });
}

// The ids of the berths a service leaves from at this interchange: usually one, none when it is not on the plan
function berthsOfService(plan, svc) {
  const want = String(svc || '').toLowerCase();
  return Object.keys(plan?.berths || {}).filter(id => plan.berths[id].services.some(s => s.toLowerCase() === want));
}
function berthOfService(plan, svc) { return berthsOfService(plan, svc)[0] || ''; }
// The plan for a stop code: its own, or the one of the page it is shown on (see pageOf in core.js)
function berthPlanFor(code) { return BERTH_PLANS?.[code] || BERTH_PLANS?.[typeof pageOf === 'function' ? pageOf(code) : code]; }
// The berths a bus shown under this stop code leaves from: the one its code names, else every berth of its service
function berthIdsAt(plan, code, svc) {
  const named = Object.entries(plan?.atCode?.[code] || {}).find(([k]) => k.toLowerCase() === String(svc).toLowerCase())?.[1];
  return named ? [named] : berthsOfService(plan, svc);
}
// Where a service boards, in words: "Berth B3", or "Berth B2 (to Ang Mo Kio Ave 10) or Berth B5 (to Ang Mo Kio Ave 9)".
// `wrap` marks up each berth's name.
function berthWhere(plan, svc, wrap = x => x, ids = berthsOfService(plan, svc)) {
  const notes = Object.entries(plan?.split || {}).find(([k]) => k.toLowerCase() === String(svc).toLowerCase())?.[1] || {};
  return ids.map(id => wrap(`Berth ${escapeHtml(id)}`) + (ids.length > 1 && notes[id] ? ` (${escapeHtml(notes[id])})` : '')).join(' or ');
}

// Up to `cols` (three unless the box says otherwise) services on a row of a berth's box
function berthRows(services, cols = 3) {
  const rows = [];
  for (let i = 0; i < services.length; i += cols) rows.push(services.slice(i, i + cols));
  return rows;
}
// The width of a service's text in a sign, and where the next one starts
const berthSvcStep = s => s.length * 7 + 9;

// A bus parked at a berth. `turn` swings it round its middle, for the bays that are set at an angle.
function berthBusSvg(bus, on) {
  const { x, y, w, h, turn } = bus, long = w >= h;
  const win = long ? `<rect class="bp-win" x="${x + 8}" y="${y + 5}" width="${w - 16}" height="${h - 10}" rx="2"/>` : `<rect class="bp-win" x="${x + 5}" y="${y + 8}" width="${w - 10}" height="${h - 16}" rx="2"/>`;
  return `<g class="bp-bus${on ? ' on' : ''}"${turn ? ` transform="rotate(${turn} ${x + w / 2} ${y + h / 2})"` : ''}><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6"/>${win}</g>`;
}

// A one-line sign for a crowded plan: the berth and its services side by side
function compactSign(b, services, want) {
  const y = b.y + b.h - 5;
  let dx = 6 + b.id.length * 9 + 8;
  return `<text class="bp-id bp-id-s" x="${b.x + 6}" y="${y}">${escapeHtml(b.id)}</text>` + services.map(s => {
    const x = b.x + dx; dx += berthSvcStep(s);
    return `<text class="bp-svc${s.toLowerCase() === want ? ' on' : ''}" x="${x}" y="${y}">${escapeHtml(s)}</text>`;
  }).join('');
}

// The plan as a drawing: the ground, the platforms, a bus at each berth and a sign with the services of each. `svc` is a
// service whose berth is picked out.
function berthPlanSvg(plan, svc = '') {
  if (!plan.layout) return '';
  const { layout } = plan, picked = berthsOfService(plan, svc), want = String(svc).toLowerCase();
  const zones = (layout.zones || []).map(z => z.points
    ? `<polygon class="bp-${escapeHtml(z.kind)}" points="${escapeHtml(z.points)}"/>`
    : `<rect class="bp-${escapeHtml(z.kind)}" x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="6"/>`).join('');
  const buses = layout.boxes.map(b => [].concat(b.bus || []).map(bus => berthBusSvg(bus, picked.includes(b.id))).join('')).join('');
  const signs = layout.boxes.map(b => {
    const berth = plan.berths[b.id];
    const on = picked.includes(b.id);
    const text = b.id === 'A' ? `<text class="bp-id" x="${b.x + 10}" y="${b.y + 20}">Alighting</text><text class="bp-note" x="${b.x + 10}" y="${b.y + 37}">${escapeHtml(plan.alighting || '')}</text>`
      : b.compact ? compactSign(b, berth.services, want) : `<text class="bp-id" x="${b.x + 10}" y="${b.y + 18}">${escapeHtml(b.id)}</text>`
        + berthRows(berth.services, b.cols || 3).map((row, r) => { let dx = 10; return row.map(s => { const x = b.x + dx; dx += berthSvcStep(s); return `<text class="bp-svc${s.toLowerCase() === want ? ' on' : ''}" x="${x}" y="${b.y + 36 + r * 15}">${escapeHtml(s)}</text>`; }).join(''); }).join('');
    return `<g class="bp-box${on ? ' on' : ''}${b.id === 'A' ? ' bp-alight' : ''}"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="8"/>${text}</g>`;
  }).join('');
  const labels = layout.labels.map(l =>
    `<text class="bp-label" x="${l.x}" y="${l.y}" text-anchor="middle"${l.turn ? ` transform="rotate(${l.turn} ${l.x} ${l.y})"` : ''}>${escapeHtml(l.text)}</text>`).join('');
  const aria = `Where the berths of ${plan.name} are: ` + Object.keys(plan.berths).map(id => `${id} for ${plan.berths[id].services.join(', ')}`).join('; ') + '.';
  const svg = `<svg class="bp-svg${layout.width > 480 ? ' wide' : ''}"${layout.width > 480 ? ` style="width:${Math.round(layout.width * 0.95)}px"` : ''} viewBox="0 0 ${layout.width} ${layout.height}" role="img" aria-label="${escapeHtml(aria)}">${zones}${labels}${buses}${signs}</svg>`;
  return layout.width > 480 ? `<div class="bp-scroll">${svg}</div>` : svg;
}

// "31 Dec 2026" from "2026-12-31"
function berthDate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return y ? `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}` : '';
}

// A service as a pill in its operator's colour, as in the news cards. It is plain until LTA's list of services is here.
function berthPill(s, on) {
  const info = newsServiceInfo(normalizeServiceNo(s));
  return `<span class="news-chip news-chip-static${info ? ` svc-drop-num ${opClass(info.Operator, !!info._isPrivate)}` : ''}${on ? ' bp-on' : ''}">${escapeHtml(formatSvcNo(s))}</span>`;
}

// What the sheet holds: the drawing, then the same information as a list
function berthPlanHtml(plan, svc = '') {
  const picked = berthsOfService(plan, svc);
  const list = Object.keys(plan.berths).map(id => {
    const b = plan.berths[id];
    return `<div class="bp-row${picked.includes(id) ? ' on' : ''}"><b>${escapeHtml(id)}</b><span><span class="bp-pills">${b.services.map(x => berthPill(x, x.toLowerCase() === String(svc).toLowerCase())).join('')}</span>${b.also ? `<small>${escapeHtml(b.also)}</small>` : ''}</span></div>`;
  }).join('');
  const date = berthDate(plan.checked);
  return `${picked.length ? `<p class="bp-pick">Service ${escapeHtml(svc)} leaves from ${berthWhere(plan, svc, x => `<b>${x}</b>`)}.</p>` : ''}
    ${berthPlanSvg(plan, svc)}
    <div class="bp-list">${list}</div>
    <p class="bp-foot">${plan.layout ? 'Not to scale.' : 'No layout map of this interchange was found, so only the list is shown.'}${date ? ` Checked on ${date}.` : ''} Berths do change, so follow the signs at the interchange if they say otherwise. ${escapeHtml(plan.source || '')}</p>`;
}

function openBerthPlan(code, svc = '') {
  const plan = berthPlanFor(code), modal = document.getElementById('berth-modal');
  if (!plan || !modal) return;
  document.getElementById('berth-modal-title').textContent = `${plan.name} Berths`;
  document.getElementById('berth-modal-content').innerHTML = berthPlanHtml(plan, svc);
  modal.classList.add('visible');
  document.getElementById('berth-close')?.focus();
}
function closeBerthPlan() { document.getElementById('berth-modal')?.classList.remove('visible'); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeBerthPlan(); });

// The stop page leaves empty slots, which are filled once the plans are here: a button by the stop's name, and a line
// with the berth under each service that is on the plan.
// A plan with no drawing is a list of berths only
const berthLabel = plan => plan?.layout ? 'Berth Map' : 'Berth List';

function fillBerthSlots() {
  if (!BERTH_PLANS) return;
  document.querySelectorAll('[data-berth-btn]').forEach(el => {
    const code = el.dataset.berthBtn;
    const plan = BERTH_PLANS[code], label = berthLabel(plan);
    if (plan) el.innerHTML = `<button class="icon-btn" title="${label}" aria-label="${label}" onclick="openBerthPlan('${code}')"><i class="fa-solid fa-${plan.layout ? 'map-location-dot' : 'list'}"></i></button>`;
  });
  document.querySelectorAll('[data-berth-card]').forEach(el => {
    const [code, svc] = el.dataset.berthCard.split('|');
    const plan = berthPlanFor(code), ids = berthIdsAt(plan, code, svc);
    if (!ids.length) return;
    const where = berthWhere(plan, svc, x => x, ids);
    el.innerHTML = `<button class="berth-tag${ids.length > 1 ? ' two' : ''}" onclick="event.stopPropagation();toggleBerthTip(this)" aria-expanded="false" aria-label="Service ${escapeHtml(svc)} is at ${where}">${ids.map(escapeHtml).join('/')}</button><span class="berth-tip" role="tooltip">Service ${escapeHtml(svc)} is at ${where}<button onclick="event.stopPropagation();closeBerthTips();openBerthPlan('${code}','${svc}')">${berthLabel(plan)}</button></span>`;
  });
}
loadBerthPlans();

// Tap the berth badge to show where the service is; hover does the same on a laptop
function closeBerthTips() {
  document.querySelectorAll('.berth-slot.open').forEach(el => { el.classList.remove('open'); el.querySelector('.berth-tag')?.setAttribute('aria-expanded', 'false'); });
}
function toggleBerthTip(btn) {
  const slot = btn.closest('.berth-slot');
  const open = !slot.classList.contains('open');
  closeBerthTips();
  if (open) { slot.classList.add('open'); btn.setAttribute('aria-expanded', 'true'); }
}
document.addEventListener('click', e => { if (!e.target.closest('.berth-slot')) closeBerthTips(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeBerthTips(); });
