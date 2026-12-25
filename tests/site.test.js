const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, html, PUBLIC } = require('./load-app');

test('every script loads in index.html order without errors or clashing names', () => {
  assert.doesNotThrow(() => loadApp());
});

test('files that index.html refers to exist', () => {
  const refs = [...html.matchAll(/(?:src|href|data-src|data-script)="((?:scripts|assets|styles)[^"?]*)/g)].map(m => m[1]);
  assert.ok(refs.length > 10);
  for (const ref of refs) assert.ok(fs.existsSync(path.join(PUBLIC, ref)), `${ref} is missing`);
});

test('functions called from index.html event handlers exist', () => {
  const app = loadApp();
  const handlers = [...html.matchAll(/\son\w+="([^"]*)"/g)].map(m => m[1]).join(';');
  const names = new Set([...handlers.matchAll(/(?<![.\w])([a-zA-Z_]\w*)\(/g)].map(m => m[1]).filter(n => n !== 'if'));
  for (const n of names) assert.equal(app.run(`typeof ${n}`), 'function', `${n}() is not defined`);
});

test('JSON data files are valid', () => {
  const dir = path.join(PUBLIC, 'assets');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
    assert.doesNotThrow(() => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), f);
  }
});

test('a shared link has a card, with a picture that exists', () => {
  const og = Object.fromEntries([...html.matchAll(/<meta property="og:([^"]+)" content="([^"]+)"/g)].map(m => [m[1], m[2]]));
  assert.ok(og.title && og.description && og['image:alt']);
  assert.ok(fs.existsSync(path.join(PUBLIC, new URL(og.image).pathname)));
});

test('every logo and icon that is named exists', () => {
  const files = ['index.html', 'privacy.html', 'credits.html', 'offline.html', 'manifest.json', 'styles.css', 'scripts/my-buses.js'];
  const named = files.flatMap(f => [...fs.readFileSync(path.join(PUBLIC, f), 'utf8').matchAll(/assets\/((?:logo|favicon|icon)[\w-]*\.\w+)/g)].map(m => m[1]));
  assert.ok(named.length > 10);
  for (const f of named) assert.ok(fs.existsSync(path.join(PUBLIC, 'assets', f)), f);
});
