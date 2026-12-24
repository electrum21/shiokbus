// Loads the site's scripts into a sandbox in the same order as index.html, with just enough of a fake browser
// for them to start. No network: every fetch fails, as it would offline.
process.env.TZ = 'Asia/Singapore'; // the app reads local time; CI servers run in UTC

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PUBLIC = path.join(__dirname, '..', 'public');
const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');

const scriptPaths = [...html.matchAll(/<script src="(scripts\/[^"?]+)/g)]
  .map(m => m[1])
  .filter(p => !p.endsWith('leaflet.js'));

// now: ISO string the app should believe is the current time.
function loadApp({ now = '2026-12-23T12:00:00+08:00' } = {}) {
  const clock = { now: Date.parse(now) };
  class FakeDate extends Date {
    constructor(...args) { args.length ? super(...args) : super(clock.now); }
    static now() { return clock.now; }
  }
  const noop = () => {};
  const element = () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false }, appendChild: noop, addEventListener: noop, remove: noop });
  const storage = () => ({ getItem: () => null, setItem: noop, removeItem: noop });
  const sandbox = {
    console: { log: noop, warn: noop, error: noop }, Date: FakeDate, URLSearchParams, queueMicrotask,
    location: { search: '', pathname: '/', origin: 'https://app.test' }, history: { pushState: noop, replaceState: noop },
    setTimeout: noop, clearTimeout: noop, setInterval: noop, clearInterval: noop, requestAnimationFrame: noop,
    fetch: () => Promise.reject(new Error('offline')),
    localStorage: storage(), sessionStorage: storage(), navigator: {},
    document: { readyState: 'loading', hidden: false, body: element(), head: element(), addEventListener: noop, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: element },
    addEventListener: noop,
  };
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox);
  for (const p of scriptPaths) vm.runInContext(fs.readFileSync(path.join(PUBLIC, p), 'utf8'), context, { filename: p });
  return {
    run: code => vm.runInContext(code, context), // evaluates in the app's own scope, so let/const are reachable
    setNow: iso => { clock.now = Date.parse(iso); },
  };
}

module.exports = { loadApp, scriptPaths, html, PUBLIC };
