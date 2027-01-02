const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp } = require('./load-app');

const plans = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'berth-plans.json'), 'utf8'));
const plain = v => JSON.parse(JSON.stringify(v));

test('every plan is complete: a box for each berth, and no service on two berths', () => {
  for (const [code, plan] of Object.entries(plans)) {
    assert.match(code, /^\d{5}$/);
    for (const k of ['name', 'checked', 'source', 'alighting']) assert.ok(plan[k], `${code} has ${k}`);
    const ids = Object.keys(plan.berths);
    if (plan.layout) assert.deepEqual(plan.layout.boxes.map(b => b.id).filter(id => id !== 'A').sort(), [...ids].sort(), `${code}: boxes and berths agree`);
    const seen = new Set();
    for (const id of ids) for (const s of plan.berths[id].services) {
      const split = Object.keys(plan.split || {}).some(k => k.toLowerCase() === s.toLowerCase());
      assert.ok(split || !seen.has(s.toLowerCase()), `${code}: ${s} is on two berths`);
      seen.add(s.toLowerCase());
    }
    for (const b of plan.layout?.boxes || []) {
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= plan.layout.width && b.y + b.h <= plan.layout.height, `${code} ${b.id} is inside the drawing`);
      if (b.id === 'A') continue;
      const svcs = plan.berths[b.id].services;
      if (b.compact) assert.ok(6 + b.id.length * 9 + 8 + svcs.reduce((n, s) => n + s.length * 7 + 9, 0) - 9 + 6 <= b.w, `${code} ${b.id}: the services fit on one line`);
      else {
        assert.ok(berthRowsNeeded(svcs, b.cols) * 15 + 22 <= b.h, `${code} ${b.id}: the services fit in the box`);
      }
    }
  }
});
const berthRowsNeeded = (services, cols = 3) => Math.ceil(services.length / cols);

test('Punggol: the berth of a service, whatever the case of its letters', () => {
  const app = loadApp();
  app.run(`var plan = ${JSON.stringify(plans['65009'])}`);
  assert.deepEqual(['3', '43E', '84w', '382A', '85', '999', ''].map(s => app.run(`berthOfService(plan, ${JSON.stringify(s)})`)), ['B1', 'B5', 'B1', 'B2', 'B4', '', '']);
  assert.equal(app.run(`berthOfService(undefined, '3')`), '');
});

test('the drawing picks out the berth of one service, and describes itself in words', () => {
  const app = loadApp();
  app.run(`var plan = ${JSON.stringify(plans['65009'])}`);
  const svg = app.run(`berthPlanSvg(plan, '62A')`);
  assert.equal(svg.match(/class="bp-box on/g).length, 1, 'one berth is picked out');
  assert.equal(svg.match(/class="bp-bus on/g).length, 1, 'and its bus');
  assert.match(svg, /<g class="bp-box on"><rect x="40" y="204"/, 'B3');
  assert.match(svg, /class="bp-svc on"[^>]*>62A</);
  assert.match(svg, /aria-label="Where the berths of Punggol Interchange are: B1 for 3, 50, 84W, 384;/);
  assert.doesNotMatch(app.run(`berthPlanSvg(plan)`), /bp-box on|bp-svc on|bp-bus on/, 'nothing is picked out without a service');
});

test('the pills are in the colour of the operator once the list is here', () => {
  const app = loadApp();
  app.run(`ALL_SERVICES = { '3-1': { Operator: 'GAS' }, '50-1': { Operator: 'SBST' } }`);
  assert.match(app.run(`berthPill('3', false)`), /svc-drop-num op-gas/);
  assert.match(app.run(`berthPill('50', false)`), /svc-drop-num op-sbs/);
  assert.doesNotMatch(app.run(`berthPill('999', false)`), /svc-drop-num/, 'plain when LTA does not list it');
});

test('text in a plan cannot become markup', () => {
  const app = loadApp();
  const evil = plain(plans['65009']);
  evil.name = '<img src=x onerror=alert(1)>';
  evil.berths.B1.services = ['<b>3</b>'];
  evil.berths.B1.also = '"><script>x</script>';
  app.run(`var plan = ${JSON.stringify(evil)}`);
  const html = app.run(`berthPlanHtml(plan, '<b>3</b>')`);
  assert.doesNotMatch(html, /<img|<script|<b>3<\/b>/);
});

test('the sheet lists every berth, says when it was checked and where it comes from', () => {
  const app = loadApp();
  app.run(`var plan = ${JSON.stringify(plans['65009'])}`);
  const html = app.run(`berthPlanHtml(plan, '43')`);
  assert.match(html, /Service 43 leaves from <b>Berth B5<\/b>/);
  assert.equal(html.match(/class="bp-row/g).length, 5);
  assert.match(html, /Checked on 2 Jan 2027/);
  assert.equal(html.match(/class="news-chip news-chip-static/g).length, 24, 'every service is a pill');
  assert.match(html, /news-chip-static bp-on">43</, 'the pill of the service is picked out');
  assert.match(html, /Land Transport Guru/);
  assert.match(html, /Not to scale/);
});

test('the slots on a stop page are filled when the plans are there, and stay empty for other stops', () => {
  const app = loadApp();
  app.run(`BERTH_PLANS = ${JSON.stringify(plans)};
    window.slots = [
      { dataset: { berthBtn: '65009' }, innerHTML: '' }, { dataset: { berthBtn: '75009' }, innerHTML: '' },
      { dataset: { berthCard: '65009|43e' }, innerHTML: '' }, { dataset: { berthCard: '65009|999' }, innerHTML: '' },
    ];
    document.querySelectorAll = sel => window.slots.filter(e => sel === '[data-berth-btn]' ? 'berthBtn' in e.dataset : 'berthCard' in e.dataset);
    fillBerthSlots();`);
  const out = plain(app.run('window.slots'));
  assert.match(out[0].innerHTML, /openBerthPlan\('65009'\)/);
  assert.equal(out[1].innerHTML, '');
  assert.match(out[2].innerHTML, /Berth B5/);
  assert.equal(out[3].innerHTML, '');
});

test('a service that boards at two berths names both, with the way each one goes', () => {
  const app = loadApp();
  app.run(`BERTH_PLANS = ${JSON.stringify(plans)}; var plan = BERTH_PLANS['54009']`);
  assert.deepEqual(plain(app.run(`berthsOfService(plan, '265')`)), ['B2', 'B5']);
  const html = app.run(`berthPlanHtml(plan, '265')`);
  assert.match(html, /Service 265 leaves from <b>Berth B2<\/b> \(to Ang Mo Kio Ave 10\) or <b>Berth B5<\/b> \(to Ang Mo Kio Ave 9\)/);
  assert.equal(app.run(`berthPlanSvg(plan, '265')`).match(/class="bp-box on/g).length, 2);
  app.run(`window.slots = [{ dataset: { berthCard: '54009|265' }, innerHTML: '' }];
    document.querySelectorAll = sel => sel === '[data-berth-card]' ? window.slots : []; fillBerthSlots();`);
  const out = plain(app.run('window.slots'))[0].innerHTML;
  assert.match(out, /berth-tag two[^>]*>B2\/B5</);
  assert.match(out, /is at Berth B2 \(to Ang Mo Kio Ave 10\) or Berth B5/);
});

test('Woodlands: the stop code of a card says which of two berths its loop leaves from', () => {
  const app = loadApp();
  app.run(`BERTH_PLANS = ${JSON.stringify(plans)};
    window.slots = [{ dataset: { berthCard: '46009|911' }, innerHTML: '' }, { dataset: { berthCard: '46008|911' }, innerHTML: '' }, { dataset: { berthCard: '46009|960' }, innerHTML: '' }];
    document.querySelectorAll = sel => sel === '[data-berth-card]' ? window.slots : []; fillBerthSlots();`);
  const out = plain(app.run('window.slots')).map(s => s.innerHTML);
  assert.match(out[0], /berth-tag"[^>]*>B6</);
  assert.match(out[1], /berth-tag"[^>]*>B12</);
  assert.match(out[2], /berth-tag"[^>]*>B14</);
  assert.match(app.run(`berthPlanHtml(BERTH_PLANS['46009'], '911')`), /<b>Berth B6<\/b> \(to Woodlands Ave 2\) or <b>Berth B12<\/b>/);
});

test('an interchange with no layout map has a berth list, with its badge and no drawing', () => {
  const app = loadApp();
  app.run(`BERTH_PLANS = ${JSON.stringify(plans)};
    window.slots = [{ dataset: { berthBtn: '59009' }, innerHTML: '' }, { dataset: { berthCard: '59009|812' }, innerHTML: '' }];
    document.querySelectorAll = sel => window.slots.filter(e => sel === '[data-berth-btn]' ? 'berthBtn' in e.dataset : 'berthCard' in e.dataset);
    fillBerthSlots();`);
  const out = plain(app.run('window.slots'));
  assert.match(out[0].innerHTML, /title="Berth List"/);
  assert.match(out[1].innerHTML, />B1\/B3</);
  assert.match(out[1].innerHTML, />Berth List</);
  const html = app.run(`berthPlanHtml(BERTH_PLANS['59009'], '856')`);
  assert.doesNotMatch(html, /<svg/);
  assert.match(html, /Berth <b>B4<\/b>|<b>Berth B4<\/b>/);
  assert.match(html, /No layout map/);
});
