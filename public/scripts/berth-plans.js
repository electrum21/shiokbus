// Berth plans for bus interchanges: which berth each service leaves from, and a schematic of where the berths are.
// assets/berth-plans.json = { "<stop code of the interchange>": { name, checked, source, alighting, berths, layout } }.
//   berths: { "B1": { services: ["3", "50"], also: "a note about the berth" } }
//   layout: { width, height, labels: [{ text, x, y, turn? }], boxes: [{ id, x, y, w, h }] }, with a box for each berth id
//   and one with id "A" for the berths where buses only let passengers off.
// LTA's data does not say which berth a service uses, so the berths are written by hand, from a source that is named in the file.

const BERTH_PLANS_FILE = assetUrl('berth-plans.json');
let BERTH_PLANS = null, _berthPlansLoading = null;

function loadBerthPlans() {
  return _berthPlansLoading ||= fetch(BERTH_PLANS_FILE)
    .then(r => { if (!r.ok) throw new Error(`berth plans: ${r.status}`); return r.json(); })
    .catch(e => { logError('loading berth plans', e); return {}; })
    .then(plans => { BERTH_PLANS = plans; fillBerthSlots(); return plans; });
}

// The id of the berth a service leaves from at this interchange, or '' when it is not on the plan
function berthOfService(plan, svc) {
  const want = String(svc || '').toLowerCase();
  return Object.keys(plan?.berths || {}).find(id => plan.berths[id].services.some(s => s.toLowerCase() === want)) || '';
}

// Up to three services on a row of a berth's box
function berthRows(services) {
  const rows = [];
  for (let i = 0; i < services.length; i += 3) rows.push(services.slice(i, i + 3));
  return rows;
}

// The plan as a drawing. `svc` is a service whose berth is picked out.
function berthPlanSvg(plan, svc = '') {
  const { layout } = plan, picked = berthOfService(plan, svc), want = String(svc).toLowerCase();
  const boxes = layout.boxes.map(b => {
    const berth = plan.berths[b.id];
    const on = b.id === picked;
    const title = b.id === 'A' ? `<text class="bp-id" x="${b.x + 10}" y="${b.y + 20}">Alighting</text><text class="bp-note" x="${b.x + 10}" y="${b.y + 38}">${escapeHtml(plan.alighting || '')}</text>`
      : `<text class="bp-id" x="${b.x + 10}" y="${b.y + 18}">${escapeHtml(b.id)}</text>`
        + berthRows(berth.services).map((row, r) => row.map((s, i) =>
          `<text class="bp-svc${s.toLowerCase() === want ? ' on' : ''}" x="${b.x + 10 + i * 36}" y="${b.y + 38 + r * 16}">${escapeHtml(s)}</text>`).join('')).join('');
    return `<g class="bp-box${on ? ' on' : ''}${b.id === 'A' ? ' bp-alight' : ''}"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="8"/>${title}</g>`;
  }).join('');
  const labels = layout.labels.map(l =>
    `<text class="bp-label" x="${l.x}" y="${l.y}" text-anchor="middle"${l.turn ? ` transform="rotate(${l.turn} ${l.x} ${l.y})"` : ''}>${escapeHtml(l.text)}</text>`).join('');
  const aria = `Where the berths of ${plan.name} are: ` + Object.keys(plan.berths).map(id => `${id} for ${plan.berths[id].services.join(', ')}`).join('; ') + '.';
  return `<svg class="bp-svg" viewBox="0 0 ${layout.width} ${layout.height}" role="img" aria-label="${escapeHtml(aria)}">${labels}${boxes}</svg>`;
}

// "31 Dec 2026" from "2026-12-31"
function berthDate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return y ? `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}` : '';
}

// What the sheet holds: the drawing, then the same information as a list
function berthPlanHtml(plan, svc = '') {
  const picked = berthOfService(plan, svc);
  const list = Object.keys(plan.berths).map(id => {
    const b = plan.berths[id];
    return `<div class="bp-row${id === picked ? ' on' : ''}"><b>${escapeHtml(id)}</b><span>${b.services.map(escapeHtml).join(' · ')}${b.also ? `<small>${escapeHtml(b.also)}</small>` : ''}</span></div>`;
  }).join('');
  const date = berthDate(plan.checked);
  return `${picked ? `<p class="bp-pick">Service ${escapeHtml(svc)} leaves from <b>Berth ${escapeHtml(picked)}</b>.</p>` : ''}
    ${berthPlanSvg(plan, svc)}
    <div class="bp-list">${list}</div>
    <p class="bp-foot">Not to scale.${date ? ` Checked on ${date}.` : ''} Berths do change, so follow the signs at the interchange if they say otherwise. ${escapeHtml(plan.source || '')}</p>`;
}

function openBerthPlan(code, svc = '') {
  const plan = BERTH_PLANS?.[code], modal = document.getElementById('berth-modal');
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
function fillBerthSlots() {
  if (!BERTH_PLANS) return;
  document.querySelectorAll('[data-berth-btn]').forEach(el => {
    const code = el.dataset.berthBtn;
    if (BERTH_PLANS[code]) el.innerHTML = `<button class="icon-btn" title="Berth Map" aria-label="Berth Map" onclick="openBerthPlan('${code}')"><i class="fa-solid fa-map-location-dot"></i></button>`;
  });
  document.querySelectorAll('[data-berth-card]').forEach(el => {
    const [code, svc] = el.dataset.berthCard.split('|');
    const id = berthOfService(BERTH_PLANS[code], svc);
    if (id) el.innerHTML = `<button class="berth-tag" onclick="event.stopPropagation();openBerthPlan('${code}','${svc}')" aria-label="${escapeHtml(`Service ${svc} leaves from Berth ${id}. See the berth map`)}"><i class="fa-solid fa-map-location-dot"></i> Berth ${escapeHtml(id)}</button>`;
  });
}
loadBerthPlans();
