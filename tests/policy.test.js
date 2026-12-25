// The page's Content Security Policy and the database rules.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { html, scriptPaths, PUBLIC } = require('./load-app');

const root = path.join(__dirname, '..');
const policy = Object.fromEntries(html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1]
  .split(';').map(d => d.trim().split(/\s+/)).map(([name, ...sources]) => [name, sources]));
const allows = (directive, url) => policy[directive].some(s => {
  if (!s.startsWith('https://')) return false;
  const [, host, rest] = s.match(/^https:\/\/([^/]+)(.*)$/), u = new URL(url);
  return (host.startsWith('*.') ? u.host.endsWith(host.slice(1)) : u.host === host) && u.pathname.startsWith(rest);
});

test('the policy allows every outside service the app uses', () => {
  const code = [...scriptPaths, 'scripts/firebase.js'].map(p => fs.readFileSync(path.join(PUBLIC, p), 'utf8')).join('\n');
  const check = (directive, urls, least) => {
    assert.ok(urls.length >= least, `${directive}: found the addresses`);
    urls.forEach(u => assert.ok(allows(directive, u), `${directive} should allow ${u}`));
  };
  check('script-src', [...code.matchAll(/from '(https:[^']+)'/g)].map(m => m[1]), 3);
  check('img-src', [...code.matchAll(/https:\/\/[^'"`]+\{z\}[^'"`]*/g)].map(m => m[0]), 1);
  check('connect-src', [...code.matchAll(/(?:fetch\(|PROXY_URL\s*=\s*|url = )['"`](https:[^'"`$]+)/g)].map(m => m[1]), 3);
  check('frame-src', [`https://${code.match(/authDomain: "([^"]+)"/)[1]}/__/auth/iframe`], 1);
  check('style-src', [...html.matchAll(/<link[^>]+href="(https:[^"]+)"[^>]*>/g)].filter(m => m[0].includes('stylesheet')).map(m => m[1]), 2);
});

test('the policy keeps out scripts from anywhere else', () => {
  assert.ok(!policy['script-src'].some(s => ["'unsafe-inline'", "'unsafe-eval'", 'https:', '*'].includes(s)));
  assert.deepEqual(policy['object-src'], ["'none'"]);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/, 'a script written in the page would not run');
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<link'), 'it only covers what comes after it');
});

test('people can only reach their own data in the database', () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8'));
  const rules = fs.readFileSync(path.join(root, config.firestore.rules), 'utf8').replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ');
  assert.deepEqual([...rules.matchAll(/match (\S+) \{/g)].map(m => m[1]), ['/databases/{database}/documents', '/users/{userId}/{document=**}']);
  assert.deepEqual([...rules.matchAll(/allow [^;]+;/g)].map(m => m[0]), ['allow read, write: if request.auth != null && request.auth.uid == userId;']);
});
