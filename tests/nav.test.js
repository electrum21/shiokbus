const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

test('addresses describe the view and read back the same', () => {
  const app = loadApp();
  for (const view of ['{ stop: "09048" }', '{ service: "10e" }', '{ service: "NTU BLUE" }', '{ stop: "NUS-KRB" }', '{ tab: "plan" }', '{ tab: "service" }']) {
    assert.equal(app.run(`JSON.stringify(parseView(viewUrl(${view})))`), app.run(`JSON.stringify(${view})`));
  }
  assert.equal(app.run('viewUrl({ tab: "service" })'), '', 'the start page has a plain address');
});

test('anything unexpected in a link opens the start page', () => {
  const app = loadApp();
  for (const q of ['?stop=<img src=x>', '?stop=1', "?service=');alert(1)//", '?tab=nope', '?utm_source=x', '?stop=NTU-<b>']) {
    assert.equal(app.run(`parseView(${JSON.stringify(q)}).tab`), 'service', q);
  }
});

test('opening a service from a stop adds one step to the history, and going back adds none', async () => {
  const app = loadApp();
  app.run(`
    var els = {}, steps = [];
    document.getElementById = id => (els[id] ||= { style: {}, value: '', innerHTML: '', innerText: '', classList: { add() {}, remove() {}, toggle() {} } });
    document.querySelector = () => null;
    history.pushState = (a, b, url) => steps.push('push ' + url);
    history.replaceState = (a, b, url) => steps.push('replace ' + url);
    quickLoad('09048');
  `);
  await new Promise(setImmediate);
  app.run(`goToService('14', '09048')`);
  await new Promise(setImmediate);
  assert.equal(app.run('steps.join()'), 'push ?stop=09048,push ?service=14');
  app.run(`location.search = '?stop=09048'; _viewUrl = '?stop=09048'; showView(parseView(location.search))`);
  await new Promise(setImmediate);
  assert.equal(app.run('steps.length'), 2);
  assert.equal(app.run('currentTab'), 'stop');
});

test('closing News or the guide goes back to where it was opened', () => {
  const app = loadApp();
  app.run(`
    renderNews = loadNews = showGuide = () => {}; document.getElementById = () => null; _homeTab = 'favs';
    var y; window.scrollTo = (x, to) => { y = to; }; requestAnimationFrame = f => f();
    closeUnified = updateTrainAlertBanner = syncUrl = setServiceBrowseVisible = () => {};
    window.scrollY = 700; currentTab = 'stop'; switchTab('news'); window.scrollY = 0; switchTab('guide'); closePage();
  `);
  assert.equal(app.run('currentTab + y'), 'stop700');
  app.run(`_openedFrom = null; currentTab = 'news'; closePage();`);
  assert.equal(app.run('currentTab + y'), 'favs0', 'a link straight to News closes to the start page');
});
