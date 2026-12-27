const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

const plain = v => JSON.parse(JSON.stringify(v));
const stop = id => ({ type: 'stop', id, name: 'Stop ' + id, sub: '' });

// A phone with its own storage. `account` is what Firestore holds.
function phone(storage = {}) {
  const app = loadApp({ now: Date.parse('2026-12-27T12:00:00+08:00') });
  const page = app.run('globalThis');
  page.store = storage;
  app.run(`
    localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { if (store.full) throw new Error('full'); store[k] = String(v); }, removeItem: k => { delete store[k]; } };
    renderFavourites = updateFavButtons = () => {}; var toasts = []; toast = m => { if (/Favourites|favourites|Account/.test(m)) toasts.push(m); }; logError = () => {};
    showDeviceFavs();
  `);
  app.signIn = (account, uid = 'me') => {
    page.account = account;
    app.run(`
      window._currentUser = { uid: '${uid}' }; window._fbDb = {}; window._fbDoc = () => 'order';
      window._fbSetDoc = async (ref, order) => { account.order = JSON.parse(JSON.stringify(order)); };
      window.putCloudFav = async (k, f) => { if (account.broken === k) throw new Error('refused'); if (f) account.favs[k] = f; else delete account.favs[k]; };
      FAV_ORDER = { service: [], stop: [], plan: [], ...account.order };
      setFavs({ ...account.favs });`);
    return app.run('joinDeviceFavs()');
  };
  app.toggle = id => { page.f = stop(id); return app.run(`toggleFav('stop_' + f.id, f)`); };
  app.kept = () => JSON.parse(storage.shiokbus_favs || '{"favs":{}}');
  return app;
}

test('without an account, favourites and their order stay on the device', async () => {
  const storage = {}, app = phone(storage);
  assert.equal(await app.toggle('1'), true);
  await app.toggle('2');
  app.run(`FAV_ORDER.stop = ['stop_2', 'stop_1']; saveFavOrder()`);
  const later = phone(storage);
  assert.deepEqual(plain(later.run(`applyFavOrder(Object.keys(window._favs), 'stop')`)), ['stop_2', 'stop_1']);
  await later.toggle('2');
  assert.deepEqual(Object.keys(later.kept().favs), ['stop_1']);
  await later.toggle('1');
  assert.equal(storage.shiokbus_favs, undefined);
});

test('a favourite that the browser cannot keep is not shown as saved', async () => {
  const app = phone({ full: true });
  assert.equal(await app.toggle('1'), false);
  assert.deepEqual(plain(app.run('window._favs')), {});
  assert.match(app.run('toasts.at(-1)'), /Could not update/);
});

test('damaged storage is treated as empty', () => {
  for (const bad of ['{', 'null', '[]', '{"favs":{"a":null,"b":{"type":"x"}},"order":3}'])
    assert.deepEqual(plain(phone({ shiokbus_favs: bad }).run('window._favs')), {});
});

test('signing in adds what the account lacks, behind its own items, and changes none of them', async () => {
  const app = phone();
  await app.toggle('1'); await app.toggle('2'); await app.toggle('3');
  app.run(`FAV_ORDER.stop = ['stop_3', 'stop_1', 'stop_2']; saveFavOrder()`);
  const mine = { ...stop('1'), name: 'My own name' };
  const account = { favs: { stop_1: mine, stop_9: stop('9') }, order: { stop: ['stop_9', 'stop_1'] } };
  await app.signIn(account);
  assert.deepEqual(Object.keys(account.favs).sort(), ['stop_1', 'stop_2', 'stop_3', 'stop_9']);
  assert.equal(account.favs.stop_1.name, 'My own name');
  assert.deepEqual(plain(account.order.stop), ['stop_9', 'stop_1', 'stop_3', 'stop_2']);
  assert.deepEqual(app.kept().favs, {}); // so they do not go to the next person who signs in here
});

test('an item that could not be sent stays on the device', async () => {
  const app = phone();
  await app.toggle('1'); await app.toggle('2');
  const account = { favs: {}, broken: 'stop_2' };
  await app.signIn(account);
  assert.deepEqual(Object.keys(account.favs), ['stop_1']);
  assert.deepEqual(Object.keys(app.kept().favs), ['stop_2']);
});

test('signing in with nothing on the device leaves the account alone', async () => {
  const app = phone(), account = { favs: { stop_9: stop('9') }, order: { stop: ['stop_9'] } }, before = plain(account);
  await app.signIn(account);
  assert.deepEqual(plain(account), before);
  assert.equal(app.run('toasts.length'), 0);
});

test('after signing out, nothing of the account stays on the device', async () => {
  const app = phone();
  await app.signIn({ favs: { stop_9: stop('9') } });
  app.run('window._currentUser = null; showDeviceFavs()');
  assert.deepEqual(plain(app.run('window._favs')), {});
  assert.deepEqual(app.kept().favs, {});
});
