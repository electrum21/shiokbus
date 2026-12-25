const test = require('node:test');
const strict = require('node:assert/strict');
const { loadApp } = require('./load-app');

const A = { stop: '09048', svc: '14' }, B = { stop: '27211', svc: '179' }, C = { stop: '75009', svc: '291' };

// A device with its own storage. `account` is shared between devices and tells all of them about changes.
function newAccount(pins) { return { data: pins ? { theme: 'dark', pins } : { theme: 'dark' }, listeners: new Set(), online: true }; }
function device(storage = {}) {
  const app = loadApp({ now: Date.parse('2026-12-24T12:00:00+08:00') });
  const page = app.run('globalThis');
  page.store = storage;
  app.run(`
    localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
    PINS = validPins(JSON.parse(store.shiokbus_pins || 'null'));
    showMyBuses = updatePinButtons = () => {}; var toasts = []; toast = m => toasts.push(m); logError = () => {};
    window._fbDoc = () => 'ref';
  `);
  app.signIn = (uid, account) => {
    page.account = account;
    app.run(`
      window._fbOnSnapshot = (ref, next) => { const f = () => next({ data: () => JSON.parse(JSON.stringify(account.data)), metadata: { hasPendingWrites: false } }); account.listeners.add(f); f(); return () => account.listeners.delete(f); };
      window._fbSetDoc = async (ref, part, opt) => { if (!opt.merge) throw new Error('would erase the theme'); if (!account.online) throw new Error('offline'); Object.assign(account.data, JSON.parse(JSON.stringify(part))); [...account.listeners].forEach(f => f()); };
      startPinSync('${uid}')`);
  };
  app.pins = () => JSON.parse(JSON.stringify(app.run('PINS')));
  app.toggle = p => app.run(`togglePin('${p.stop}', '${p.svc}')`);
  app.storage = storage;
  return app;
}
// Values made inside the app belong to another JavaScript context, so compare plain copies
const plain = v => JSON.parse(JSON.stringify(v));
const assert = { equal: strict.equal, deepEqual: (a, b, m) => strict.deepEqual(plain(a), plain(b), m) };
const settle = () => new Promise(r => setImmediate(r));

test('signing in joins the buses of the device and the account, and keeps the other settings', async () => {
  const account = newAccount([A]);
  const phone = device();
  phone.toggle(B); phone.toggle(A);
  phone.signIn('me', account);
  await settle();
  assert.deepEqual(phone.pins(), [A, B]);
  assert.deepEqual(account.data, { theme: 'dark', pins: [A, B] });
});

test('adding and removing on one device shows on the other straight away', async () => {
  const account = newAccount();
  const phone = device(), laptop = device();
  phone.signIn('me', account); laptop.signIn('me', account);
  phone.toggle(A); await settle();
  laptop.toggle(B); await settle();
  assert.deepEqual([phone.pins(), laptop.pins()], [[A, B], [A, B]]);
  phone.toggle(A); await settle();
  assert.deepEqual([phone.pins(), laptop.pins(), account.data.pins], [[B], [B], [B]]);
});

test('a bus removed elsewhere does not come back from an old device', async () => {
  const account = newAccount();
  const storage = {};
  const phone = device(storage);
  phone.signIn('me', account); phone.toggle(A); phone.toggle(B); await settle();
  account.listeners.clear();
  account.data.pins = [B];                      // removed on the laptop while the phone was closed
  const again = device(storage);
  assert.deepEqual(again.pins(), [A, B], 'shown at once, before signing in finishes');
  again.signIn('me', account); await settle();
  assert.deepEqual([again.pins(), account.data.pins], [[B], [B]]);
});

test('a change made while offline, or before signing in finishes, is sent later', async () => {
  const account = newAccount([A]);
  const storage = {};
  const phone = device(storage);
  phone.signIn('me', account); await settle();
  account.online = false;
  phone.toggle(B); await settle();
  assert.deepEqual(account.data.pins, [A]);
  account.online = true; account.listeners.clear();
  const again = device(storage);
  again.toggle(C);
  again.signIn('me', account); await settle();
  assert.deepEqual([again.pins(), account.data.pins], [[A, B, C], [A, B, C]]);
});

test('signing out takes the buses off the device but not out of the account', async () => {
  const account = newAccount([A]);
  const phone = device();
  phone.signIn('me', account); await settle();
  phone.run('pinsSignedOut()');
  assert.deepEqual([phone.pins(), account.data.pins], [[], [A]]);
  phone.toggle(B); await settle();
  assert.deepEqual(account.data.pins, [A]);
  phone.run('pinsSignedOut()');
  assert.deepEqual(phone.pins(), [B], 'buses pinned without an account stay when the site is opened again');
});

test('one person\'s buses do not end up in another account', async () => {
  const mine = newAccount([A]), theirs = newAccount([B]);
  const tablet = device();
  tablet.signIn('me', mine); await settle();
  tablet.signIn('you', theirs); await settle();
  assert.deepEqual([tablet.pins(), mine.data.pins, theirs.data.pins], [[B], [A], [B]]);
});

test('no more than ten, and damaged data is ignored', async () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ stop: String(10000 + i), svc: '7' }));
  const account = newAccount(many.concat([{ stop: '<b>', svc: '7' }]));
  const phone = device();
  phone.toggle(A); phone.toggle(B);
  phone.signIn('me', account); await settle();
  assert.equal(phone.pins().length, 10);
  assert.equal(phone.run('toasts.filter(t => /not all/.test(t)).length'), 1);
});

test('the two lists stay apart in the account', async () => {
  const account = newAccount([A]);
  const phone = device();
  phone.run(`togglePin('${A.stop}', '${A.svc}', true)`);
  phone.signIn('me', account); await settle();
  assert.deepEqual(account.data.pins, [A, { ...A, home: true }]);
  const laptop = device();
  laptop.signIn('me', account); await settle();
  laptop.run(`movePin('${A.stop}', '${A.svc}', false)`); await settle();
  assert.deepEqual([phone.pins(), account.data.pins], [[{ ...A, home: true }], [{ ...A, home: true }]]);
});
